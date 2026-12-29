import { call } from "@/utils/apiWrapper";
import { logger } from "@/utils/logger";
import { CoalescingMutex } from "@/utils/mutex";
import { db, getSetting, setSetting } from "./db";
import { offlineState } from "./offlineState";
import { removeOfflineReceiptPayload } from "./offlineReceiptCache";
//// Neoffice — a request nobody answered, told from a refusal, and the server's words of a refusal (24.12.2026)
import { isNoAnswer, isRefusal, reasonOf } from "@/utils/noAnswer";
//// Neoffice — see its use in syncOfflineInvoices
import { sessionEnded } from "@/utils/sessionEnded";
//// Neoffice — what the sale of a table's order says of it (24.12.2026)
import { asItLeaves } from "./saleOfAnOrder";
//// Neoffice — see itIsBooked below (25.12.2026)
import { keepWhatWasPaidTwice } from "./moneyToGiveBack";
//// Neoffice — one hand at a time on a sale of the queue (24.12.2026)
import { takeInHand } from "./saleInHand";
//// Neoffice — the rules of the cash movements, for the expenses paid from the same drawer: whose they are, what is a refusal, what is only a session that ended (25.12.2026)
import { isRefusal as isRefusalOfTheMoney, isSessionEnded, receiptError, sessionUserId } from "./cashMovements";
import { generateOfflineExpenseId, generateOfflineId, queuedOfflineId } from "./uuid";
//// Neoffice — see deleteOfflineExpense
import { whyNotHersToDelete, whyNotHerSale } from "./whoseExpense";
//// Neoffice — a till never comes back online across the border of a training (utils/trainingBorder.js).
import { crossed } from "../trainingBorder";

// Re-export for backwards compatibility
export { generateOfflineExpenseId, generateOfflineId };

// Create namespaced logger for sync operations
const log = logger.create("Sync");

// Mutex for sync operations
const syncMutex = new CoalescingMutex({ timeout: 60000, name: "InvoiceSync" });

// ============================================================================
// CONSTANTS
// ============================================================================

const SYNC_CONFIG = {
	MAX_RETRY_COUNT: 3,
	CLEANUP_AGE_DAYS: 7,
	PING_TIMEOUT_MS: 3000,
};

// Duplicate error patterns to detect already-synced invoices
const DUPLICATE_ERROR_PATTERNS = ["DUPLICATE_OFFLINE_INVOICE", "already been synced"];

// Temporary error patterns that should trigger a retry after delay
const SYNC_IN_PROGRESS_PATTERNS = ["SYNC_IN_PROGRESS", "currently being processed"];

// ============================================================================
// SERVER CONNECTIVITY
// ============================================================================

/**
 * Ping server to check connectivity
 * @returns {Promise<boolean>} Whether server is reachable
 */
export const pingServer = async () => {
	if (typeof window === "undefined") return true;

	try {
		const controller = new AbortController();
		const timeoutId = setTimeout(() => controller.abort(), SYNC_CONFIG.PING_TIMEOUT_MS);

		const response = await fetch("/api/method/pos_next.api.ping", {
			method: "GET",
			signal: controller.signal,
		});

		clearTimeout(timeoutId);
		//// Neoffice — on the other side of a training the page is leaving: it is not online, so nothing is sent.
		const isOnline = response.ok && !crossed(response);
		// Update centralized state (handles window sync automatically)
		offlineState.setServerOnline(isOnline);
		return isOnline;
	} catch (error) {
		// Server unreachable
		offlineState.setServerOnline(false);
		return false;
	}
};

/**
 * Check if currently offline
 * @returns {boolean}
 */
export const isOffline = () => {
	if (typeof window === "undefined") return false;
	return offlineState.isOffline;
};

// ============================================================================
// OFFLINE INVOICE QUEUE OPERATIONS
// ============================================================================

/**
 * Save invoice to offline queue with unique offline_id for deduplication
 * @param {Object} invoiceData - Invoice data to save
 * @returns {Promise<{success: boolean, id: number, offline_id: string}>}
 */
export const saveOfflineInvoice = async (invoiceData) => {
	if (!invoiceData.items?.length) {
		throw new Error("Cannot save empty invoice");
	}

	// Clean data (remove reactive properties) and add offline_id
	const cleanData = JSON.parse(JSON.stringify(invoiceData));
	const offlineId = queuedOfflineId(cleanData);
	cleanData.offline_id = offlineId;

	// The same cart paid again (a restored cart, Ruling 136 (d)): it is already queued.
	const existing = await db.invoice_queue.where("offline_id").equals(offlineId).first();
	if (existing) {
		log.info("Invoice already in the offline queue", { offline_id: offlineId });
		return { success: true, id: existing.id, offline_id: offlineId, duplicate: true };
	}

	const id = await db.invoice_queue.add({
		offline_id: offlineId,
		data: cleanData,
		timestamp: Date.now(),
		synced: false,
		retry_count: 0,
		user: sessionUserId(), //// Neoffice — who may delete it: see whoseExpense.js (26.12.2026)
	});

	await updateLocalStock(cleanData.items);

	log.info(`Invoice saved to offline queue`, { offline_id: offlineId });
	return { success: true, id, offline_id: offlineId };
};

/**
 * Get all pending (unsynced) offline invoices
 * @returns {Promise<Array>}
 */
export const getOfflineInvoices = async () => {
	try {
		return await db.invoice_queue.filter((inv) => !inv.synced && !inv.superseded).toArray();
	} catch (error) {
		log.error("Failed to get offline invoices", error);
		return [];
	}
};

/**
 * Look up a single queued offline invoice by its offline_id. Used to rebuild
 * a receipt payload after sessionStorage is wiped (e.g. a page refresh
 * between checkout and the auto-print).
 * @param {string} offlineId - pos_offline_<uuid>
 * @returns {Promise<Object|null>} The invoice data or null if not queued.
 */
export const getOfflineInvoiceByOfflineId = async (offlineId) => {
	if (!offlineId) return null;
	try {
		const row = await db.invoice_queue.where("offline_id").equals(offlineId).first();
		return row?.data || null;
	} catch (error) {
		log.error("Failed to look up offline invoice", { offlineId, error });
		return null;
	}
};

/**
 * Get count of pending offline invoices
 * @returns {Promise<number>}
 */
export const getOfflineInvoiceCount = async () => {
	try {
		return await db.invoice_queue.filter((inv) => !inv.synced && !inv.superseded).count();
	} catch (error) {
		log.error("Failed to get offline invoice count", error);
		return 0;
	}
};

/**
 * Delete an offline invoice by ID
 //// Neoffice — `byAManager`: a till manager asks (26.12.2026). Upstream lets whoever is signed in delete the sale a colleague made on the device: the cash stayed in the drawer, with no invoice and no trace.
 //// It is its cashier's to delete, or a till manager's (product owner, 26.12.2026). Asked here, whatever window the press comes from: the stores no longer go by the worker, which cannot read who is signed in.
 * @param {number} id - Invoice queue ID
 * @param {{ byAManager?: boolean }} [options]
 * @returns {Promise<boolean>}
 */
