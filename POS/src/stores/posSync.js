/**
 * POS Sync Store
 *
 * Manages offline synchronization state and operations for the POS system.
 * Handles invoice caching, sync operations, and offline state management.
 *
 * Key Design Decision:
 * This store subscribes directly to offlineState instead of using the useOffline()
 * composable. This is intentional because Pinia stores are singletons that persist
 * across component remounts (e.g., when changing language). Using Vue lifecycle
 * hooks (onMounted/onUnmounted) from composables would cause the subscription to
 * break when components remount.
 *
 * @module stores/posSync
 */

import { useToast } from "@/composables/useToast";
//// Neoffice — added import. Upstream POSNext has no table service, so its sync store
//// knows nothing about a dining room; ours preloads the restaurant tables alongside
//// items and customers, because a till serving tables must keep them when the network
//// drops. Guarded by restaurantStore.isEnabled so a retail terminal pays nothing for it
//// — see the marked block further down (458d81a9, 2026-03-20 "remove BrainWise branding, add
//// restaurant mode, and code formatting").
//// remove BrainWise branding, add restaurant mode, and code formatting — 458d81a
import { useRestaurantStore } from "@/stores/restaurant";
import {
	cacheCustomersFromServer,
	cachePaymentMethodsFromServer,
	cacheSalesPersonsFromServer,
	syncOfflineInvoices,
	syncOfflineExpenses,
	saveOfflineExpense,
	getPendingExpenses,
	getPendingExpenseCount,
	countExpensesThatLeaveByThemselves, //// Neoffice — see expensesToSendCount
	deleteOfflineExpense as deleteOfflineExpenseFromDb,
	deleteOfflineInvoice as deleteOfflineInvoiceFromDb, //// Neoffice — see deletePending
	discardOfflineExpenseAttachments as discardOfflineExpenseAttachmentsFromDb,
	cacheExpenseDialogData,
	cacheInvoiceHistory,
	cacheUnpaidInvoices,
	cacheUnpaidSummary,
} from "@/utils/offline";
import { call } from "@/utils/apiWrapper";
//// Neoffice — the till's drawer movements made offline (ours, utils/offline/cashMovements.js) are counted,
//// sent and preloaded with the sales and the expenses (NeoResto lot 1, task 15).
import {
	getPendingCashMovementCount,
	preloadCashMovementDialogData,
	syncOfflineCashMovements,
} from "@/utils/offline/cashMovements";
import { logger } from "@/utils/logger";
import { offlineState } from "@/utils/offline/offlineState";
import { offlineWorker } from "@/utils/offline/workerClient";
//// Neoffice — see its watcher
import { sessionEnded } from "@/utils/sessionEnded";
//// Neoffice — the preparation of the offline data stops with the person it is made for
import { signOuts } from "@/utils/signOuts";
import { defineStore } from "pinia";
//// Neoffice — watch joins the import, for the watcher of sessionEnded
import { computed, ref, watch } from "vue";

//// Neoffice — the whole file went through our Biome formatter pass (458d81a9,
//// 2026-03-20 "remove BrainWise branding, add restaurant mode, and code formatting"):
//// tabs, double quotes, trailing commas, parenthesised arrow params, 80-column rewrap.
//// Upstream runs no formatter, so most hunks below are that pass and change no
//// behaviour — every marker reading "Biome reformat only" is one of them. At the next
//// upstream merge, take their code and re-run Biome instead of resolving these by hand.
const log = logger.create("POSSync");

//// Neoffice — the pace of what the till sends again by itself (sendAgainLater, below): 15 s, 30 s, 1 min… up to 5 min. A little more at random: tills that came back together were refused together,
//// for they wrote at the same moment.
const FIRST_WAIT_MS = 15 * 1000;
const LONGEST_WAIT_MS = 5 * 60 * 1000;
const waitBeforeSendingAgain = (times) => Math.min(FIRST_WAIT_MS * 2 ** times, LONGEST_WAIT_MS) * (1 + Math.random() * 0.3);

