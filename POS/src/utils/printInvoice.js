//// Neoffice — the tickets of a training (utils/trainingBorder.js)
import { trainingLine } from "@/utils/trainingBorder";
import { call } from "@/utils/apiWrapper";
//// Neoffice — formatCurrencyNumber: receipt amounts in the site's number format (see formatCurrency below).
import { formatCurrencyNumber, formatDate, formatDateTime } from "@/utils/currency";
//// Neoffice — what a document holds is escaped before `document.write`: a window of the same origin runs
//// what it is given (maintenance#2296).
import { escapeHtml } from "@/utils/menuQrSheet";
import { begunOnline } from "@/utils/submitRequestId";
import { logger } from "@/utils/logger";
import { getOfflineReceiptPayload } from "@/utils/offline/offlineReceiptCache";
import { getOfflineInvoiceByOfflineId } from "@/utils/offline/sync";
import { offlineWorker } from "@/utils/offline/workerClient";
import { printHTML as qzPrintHTML } from "@/utils/qzTray";
//// Neoffice — « Offert » (NeoResto lot 1, task 24): an offered line prints 0.00 and « Offert » under it.
import { OFFER_CONTEXT, isOfferedRow } from "@/utils/offeredRows";
//// Neoffice — a guest's menu is one line on the note (gastro menus, layer 1, 13.12.2026)
import { foldMenuLines } from "@/utils/menuGroups";
//// Neoffice — the tip of a sale still in the queue (neoffice-maintenance#4252)
import { paperWithTheTip } from "@/utils/tillTips";
//// Neoffice — a sale paid in another currency says the notes, the change and the rate (asked on 2026-12-24)
import { onTheTicket } from "@/utils/currencyTender";
//// Neoffice — what the house took off and what a gift card paid, on two lines (neoffice-maintenance#4340)
import { paidByCard, takenByTheHouse } from "@/utils/paidByCard";
import { sumsOfTheLine, upToTheTotal } from "@/utils/ticketSums"; //// Neoffice — the lines of the ticket add up to its total (31.12.2026)
import { usePOSSettingsStore } from "@/stores/posSettings";

//// use frappe-ui call instead of window.frappe.call in payment driver — cb23e1a8
const log = logger.create("PrintInvoice");

//// Neoffice — the receipt Print Format was renamed with the product: upstream's default
//// is "POS Next Receipt", ours is "Neopos Receipt", and a migration patch renames the
//// existing doc on every instance so this constant keeps resolving (771950bd,
//// 2026-04-02 "rebrand: rename POS Next to Neopos").
//// rebrand: rename POS Next to Neopos — 771950b
const DEFAULT_PRINT_FORMAT = "Neopos Receipt";

// ============================================================================
// Shared helpers
// ============================================================================

function formatCurrency(amount) {
	//// Neoffice — the site's number format (System Settings, CHF 1'234.50 on a Swiss site) as everywhere on the till, see utils/currency.js (product owner, 2026-10-28); upstream printed toFixed(2) without group separators.
	return formatCurrencyNumber(Number.parseFloat(amount || 0) || 0);
}

/** POS Settings flag (default OFF): print sales persons when an invoice has several. */
function shouldPrintMultipleSalesPersons() {
	try {
		return Boolean(usePOSSettingsStore().settings?.print_multiple_sales_persons);
	} catch (err) {
		log.warn("Could not read print_multiple_sales_persons setting:", err);
		return false;
	}
}

function getSalesPersonNames(invoiceData) {
	const salesTeam = invoiceData.sales_team;
	if (!Array.isArray(salesTeam) || salesTeam.length === 0) return "";
	if (salesTeam.length > 1 && !shouldPrintMultipleSalesPersons()) return "";
	return salesTeam
		.map((row) => row.sales_person_name || row.sales_person)
		.filter(Boolean)
		.join(", ");
}

/**
 * Fall back to summing payment rows when paid_amount is not set —
 * offline invoices lack paid_amount until server submission.
 */
function derivePaidAmount(invoiceData) {
	if (invoiceData.paid_amount != null) return invoiceData.paid_amount;
	if (!Array.isArray(invoiceData.payments)) return 0;
	return invoiceData.payments.reduce((sum, p) => sum + (Number.parseFloat(p.amount) || 0), 0);
}

/** Sales Invoices not yet on the server (offline queue / local receipt id). */
export function isLocalOnlyInvoiceName(name) {
	return (
		typeof name === "string" &&
		//// Neoffice — and a payment the network left in the middle, kept here under its own key (24.12.2026)
		(name.startsWith("OFFLINE-") || name.startsWith("pos_offline_") || begunOnline(name))
	);
}

/**
 * Fire-and-forget: flag the queued invoice as printed so a later edit
 * can warn the cashier a physical receipt is already in the customer's hands.
 * Silently no-ops for synced / server-side invoices.
 */
function flagOfflineInvoicePrinted(invoiceName) {
	if (!isLocalOnlyInvoiceName(invoiceName)) return;
	// Don't await — printing should never block on this bookkeeping call.
	offlineWorker.markOfflineInvoicePrinted(invoiceName).catch((err) => {
		log.warn("Failed to mark offline invoice printed:", err?.message || err);
	});
}

/**
 * Build a minimal printable receipt doc from a raw queued invoice payload
 * (the dict stored in IndexedDB invoice_queue.data). Used when sessionStorage
 * has been wiped but the invoice is still in the local queue.
 */