export const deleteOfflineInvoice = async (id, { byAManager = false } = {}) => { //// Neoffice — `byAManager`, said above
	try {
		//// Neoffice — see above
		const row = await db.invoice_queue.get(id);
		const notHers = !row || byAManager ? "" : whyNotHerSale(row);
		if (notHers) throw new Error(notHers);
		await db.invoice_queue.delete(id);
		return true;
	} catch (error) {
		log.error("Failed to delete offline invoice", { id, error });
		throw error; //// Neoffice — the window said « deleted » of what was still there
	}
};

/**
 * //// Neoffice — added function (no upstream equivalent). Another sale takes the place of one that waits: upstream has the worker mark it as superseded, whoever is signed in, and the sale of a
 * //// colleague was never sent nor shown again while its cash stayed in the drawer. It asks what the deletion asks (26.12.2026).
 * //// In two times: the right is asked before the money moves, and what this gives back marks the sale once the other one is kept or booked. Refused at that point, it would be booked twice.
 * @param {number} id - Invoice queue ID
 * @param {{ takenBy?: string|null }} [options] - who took it in hand to correct it: she was asked then, a till manager included, and need not be again as long as she is the one signed in
 * @returns {Promise<(replacedBy?: string|null) => Promise<void>>}
 * @throws {Error} in words that say who can
 */
export const toReplaceOfflineInvoice = async (id, { takenBy } = {}) => {
	const row = await db.invoice_queue.get(id);
	const notHers = !row || takenBy === sessionUserId() ? "" : whyNotHerSale(row);
	if (notHers) throw new Error(notHers);
	return async (replacedBy) => {
		await db.invoice_queue.update(id, { superseded: true, replaced_by: replacedBy || null, superseded_at: Date.now() });
	};
};

// ============================================================================
// DEDUPLICATION CHECK
// ============================================================================

/**
 * Check if an offline_id has already been synced to the server.
 * @param {string} offlineId - The offline_id to check
 * @returns {Promise<{synced: boolean, sales_invoice?: string}>}
 */
export const checkOfflineIdSynced = async (offlineId) => {
	if (!offlineId) return { synced: false };

	try {
		const response = await call("pos_next.api.invoices.check_offline_invoice_synced", {
			offline_id: offlineId,
		});
		return response || { synced: false };
	} catch (error) {
		// If check fails, assume not synced - server will still deduplicate
		log.warn("Failed to check sync status", { offline_id: offlineId, error });
		return { synced: false };
	}
};

//// Neoffice — added function (no upstream equivalent). The server's words are in `messages`, upstream looked for them in `message`, which only names the method and the exception: it waited for no
//// sale that was still being booked, and three tries of it made a « refused » sale (24.12.2026).
const wordsOf = (error) => [error?.message, error?.exc, error?.title, ...(error?.messages || [])].filter(Boolean).join(" ") || String(error);

/**
 * Check if an error message indicates a duplicate invoice
 * @param {Error|string} error - Error to check
 * @returns {{isDuplicate: boolean, invoiceName: string|null}}
 */
const checkDuplicateError = (error) => {
	const errorMessage = wordsOf(error); //// Neoffice — see above
	const isDuplicate = DUPLICATE_ERROR_PATTERNS.some((pattern) => errorMessage.includes(pattern));

	if (!isDuplicate) return { isDuplicate: false, invoiceName: null };

	const match = errorMessage.match(/Sales Invoice: (\S+)/);
	return { isDuplicate: true, invoiceName: match?.[1] || null };
};

/**
 * Check if an error indicates another request is processing the same invoice
 * @param {Error|string} error - Error to check
 * @returns {boolean}
 */
const isSyncInProgressError = (error) => {
	const errorMessage = wordsOf(error); //// Neoffice — see above
	return SYNC_IN_PROGRESS_PATTERNS.some((pattern) => errorMessage.includes(pattern));
};

/**
 * Wait for a specified duration
 * @param {number} ms - Milliseconds to wait
 * @returns {Promise<void>}
 */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ============================================================================
// SYNC OPERATIONS
// ============================================================================

/**
 * Mark an invoice as synced in the local database and drop its cached
 * receipt payload — once the invoice exists on the server, print/detail
 * lookups should go through the normal server path.
 * @param {number} id - Invoice queue ID
 * @param {string} serverInvoice - Server invoice name
 * @param {string} [offlineId] - pos_offline_<uuid> cache key to evict
 */
const markInvoiceSynced = async (id, serverInvoice, offlineId) => {
	await db.invoice_queue.update(id, {
		synced: true,
		server_invoice: serverInvoice,
	});
	if (offlineId) removeOfflineReceiptPayload(offlineId);
};

//// Neoffice — added function (no upstream equivalent). A sale of the queue is booked (25.12.2026). What its guests had paid from their phone meanwhile is written on the device before the sale is
//// taken off what waits: a page closed in between would lose it. The window still open on the sale is told its invoice. Answers what is to be given back, 0 when nothing is.
const itIsBooked = async (invoice, name, booked) => {
	const sale = invoice.offline_id || invoice.data?.offline_id;
	const place = invoice.data?.place || invoice.data?.customer;
	const toGiveBack = await keepWhatWasPaidTwice({ sale, invoice: name, place, paid: invoice.data || {} }, booked);
	await markInvoiceSynced(invoice.id, name, sale);
	window.dispatchEvent(new CustomEvent("offlineSalesBooked", { detail: [{ sale, invoice: name }] }));
	return toGiveBack;
};

/**
 * Increment retry count and optionally mark as failed
 * @param {Object} invoice - Invoice record
 * @param {string} errorMessage - Error message
 //// Neoffice — answers whether the sale has just been given up
 * @returns {Promise<boolean>}
 */
const handleSyncFailure = async (invoice, errorMessage) => {
	const newRetryCount = (invoice.retry_count || 0) + 1;
	//// Neoffice — the reason is kept from the first refusal on: the window of the sales says it (upstream kept it with the last one only, and showed it nowhere) (24.12.2026)
	//// `tried`: a sale the site refused is not booked there
	const updates = { retry_count: newRetryCount, error: errorMessage, tried: false };

	//// Neoffice — given up at that very refusal, or long before it
	const givenUp = newRetryCount >= SYNC_CONFIG.MAX_RETRY_COUNT && !invoice.sync_failed;
	if (givenUp) updates.sync_failed = true;

	await db.invoice_queue.update(invoice.id, updates);
	//// Neoffice — see above
	return givenUp;
};

/**
 * Convert pricing_rules to comma-separated string.
 * Returns empty string for invalid/malformed values.
 */
const stringifyPricingRules = (value) => {
	if (!value) return "";
	if (Array.isArray(value)) return value.filter(Boolean).join(",");
	if (typeof value !== "string") return "";

	const stripped = value.trim();
	if (!stripped.startsWith("[")) return stripped;

	try {
		const parsed = JSON.parse(stripped);
		if (Array.isArray(parsed)) return parsed.filter(Boolean).join(",");
	} catch (e) {
		log.warn("Invalid pricing_rules JSON, clearing value", { value: stripped.slice(0, 100) });
		return "";
	}
	return "";
};