export const usePOSSyncStore = defineStore("posSync", () => {
	// =========================================================================
	// STATE
	// =========================================================================

	/** Current offline status - synced with offlineState singleton */
	const isOffline = ref(offlineState.isOffline);

	/** Number of invoices pending sync */
	const pendingInvoicesCount = ref(0);

	/** Number of expenses pending sync */
	const pendingExpensesCount = ref(0);

	//// Neoffice — those of them the till sends again by itself: neither refused by the server, nor another cashier's (utils/offline/sync.js, leavesByItself, 25.12.2026)
	const expensesToSendCount = ref(0);

	//// Neoffice — the drawer movements (and receipts) still in their offline queue.
	const pendingCashMovementsCount = ref(0);

	//// Neoffice — the sales the server refused for good (utils/offline/sync.js gives one up after three refusals): somebody has to settle them, the header goes on saying it (24.12.2026)
	const refusedSalesCount = ref(0);

	/** Whether a sync operation is in progress */
	const isSyncing = ref(false);

	/** Current connection quality metrics */
	const connectionQuality = ref(offlineState.getConnectionQuality());

	/** List of pending invoices for display */
	const pendingInvoicesList = ref([]);

	/** Track previous offline state for detecting online/offline transitions */
	let wasOffline = offlineState.isOffline;

	// =========================================================================
	// TOAST NOTIFICATIONS
	// =========================================================================

	const { showSuccess, showError, showWarning } = useToast();

	// =========================================================================
	// OFFLINE STATE SUBSCRIPTION
	// =========================================================================

	/**
	 * Subscribe to offlineState changes at the store level.
	 * This subscription persists for the app's lifetime since Pinia stores are singletons.
	 */
	offlineState.subscribe(async (state) => {
		const nowOffline = state.isOffline;

		// Update reactive state
		isOffline.value = nowOffline;
		//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
		connectionQuality.value = state.quality || offlineState.getConnectionQuality();

		// Auto-sync when transitioning from offline to online
		if (wasOffline && !nowOffline) {
			log.info("Transition to online detected, auto-syncing pending invoices/expenses");
			startThePaceOver(); //// Neoffice — see sendAgainLater
			try {
				await syncPending();
			} catch (error) {
				//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
				log.error("Auto-sync failed on reconnection", error);
			}
		}

		wasOffline = nowOffline;
	});

	//// Neoffice — what the site would not take from a cashier who was signed out leaves once he has signed in again (utils/sessionEnded.js, 24.12.2026)
	watch(sessionEnded, async (ended) => {
		if (ended || isOffline.value) return;
		await syncPending().catch((error) => log.error("What waited for the sign-in could not be sent", error));
	});

	// =========================================================================
	// COMPUTED
	// =========================================================================

	/** Whether there are any pending invoices to sync */
	const hasPendingInvoices = computed(() => pendingInvoicesCount.value > 0);

	/** Combined pending invoices + expenses for header badge */
	const totalPendingCount = computed(
		//// Neoffice — the queued drawer movements count in the header badge too.
		() => pendingInvoicesCount.value + pendingExpensesCount.value + pendingCashMovementsCount.value
	);

	const hasPendingExpenses = computed(() => pendingExpensesCount.value > 0);

	//// Neoffice — the shift cannot close while one is queued (cashMovements.canCloseShiftWithPendingCashMovements).
	const hasPendingCashMovements = computed(() => pendingCashMovementsCount.value > 0);

	// =========================================================================
	// INTERNAL HELPERS
	// =========================================================================

	/**
	 * Update pending invoice and expense counts
	 */
	async function updatePendingCount() {
		try {
			//// Neoffice — the drawer movements' queue is counted with the others.
			const [invoiceCount, expenseCount, cashMovementCount] = await Promise.all([
				offlineWorker.getOfflineInvoiceCount(),
				getPendingExpenseCount(),
				//// Neoffice — the drawer movements' queue (see above).
				getPendingCashMovementCount(),
			]);
			pendingInvoicesCount.value = invoiceCount;
			pendingExpensesCount.value = expenseCount;
			expensesToSendCount.value = expenseCount ? await countExpensesThatLeaveByThemselves() : 0; //// Neoffice — see above
			//// Neoffice — the drawer movements' queue (see above).
			pendingCashMovementsCount.value = cashMovementCount;
			//// Neoffice — see refusedSalesCount above
			refusedSalesCount.value = invoiceCount ? (await getPending()).filter((sale) => sale.sync_failed).length : 0;
		} catch (error) {
			log.error("Failed to get pending sync counts", error);
		}
		sendAgainLater(); //// Neoffice — see below
	}

	//// Neoffice — upstream sends the queue when the network comes back and when the till opens. A sale the server had turned down once in passing (a deadlock of the database, another request still
	//// writing it) then stayed on the device until the next cut, with the network there all along (seen on 24.12.2026). What waits is now sent again by itself, less and less often; the key of the
	//// sale keeps it from being booked twice. A sale the server refused for good is left alone: it is said, and a person settles it.
	//// The cash movements and the expenses leave at the same moment (25.12.2026): theirs waited the same way, and the shift does not close while one waits.
	let sendAgainTimer = null;
	let timesSentAgain = 0;

	function startThePaceOver() {
		clearTimeout(sendAgainTimer);
		sendAgainTimer = null;
		timesSentAgain = 0;
	}

	/** Every change of the queue comes through here (updatePendingCount). In a cut, or signed out, nothing is planned: what ends it sends the queue. */
	function sendAgainLater() {
		const aSaleWaits = pendingInvoicesCount.value > refusedSalesCount.value; //// Neoffice — see above
		if (!aSaleWaits && !pendingCashMovementsCount.value && !expensesToSendCount.value) return startThePaceOver(); //// Neoffice — see above
		if (sendAgainTimer || isOffline.value || sessionEnded.value) return;
		sendAgainTimer = setTimeout(sendWhatWaits, waitBeforeSendingAgain(timesSentAgain));
	}

	async function sendWhatWaits() {
		sendAgainTimer = null;
		if (isOffline.value || sessionEnded.value) return;
		timesSentAgain++;
		isSyncing.value = true;
		try {
			await syncOfflineInvoices({ exceptRefused: true }).catch((error) => log.error("The sales that wait could not be sent again", error));
			//// Neoffice — the cash movements after the sales, not beside them: both write in the same books, and one could make the server turn the other down
			await syncOfflineCashMovements().catch((error) => log.error("The cash movements that wait could not be sent again", error));
			await syncOfflineExpenses().catch((error) => log.error("The expenses that wait could not be sent again", error)); //// Neoffice — the expenses last, for the same reason
			await updatePendingCount();
			// The window of the sales that wait may be open
			if (pendingInvoicesList.value.length) await loadPendingInvoices();
		} finally {
			isSyncing.value = false;
		}
	}

	/**
	 * Sync pending invoices and expenses to the server
	 * @throws {Error} If called while offline
	 */
	//// Neoffice — `askedByAPerson`: only what a person asked for counts as a try of a cash movement, which is given up after a few (utils/offline/cashMovements.js, 25.12.2026), and only a
	//// person sends again an expense the server refused (utils/offline/sync.js)
	async function syncPending({ askedByAPerson = false } = {}) {
		if (isOffline.value) {
			throw new Error("Cannot sync while offline");
		}

		isSyncing.value = true;
		try {
			//// Neoffice — the drawer movements' queue is sent with the others (its own order kept inside it).
			const [invoiceResult, expenseResult, cashMovementResult] = await Promise.all([
				syncOfflineInvoices(),
				syncOfflineExpenses({ askedByAPerson }), //// Neoffice — see above
				//// Neoffice — the drawer movements' queue (see above).
				syncOfflineCashMovements({ askedByAPerson }),
			]);
			await updatePendingCount();
			//// Neoffice — the drawer movements' results are added to the others'.
			return {
				success:
					(invoiceResult?.success || 0) +
					(expenseResult?.success || 0) +
					(cashMovementResult?.success || 0),
				failed:
					(invoiceResult?.failed || 0) + (expenseResult?.failed || 0) + (cashMovementResult?.failed || 0),
				skipped:
					(invoiceResult?.skipped || 0) +
					(expenseResult?.skipped || 0) +
					(cashMovementResult?.skipped || 0),
				errors: [
					...(invoiceResult?.errors || []),
					...(expenseResult?.errors || []),
					...(cashMovementResult?.errors || []),
				],
				invoices: invoiceResult,
				expenses: expenseResult,
				//// Neoffice — the drawer movements' own result.
				cashMovements: cashMovementResult,
			};
		} catch (error) {
			log.error("Failed to sync pending offline documents", error);
			throw error;
		} finally {
			isSyncing.value = false;
		}
	}

	/**
	 * Get all pending invoices from the worker
	 */
	async function getPending() {
		return await offlineWorker.getOfflineInvoices();
	}

	/**
	 * Delete a pending invoice by ID
	 * @param {string} id - Invoice ID to delete
	 */
	async function deletePending(id) {
		//// Neoffice — a colleague's is a till manager's to delete: see the queue, which upstream reached by the worker (26.12.2026)
		await deleteOfflineInvoiceFromDb(id, {
			byAManager: Boolean(useRestaurantStore().can?.manage_till_settings),
		});
		await updatePendingCount();
	}

	/**
	 * Cache items and customers for offline use
	 * @param {Array} items - Items to cache
	 * @param {Array} customers - Customers to cache
	 */
	async function cacheData(items, customers) {
		try {
			if (items?.length > 0) {
				await offlineWorker.cacheItems(items);
			}
			if (customers?.length > 0) {
				await offlineWorker.cacheCustomers(customers);
			}
			return true;
		} catch (error) {
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			log.error("Failed to cache data", error);
			return false;
		}
	}

	// =========================================================================
	// PUBLIC ACTIONS
	// =========================================================================

	/**
	 * Save an invoice offline for later sync
	 * @param {Object} invoiceData - Invoice data to save
	 */
	async function saveInvoiceOffline(invoiceData) {
		try {
			const result = await offlineWorker.saveOfflineInvoice(invoiceData);
			await updatePendingCount();
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			log.info("Invoice saved offline successfully");
			return result || { success: true };
		} catch (error) {
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			log.error("Failed to save invoice offline", error);
			throw error;
		}
	}

	/**
	 * Load the list of pending invoices for display
	 */
	async function loadPendingInvoices() {
		try {
			pendingInvoicesList.value = await getPending();
		} catch (error) {
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			log.error("Failed to load pending invoices", error);
			pendingInvoicesList.value = [];
		}
	}

	/**
	 * Delete an offline invoice by ID with user feedback
	 * @param {string} invoiceId - Invoice ID to delete
	 */
	async function deleteOfflineInvoice(invoiceId) {
		try {
			await deletePending(invoiceId);
			await loadPendingInvoices();
			showSuccess(__("Offline invoice deleted successfully"));
		} catch (error) {
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			log.error("Failed to delete offline invoice", error);
			showError(error.message || __("Failed to delete offline invoice"));
			throw error;
		}
	}

	/**
	 * Sync all pending invoices with user feedback
	 * @returns {Object} Sync result with success/failed counts
	 */
	//// Neoffice — `askedByAPerson`: see syncPending. The till calls this by itself too, when it opens and after a payment
	async function syncAllPending({ askedByAPerson = false } = {}) {
		if (isOffline.value) {
			showWarning(__("Cannot sync while offline"));
			return { success: 0, failed: 0, errors: [] };
		}

		try {
			const result = await syncPending({ askedByAPerson }); //// Neoffice — see above

			if (result.success > 0) {
				showSuccess(__("{0} document(s) synced successfully", [result.success]));
				await loadPendingInvoices();
			}

			return result;
		} catch (error) {
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			log.error("Sync all pending failed", error);
			throw error;
		}
	}

	/**
	 * Save a POS expense offline for later sync (including attachment blobs).
	 * @param {Object} expenseData
	 * @param {Array} attachments
	 * @param {Object} limits
	 */
	async function saveExpenseOffline(expenseData, attachments = [], limits = {}) {
		try {
			const result = await saveOfflineExpense(expenseData, attachments, limits);
			await updatePendingCount();
			log.info("Expense saved offline successfully");
			return result;
		} catch (error) {
			log.error("Failed to save expense offline", error);
			throw error;
		}
	}

	/**
	 * @returns {Promise<Array>}
	 */
	async function loadPendingExpenses() {
		try {
			return await getPendingExpenses();
		} catch (error) {
			log.error("Failed to load pending expenses", error);
			return [];
		}
	}

	/**
	 //// Neoffice — added (26.12.2026). Send one expense because a person pressed « Send » on its line: a till manager, for a colleague who is gone (components/sale/ExpenseDialog.vue).
	 * @param {number} expenseId
	 * @returns {Promise<{success:number,failed:number,errors:Array}>} what the server said, for the window that asked
	 */
	async function sendExpense(expenseId) {
		const result = await syncOfflineExpenses({ only: expenseId });
		await updatePendingCount();
		return result;
	}

	/**
	 * Delete an unsynced offline expense queue row (local only).
	 * @param {number} expenseId
	 */
	async function deleteOfflineExpense(expenseId) {
		try {
			//// Neoffice — a colleague's is a till manager's to delete: see the queue
			await deleteOfflineExpenseFromDb(expenseId, {
				byAManager: Boolean(useRestaurantStore().can?.manage_till_settings),
			});
			await updatePendingCount();
			showSuccess(__("Offline expense deleted"));
		} catch (error) {
			log.error("Failed to delete offline expense", error);
			showError(error.message || __("Failed to delete offline expense"));
			throw error;
		}
	}

	/**
	 * Keep server JE; clear remaining queued attachments for a partial sync row.
	 * @param {number} expenseId
	 */
	async function discardOfflineExpenseAttachments(expenseId) {
		try {
			await discardOfflineExpenseAttachmentsFromDb(expenseId);
			await updatePendingCount();
			showSuccess(__("Remaining attachments discarded; Journal Entry kept"));
		} catch (error) {
			log.error("Failed to discard offline expense attachments", error);
			showError(error.message || __("Failed to discard attachments"));
			throw error;
		}
	}

	/**
	 * Preload data for offline use (payment methods, customers, expense dialog)
	 * @param {Object} currentProfile - Current POS profile
	 * @param {string} [posOpeningShift] - Open shift name (seeds expense dialog cache)
	 */
	let _preloadingProfile = null;
	async function preloadDataForOffline(currentProfile, posOpeningShift = null) {
		if (!currentProfile || isOffline.value) {
			return;
		}

		// Prevent duplicate concurrent preloads (e.g., from component remounts
		// triggered by language/translation version changes)
		if (_preloadingProfile === currentProfile.name) {
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			log.debug("Preload already in progress for this profile, skipping duplicate");
			return;
		}
		_preloadingProfile = currentProfile.name;
		//// Neoffice — it is a dozen readings, one after the other: a person who signed out ten seconds after she opened the till left the rest of them to be asked in nobody's name, and refused (403,
		//// 25.12.2026). Her invoices and expenses that come back after she left are not kept on the device either.
		const before = signOuts();
		const gone = () => signOuts() !== before;

		try {
			const cacheReady = await checkCacheReady();
			const stats = await getCacheStats();
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			const needsRefresh =
				!stats.lastSync || Date.now() - stats.lastSync > 24 * 60 * 60 * 1000;

			// Always load payment methods for reliable offline support
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			log.info("Loading payment methods for offline use");
			try {
				const paymentMethodsData = await cachePaymentMethodsFromServer(
					currentProfile.name
				);

				if (paymentMethodsData.payment_methods?.length > 0) {
					//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
					const methodsWithProfile = paymentMethodsData.payment_methods.map(
						(method) => ({
							...method,
							pos_profile: currentProfile.name,
						})
					);
					await offlineWorker.cachePaymentMethods(methodsWithProfile);
					log.success(`Cached ${methodsWithProfile.length} payment methods`);
				}
			} catch (error) {
				//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
				log.error("Failed to load payment methods", error);
				// Continue with other data loading
			}
			if (gone()) return; //// Neoffice — see gone above

			// Cache sales persons for offline use
			try {
				//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
				const salesPersonsData = await cacheSalesPersonsFromServer(currentProfile.name);
				if (salesPersonsData.sales_persons?.length > 0) {
					//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
					const personsWithProfile = salesPersonsData.sales_persons.map((person) => ({
						...person,
						pos_profile: currentProfile.name,
					}));
					await offlineWorker.cacheSalesPersons(personsWithProfile);
					log.success(`Cached ${personsWithProfile.length} sales persons`);
				}
			} catch (error) {
				//// Neoffice — the offline preload also has to pull the restaurant room. A dining room that
				//// loses the network mid-service must still show its tables, areas and open orders, and
				//// upstream's preload knows nothing about them (458d81a9, 2026-03-20 restaurant mode).
				//// Guarded by restaurantStore.isEnabled so a retail terminal pays nothing for it.
				log.error("Failed to load sales persons", error);
			}
			if (gone()) return; //// Neoffice — see gone above

			//// Neoffice — feat: remove BrainWise branding, add restaurant mode, and code formatting (458d81a9, 2026-03-20).
			// Load restaurant tables for offline use
			const restaurantStore = useRestaurantStore();
			if (restaurantStore.isEnabled) {
				log.info("Loading restaurant tables for offline use");
				await restaurantStore.fetchFromNetwork();
				if (gone()) return; //// Neoffice — see gone above
			}

			// Seed expense dialog cache when a shift is open and the profile allows POS expenses
			if (posOpeningShift && Number(currentProfile.posa_allow_pos_expense || 0) === 1) {
				try {
					const expenseDialogData = await call(
						"pos_next.api.expenses.get_expense_dialog_data",
						{
							pos_profile: currentProfile.name,
							pos_opening_shift: posOpeningShift,
						}
					);
					if (gone()) return; //// Neoffice — see gone above
					if (expenseDialogData) {
						const ok = await cacheExpenseDialogData(
							currentProfile.name,
							posOpeningShift,
							JSON.parse(JSON.stringify(expenseDialogData))
						);
						if (ok) {
							log.success(
								`Cached expense dialog data (${
									expenseDialogData.expense_accounts?.length || 0
								} accounts)`
							);
						} else {
							log.warn("Expense dialog cache write failed");
						}
					}
				} catch (error) {
					log.error("Failed to cache expense dialog data", error);
				}
				if (gone()) return; //// Neoffice — see gone above
			}

			//// Neoffice — the drawer movements' dialog data, kept for a movement made offline (never throws).
			if (posOpeningShift) {
				await preloadCashMovementDialogData(currentProfile.name, posOpeningShift);
				if (gone()) return; //// Neoffice — see gone above
			}

			// Load customers if cache needs refresh
			if (!cacheReady || needsRefresh) {
				showSuccess(__("Loading customers for offline use..."));

				//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
				const customersData = await cacheCustomersFromServer(currentProfile.name);
				if (gone()) return; //// Neoffice — see gone above
				await cacheData([], customersData.customers || []);

				showSuccess(__("Data is ready for offline use"));
			}

			// Preload invoice history and unpaid invoices in parallel for faster startup
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			log.info("Loading invoice data for offline use");
			try {
				const [invoices, unpaidInvoices, unpaidSummary] = await Promise.all([
					call("pos_next.api.invoices.get_invoices", {
						pos_profile: currentProfile.name,
						limit: 100,
						//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
					}).catch((err) => {
						log.error("Failed to load invoice history", err);
						return [];
					}),
					call("pos_next.api.partial_payments.get_unpaid_invoices", {
						pos_profile: currentProfile.name,
						limit: 100,
						//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
					}).catch((err) => {
						log.error("Failed to load unpaid invoices", err);
						return [];
					}),
					call("pos_next.api.partial_payments.get_unpaid_summary", {
						pos_profile: currentProfile.name,
						//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
					}).catch((err) => {
						log.error("Failed to load unpaid summary", err);
						return null;
					}),
				]);
				if (gone()) return; //// Neoffice — see gone above

				// Cache results in parallel
				await Promise.all([
					invoices?.length > 0
						? cacheInvoiceHistory(invoices, currentProfile.name).then(() =>
								//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
								log.success(
									`Cached ${invoices.length} invoices for offline viewing`
								)
						  )
						: Promise.resolve(),
					unpaidInvoices?.length > 0
						? //// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
						  cacheUnpaidInvoices(unpaidInvoices, currentProfile.name).then(() =>
								log.success(
									`Cached ${unpaidInvoices.length} unpaid invoices for offline viewing`
								)
						  )
						: Promise.resolve(),
					unpaidSummary
						? cacheUnpaidSummary(unpaidSummary, currentProfile.name).then(() =>
								//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
								log.debug("Cached unpaid invoice summary")
						  )
						: Promise.resolve(),
				]);
			} catch (error) {
				//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
				log.error("Failed to load invoice data for offline", error);
				// Continue - not critical for POS operation
			}
		} catch (error) {
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			log.error("Failed to preload offline data", error);
			showWarning(__("Some data may not be available offline"));
		} finally {
			_preloadingProfile = null;
		}
	}

	/**
	 * Check if offline cache is available and warn user if not
	 * @returns {boolean} Whether cache is ready
	 */
	async function checkOfflineCacheAvailability() {
		const cacheReady = await checkCacheReady();
		if (!cacheReady && isOffline.value) {
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			showWarning(__("POS is offline without cached data. Please connect to sync."));
		}
		return cacheReady;
	}

	/**
	 * Check if the offline cache is ready
	 */
	async function checkCacheReady() {
		return await offlineWorker.isCacheReady();
	}

	/**
	 * Get cache statistics
	 */
	async function getCacheStats() {
		return await offlineWorker.getCacheStats();
	}

	// =========================================================================
	// INITIALIZATION
	// =========================================================================

	// Initialize pending count on store creation
	updatePendingCount();
	//// Neoffice — a sale is refused for good (see refusedSalesCount); the store lives as long as the page
	if (typeof window !== "undefined") window.addEventListener("offlineSalesToTell", updatePendingCount);

	// =========================================================================
	// EXPORTS
	// =========================================================================

	return {
		// State
		isOffline,
		pendingInvoicesCount,
		pendingExpensesCount,
		//// Neoffice — the drawer movements' queue (see pendingCashMovementsCount).
		pendingCashMovementsCount,
		refusedSalesCount, //// Neoffice — see above
		isSyncing,
		pendingInvoicesList,

		// Computed
		hasPendingInvoices,
		hasPendingExpenses,
		//// Neoffice — see hasPendingCashMovements above.
		hasPendingCashMovements,
		totalPendingCount,

		// Actions
		saveInvoiceOffline,
		saveExpenseOffline,
		loadPendingInvoices,
		loadPendingExpenses,
		updatePendingCount,
		deleteOfflineInvoice,
		sendExpense, //// Neoffice — see its definition
		deleteOfflineExpense,
		discardOfflineExpenseAttachments,
		syncAllPending,
		preloadDataForOffline,
		checkOfflineCacheAvailability,
		checkCacheReady,
		getCacheStats,
	};
});