function receiptDocFromQueuedInvoice(offlineId, raw) {
	const items = Array.isArray(raw.items) ? raw.items : [];
	const payments = Array.isArray(raw.payments) ? raw.payments : [];
	const grandTotal = Number.parseFloat(raw.grand_total) || 0;
	const paidAmount = payments.reduce((sum, p) => sum + (Number.parseFloat(p.amount) || 0), 0);
	//// Neoffice — the points taken off count as paid, as on the paper printed at the sale (POSSale.vue: stillDue); upstream's queue holds neither points nor tip
	const stillDue = Math.max(0, grandTotal - paidAmount - (Number.parseFloat(raw.loyalty?.loyalty_amount) || 0));
	const paper = {
		name: offlineId,
		doctype: "Sales Invoice",
		is_offline: true,
		pos_profile: raw.pos_profile,
		posting_date: raw.posting_date || new Date().toISOString().slice(0, 10),
		company: raw.company,
		customer_name: raw.customer,
		sales_team: raw.sales_team,
		//// Neoffice — its total in the other currencies the till took at that moment (asked on 2026-12-25)
		in_currencies: raw.in_currencies || [],
		coupon_code: raw.applied_coupon?.isGiftCard ? null : raw.coupon_code, //// Neoffice — the code of a gift card is money: never on a paper (29.12.2026)
		items: items.map((item) => ({
			...item,
			quantity: item.quantity ?? item.qty,
		})),
		grand_total: grandTotal,
		total_taxes_and_charges: Number.parseFloat(raw.total_tax) || 0,
		//// Neoffice — what is taken off the whole sale, as the booked invoice says it: upstream's figure held the discounts of the lines too, which are on their lines. A sale of before has that figure alone
		discount_amount: Number.parseFloat(raw.discount_amount ?? raw.total_discount) || 0,
		paid_by_gift_card: paidByCard(raw),
		payments,
		paid_amount: paidAmount,
		change_amount: Number.parseFloat(raw.change_amount) || 0,
		//// Neoffice — what is still due once the points are taken off (stillDue, above), not the whole price less the money
		outstanding_amount: stillDue,
		status: stillDue < 0.01 ? "Paid" : "Unpaid",
		docstatus: 0,
	};
	//// Neoffice — and the tip on its line (neoffice-maintenance#4252)
	return paperWithTheTip(paper, raw.tip_amount, __("Tip"));
}

/**
 * Hydrate a local-only invoice from cache. Checks sessionStorage first
 * (fast path, survives within the tab), then falls back to IndexedDB
 * (survives page reloads while the invoice is still in the offline queue).
 * Prevents server print / get_invoice for synthetic pos_offline_* ids.
 */
export async function hydrateLocalOnlyInvoice(invoiceData) {
	if (!invoiceData?.name || !isLocalOnlyInvoiceName(invoiceData.name)) return invoiceData;
	if (invoiceData.items?.length > 0) return invoiceData;

	const cached = getOfflineReceiptPayload(invoiceData.name);
	if (cached?.items?.length > 0) return cached;

	// sessionStorage wiped (page reload) — rebuild from IndexedDB queue.
	try {
		const queued = await getOfflineInvoiceByOfflineId(invoiceData.name);
		if (queued?.items?.length > 0) {
			return receiptDocFromQueuedInvoice(invoiceData.name, queued);
		}
	} catch (err) {
		log.warn("IndexedDB hydrate fallback failed:", err?.message || err);
	}

	return invoiceData;
}

const RECEIPT_STYLES = `
	* { margin: 0; padding: 0; box-sizing: border-box; }
	body {
		font-family: 'Courier New', monospace;
		padding: 10px; width: 80mm; margin: 0; max-width: 80mm;
		font-weight: bold; color: black;
	}
	.receipt { width: 100%; }
	.header { text-align: center; margin-bottom: 20px; border-bottom: 2px dashed #000; padding-bottom: 10px; }
	.company-name { font-size: 18px; font-weight: bold; margin-bottom: 5px; }
	.invoice-info { margin-bottom: 15px; font-size: 12px; }
	.invoice-info div { display: flex; justify-content: space-between; margin-bottom: 3px; }
	.partial-status { color: #000; font-weight: bold; margin-bottom: 5px; }
	.items-table { width: 100%; margin-bottom: 15px; border-top: 1px dashed #000; border-bottom: 1px dashed #000; padding: 10px 0; }
	.item-row { margin-bottom: 10px; font-size: 12px; }
	.item-name { font-weight: bold; margin-bottom: 3px; }
	.item-dishes { font-size: 11px; margin: 0 0 3px 8px; color: #333; }${"" /* //// Neoffice — the dishes of a guest's menu, beneath its line, no price (gastro menus, layer 1, 13.12.2026) */}
	.item-details { display: flex; justify-content: space-between; font-size: 11px; }
	.item-discount { display: flex; justify-content: space-between; font-size: 10px; margin-top: 2px; }
	.item-serials { font-size: 9px; margin-top: 3px; padding: 3px 5px; border: 1px dashed #000; border-radius: 2px; }
	.item-serials-label { font-weight: bold; margin-bottom: 2px; }
	.item-serials-list { word-break: break-all; }
	.totals { margin-top: 15px; border-top: 1px dashed #000; padding-top: 10px; }
	.total-row { display: flex; justify-content: space-between; margin-bottom: 5px; font-size: 12px; }
	.grand-total { font-size: 16px; font-weight: bold; border-top: 2px solid #000; padding-top: 10px; margin-top: 10px; }
	.payments { margin-top: 15px; border-top: 1px dashed #000; padding-top: 10px; }
	.payment-row { display: flex; justify-content: space-between; margin-bottom: 3px; font-size: 11px; }
	.total-paid { font-weight: bold; border-top: 1px solid #000; padding-top: 5px; margin-top: 5px; }
	.outstanding-row {
		display: flex; justify-content: space-between; font-size: 13px; font-weight: bold;
		border: 1px solid #000; padding: 8px; margin-top: 8px; border-radius: 4px;
	}
	.offline-badge {
		text-align: center; font-size: 11px; font-weight: bold;
		border: 1px dashed #000; padding: 4px; margin-bottom: 10px;
	}
	.footer { text-align: center; margin-top: 20px; padding-top: 10px; border-top: 2px dashed #000; font-size: 11px; }
	@media print {
		@page { size: 80mm auto; margin: 0; }
		body { width: 80mm; padding: 5mm; margin: 0; }
		.no-print { display: none; }
	}
`;