/**
 * Normalize invoice data for server sync.
 * Items should already be formatted by formatItemsForSubmission() when saved.
 * This provides a safety net for legacy data.
 */
//// Neoffice — `applied_coupon` stays here: it is what the device keeps of the coupon, for a correction of the sale (29.12.2026)
const normalizeInvoiceForSync = ({ applied_coupon: _applied_coupon, ...invoiceData }, offlineId) => ({
	...invoiceData,
	offline_id: offlineId || invoiceData.offline_id,
	items: invoiceData.items?.map((item) => ({
		...item,
		qty: item.qty || item.quantity || 1,
		pricing_rules: stringifyPricingRules(item.pricing_rules),
	})),
});

/**
 * Sync a single invoice to the server with retry for in-progress errors
 * @param {Object} invoice - Invoice queue record
 * @param {number} retryCount - Current retry attempt (for in-progress waits)
 * @returns {Promise<{status: 'success'|'skipped'|'failed', error?: Error}>}
 */
const syncInvoiceToServer = async (invoice, retryCount = 0) => {
	const MAX_IN_PROGRESS_RETRIES = 3;
	const IN_PROGRESS_WAIT_MS = 2000; // Wait 2 seconds between retries

	const offlineId = invoice.offline_id || invoice.data?.offline_id;

	// Pre-sync deduplication check
	if (offlineId) {
		const syncStatus = await checkOfflineIdSynced(offlineId);
		if (syncStatus.synced) {
			//// Neoffice — see itIsBooked
			const toGiveBack = await itIsBooked(invoice, syncStatus.sales_invoice, syncStatus.invoice);
			log.debug("Invoice already synced, skipping", {
				id: invoice.id,
				offline_id: offlineId,
				sales_invoice: syncStatus.sales_invoice,
			});
			//// Neoffice — see itIsBooked, and what the site says of its coupon (29.12.2026)
			return { status: "skipped", toGiveBack, aboutItsCoupon: syncStatus.invoice?.about_its_coupon };
		}
	}

	// Prepare and submit
	//// Neoffice — the sale that paid a table's order, or a takeaway, asks the kitchen for the dishes it never heard of while they are still wanted, and gets its number (24.12.2026)
	const invoiceData = await asItLeaves(normalizeInvoiceForSync(invoice.data, offlineId), () =>
		call("pos_next.api.restaurant.get_next_takeaway_number")
	);

	try {
		//// Neoffice — from here on the site may book it, and the page may be closed before the answer comes: until the site has said, the sale is neither changed nor deleted here (24.12.2026)
		await db.invoice_queue.update(invoice.id, { tried: true });
		// Pass cashier sales_team in ``data`` so the server does not treat a
		// rebuilt draft aggregate as the invoice-level fallback. Offline
		// invoices also keep sales_team on the invoice payload (offline_id).
		const salesTeam = Array.isArray(invoiceData.sales_team) ? invoiceData.sales_team : [];
		const response = await call("pos_next.api.invoices.submit_invoice", {
			data: JSON.stringify({
				invoice: invoiceData,
				data: {
					sales_team: salesTeam.map((member) => ({
						sales_person: member.sales_person,
						allocated_percentage: member.allocated_percentage || 0,
					})),
				},
			}),
		});

		if (response.message || response.name) {
			const serverName = response.name || response.message;
			//// Neoffice — see itIsBooked
			const toGiveBack = await itIsBooked(invoice, serverName, response);
			log.success("Invoice synced", {
				id: invoice.id,
				offline_id: offlineId,
				sales_invoice: serverName,
			});
			//// Neoffice — with what other devices had ordered on the table since this till read it: that is still to be paid (24.12.2026). And what guests paid twice, see itIsBooked
			//// And what became of its coupon meanwhile (pos_next/coupon_uses.py, 29.12.2026)
			return { status: "success", changedElsewhere: response.changed_elsewhere, toGiveBack, aboutItsCoupon: response.about_its_coupon };
		}

		throw new Error("Invalid server response");
	} catch (error) {
		// Handle "sync in progress" - another request is processing this invoice
		if (isSyncInProgressError(error) && retryCount < MAX_IN_PROGRESS_RETRIES) {
			log.debug("Invoice being processed by another request, waiting...", {
				id: invoice.id,
				retry: retryCount + 1,
			});
			await sleep(IN_PROGRESS_WAIT_MS);
			return syncInvoiceToServer(invoice, retryCount + 1);
		}

		// Re-throw other errors
		throw error;
	}
};

/**
 * Sync all pending offline invoices to server.
 * Uses a mutex to ensure only one sync operation runs at a time.
 * Concurrent callers will wait for the ongoing sync and receive its result.
 *
 //// Neoffice — `exceptRefused`: what the till sends again by itself (stores/posSync.js) leaves out the sales given up after MAX_RETRY_COUNT refusals, which only a person or the return of the network sends again (25.12.2026)
 * @param {{ exceptRefused?: boolean }} [options]
 * @returns {Promise<{success: number, failed: number, skipped: number, errors: Array}>}
 */
export const syncOfflineInvoices = async ({ exceptRefused = false } = {}) => { //// Neoffice — `exceptRefused`, said above
	if (isOffline()) {
		log.debug("Cannot sync while offline");
		return { success: 0, failed: 0, skipped: 0, errors: [] };
	}

	return await syncMutex.withLock(async () => {
		//// Neoffice — see `exceptRefused` above
		const pendingInvoices = (await getOfflineInvoices()).filter((sale) => !(exceptRefused && sale.sync_failed));

		if (!pendingInvoices.length) {
			return { success: 0, failed: 0, skipped: 0, errors: [] };
		}

		log.info(`Starting sync of ${pendingInvoices.length} invoice(s)`);

		const result = { success: 0, failed: 0, skipped: 0, errors: [] };
		//// Neoffice — what the waiter has to know of the sales that left, or that cannot (composables/useOrdersToSend.js tells him, 24.12.2026)
		const toTell = [];
		const ofTheSale = (invoice) => ({ sale: invoice.offline_id, customer: invoice.data?.customer });
		const tellOfTheMoney = (invoice, toGiveBack) => toGiveBack && toTell.push({ ...ofTheSale(invoice), to_give_back: toGiveBack });
		//// Neoffice — what the site says became of its coupon meanwhile (pos_next/coupon_uses.py, 29.12.2026)
		const tellOfTheCoupon = (invoice, why) => why && toTell.push({ ...ofTheSale(invoice), about_its_coupon: why });

		//// Neoffice — `listed`, where upstream has the sale itself: see just below
		for (const listed of pendingInvoices) {
			//// Neoffice — one the waiter is correcting waits for him; and as he, or another tab of this device, may have settled it since the list was read, it is read again once in hand (24.12.2026)
			const letGo = await takeInHand(listed.offline_id);
			if (!letGo) continue;
			const invoice = await db.invoice_queue.get(listed.id);
			if (!invoice || invoice.synced || invoice.superseded) {
				letGo();
				continue;
			}
			try {
				const syncResult = await syncInvoiceToServer(invoice);
				tellOfTheMoney(invoice, syncResult.toGiveBack); //// Neoffice — see itIsBooked
				tellOfTheCoupon(invoice, syncResult.aboutItsCoupon); //// Neoffice — 29.12.2026

				if (syncResult.status === "success") {
					result.success++;
					//// Neoffice — see above
					if (syncResult.changedElsewhere) toTell.push({ ...ofTheSale(invoice), changed_elsewhere: syncResult.changedElsewhere });
				} else if (syncResult.status === "skipped") {
					result.skipped++;
				}
			} catch (error) {
				log.error("Failed to sync invoice", { id: invoice.id, error });

				// Check for duplicate error from server
				const { isDuplicate, invoiceName } = checkDuplicateError(error);
				if (isDuplicate) {
					//// Neoffice — the site is asked what it had booked, see itIsBooked
					const { invoice: booked } = await checkOfflineIdSynced(invoice.offline_id || invoice.data?.offline_id);
					tellOfTheMoney(invoice, await itIsBooked(invoice, invoiceName, booked));
					tellOfTheCoupon(invoice, booked?.about_its_coupon); //// Neoffice — 29.12.2026
					log.debug("Invoice is duplicate, marked as synced", { id: invoice.id });
					result.skipped++;
					continue;
				}

				// Handle genuine failure
				result.errors.push({
					invoiceId: invoice.id,
					offlineId: invoice.offline_id,
					customer: invoice.data?.customer || "Walk-in Customer",
					notHers: whyNotHerSale(invoice), //// Neoffice — what may be offered for it: see utils/syncFailure.js
					error,
				});

				result.failed++;
				//// Neoffice — nobody answered: the cut goes on, the server refused nothing. Upstream counted it as a refusal, and three of them gave the sale up (24.12.2026)
				if (isNoAnswer(error)) {
					if (error.notSent) await db.invoice_queue.update(invoice.id, { tried: Boolean(invoice.tried) });
					continue;
				}
				//// Neoffice — a cashier who was signed out meanwhile is refused as a visitor is: the sale waits for him to sign in again (24.12.2026)
				if (sessionEnded.value) continue;
				//// Neoffice — the server's own words: `message` only names the method and the exception
				const refused = reasonOf(error);
				//// Neoffice — an error that passes (a deadlock, a person who may not send this sale) refuses nothing: it is said in the window of the sales, and the sale is sent again (24.12.2026)
				if (!isRefusal(error)) {
					await db.invoice_queue.update(invoice.id, { error: refused });
					continue;
				}
				if (await handleSyncFailure(invoice, refused)) toTell.push({ ...ofTheSale(invoice), refused });
			} finally {
				letGo(); //// Neoffice — see above
			}
		}
		//// Neoffice — see above
		if (toTell.length) window.dispatchEvent(new CustomEvent("offlineSalesToTell", { detail: toTell }));

		// Cleanup old synced invoices
		await cleanupSyncedInvoices();

		log.info("Sync completed", {
			success: result.success,
			skipped: result.skipped,
			failed: result.failed,
		});

		// Let the POS replace local stock/batch/serial figures with server values
		if (result.success > 0) {
			window.dispatchEvent(new CustomEvent("offlineInvoicesSynced", { detail: result }));
		}

		return result;
	}, log.debug.bind(log));
};

/**
 * Clean up synced invoices older than configured days
 */
const cleanupSyncedInvoices = async () => {
	const cutoff = Date.now() - SYNC_CONFIG.CLEANUP_AGE_DAYS * 24 * 60 * 60 * 1000;
	await db.invoice_queue.filter((inv) => inv.synced && inv.timestamp < cutoff).delete();
};

// ============================================================================
// LOCAL STOCK OPERATIONS
// ============================================================================

/**
 * Update local stock after invoice
 * @param {Array} items - Invoice items
 */
export const updateLocalStock = async (items) => {
	if (!items?.length) return;

	try {
		for (const item of items) {
			if (!item.item_code || !item.warehouse) continue;

			const currentStock = await db.stock.get({
				item_code: item.item_code,
				warehouse: item.warehouse,
			});

			const qty = item.quantity || item.qty || 0;
			const newQty = (currentStock?.qty || 0) - qty;

			await db.stock.put({
				item_code: item.item_code,
				warehouse: item.warehouse,
				qty: newQty,
				updated_at: Date.now(),
			});
		}
	} catch (error) {
		log.error("Failed to update local stock", error);
	}
};

/**
 * Get local stock for an item
 * @param {string} itemCode - Item code
 * @param {string} warehouse - Warehouse
 * @returns {Promise<number>}
 */
export const getLocalStock = async (itemCode, warehouse) => {
	try {
		const stock = await db.stock.get({ item_code: itemCode, warehouse });
		return stock?.qty || 0;
	} catch (error) {
		log.error("Failed to get local stock", { item_code: itemCode, warehouse, error });
		return 0;
	}
};

// ============================================================================
// OFFLINE PAYMENT OPERATIONS
// ============================================================================

/**
 * Save payment to offline queue
 * @param {Object} paymentData - Payment data
 * @returns {Promise<boolean>}
 */
export const saveOfflinePayment = async (paymentData) => {
	const cleanData = JSON.parse(JSON.stringify(paymentData));

	await db.payment_queue.add({
		data: cleanData,
		timestamp: Date.now(),
		synced: false,
		retry_count: 0,
	});

	log.info("Payment saved to offline queue");
	return true;
};

// ============================================================================
// INVOICE HISTORY CACHE OPERATIONS
// ============================================================================

/**
 * Cache invoice history for offline viewing
 * @param {Array} invoices - Array of invoice objects
 * @param {string} posProfile - POS Profile name
 * @returns {Promise<boolean>}
 */
export const cacheInvoiceHistory = async (invoices, posProfile) => {
	if (!invoices || invoices.length === 0) return false;

	try {
		// Clean data and add pos_profile for filtering
		const invoicesToCache = invoices.map((invoice) => ({
			...JSON.parse(JSON.stringify(invoice)),
			pos_profile: posProfile,
			cached_at: Date.now(),
		}));

		await db.invoice_history.bulkPut(invoicesToCache);
		log.info(`Cached ${invoices.length} invoices for offline viewing`);
		return true;
	} catch (error) {
		log.error("Failed to cache invoice history", error);
		return false;
	}
};

/**
 * Get cached invoice history for offline viewing
 * @param {string} posProfile - POS Profile name (optional filter)
 * @param {Object} options - Query options
 * @param {number} options.limit - Max number of invoices to return
 * @param {string} options.customer - Filter by customer name
 * @param {string} options.fromDate - Filter by posting_date >= fromDate
 * @param {string} options.toDate - Filter by posting_date <= toDate
 * @returns {Promise<Array>}
 */