/**
 * Inner receipt HTML (no shell). Used for local/offline invoices and QZ Tray.
 */
export function buildReceiptHTML(invoiceData) {
	//// Neoffice — the lines of one guest's menu are printed as ONE line: the menu's name and price, the dishes beneath without a price (gastro menus, layer 1, 13.12.2026)
	const items = foldMenuLines(invoiceData.items || []);
	const paidAmount = derivePaidAmount(invoiceData);
	const sums = upToTheTotal(invoiceData, items); //// Neoffice — see its import
	//// Neoffice — null at a till that takes the company's money only: its ticket stays as it was (2026-12-24). A sale read back from the queue does not carry
	//// its currency: the franc then, as elsewhere in the till.
	const abroad = onTheTicket(invoiceData, invoiceData.currency || "CHF", formatCurrency);
	const paymentLine = (label, value) =>
		`<div class="payment-row"><span>${escapeHtml(label)}:</span><span>${escapeHtml(value)}</span></div>`;
	const salesPersonNames = getSalesPersonNames(invoiceData);
	const itemsHtml = items
		.map((item) => {
			//// Neoffice — an offered row (« Offert », task 24) is no discount: 0.00 charged, « Offert » printed under it.
			const offered = isOfferedRow(item);
			//// Neoffice — what the whole line lost: upstream writes the discount of one piece, whatever their number (31.12.2026)
			const { price: displayRate, before: subtotal, off } = sumsOfTheLine(item);
			const hasDiscount = off > 0;
			const isFree = item.is_free_item;
			// PN-130: name the Friends & Family discount on the receipt.
			const isFnf =
				item.discount_source === "friends_and_family" ||
				item.posnext_discount_source === "friends_and_family";
			//// Neoffice — « Discount » and « Additional Discount » were bare English words on the paper (read on 2026-12-24)
			const discountLabel = isFnf ? __("Friends & Family discount") : __("Discount");
			const qty = item.quantity || item.qty || 0;
			return `
						<div class="item-row">
							<div class="item-name">${escapeHtml(item.item_name || item.item_code) /* //// Neoffice — escaped: see the import */} ${isFree ? __("(FREE)") : ""}</div>
							<div class="item-details">
								<span>${qty} × ${formatCurrency(displayRate)}</span>
								<span><strong>${formatCurrency(subtotal)}</strong></span>
							</div>
							${item.dishes?.length ? `<div class="item-dishes">${item.dishes.map((name, at) => escapeHtml(name) + (item.dish_supplements?.[at] > 0 ? ` (+${formatCurrency(item.dish_supplements[at])})` : "")).join("<br>")}</div>` : "" /* //// Neoffice — the dishes of a menu, beneath its line, with what a dish costs more than the menu (gastro menus, layers 1 and 3) */}
							${
								hasDiscount
									? `<div class="item-discount"><span>${discountLabel} ${
											item.discount_percentage
												? `(${Number(item.discount_percentage).toFixed(
														2
												  )}%)`
												: ""
									  }</span><span>-${formatCurrency(off) /* //// Neoffice — of the whole line, see `off` */}</span></div>`
									: ""
							}
							${offered ? `<div class="item-discount"><span>${__("Offered", null, OFFER_CONTEXT)}</span><span></span></div>` : "" /* //// Neoffice — « Offert » under an offered line (task 24) */}
							${
								item.serial_no
									? `<div class="item-serials"><div class="item-serials-label">${__(
											"Serial No:"
									  )}</div><div class="item-serials-list">${escapeHtml(
											String(item.serial_no).replace(/\n/g, ", ")
									  ) /* //// Neoffice — escaped: see the import */}</div></div>`
									: ""
							}
						</div>`;
		})
		.join("");

	//// Neoffice — two changes inside the template literal below cannot carry a marker of their
	//// own without becoming text on the printed receipt, so they are recorded here:
	////  · the company-name fallback "POS Next" → "Neopos" (771950bd, 2026-04-02 "rebrand:
	////    rename POS Next to Neopos"; git blame lands on merge node c87d0e93);
	////  · in the footer, the "Powered by BrainWise" link colour #3b82f6 → clay #d68a59
	////    (e4769383, 2026-06-14 "retheme blue/violet -> Design System clay").
	//// The vendor credit that footer printed when the POS Profile set no footer of its own was
	//// removed later (#217): see the comment inside the footer below.
	return `
			<div class="receipt">
				<div class="header">
					<!-- //// Neoffice — "Neopos" when the company name is unset (771950bd, 2026-04-02). -->
					<div class="company-name">${escapeHtml(invoiceData.company || "Neopos") /* //// Neoffice — escaped: see the import */}</div>
					<div style="font-size: 12px;">${escapeHtml(invoiceData.header || __("TAX INVOICE")) /* //// Neoffice — escaped: see the import */}</div>
				</div>

				${invoiceData.is_offline ? `<div class="offline-badge">${__("OFFLINE — PENDING SYNC")}</div>` : ""}

				<div class="invoice-info">
					<div><span>${__("Invoice #:")}</span><span><strong>${escapeHtml(invoiceData.name) /* //// Neoffice — escaped: see the import */}</strong></span></div>
					<div><span>${__("Date:")}</span><span>${
		invoiceData.posting_date && !invoiceData.posting_time
			? formatDate(invoiceData.posting_date)
			: formatDateTime(
					invoiceData.posting_date
						? `${invoiceData.posting_date} ${invoiceData.posting_time}`
						: Date.now()
			  )
	}</span></div>
					${
						invoiceData.customer_name || invoiceData.customer
							? `<div><span>${__("Customer:")}</span><span>${escapeHtml(invoiceData.customer_name || invoiceData.customer) /* //// Neoffice — escaped: see the import */}</span></div>`
							: ""
					}
					${
						salesPersonNames
							? `<div><span>${__(
									"Sales Person"
							  )}:</span><span>${escapeHtml(salesPersonNames) /* //// Neoffice — escaped: see the import */}</span></div>`
							: ""
					}
					${
						invoiceData.coupon_code
							? `<div><span>${__("Coupon:")}</span><span>${escapeHtml(invoiceData.coupon_code) /* //// Neoffice — escaped: see the import */}</span></div>`
							: ""
					}
					${
						invoiceData.status === "Partly Paid" ||
						(invoiceData.outstanding_amount &&
							invoiceData.outstanding_amount > 0 &&
							invoiceData.outstanding_amount < invoiceData.grand_total)
							? `<div class="partial-status"><span>${__("Status:")}</span><span>${__(
									"PARTIAL PAYMENT"
							  )}</span></div>`
							: ""
					}
				</div>

				<div class="items-table">
					${itemsHtml}
				</div>

				<div class="totals">
					${
						//// Neoffice — what the lines come to, then what stands between them and the total; the tax the prices hold is said under it (see the import of `sums`)
						items.length && (sums.onTop || sums.byTheHouse || sums.byCard)
							? `
					<div class="total-row"><span>${__("Subtotal:")}</span><span>${formatCurrency(sums.lines)}</span></div>`
							: ""
					}
					${sums.onTop ? `<div class="total-row"><span>${__("Tax:")}</span><span>${formatCurrency(sums.onTop)}</span></div>` : "" /* //// Neoffice — the tax the prices do not hold, see `sums` */}
					${
						takenByTheHouse(invoiceData) /* //// Neoffice — without what a gift card paid, on its own line below */
							? `
					<div class="total-row" style="color: #28a745;"><span>${__("Additional Discount") /* //// Neoffice — see `discountLabel` */}${
						invoiceData.additional_discount_percentage && !paidByCard(invoiceData)
							? ` (${Number(invoiceData.additional_discount_percentage).toFixed(
									1
							  )}%)`
							: ""
					}:</span><span>-${formatCurrency(takenByTheHouse(invoiceData)) /* //// Neoffice — see above */}</span></div>`
							: ""
					}
					${paidByCard(invoiceData) ? `<div class="total-row"><span>${__("Gift Card")}:</span><span>-${formatCurrency(paidByCard(invoiceData))}</span></div>` : "" /* //// Neoffice — see above */}
					<div class="total-row grand-total"><span>${__("TOTAL:")}</span><span>${formatCurrency(
		invoiceData.grand_total
	)}</span></div>
					${sums.taxWithin ? `<div class="total-row"><span>${__("Tax included")}:</span><span>${formatCurrency(sums.taxWithin)}</span></div>` : "" /* //// Neoffice — see `sums` */}
					${(abroad?.underTheTotal || []).map((line) => `<div class="total-row"><span>${escapeHtml(line.label)}:</span><span>${escapeHtml(line.value)}</span></div>`).join("") /* //// Neoffice — the total in the other currency the till takes, the company's money staying the big one (asked on 2026-12-25) */}
				</div>

				${
					invoiceData.payments && invoiceData.payments.length > 0
						? `
				<div class="payments">
					<div style="font-weight: bold; margin-bottom: 5px; font-size: 12px;">${__("Payments:")}</div>
					${invoiceData.payments
						.map(
							//// Neoffice — the lines of a payment in another currency (onTheTicket); both sides are escaped (see the import)
							(p, at) =>
								abroad?.rows[at]?.map((line) => paymentLine(line.label, line.value)).join("") ??
								paymentLine(p.mode_of_payment, formatCurrency(p.amount))
						)
						.join("")}
					<div class="payment-row total-paid"><span>${__("Total Paid:")}</span><span>${formatCurrency(
								paidAmount
						  )}</span></div>
					${
						invoiceData.change_amount && invoiceData.change_amount > 0
							? `<div class="payment-row" style="font-weight: bold; margin-top: 5px;"><span>${__(
									"Change:"
							  )}</span><span>${
									//// Neoffice — with the money it was given in, when the sale was paid in another one
									abroad?.rows.some(Boolean) ? escapeHtml(abroad.change) : formatCurrency(invoiceData.change_amount)
							  }</span></div>`
							: ""
					}
					${(abroad?.rates || []).map((rate) => `<div class="payment-row"><span>${escapeHtml(rate)}</span></div>`).join("") /* //// Neoffice — « 1 EUR = 0.93 CHF » */}
					${
						invoiceData.outstanding_amount && invoiceData.outstanding_amount > 0
							? `<div class="outstanding-row"><span>${__(
									"BALANCE DUE:"
							  )}</span><span>${formatCurrency(
									invoiceData.outstanding_amount
							  )}</span></div>`
							: ""
					}
				</div>`
						: ""
				}

				<div class="footer">
					${
						/* //// Neoffice — a "Powered by BrainWise" line linking to nexus.brainwise.me stood
					//// here, printed whenever the POS Profile carried no footer of its own: an advert
					//// for the upstream vendor, with a live link, on the copy handed to the CUSTOMER,
					//// under the shop's own name. Removed — a receipt carries the shop's footer or the
					//// plain thank-you line, nothing else (#217). A JS comment and not an HTML one on
					//// purpose: an HTML comment would be part of the string and would print the vendor
					//// name back into the source of every receipt. */ ""
					}
					<div style="margin-bottom: 5px;">${escapeHtml(invoiceData.footer || __("Thank you for your business!")) /* //// Neoffice — escaped: see the import */}</div>
				</div>
			</div>`;
}

function buildReceiptDocumentHTML(invoiceData, { includeControls = false } = {}) {
	const controls = includeControls
		? `
			<div class="no-print" style="text-align: center; margin-top: 20px;">
				<button onclick="window.print()" style="padding: 10px 20px; font-size: 14px; cursor: pointer;">${__(
					"Print Receipt"
				)}</button>
				<button onclick="window.close()" style="padding: 10px 20px; font-size: 14px; cursor: pointer; margin-left: 10px;">${__(
					"Close"
				)}</button>
			</div>`
		: "";
	return `
		<!DOCTYPE html>
		<html>
		<head>
			<meta charset="UTF-8">
			<title>${escapeHtml(__("Invoice - {0}", [invoiceData.name])) /* //// Neoffice — escaped: see the import */}</title>
			<style>${RECEIPT_STYLES}</style>
		</head>
		<body>
			${trainingLine() /* //// Neoffice — a ticket made during a training says so (utils/trainingBorder.js) */}
			${buildReceiptHTML(invoiceData)}
			${controls}
		</body>
		</html>`;
}

/**
 * Resolve print format & letterhead from a POS Profile.
 * Returns defaults when the profile lookup fails so callers always get a value.
 */
async function resolvePrintSettings(posProfile, printFormat, letterhead) {
	if (printFormat) return { printFormat, letterhead };

	if (posProfile) {
		try {
			const doc = await call("frappe.client.get", {
				doctype: "POS Profile",
				name: posProfile,
			});
			if (doc) {
				return {
					printFormat: doc.print_format || DEFAULT_PRINT_FORMAT,
					letterhead: letterhead || doc.letter_head || null,
				};
			}
		} catch (err) {
			log.warn("Could not fetch POS Profile print settings:", err);
		}
	}

	return { printFormat: DEFAULT_PRINT_FORMAT, letterhead };
}