export const getCachedInvoiceHistory = async (posProfile, options = {}) => {
	try {
		const { limit = 100, customer, fromDate, toDate } = options;

		let query = db.invoice_history;

		// Filter by POS profile if provided
		if (posProfile) {
			query = query.where("pos_profile").equals(posProfile);
		}

		let invoices = await query.toArray();

		// Apply additional filters
		if (customer) {
			invoices = invoices.filter((inv) =>
				inv.customer?.toLowerCase().includes(customer.toLowerCase())
			);
		}

		if (fromDate) {
			invoices = invoices.filter((inv) => inv.posting_date >= fromDate);
		}

		if (toDate) {
			invoices = invoices.filter((inv) => inv.posting_date <= toDate);
		}

		// Sort by posting_date descending (newest first)
		invoices.sort((a, b) => {
			const dateA = new Date(b.posting_date + " " + (b.posting_time || "00:00:00"));
			const dateB = new Date(a.posting_date + " " + (a.posting_time || "00:00:00"));
			return dateA - dateB;
		});

		return invoices.slice(0, limit);
	} catch (error) {
		log.error("Failed to get cached invoice history", error);
		return [];
	}
};

/**
 * Clear cached invoice history
 * @param {string} posProfile - Optional POS Profile to clear (clears all if not provided)
 * @returns {Promise<boolean>}
 */
export const clearInvoiceHistoryCache = async (posProfile) => {
	try {
		if (posProfile) {
			await db.invoice_history.where("pos_profile").equals(posProfile).delete();
		} else {
			await db.invoice_history.clear();
		}
		log.info("Invoice history cache cleared");
		return true;
	} catch (error) {
		log.error("Failed to clear invoice history cache", error);
		return false;
	}
};

// ============================================================================
// UNPAID INVOICES CACHE OPERATIONS
// ============================================================================

/**
 * Cache unpaid invoices for offline viewing
 * @param {Array} invoices - Array of unpaid invoice objects
 * @param {string} posProfile - POS Profile name
 * @returns {Promise<boolean>}
 */
export const cacheUnpaidInvoices = async (invoices, posProfile) => {
	if (!invoices || invoices.length === 0) {
		// Clear existing cache if no invoices
		try {
			await db.unpaid_invoices.where("pos_profile").equals(posProfile).delete();
		} catch (e) {
			// Ignore errors on clear
		}
		return true;
	}

	try {
		// Clean data and add pos_profile for filtering
		const invoicesToCache = invoices.map((invoice) => ({
			...JSON.parse(JSON.stringify(invoice)),
			pos_profile: posProfile,
			cached_at: Date.now(),
		}));

		// Clear existing cache for this profile first
		await db.unpaid_invoices.where("pos_profile").equals(posProfile).delete();

		// Add new data
		await db.unpaid_invoices.bulkPut(invoicesToCache);
		log.info(`Cached ${invoices.length} unpaid invoices for offline viewing`);
		return true;
	} catch (error) {
		log.error("Failed to cache unpaid invoices", error);
		return false;
	}
};

/**
 * Get cached unpaid invoices for offline viewing
 * @param {string} posProfile - POS Profile name
 * @param {Object} options - Query options
 * @param {number} options.limit - Max number of invoices to return
 * @returns {Promise<Array>}
 */
export const getCachedUnpaidInvoices = async (posProfile, options = {}) => {
	try {
		const { limit = 100 } = options;

		if (!posProfile) {
			return [];
		}

		let invoices = await db.unpaid_invoices.where("pos_profile").equals(posProfile).toArray();

		// Sort by outstanding_amount descending (highest first)
		invoices.sort((a, b) => {
			const amountA = parseFloat(b.outstanding_amount || 0);
			const amountB = parseFloat(a.outstanding_amount || 0);
			return amountA - amountB;
		});

		return invoices.slice(0, limit);
	} catch (error) {
		log.error("Failed to get cached unpaid invoices", error);
		return [];
	}
};

/**
 * Cache unpaid invoice summary for offline viewing
 * @param {Object} summary - Summary object with count, total_outstanding, total_paid
 * @param {string} posProfile - POS Profile name
 * @returns {Promise<boolean>}
 */
export const cacheUnpaidSummary = async (summary, posProfile) => {
	try {
		await db.settings.put({
			key: `unpaid_summary_${posProfile}`,
			value: {
				...summary,
				cached_at: Date.now(),
			},
		});
		log.debug("Cached unpaid invoice summary");
		return true;
	} catch (error) {
		log.error("Failed to cache unpaid summary", error);
		return false;
	}
};

/**
 * Get cached unpaid invoice summary
 * @param {string} posProfile - POS Profile name
 * @returns {Promise<Object>}
 */
export const getCachedUnpaidSummary = async (posProfile) => {
	try {
		const result = await db.settings.get(`unpaid_summary_${posProfile}`);
		return result?.value || { count: 0, total_outstanding: 0, total_paid: 0 };
	} catch (error) {
		log.error("Failed to get cached unpaid summary", error);
		return { count: 0, total_outstanding: 0, total_paid: 0 };
	}
};

// ============================================================================
// OFFLINE EXPENSE QUEUE
// ============================================================================

const EXPENSE_ALLOWED_EXTENSIONS = [
	".jpg",
	".jpeg",
	".png",
	".gif",
	".pdf",
	".txt",
	".csv",
	".doc",
	".docx",
	".xls",
	".xlsx",
	".odt",
	".ods",
];

const DEFAULT_EXPENSE_MAX_FILE_SIZE = 10 * 1024 * 1024;
const expenseSyncMutex = new CoalescingMutex({ timeout: 60000, name: "ExpenseSync" });

/**
 * Settings key for cached expense dialog bootstrap data (profile + shift).
 * Shift totals must not leak across opening shifts on the same profile.
 * @param {string} posProfile
 * @param {string} posOpeningShift
 * @returns {string}
 */
export const expenseDialogCacheKey = (posProfile, posOpeningShift) =>
	`expense_dialog_cache:${posProfile}:${posOpeningShift}`;

/**
 * Cache successful get_expense_dialog_data payload for offline open.
 * @param {string} posProfile
 * @param {string} posOpeningShift
 * @param {Object} payload
 */
export const cacheExpenseDialogData = async (posProfile, posOpeningShift, payload) => {
	if (!posProfile || !posOpeningShift || !payload) return false;
	try {
		const ok = await setSetting(expenseDialogCacheKey(posProfile, posOpeningShift), {
			...payload,
			pos_profile: posProfile,
			pos_opening_shift: posOpeningShift,
			cached_at: Date.now(),
		});
		return Boolean(ok);
	} catch (error) {
		log.error("Failed to cache expense dialog data", error);
		return false;
	}
};

/**
 * Bump cached shift expense total after a JE is created offline→online.
 * Keeps offline remaining allowance accurate without a full dialog reload.
 * @param {string} posProfile
 * @param {string} posOpeningShift
 * @param {number} amount
 * @returns {Promise<boolean>}
 */
export const bumpExpenseDialogCacheShiftTotal = async (posProfile, posOpeningShift, amount) => {
	const delta = Number(amount) || 0;
	if (!posProfile || !posOpeningShift || delta <= 0) return false;
	const cache = await getExpenseDialogCache(posProfile, posOpeningShift);
	if (!cache) return false;
	const shiftTotal = (Number(cache.shift_expense_total) || 0) + delta;
	const max = Number(cache.maximum_expense_amount) || 0;
	return cacheExpenseDialogData(posProfile, posOpeningShift, {
		...cache,
		shift_expense_total: shiftTotal,
		remaining_expense_amount:
			max > 0 ? Math.max(0, max - shiftTotal) : cache.remaining_expense_amount,
	});
};

/**
 * @param {string} posProfile
 * @param {string} posOpeningShift
 * @returns {Promise<Object|null>}
 */
export const getExpenseDialogCache = async (posProfile, posOpeningShift) => {
	if (!posProfile || !posOpeningShift) return null;
	try {
		const cache =
			(await getSetting(expenseDialogCacheKey(posProfile, posOpeningShift), null)) || null;
		if (!cache) return null;
		// Reject mismatched / legacy rows that somehow land in this key.
		if (cache.pos_opening_shift && cache.pos_opening_shift !== posOpeningShift) {
			return null;
		}
		if (cache.pos_profile && cache.pos_profile !== posProfile) {
			return null;
		}
		return cache;
	} catch (error) {
		log.error("Failed to read expense dialog cache", error);
		return null;
	}
};

/**
 * @param {string} fileName
 * @returns {boolean}
 */
const isAllowedExpenseExtension = (fileName) => {
	const lower = String(fileName || "").toLowerCase();
	const dot = lower.lastIndexOf(".");
	if (dot < 0) return false;
	return EXPENSE_ALLOWED_EXTENSIONS.includes(lower.slice(dot));
};

/**
 * Validate a queued attachment (File or {name,size,type,blob}).
 * @param {Object} fileLike
 * @param {number} maxFileSize
 * @returns {string|null} Error message or null
 */
export const validateExpenseQueueAttachment = (
	fileLike,
	maxFileSize = DEFAULT_EXPENSE_MAX_FILE_SIZE
) => {
	const name = fileLike?.name || "";
	const size = Number(fileLike?.size ?? fileLike?.blob?.size ?? 0);
	if (!name || !isAllowedExpenseExtension(name)) {
		return `File type not allowed: ${name || "(unnamed)"}`;
	}
	if (!Number.isFinite(size) || size <= 0) {
		return `File is empty: ${name}`;
	}
	if (size > maxFileSize) {
		return `File exceeds max size: ${name}`;
	}
	return null;
};

/**
 * Remaining shift allowance using cached totals + pending local queue amounts.
 * @param {Object} options
 * @returns {number}
 */
export const getOfflineExpenseRemainingAllowance = ({
	maximumExpenseAmount = 0,
	shiftExpenseTotal = 0,
	pendingLocalTotal = 0,
} = {}) => {
	const max = Number(maximumExpenseAmount) || 0;
	if (max <= 0) return 0;
	return Math.max(0, max - (Number(shiftExpenseTotal) || 0) - (Number(pendingLocalTotal) || 0));
};

/**
 * Sum local expense amounts that are not yet reflected in cached shift_expense_total.
 * Rows marked cache_counted (JE created + cache bumped) are excluded to avoid double-subtract.
 * Unsynced rows without cache_counted — including JE-created-but-cache-stale — still count.
 * @param {string} posOpeningShift
 * @param {number} [excludeId]
 * @returns {Promise<number>}
 */
export const getPendingExpenseLocalTotal = async (posOpeningShift, excludeId = null) => {
	const pending = await getPendingExpenses();
	return pending.reduce((sum, row) => {
		if (excludeId != null && row.id === excludeId) return sum;
		if (row.data?.pos_opening_shift !== posOpeningShift) return sum;
		if (row.cache_counted) return sum;
		return sum + (Number(row.data?.amount) || 0);
	}, 0);
};

/**
 * Save expense + optional Blob attachments to IndexedDB queue.
 * @param {Object} expenseData
 * @param {Array<{name:string,type?:string,size?:number,blob:Blob}>} [attachments]
 * @param {Object} [limits] - { maximum_expense_amount, shift_expense_total, max_file_size }
 * @returns {Promise<{success:boolean,id:number,offline_id:string}>}
 */
export const saveOfflineExpense = async (expenseData, attachments = [], limits = {}) => {
	const amount = Number(expenseData?.amount);
	if (!Number.isFinite(amount) || amount <= 0) {
		throw new Error("Amount must be greater than zero");
	}
	if (!(expenseData?.remarks || "").trim()) {
		throw new Error("Remarks are required");
	}
	if (!expenseData?.expense_account || !expenseData?.mode_of_payment) {
		throw new Error("Expense account and mode of payment are required");
	}
	if (!expenseData?.pos_opening_shift || !expenseData?.pos_profile) {
		throw new Error("POS shift and profile are required");
	}

	const maxAmount = Number(limits.maximum_expense_amount);
	if (!Number.isFinite(maxAmount) || maxAmount <= 0) {
		throw new Error(
			"Maximum Expense Amount is not configured. Open expenses once while online to cache limits."
		);
	}

	const pendingLocal = await getPendingExpenseLocalTotal(expenseData.pos_opening_shift);
	const remaining = getOfflineExpenseRemainingAllowance({
		maximumExpenseAmount: maxAmount,
		shiftExpenseTotal: Number(limits.shift_expense_total) || 0,
		pendingLocalTotal: pendingLocal,
	});
	if (amount > remaining) {
		throw new Error("Amount exceeds the remaining shift expense allowance");
	}

	const maxFileSize =
		Number(limits.max_file_size) > 0
			? Number(limits.max_file_size)
			: DEFAULT_EXPENSE_MAX_FILE_SIZE;

	const normalizedAttachments = [];
	for (const file of attachments || []) {
		const blob = file.blob || (file instanceof Blob ? file : null);
		const name = file.name || blob?.name || "";
		const size = file.size ?? blob?.size ?? 0;
		const type = file.type || blob?.type || "";
		const err = validateExpenseQueueAttachment({ name, size, type, blob }, maxFileSize);
		if (err) throw new Error(err);
		if (!blob) throw new Error(`Missing file data: ${name}`);
		normalizedAttachments.push({ name, type, size, blob });
	}

	const offlineId = generateOfflineExpenseId();
	const cleanData = {
		pos_opening_shift: expenseData.pos_opening_shift,
		pos_profile: expenseData.pos_profile,
		expense_account: expenseData.expense_account,
		amount,
		mode_of_payment: expenseData.mode_of_payment,
		employee: expenseData.employee || null,
		//// Neoffice — the window gives it and upstream dropped it here (26.12.2026): a till manager who sends the expense of a session closed since then read the address of an account. For this
		//// device's screen only: it is not sent, the site keeps its own names (pos_next/api/cash_entry.py, say_who_sent_it).
		cashier: expenseData.cashier || null,
		remarks: String(expenseData.remarks).trim(),
		company_currency: expenseData.company_currency || null,
		offline_id: offlineId,
	};

	const id = await db.expense_queue.add({
		offline_id: offlineId,
		user: sessionUserId(), //// Neoffice — see leavesByItself
		data: cleanData,
		attachments: normalizedAttachments,
		timestamp: Date.now(),
		synced: false,
		retry_count: 0,
	});

	log.info("Expense saved to offline queue", {
		offline_id: offlineId,
		attachments: normalizedAttachments.length,
	});
	return { success: true, id, offline_id: offlineId };
};