// ============================================================================
// Browser printing (opens /printview in a new window)
// ============================================================================

/**
 * Open the server-rendered receipt (/printview) in a new window; false when the browser blocked it.
 * The server renders it from the invoice name alone, so no invoice data has to be loaded first.
 */
function openPrintView(doctype, name, printFormat, letterhead) {
	const params = new URLSearchParams({
		doctype: doctype || "Sales Invoice",
		name,
		format: printFormat || DEFAULT_PRINT_FORMAT,
		no_letterhead: letterhead ? 0 : 1,
		//// Neoffice — no `_lang: "en"` (upstream forces English): an address that names its language wins over the
		//// document's, the customer's and the print format's, so a French till printed an English receipt. The desk
		//// decides without it — the document's language, its customer's, the format's own, else the cashier's
		//// (neoffice-maintenance#1133). Upstream moved the address into `openPrintView`, which both print paths now share.
		trigger_print: 1,
		_t: Date.now(),
	});
	if (letterhead) params.append("letterhead", letterhead);
	return Boolean(window.open(`/printview?${params}`, "_blank", "width=800,height=600"));
}

/**
 * Open Frappe's /printview in a new browser window.
 * The page includes trigger_print=1 so the OS print dialog appears automatically.
 * Falls back to the hardcoded receipt template if the popup is blocked.
 */
//// Neoffice — Biome reformat only: the printInvoice signature exploded onto one
//// parameter per line (458d81a9). Same defaults, same body.
//// remove BrainWise branding, add restaurant mode, and code formatting — 458d81a
export async function printInvoice(invoiceData, printFormat = null, letterhead = null) {
	try {
		if (!invoiceData?.name) throw new Error("Invalid invoice data");

		invoiceData = await hydrateLocalOnlyInvoice(invoiceData);

		// Pending offline / local IDs are not in ERPNext — use embedded receipt HTML.
		if (isLocalOnlyInvoiceName(invoiceData.name)) {
			if (invoiceData.items?.length > 0) return printInvoiceCustom(invoiceData);
			throw new Error(
				__(
					"This offline receipt is no longer in browser storage. Sync the invoice, then print from history."
				)
			);
		}

		if (!openPrintView(invoiceData.doctype, invoiceData.name, printFormat, letterhead)) {
			throw new Error("Popup blocked — check your browser settings.");
		}
		return true;
	} catch (error) {
		log.error("Browser print failed:", error);
		if (isLocalOnlyInvoiceName(invoiceData?.name) && !(invoiceData.items?.length > 0)) {
			throw error;
		}
		return printInvoiceCustom(invoiceData);
	}
}