/**
 * @returns {Promise<Array>}
 */
export const getPendingExpenses = async () => {
	try {
		return await db.expense_queue.filter((row) => !row.synced).toArray();
	} catch (error) {
		log.error("Failed to get pending expenses", error);
		return [];
	}
};

/**
 * @returns {Promise<number>}
 */
export const getPendingExpenseCount = async () => {
	try {
		return await db.expense_queue.filter((row) => !row.synced).count();
	} catch (error) {
		log.error("Failed to get pending expense count", error);
		return 0;
	}
};

//// Neoffice — added (25.12.2026). An expense is its cashier's: the server takes it from nobody else but a till manager who asks for it (26.12.2026), so another one's session leaves it alone. One the
//// server refused (the limit of the shift, a shift that is closed) waits for a person: sent again as it is, it would be refused again.
const isMine = (row) => !row.user || row.user === sessionUserId();
const leavesByItself = (row) => !row.synced && !row.refused && isMine(row);

/** How many expenses the till sends again by itself (stores/posSync.js). */
export const countExpensesThatLeaveByThemselves = async () => (await getPendingExpenses()).filter(leavesByItself).length;

/**
 * Delete an unsynced expense queue row (local only).
 * Refused once a server Journal Entry exists — cash already posted.
 //// Neoffice — `byAManager`: a till manager asks (26.12.2026). Upstream lets whoever is signed in delete what a colleague wrote down on the device: the money had left the drawer, and nothing said so any
 //// more. It is its cashier's to delete, or a till manager's (product owner, 26.12.2026). Asked here, whatever window the press comes from.
 * @param {number} id
 * @param {{ byAManager?: boolean }} [options]
 * @returns {Promise<boolean>}
 */
export const deleteOfflineExpense = async (id, { byAManager = false } = {}) => { //// Neoffice — `byAManager`, said above
	try {
		const row = await db.expense_queue.get(id);
		if (!row) return false;
		//// Neoffice — see above
		const notHers = byAManager ? "" : whyNotHersToDelete(row);
		if (notHers) throw new Error(notHers);
		if (row.synced) {
			throw new Error("Cannot delete a synced expense");
		}
		if (row.server_journal_entry) {
			throw new Error(
				"Journal Entry already created on the server. Discard remaining attachments instead of deleting."
			);
		}
		await db.expense_queue.delete(id);
		return true;
	} catch (error) {
		log.error("Failed to delete offline expense", { id, error });
		throw error;
	}
};

/**
 * @param {string} offlineId
 * @returns {Promise<{synced:boolean,journal_entry?:string}>}
 */
export const checkOfflineExpenseSynced = async (offlineId) => {
	if (!offlineId) return { synced: false };
	try {
		const response = await call("pos_next.api.expenses.check_offline_expense_synced", {
			offline_id: offlineId,
		});
		return response || { synced: false };
	} catch (error) {
		log.warn("Failed to check offline expense sync status", { offlineId, error });
		return { synced: false };
	}
};

const markExpenseSynced = async (id, journalEntry, offlineId) => {
	await db.expense_queue.update(id, {
		synced: true,
		server_journal_entry: journalEntry,
		attachments: [],
		sync_failed: false,
		refused: false, //// Neoffice — see leavesByItself
		error: null,
		cache_counted: true,
		synced_at: Date.now(),
	});
	log.debug("Marked expense synced", { id, offline_id: offlineId, journal_entry: journalEntry });
};

/**
 * Drop remaining queued attachments after JE exists (keep JE; clear local retry queue).
 * @param {number} id
 * @returns {Promise<boolean>}
 */
export const discardOfflineExpenseAttachments = async (id) => {
	const row = await db.expense_queue.get(id);
	if (!row) return false;
	if (!row.server_journal_entry) {
		throw new Error("No server Journal Entry yet — delete the pending expense instead");
	}
	await markExpenseSynced(id, row.server_journal_entry, row.offline_id);
	return true;
};

const rememberExpenseJournalEntry = async (expense, journalEntry) => {
	const amount = Number(expense.data?.amount) || 0;
	const posProfile = expense.data?.pos_profile;
	const posOpeningShift = expense.data?.pos_opening_shift;
	let cacheCounted = Boolean(expense.cache_counted);
	if (!cacheCounted && posProfile && posOpeningShift && amount > 0) {
		cacheCounted = await bumpExpenseDialogCacheShiftTotal(posProfile, posOpeningShift, amount);
	}
	await db.expense_queue.update(expense.id, {
		server_journal_entry: journalEntry,
		error: null,
		cache_counted: cacheCounted,
	});
};

const isExpenseDuplicateError = (error) => {
	const message = error?.message || error?.exc || error?.title || String(error);
	return (
		Boolean(error?.duplicate_prevented) ||
		message.includes("duplicate_prevented") ||
		message.includes("already recorded") ||
		message.includes("already been synced")
	);
};

const uploadExpenseAttachmentBlob = async ({
	blob,
	name,
	journalEntry,
	posOpeningShift,
	posProfile,
}) => {
	const formData = new FormData();
	formData.append("file", blob, name);
	formData.append("journal_entry", journalEntry);
	formData.append("pos_opening_shift", posOpeningShift);
	formData.append("pos_profile", posProfile);

	const response = await fetch("/api/method/pos_next.api.expenses.attach_pos_expense_file", {
		method: "POST",
		headers: {
			"X-Frappe-CSRF-Token": window.csrf_token,
		},
		body: formData,
	});
	//// Neoffice — the error keeps its status and the server's words: upstream threw a bare message, and a gateway down could not be told from a file the server will not take (25.12.2026)
	const responseData = await response.json().catch(() => ({}));
	if (!response.ok || responseData.exc) throw receiptError(response, responseData);
	if (!responseData.message?.file_url && !responseData.message?.name) {
		throw new Error(`Attach did not return a file for ${name}`);
	}
	return responseData.message;
};

//// Neoffice — by the title, which the server uses as a code: upstream looked for its English words in `message`, where our reader puts the name of the method, and a site in French says others. An
//// expense still being written would have passed for one that is refused (25.12.2026).
const isExpenseSyncInProgressError = (error) => Boolean(error?.titles?.includes("SYNC_IN_PROGRESS"));

/**
 * Sync one expense queue row: create JE (deduped) then upload remaining blobs.
 * @param {Object} expense
 * @param {number} [retryCount]
 */