/**
 * Fetch an invoice by name, resolve its POS Profile print settings,
 * then open the browser print window.
 */
//// Neoffice — same Biome formatter pass (458d81a9): the parameter list reflowed one per line.
export async function printInvoiceByName(invoiceName, printFormat = null, letterhead = null) {
	if (isLocalOnlyInvoiceName(invoiceName)) {
		const localDoc = await hydrateLocalOnlyInvoice({ name: invoiceName });
		if (!localDoc.items?.length) {
			throw new Error(
				__(
					"This offline receipt is no longer in browser storage. Complete checkout again or sync, then print from history."
				)
			);
		}
		const settings = await resolvePrintSettings(localDoc.pos_profile, printFormat, letterhead);
		return printInvoice(localDoc, settings.printFormat, settings.letterhead);
	}
	// The caller already knows the print format (the loaded POS Profile): the receipt needs no
	// invoice fetch and no profile fetch. If the browser blocks the window, fall through to the
	// fetched document, which the fallback receipt needs.
	if (printFormat && openPrintView("Sales Invoice", invoiceName, printFormat, letterhead)) {
		return true;
	}
	const invoiceDoc = await call("pos_next.api.invoices.get_invoice", {
		invoice_name: invoiceName,
	});
	if (!invoiceDoc) throw new Error("Invoice not found");

	//// Neoffice — same Biome formatter pass (458d81a9): the call reflowed one argument per line.
	const settings = await resolvePrintSettings(invoiceDoc.pos_profile, printFormat, letterhead);
	return printInvoice(invoiceDoc, settings.printFormat, settings.letterhead);
}

// ============================================================================
// Silent printing (QZ Tray — no browser dialog)
// ============================================================================

//// Neoffice — the HTML fetch is shared by the QZ Tray and the browser paths below, and
//// silentPrintDoc takes an optional printer name: the end-of-day report lets the cashier
//// pick the printer instead of always using the one saved in the settings
//// (neoffice-maintenance#1235).
async function fetchPrintDocHTML(doctype, name, printFormat) {
	const result = await call("frappe.www.printview.get_html_and_style", {
		doc: doctype,
		name,
		print_format: printFormat,
		no_letterhead: 1,
	});

	const html = result?.html || result?.message?.html;
	const style = result?.style || result?.message?.style || "";
	if (!html) throw new Error("Failed to get print HTML from server");

	//// Neoffice — returns the HTML instead of printing it directly: silentPrintDoc and
	//// browserPrintDoc below both build on this shared fetch (5024c1cd, maintenance#1235).
	return `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><style>${style}</style></head>
<body>${html}</body>
</html>`;
} //// Neoffice — end of fetchPrintDocHTML (see its marker above).

//// Neoffice — optional printerName lets the end-of-day report use the printer the cashier
//// picked instead of always the one saved in the settings (5024c1cd, maintenance#1235).
export async function silentPrintDoc(doctype, name, printFormat, printerName = "") {
	const fullHTML = await fetchPrintDocHTML(doctype, name, printFormat);
	await qzPrintHTML(fullHTML, printerName || undefined);
	return true;
}

//// Neoffice — print through the browser's own dialog, so the cashier can use any printer
//// of the workstation (A4 laser, PDF) when QZ Tray is absent or the thermal printer is not
//// the right one. A hidden iframe keeps the page and its popup blocker out of it.
export async function browserPrintDoc(doctype, name, printFormat) {
	const fullHTML = await fetchPrintDocHTML(doctype, name, printFormat);
	await new Promise((resolve, reject) => {
		const frame = document.createElement("iframe");
		frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
		frame.onload = () => {
			try {
				frame.contentWindow.focus();
				frame.contentWindow.print();
				resolve();
			} catch (err) {
				reject(err);
			} finally {
				setTimeout(() => frame.remove(), 60_000);
			}
		};
		frame.srcdoc = fullHTML;
		document.body.appendChild(frame);
	});
	return true;
}

/**
 * Fetch the server-rendered print HTML and send it to a thermal printer
 * via QZ Tray. Uses Frappe's get_html_and_style API which returns the
 * print format HTML + its inline styles (standard.css, print style, custom CSS).
 * Note: print.bundle.css (Bootstrap grid/tables) is NOT included — print
 * formats that rely on Bootstrap layout classes may render differently.
 * Paper size and margins are controlled by the QZ Tray config in qzTray.js.
 */
export async function silentPrintInvoice(invoiceName, printFormat = null) {
	if (isLocalOnlyInvoiceName(invoiceName)) {
		const doc = await hydrateLocalOnlyInvoice({ name: invoiceName });
		if (doc.items?.length > 0) return silentPrintInvoiceFromDoc(doc);
		throw new Error(
			__(
				"This offline receipt is no longer in browser storage. Use browser print from the success dialog after checkout."
			)
		);
	}
	const format = printFormat || DEFAULT_PRINT_FORMAT;

	await silentPrintDoc("Sales Invoice", invoiceName, format);
	log.info(`Silent print sent for ${invoiceName}`);
	return true;
}

/**
 * Silent-print a full invoice dict using the same HTML as the offline receipt fallback.
 */