const syncExpenseToServer = async (expense, retryCount = 0) => {
	const MAX_IN_PROGRESS_RETRIES = 3;
	const IN_PROGRESS_WAIT_MS = 2000;
	const offlineId = expense.offline_id || expense.data?.offline_id;
	let journalEntry = expense.server_journal_entry || null;

	//// Neoffice — upstream stopped here for ever after three failures, whatever they were, a person's press included: the expense could only be deleted, although the money had left the drawer, and it
	//// kept the shift from closing until then. What stops one is now a refusal (syncOfflineExpenses, below), and a person can always send it again (25.12.2026).

	if (!journalEntry && offlineId) {
		const syncStatus = await checkOfflineExpenseSynced(offlineId);
		if (syncStatus.synced && syncStatus.journal_entry) {
			journalEntry = syncStatus.journal_entry;
			await rememberExpenseJournalEntry(expense, journalEntry);
			expense = { ...expense, server_journal_entry: journalEntry, cache_counted: true };
			if (syncStatus.cancelled) {
				await markExpenseSynced(expense.id, journalEntry, offlineId);
				return { status: "success", journal_entry: journalEntry, cancelled: true };
			}
		}
	}

	if (!journalEntry) {
		try {
			const response = await call("pos_next.api.expenses.create_pos_expense", {
				pos_opening_shift: expense.data.pos_opening_shift,
				pos_profile: expense.data.pos_profile,
				expense_account: expense.data.expense_account,
				amount: expense.data.amount,
				mode_of_payment: expense.data.mode_of_payment,
				employee: expense.data.employee || null,
				remarks: expense.data.remarks,
				offline_id: offlineId,
			});
			journalEntry = response?.journal_entry || response?.name;
			if (!journalEntry) {
				throw new Error("Invalid create_pos_expense response");
			}
			await rememberExpenseJournalEntry(expense, journalEntry);
			expense = { ...expense, server_journal_entry: journalEntry, cache_counted: true };
			if (response?.cancelled) {
				await markExpenseSynced(expense.id, journalEntry, offlineId);
				return { status: "success", journal_entry: journalEntry, cancelled: true };
			}
		} catch (error) {
			if (isExpenseSyncInProgressError(error) && retryCount < MAX_IN_PROGRESS_RETRIES) {
				await new Promise((r) => setTimeout(r, IN_PROGRESS_WAIT_MS));
				return syncExpenseToServer(expense, retryCount + 1);
			}

			if (isExpenseDuplicateError(error) && offlineId) {
				const syncStatus = await checkOfflineExpenseSynced(offlineId);
				if (syncStatus.synced && syncStatus.journal_entry) {
					journalEntry = syncStatus.journal_entry;
					await rememberExpenseJournalEntry(expense, journalEntry);
					expense = { ...expense, server_journal_entry: journalEntry };
					if (syncStatus.cancelled) {
						await markExpenseSynced(expense.id, journalEntry, offlineId);
						return { status: "success", journal_entry: journalEntry, cancelled: true };
					}
				} else {
					throw error;
				}
			} else {
				throw error;
			}
		}
	} else if (!expense.cache_counted) {
		await rememberExpenseJournalEntry(expense, journalEntry);
	}

	const attachments = Array.isArray(expense.attachments) ? [...expense.attachments] : [];
	for (let index = 0; index < attachments.length; index++) {
		const att = attachments[index];
		try {
			await uploadExpenseAttachmentBlob({
				blob: att.blob,
				name: att.name,
				journalEntry,
				posOpeningShift: expense.data.pos_opening_shift,
				posProfile: expense.data.pos_profile,
			});
		} catch (error) {
			const remaining = attachments.slice(index);
			await rememberExpenseJournalEntry(
				{ ...expense, server_journal_entry: journalEntry },
				journalEntry
			);
			//// Neoffice — what became of it is written once, in syncOfflineExpenses: here only the receipts that are left
			await db.expense_queue.update(expense.id, { attachments: remaining });
			throw error;
		}
	}

	await markExpenseSynced(expense.id, journalEntry, offlineId);
	return { status: "success", journal_entry: journalEntry };
};

/**
 * Sync all pending offline expenses.
 //// Neoffice — `askedByAPerson`: all that waits is sent, the refused ones too (what refused them may have changed). By itself the till sends what leavesByItself says (25.12.2026)
 //// Neoffice — `only`: the one row a person pressed « Send » on (26.12.2026)
 * @param {{ askedByAPerson?: boolean, only?: number|null }} [options]
 * @returns {Promise<{success:number,failed:number,skipped:number,errors:Array}>}
 */
export const syncOfflineExpenses = async ({ askedByAPerson = false, only = null } = {}) => { //// Neoffice — `askedByAPerson` and `only`, said above
	if (isOffline()) {
		log.debug("Cannot sync expenses while offline");
		return { success: 0, failed: 0, skipped: 0, errors: [] };
	}

	return await expenseSyncMutex.withLock(async () => {
		//// Neoffice — see `askedByAPerson` and `only` above
		const isWanted = (row) => (only ? row.id === only : askedByAPerson || leavesByItself(row));
		const pending = (await getPendingExpenses()).filter(isWanted);
		if (!pending.length) {
			return { success: 0, failed: 0, skipped: 0, errors: [] };
		}

		log.info(`Starting sync of ${pending.length} expense(s)`);
		const result = { success: 0, failed: 0, skipped: 0, errors: [] };

		for (const expense of pending) {
			try {
				// Re-read row in case prior attach-only update changed attachments
				const fresh = (await db.expense_queue.get(expense.id)) || expense;
				if (fresh.synced) {
					result.skipped++;
					continue;
				}
				const syncResult = await syncExpenseToServer(fresh);
				if (syncResult.status === "success") {
					result.success++;
				} else {
					result.skipped++;
				}
			} catch (error) {
				log.error("Failed to sync expense", { id: expense.id, error });
				result.errors.push({
					expenseId: expense.id,
					offlineId: expense.offline_id,
					error,
					notHers: whyNotHersToDelete(expense), //// Neoffice — what may be offered for it: see utils/syncFailure.js
				});
				result.failed++;
				//// Neoffice — nobody answered, or the session ended: the server said nothing of this expense, which stays as it was, and the next ones would fare no better (25.12.2026)
				if (isNoAnswer(error) || isSessionEnded(error) || sessionEnded.value) break;
				//// Neoffice — refused because it is somebody else's: see isMine
				if (!isMine(expense)) continue;
				await db.expense_queue.update(expense.id, {
					sync_failed: true,
					//// Neoffice — a refusal is told from an error that passes (a deadlock, a server that is broken, the expense still being written), after which it leaves by itself; and `error` is the
					//// server's own words, `message` only names the method and the exception
					refused: isRefusalOfTheMoney(error) && !isExpenseSyncInProgressError(error),
					error: reasonOf(error) || String(error),
					retry_count: (expense.retry_count || 0) + 1,
				});
			}
		}
		//// Neoffice — the windows that show them read again (components/sale/ExpenseDialog.vue, components/ShiftClosingDialog.vue)
		if (result.success || result.failed) window.dispatchEvent(new CustomEvent("offlineExpensesSynced", { detail: result }));

		const cutoff = Date.now() - SYNC_CONFIG.CLEANUP_AGE_DAYS * 24 * 60 * 60 * 1000;
		await db.expense_queue.filter((row) => row.synced && row.timestamp < cutoff).delete();

		log.info("Expense sync completed", {
			success: result.success,
			skipped: result.skipped,
			failed: result.failed,
		});
		return result;
	}, log.debug.bind(log));
};