export async function silentPrintInvoiceFromDoc(invoiceData) {
	const fullHTML = buildReceiptDocumentHTML(invoiceData, { includeControls: false });
	await qzPrintHTML(fullHTML);
	log.info(`Silent print (local receipt) for ${invoiceData?.name}`);
	flagOfflineInvoicePrinted(invoiceData?.name);
	return true;
}

/**
 * Try silent print, fall back to browser print on failure.
 * silentPrintInvoice → qzPrintHTML → connect() handles auto-reconnect
 * internally, so no separate connection logic is needed here.
 */
export async function printWithSilentFallback(invoiceData, printFormat = null) {
	invoiceData = await hydrateLocalOnlyInvoice(invoiceData);
	const invoiceName = invoiceData?.name;
	if (!invoiceName) throw new Error("Invalid invoice data — missing name");

	if (isLocalOnlyInvoiceName(invoiceName) && invoiceData.items?.length > 0) {
		try {
			await silentPrintInvoiceFromDoc(invoiceData);
			return { method: "silent", success: true };
		} catch (err) {
			log.warn("Silent local receipt failed, falling back to browser:", err?.message || err);
		}
		try {
			printInvoiceCustom(invoiceData);
			return { method: "browser", success: true };
		} catch (err) {
			log.error("Browser print for local receipt failed:", err);
			return { method: "browser", success: false };
		}
	}

	try {
		await silentPrintInvoice(invoiceName, printFormat);
		return { method: "silent", success: true };
	} catch (err) {
		//// Neoffice — same Biome formatter pass (458d81a9): log.warn() reflowed onto three lines.
		log.warn("Silent print failed, falling back to browser:", err?.message || err);
	}

	try {
		await printInvoiceByName(invoiceName, printFormat);
		return { method: "browser", success: true };
	} catch (err) {
		log.error("Browser print fallback also failed:", err);
		return { method: "browser", success: false };
	}
}

// ============================================================================
// Hardcoded receipt fallback (used only when /printview popup is blocked)
// ============================================================================

/**
 * Renders the receipt locally in a popup window. Used offline, for pending
 * local-only invoices, and as the fallback when /printview is unavailable.
 */
export function printInvoiceCustom(invoiceData) {
	const printWindow = window.open("", "_blank", "width=350,height=600");
	if (!printWindow) {
		log.error("Cannot open print window — popup blocked.");
		throw new Error(__("Popup blocked — check your browser settings."));
	}

	const printContent = buildReceiptDocumentHTML(invoiceData, { includeControls: true });

	printWindow.document.write(printContent);
	printWindow.document.close();
	printWindow.onload = () => {
		setTimeout(() => printWindow.print(), 250);
	};
	flagOfflineInvoicePrinted(invoiceData?.name);
	return true;
}
//// Neoffice — added function, no upstream equivalent. Upstream POSNext is retail: a
//// ticket is printed once, at payment. A restaurant hands the table a provisional bill
//// first, so this prints the same 80 mm layout marked "THIS IS NOT A RECEIPT", from a
//// button placed between Valider and Payer in table mode (71050faf, 2026-03-25 "add
//// provisional ticket print button in restaurant table view"; d3ca6959 the same day
//// moved and reworded the button; 7224d94c dropped the BrainWise footer from it).
//// add provisional ticket print button in restaurant table view — 71050fa + d3ca695 (+1 more)

// ============================================================================
// Provisional ticket (restaurant mode — pre-payment table summary)
// ============================================================================

/**
 * Print a provisional ticket for a restaurant table before payment.
 * Uses the same 80mm thermal receipt layout as printInvoiceCustom.
 */
export function printProvisionalTicket(ticketData) {
	const printWindow = window.open("", "_blank", "width=350,height=600");

	const printContent = `
		<!DOCTYPE html>
		<html>
		<head>
			<meta charset="UTF-8">
			<title>${__("Provisional Ticket")} - ${escapeHtml(ticketData.tableName) /* //// Neoffice — escaped: see the import */}</title>
			<style>
				* { margin: 0; padding: 0; box-sizing: border-box; }
				body {
					font-family: 'Courier New', monospace;
					padding: 10px; width: 80mm; margin: 0; max-width: 80mm;
					font-weight: bold; color: black;
				}
				.receipt { width: 100%; }
				.header { text-align: center; margin-bottom: 20px; border-bottom: 2px dashed #000; padding-bottom: 10px; }
				.company-name { font-size: 18px; font-weight: bold; margin-bottom: 5px; }
				.invoice-info { margin-bottom: 15px; font-size: 12px; }
				.invoice-info div { display: flex; justify-content: space-between; margin-bottom: 3px; }
				.items-table { width: 100%; margin-bottom: 15px; border-top: 1px dashed #000; border-bottom: 1px dashed #000; padding: 10px 0; }
				.item-row { margin-bottom: 10px; font-size: 12px; }
				.item-name { font-weight: bold; margin-bottom: 3px; }
	.item-dishes { font-size: 11px; margin: 0 0 3px 8px; color: #333; }${"" /* //// Neoffice — the dishes of a guest's menu, beneath its line, no price (gastro menus, layer 1, 13.12.2026) */}
				.item-details { display: flex; justify-content: space-between; font-size: 11px; }
				.item-discount { display: flex; justify-content: space-between; font-size: 10px; margin-top: 2px; }
				.totals { margin-top: 15px; border-top: 1px dashed #000; padding-top: 10px; }
				.total-row { display: flex; justify-content: space-between; margin-bottom: 5px; font-size: 12px; }
				.grand-total { font-size: 16px; font-weight: bold; border-top: 2px solid #000; padding-top: 10px; margin-top: 10px; }
				.footer { text-align: center; margin-top: 20px; padding-top: 10px; border-top: 2px dashed #000; font-size: 11px; }
				.not-receipt { text-align: center; font-size: 13px; font-weight: bold; margin-top: 15px; padding: 8px; border: 2px solid #000; }
				@media print {
					@page { size: 80mm auto; margin: 0; }
					body { width: 80mm; padding: 5mm; margin: 0; }
					.no-print { display: none; }
				}
			</style>
		</head>
		<body>
			${trainingLine() /* //// Neoffice — a ticket made during a training says so (utils/trainingBorder.js) */}
			<div class="receipt">
				<div class="header">
					<div class="company-name">${escapeHtml(ticketData.company || "Neopos") /* //// Neoffice — escaped: see the import */}</div>
					<div style="font-size: 14px; font-weight: bold; margin-top: 5px; padding: 4px 8px; border: 2px solid #000; display: inline-block;">${__(
						"PROVISIONAL TICKET"
					)}</div>
					<div style="font-size: 11px; margin-top: 5px;">${__("Not yet collected")}</div>
				</div>

				<div class="invoice-info">
					<div><span>${__("Table:")}</span><span><strong>${escapeHtml(ticketData.tableName) /* //// Neoffice — escaped: see the import */}</strong></span></div>
					<div><span>${__("Date:")}</span><span>${new Date().toLocaleString()}</span></div>
					${
						ticketData.customer_name
							? `<div><span>${__("Customer:")}</span><span>${escapeHtml(ticketData.customer_name) /* //// Neoffice — escaped: see the import */}</span></div>`
							: ""
					}
				</div>

				<div class="items-table">
					${foldMenuLines(ticketData.items) /* //// Neoffice — a guest's menu is one line on the ticket (gastro menus, layer 1, 13.12.2026) */
						.map((item) => {
							//// Neoffice — an offered row (« Offert », task 24) is no discount: 0.00, « Offert » under it.
							const offered = isOfferedRow(item);
							const hasDiscount =
								!offered &&
								((item.discount_percentage &&
									Number.parseFloat(item.discount_percentage) > 0) ||
									//// Neoffice — the same test, under « !offered » (task 24).
									(item.discount_amount &&
										Number.parseFloat(item.discount_amount) > 0));
							const isFree = item.is_free_item;
							const qty = item.quantity || item.qty;
							const displayRate = item.price_list_rate || item.rate;
							//// Neoffice — an offered row charges nothing (task 24).
							const subtotal = offered ? 0 : qty * displayRate;
							return `
						<div class="item-row">
							<div class="item-name">${escapeHtml(item.item_name || item.item_code) /* //// Neoffice — escaped: see the import */} ${isFree ? __("(FREE)") : ""}</div>
							<div class="item-details">
								<span>${qty} × ${formatCurrency(displayRate)}</span>
								<span><strong>${formatCurrency(subtotal)}</strong></span>
							</div>
							${item.dishes?.length ? `<div class="item-dishes">${item.dishes.map((name, at) => escapeHtml(name) + (item.dish_supplements?.[at] > 0 ? ` (+${formatCurrency(item.dish_supplements[at])})` : "")).join("<br>")}</div>` : "" /* //// Neoffice — the dishes of a menu, beneath its line, with what a dish costs more than the menu (gastro menus, layers 1 and 3) */}
							${
								hasDiscount
									? `<div class="item-discount"><span>${__("Discount") /* //// Neoffice — see `discountLabel` */} ${
											item.discount_percentage
												? `(${Number(item.discount_percentage).toFixed(
														2
												  )}%)`
												: ""
									  }</span><span>-${formatCurrency(
											item.discount_amount || 0
									  )}</span></div>`
									: ""
							}
							${offered ? `<div class="item-discount"><span>${__("Offered", null, OFFER_CONTEXT)}</span><span></span></div>` : "" /* //// Neoffice — « Offert » under an offered line (task 24) */}
						</div>`;
						})
						.join("")}
				</div>

				<div class="totals">
					${
						ticketData.total_taxes_and_charges &&
						ticketData.total_taxes_and_charges > 0
							? `
					<div class="total-row">
						<span>${__("Subtotal:")}</span>
						<span>${formatCurrency(
							(ticketData.grand_total || 0) -
								(ticketData.total_taxes_and_charges || 0)
						)}</span>
					</div>
					<div class="total-row">
						<span>${__("Tax:")}</span>
						<span>${formatCurrency(ticketData.total_taxes_and_charges)}</span>
					</div>
					`
							: ""
					}
					<div class="total-row grand-total">
						<span>${__("TOTAL:")}</span>
						<span>${formatCurrency(ticketData.grand_total)}</span>
					</div>
				</div>

				<div class="not-receipt">${__("NOT COLLECTED - PROVISIONAL TICKET")}</div>

			</div>

			<div class="no-print" style="text-align: center; margin-top: 20px;">
				<button onclick="window.print()" style="padding: 10px 20px; font-size: 14px; cursor: pointer;">${__(
					"Print"
				)}</button>
				<button onclick="window.close()" style="padding: 10px 20px; font-size: 14px; cursor: pointer; margin-left: 10px;">${__(
					"Close"
				)}</button>
			</div>
		</body>
		</html>`;

	printWindow.document.write(printContent);
	printWindow.document.close();
	printWindow.onload = () => {
		setTimeout(() => printWindow.print(), 250);
	};
}
