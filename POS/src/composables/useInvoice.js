//// Neoffice — removeItem follows a shown copy back to its cart row (utils/cartRow.js).
import { cartRowOf } from "@/utils/cartRow";
//// Neoffice — what the options of a reloaded line add to its price (replaceAllItems; NeoResto lot 1, task 27).
import { modifiersPriceAdjustment } from "@/utils/modifiersPrice";
//// Neoffice — the price of a guest's menu follows its dishes (gastro menus, tester, 14.12.2026)
import { menuPriceOn, menuTitleOf } from "@/utils/menuGroups";
import { promoApi } from "@/utils/promoApi";
import { createResource } from "frappe-ui";
//// Neoffice — watch: the lines of an order that turns to take away are taxed again (NeoResto lot 1, task 11).
import { computed, ref, toRaw, watch, shallowRef } from "vue";
import { isOffline, getCachedItem } from "@/utils/offline";
//// enhance serial number management in POS — 7367119
import { useSerialNumberStore } from "@/stores/serialNumber";
import { shiftState } from "@/composables/useShift";
import { SKIPPED, SkipIfBusyMutex } from "@/utils/mutex";
//// Neoffice — not taken: it serves functions of upstream's that are not here
import { call } from "@/utils/apiWrapper";
import { logger } from "@/utils/logger";
import { formatCurrency, roundCurrency } from "@/utils/currency";
//// Neoffice — the shop's discounts the server priced, on the cart's lines and in the sale (utils/shopDiscounts.js)
import { shopLineFields, shopSaleFields } from "@/utils/shopDiscounts";
//// Neoffice — an offer at a fixed price, taken without the network (utils/fixedOfferPrice.js)
import { followTheAmountOff, followTheFixedPrice, isAtAFixedPrice } from "@/utils/fixedOfferPrice";
//// Neoffice — the price announced at booking is the most the customer pays (utils/announcedPrice.js)
import { ANNOUNCED_PRICE, holdAtTheAnnouncedPrice, isHeldAtTheAnnouncedPrice, letGoOfTheAnnouncedPrice, mostItMayCost } from "@/utils/announcedPrice";
import { fnfLockedDiscountAmount } from "@/utils/friendsAndFamily";
import { preCouponLineDiscount, takesThePlaceOfTheOffers } from "@/utils/couponLines"; //// Neoffice — takesThePlaceOfTheOffers: see formatItemsForSubmission
import { requestedDiscountAmount } from "@/utils/manualDiscount";
//// Neoffice — ERPNext's own computation of the invoice's taxes and totals, which the cart shows (Ruling 70).
import { getPrecision } from "@/utils/currency";
import { calculateTaxesAndTotals } from "@/utils/invoiceTaxes";
import { vatMapsFor } from "@/utils/offline/vatMaps";
//// Neoffice — a cart line carries its real units, completed from what its source knows (NeoResto lot 1, task 22).
import { unitsOf } from "@/utils/cartLineUnits";
//// Neoffice — a line that has left for the kitchen takes no new unit (task 22, fix round 1).
import { hasLeftForTheKitchen } from "@/utils/lineKitchenState";
//// Neoffice — the price terms a new unit carries from the line it extends (NeoResto lot 1, task 22, fix round 2).
import { carriedPriceTerms, orderRowTerms, samePriceTerms } from "@/utils/linePriceTerms";
//// Neoffice — « Offert » (NeoResto lot 1, task 24): an offered row is a row of its own, flagged, 100 % off
//// (utils/offeredRows.js); the payment carries the manager's approval when a rule asks for one (utils/offerApproval.js).
import { isOfferedRow, offeredLineFields } from "@/utils/offeredRows";
//// Neoffice — the offers engine never sees a line a package pays either (G11, the audit of 18.11).
import { withoutFixedRows } from "@/utils/packageRows";
//// Neoffice — a sale paid with the notes of another currency (asked on 2026-12-21)
import { notesFields } from "@/utils/currencyTender";
import { authorizationFieldsFor } from "@/utils/offerApproval";
//// Neoffice — the covers of a table ride with the ticket to submit_invoice, only when a number is set (NeoResto lot 1, covers).
import { coversPayload } from "@/utils/coverCounts";
//// Neoffice — the beeper handed to the guest rides with the ticket, as the covers do (NeoResto, beepers layer 1)
import { beeperPayload } from "@/utils/beeperNumbers";
//// Neoffice — the note of a table (.1, .2) the ticket is paid on rides with it, so its draft is found on its own note and never on another (NeoResto lot 1, notes).
import { notePayload } from "@/utils/tableNotes";
//// Neoffice — what the till read of a table's order, said with the payment (24.12.2026)
import { nameTheLines, readingOfTheSaved } from "@/utils/sharedOrder";
import { checkoutAttempts } from "@/utils/checkoutAttempts";
import { checkoutGuardName, currentUserId } from "@/utils/checkoutTabGuard";
import {
	checkoutKeyPayload,
	createSubmitRequestTracker,
	isSubmitTimeoutError,
} from "@/utils/submitRequestId";
import { classifyCheckoutError, isSyncInProgress } from "@/utils/checkoutErrors";
import { retryOnDeadlock } from "@/utils/retryOnDeadlock";
import { recoverTimedOutSubmit } from "@/utils/submitTimeoutRecovery";

const log = logger.create("Invoice");

// Shared gate for invoice submission across all useInvoice instances.
// A submit that arrives while another is in flight is dropped (returns null), never
// queued: queuing would re-run it after the first finishes, against an already
// cleared cart.
const submitGate = new SkipIfBusyMutex({
	timeout: 60000,
	name: "InvoiceSubmit",
});

function logDeadlockRetry(attempt, error) {
	const { kind } = classifyCheckoutError(error);
	log.warn(`Database ${kind} during checkout (attempt ${attempt}); retrying automatically`, {
		kind,
	});
}

// One idempotency key per unchanged checkout payload, shared by all instances.
const submitRequests = createSubmitRequestTracker();

//// Neoffice — the last attempt nobody answered, for the device to take it over in a cut (begunCheckout below, 24.12.2026)
let unanswered = null;

export function useInvoice() {
	// Serial Number Store for returning serials when items are removed
	const serialStore = useSerialNumberStore();

	function resolveCustomerName() {
		return customer.value?.name || customer.value || defaultCustomerName.value || null;
	}

	// State
	const invoiceItems = ref([]);
	const customer = ref(null);
	const defaultCustomerName = ref(null);
	const payments = ref([]);
	//// Neoffice — the invoice being built has to remember which restaurant table it belongs to.
	//// Upstream POSNext is a retail POS with no table service, and the field was only ever set by
	//// update_invoice (Valider), never in the submit payload — so the backend could not release
	//// the table, which stayed Occupied after the ticket was paid (45435e47, 2026-03-24 "pass
	//// restaurant_table to submit_invoice via useInvoice").
	//// pass restaurant_table to submit_invoice via useInvoice (was missing,… — 45435e4
	const restaurantTable = ref(null);
	//// Neoffice — how many people are seated at the table of this ticket (NeoResto lot 1, covers): the number rides with the ticket to submit_invoice, as the table does, so the paid invoice keeps it.
	//// Null for a ticket with no number (counter sale, takeaway, table whose waiter did not say).
	const restaurantCovers = ref(null);
	//// Neoffice — the number of the beeper handed to the guest of this ticket (NeoResto, beepers layer 1): rides with the ticket to update_invoice / submit_invoice like the covers. Null for none.
	const restaurantBeeper = ref(null);
	//// Neoffice — the note of the table this ticket is (NeoResto lot 1, notes): its rank, its name and the notes the server told of the table. The payment saves the ticket's draft first, WITHOUT its name, and finds it by the table and the
	//// rank: without the rank a second note would be paid onto the first one's draft. posCart owns the setters and the reset.
	const restaurantNote = ref(1);
	const restaurantNoteName = ref("");
	const restaurantNotes = ref([]);
	//// Neoffice — what the till read of the order of the table (utils/sharedOrder.js, 24.12.2026): its rows with their quantities, and the values it shows; null for a cart that is no
	//// table's order. A save says it, so that the server joins this cart's changes to what the others did. posCart owns the setters and the reset.
	//// A plain value: it goes as it is into what the till keeps on the device.
	const orderRead = shallowRef(null);
	//// Neoffice — the server draft a customer's phone wrote its cart in (scanning in the shop, composables/useShopCart): the
	//// sale is that draft, saved and submitted by its name. Without it the till booked a second invoice and left the phone's
	//// draft behind. Cleared with the ticket, as the table is.
	const shopCartInvoice = ref(null);
	const salesTeam = ref([]); // Sales team for Sales Invoice
	const posProfile = ref(null);
	const posOpeningShift = ref(null); // POS Opening Shift name
	const additionalDiscount = ref(0);
	//// Neoffice — two refs upstream does not have. An ERPNext Pricing Rule with
	//// apply_on=Transaction returns a header-level discount; writing it into additionalDiscount
	//// would have inflated posa_gift_card_amount_used and disturbed the coupon watcher, so the
	//// rule amount is kept apart, with a per-ticket flag letting the cashier override it
	//// (44ea4e9a, 2026-07-09 "apply transaction-level rule discount in the cart"; 4d61216b, same
	//// day, adds the checkbox that sets the flag).
	//// transaction-level rule header discount (feature b) — kept separate from
	// additionalDiscount so coupons/manual/gift-card and the coupon watcher stay
	// untouched. effectiveHeaderDiscount (below) merges them for totals + payload.
	const ruleHeaderDiscount = ref(0); // amount surfaced by an apply_on=Transaction rule
	const bypassRuleDiscount = ref(false); // per-ticket "cashier may override the rule" flag
	//// Neoffice — the shop's discounts (Commera): the codes typed at the till, what the shop takes off the whole order, whether the server priced this
	//// cart with the shop at all (it does not when no shop runs on the site), and what it said of each code. The till computes none of it
	//// (utils/shopDiscounts.js, stores/posCart.js: applyShopBlock).
	const shopCodes = ref([]);
	const shopOrderDiscount = ref(0);
	const shopActive = ref(false);
	const shopStatus = ref({ codes: [], error: null, allocations: [] });
	function resetShopDiscounts() {
		shopCodes.value = [];
		shopOrderDiscount.value = 0;
		shopActive.value = false;
		shopStatus.value = { codes: [], error: null, allocations: [] };
	}
	const couponCode = ref(null);
	const couponIsACard = ref(false); //// Neoffice — a gift card is money already paid, no promotion: it adds up with an offer on the whole ticket (neoffice-maintenance#4340, decided on 29.12.2026)
	const couponTakesMoney = ref(true); //// Neoffice — false for one that gives something else than money: the site is told of it, though it takes nothing off (codeOfTheSale, 29.12.2026)
	const taxRules = ref([]); // Tax rules from POS Profile
	// The server did not answer the last load: the rules are the offline cache's (or none),
	// and are loaded again when the POS is back online (D-R4-02)
	const taxRulesNeedReload = ref(false);
	let taxRulesGeneration = 0;
	const taxInclusive = ref(false); // Tax inclusive setting from POS Settings
	//// Neoffice — the cart is a takeaway order, and its number (NeoResto lot 1, task 11). They live here, where the
	//// lines are taxed and the sale is paid: a takeaway order's lines take their takeaway VAT, and its payment carries
	//// the flag and the number to the server, which gives the invoice the restaurant's takeaway tax category. posCart
	//// exposes these two refs as its own: the floor plan's takeaway button patches them, its clearCart resets them.
	const isTakeaway = ref(false);
	const takeawayNumber = ref("");

	// Submission state - prevents duplicate submissions
	const isSubmitting = ref(false);

	// Performance: Incrementally maintained aggregates (updated on add/remove/change)
	// This avoids O(n) array reductions on every reactive change
	const _cachedSubtotal = ref(0);
	const _cachedTotalTax = ref(0);
	const _cachedTotalDiscount = ref(0);
	const _cachedTotalPaid = ref(0);

	// Resources
	//// Neoffice — `giveUpWhenCut` on the two requests of a payment (24.12.2026): the till waited a whole minute on a dead network, the guest in front of it. Each names its checkout
	//// (`draft_key`, `client_request_id`), so the site knows it again.
	const updateInvoiceResource = createResource({
		giveUpWhenCut: true,
		url: "pos_next.api.invoices.update_invoice",
		makeParams(params) {
			return { data: JSON.stringify(params.data) };
		},
		auto: false,
	});

	const submitInvoiceResource = createResource({
		giveUpWhenCut: true, //// Neoffice — see above
		url: "pos_next.api.invoices.submit_invoice",
		makeParams(params) {
			return {
				invoice: JSON.stringify(params.invoice),
				data: JSON.stringify(params.data || {}),
			};
		},
		auto: false,
		onError(error) {
			// Store the full error details for later access
			console.error("submitInvoiceResource onError:", error);

			// Attach the resource's error data to the error object
			if (submitInvoiceResource.error) {
				error.resourceError = submitInvoiceResource.error;
			}
		},
	});

	//// Neoffice — upstream v3.0.0 deleted this resource and `validateStock` below (its checkout no longer asks the server for a
	//// stock check). Ours keeps both: the server's `validate_cart_items` stays, with the till's stock block (`_should_block`) that
	//// refuses a payment the stock cannot cover. Remove with `validate_cart_items` if the stock block goes.
	const validateCartItemsResource = createResource({
		url: "pos_next.api.invoices.validate_cart_items",
		makeParams({ items, pos_profile }) {
			return {
				items: JSON.stringify(items),
				pos_profile: pos_profile,
			};
		},
		auto: false,
	});

	const applyOffersResource = createResource({
		url: promoApi.applyOffers(),
		makeParams({ invoice_data, selected_offers }) {
			const params = {
				//// Neoffice — the offers engine never sees an offered row (task 24): it neither prices nor counts it;
				//// posCart.applyDiscountsFromServer reads the answer against the other rows.
				invoice_data: JSON.stringify(withoutFixedRows(invoice_data)),
			};

			if (selected_offers && selected_offers.length) {
				params.selected_offers = JSON.stringify(selected_offers);
			}

			return params;
		},
		auto: false,
	});

	const getItemDetailsResource = createResource({
		url: "pos_next.api.items.get_item_details",
		auto: false,
	});

	/**
	 * Resolve UOM pricing from IndexedDB or server.
	 * Offline: reads item from IndexedDB for persisted uom_prices and conversion data.
	 * Online: fetches from server for customer-specific rates.
	 * @param {Object} item - Item with item_code, rate, price_list_rate
	 * @param {string} uom - Target UOM
	 * @param {number} conversionFactor - UOM conversion factor
	 * @param {number} qty - Quantity for pricing
	 * @param {number|null} [fromConversion] - //// Neoffice — the factor the line had before the unit changed (NeoResto lot 1, task 22, fix round 1)
	 * @returns {Promise<{rate: number, price_list_rate: number}>}
	 */
	async function resolveUomPricing(item, uom, conversionFactor, qty, fromConversion = null) {
		// When online, fetch server pricing for customer-specific rates
		if (!isOffline()) {
			try {
				const itemDetails = await getItemDetailsResource.submit({
					item_code: item.item_code,
					pos_profile: posProfile.value,
					customer: resolveCustomerName(),
					qty,
					uom,
				});
				return {
					rate: itemDetails.price_list_rate || itemDetails.rate,
					price_list_rate: itemDetails.price_list_rate,
				};
			} catch (err) {
				//// Neoffice — Biome reformat only, no behaviour change: upstream's one-line log.warn was
				//// re-wrapped to 80 columns by the formatter pass (458d81a9, 2026-03-20 "remove BrainWise
				//// branding, add restaurant mode, and code formatting"). At the next upstream merge take
				//// their file and re-run `biome check --write` instead of resolving this by hand.
				//// remove BrainWise branding, add restaurant mode, and code formatting — 458d81a + 56877dc (+3 more)
				log.warn("Server UOM pricing unavailable, resolving from IndexedDB", err);
			}
		}

		// Offline: resolve from IndexedDB
		const cachedItem = await getCachedItem(item.item_code);
		const source = cachedItem || item;

		let rate;
		if (source.uom_prices?.[uom]) {
			rate = source.uom_prices[uom];
		} else {
			const baseRate = source.price_list_rate || source.rate || 0;
			//// Neoffice — the rate of a cart line is per the unit it was in: when the line itself is the source (the till keeps no copy
			//// of the item) its factor is the one it had, handed over by the caller, not the new one it was just given
			//// (NeoResto lot 1, task 22, fix round 1).
			const currentConversion = (cachedItem ? source.conversion_factor : fromConversion ?? source.conversion_factor) || 1;
			rate = (baseRate / currentConversion) * conversionFactor;
		}

		return { rate, price_list_rate: rate };
	}

	const getTaxesResource = createResource({
		url: "pos_next.api.pos_profile.get_taxes",
		auto: false,
	});

	const getDefaultCustomerResource = createResource({
		url: "pos_next.api.pos_profile.get_default_customer",
		makeParams({ pos_profile }) {
			return { pos_profile };
		},
		auto: false,
	});

	// ========================================================================
	// COMPUTED TOTALS - IMPORTANT: Subtotal uses price_list_rate (original price)
	// ========================================================================
	// Formula depends on tax_inclusive mode:
	//
	// TAX EXCLUSIVE (default):
	// - Subtotal: Sum of (price_list_rate × quantity) = net amounts
	// - Tax: Calculated and added on top
	// - Grand Total = Subtotal - Discount + Tax
	//
	// TAX INCLUSIVE:
	// - Subtotal: Sum of (price_list_rate × quantity) = gross amounts (includes tax)
	// - Tax: Extracted from prices (for display only)
	// - Grand Total = Subtotal - Discount (tax already included!)
	//
	// This ensures tax is not double-counted in inclusive mode!
	// ========================================================================
	// Use roundCurrency for monetary totals to match ERPNext's currency precision (from System Settings)
	const subtotal = computed(() => roundCurrency(_cachedSubtotal.value));
	//// Neoffice — the VAT and the grand total are the invoice's, computed by ERPNext's own rules (invoiceTotals below,
	//// Ruling 70): upstream added up a tax rounded line by line and taxed the lines before the header discount, so the
	//// screen could say 0.31 of VAT where the invoice says 0.32, and a till pricing without tax charged a cent more.
	const totalTax = computed(() => invoiceTotals.value.total_taxes_and_charges);
	//// Neoffice — what the offer on the whole ticket takes off: nothing while the cashier has set it aside
	const offerInForce = computed(() => (bypassRuleDiscount.value ? 0 : Math.max(ruleHeaderDiscount.value || 0, 0)));
	//// Neoffice — upstream POSNext knows one document-level discount: the manual/coupon
	//// amount. Neoffice also receives a header discount from an ERPNext apply_on=Transaction
	//// pricing rule, and the cashier may override it for one ticket. ruleHeaderDiscount and
	//// bypassRuleDiscount are deliberately kept OUT of additionalDiscount so the coupon and
	//// gift-card path is untouched (no regression when no rule fires); this computed merges
	//// them and is what the totals and both payloads use (44ea4e9a, 2026-07-09 "apply
	//// transaction-level rule discount in the cart").
	// Effective document-level discount actually applied to totals and sent as
	// discount_amount. Bypass ON (cashier override) → manual/coupon amount wins;
	// otherwise a transaction-rule discount wins when present, else coupon/manual.
	// When no rule fired and no bypass, this equals additionalDiscount → identical
	// to the previous behaviour (no regression for coupon/manual/gift-card).
	//// Neoffice — and it never takes more than the cart owes, whoever wrote it (the cashier, a card, a rule): a rule's FIXED amount stayed
	//// above what was left when lines were taken off, a card of 73.40 on a cart of 126.60 with its 76.60 line removed gave a total of
	//// -23.40 and a payment window that said « paid online » while its button did nothing (maintenance#3201). Not written back: the
	//// line comes back, the amount with it. A cart with no line is left alone (a restored draft sets the cart in two steps).
	//// Neoffice — an offer on the whole ticket and a gift card add up: the offer is taken off the ticket, and the card pays what is left (neoffice-maintenance#4340, decided on 29.12.2026: 150.00 with
	//// 10.00 off and a card of 40.00 is 100.00). Two promotions do not: the offer still takes the place of a coupon or of an amount typed by hand.
	const effectiveHeaderDiscount = computed(() => {
		//// Neoffice — the shop's order discount is added to the header discount: it is the shop's own, whatever else the ticket holds.
		const wanted =
			(shopOrderDiscount.value || 0) +
			(() => {
				const rule = offerInForce.value; //// Neoffice — with a card, beside it; else in the place of the rest
				if (couponIsACard.value) return rule + (additionalDiscount.value || 0);
				return rule > 0 ? rule : additionalDiscount.value || 0;
			})();
		if (!invoiceItems.value.length) return wanted;
		return Math.min(wanted, Math.max(amountDueBeforeAnyHeaderDiscount.value, 0));
	});
	//// Neoffice — added (neoffice-maintenance#4340, 29.12.2026). What the coupon or the gift card of the whole cart took off, and the code the site is told: nothing, and no code, when an offer on the
	//// whole ticket is in the place of a coupon. The payment said the amount kept underneath: 140.00 paid for 150.00, and the card lost its 40.00. A coupon made for some articles is on its lines,
	//// whatever the total holds. A gift card pays beside the offer: its part is what is left of the discount once the offer has its own.
	const takenByTheCoupon = computed(() => {
		if (offerInForce.value > 0 && !couponIsACard.value) return 0;
		const left = effectiveHeaderDiscount.value - (shopOrderDiscount.value || 0) - offerInForce.value;
		return roundCurrency(Math.max(Math.min(additionalDiscount.value || 0, left), 0));
	});
	//// Neoffice — the part of a gift card alone: the invoice has one discount, and says of it what a card paid (posa_gift_card_amount_used). What a promotional coupon took off is the house's
	const paidByTheCard = computed(() => (couponIsACard.value ? takenByTheCoupon.value : 0));
	const codeOfTheSale = computed(() => {
		const onItsLines = () => invoiceItems.value.some((item) => item.discount_source === "coupon" && item.coupon_code === couponCode.value);
		//// Neoffice — a card entered on a ticket the offer pays whole takes nothing, and is not named: the site would have taken the money of the offer from it
		const givesSomethingElse = !couponTakesMoney.value && !couponIsACard.value;
		return couponCode.value && (takenByTheCoupon.value > 0 || givesSomethingElse || onItsLines()) ? couponCode.value : null;
	});
	//// Neoffice — totalDiscount now nets the EFFECTIVE header discount (transaction-rule amount,
	//// else coupon/manual) instead of additionalDiscount alone (44ea4e9a, 2026-07-09), and the
	//// computed added right below exposes the net total AFTER item-level pricing rules: a gift
	//// card capped on the raw subtotal could exceed the already discounted price and ERPNext
	//// refused the invoice (8e06bb9c, 2026-01-16 "calculate discount on net total after pricing
	//// rules").
	const totalDiscount = computed(() =>
		roundCurrency(_cachedTotalDiscount.value + effectiveHeaderDiscount.value)
	);
	//// calculate discount on net total after pricing rules — 8e06bb9
	// Net total after item-level discounts (pricing rules) but BEFORE additional discount (coupon/gift card)
	// This is the correct base for gift card calculations
	const netTotalBeforeAdditionalDiscount = computed(
		() => _cachedSubtotal.value - _cachedTotalDiscount.value
	);
	//// Neoffice — the invoice's grand total, ERPNext's own (invoiceTotals below, Ruling 70): its effective header discount
	//// (rule, or coupon/manual, 44ea4e9a) is spread over the lines' nets before the tax, and a till pricing without tax
	//// adds the VAT rounded once per account, as the invoice does. Upstream added the line by line VAT to the subtotal.
	const grandTotal = computed(() => invoiceTotals.value.grand_total);
	const totalPaid = computed(() => _cachedTotalPaid.value);

	const remainingAmount = computed(() => {
		//// Neoffice — ours: counted on the total; the rounding of what is paid is the payment window's (PaymentDialog)
		return grandTotal.value - totalPaid.value;
	});

	const canSubmit = computed(() => {
		return (
			invoiceItems.value.length > 0 && remainingAmount.value <= 0.01 // Allow small rounding differences
		);
	});

	// Actions
	//// Neoffice — `options.sameTermsOnly`: the item brings the price terms of the line it extends or of the price typed for it (a
	//// rate set by hand, a discount), so it is merged only into a line that waits and bills the same way, and a new line takes
	//// those terms. An item with a rate set by hand always does: a second dish typed at another price was merged into the line
	//// of the first and billed at its price (NeoResto lot 1, task 22, fix round 2).
	function addItem(item, quantity = 1, options = {}) {
		//// Neoffice — a stored row at the list price brings its discount too (storedRowTerms): its rate is net of it, and the line
		//// derives its rate from the list price and the percentage, so without the percentage the line came back at the list price
		//// and billed more than the queued sale (neoffice-maintenance#2074).
		const carriesPriceTerms =
			Boolean(options.sameTermsOnly) || item.is_rate_manually_edited === 1 || item.carries_price_terms === true;
		const itemUom = item.uom || item.stock_uom;
		//// Neoffice — upstream addItem merges a new line into an existing one with the same item_code
		//// + UOM. In restaurant mode the same dish ordered twice with different modifiers or a
		//// different instruction is deliberately two lines, so merging destroyed one of the two
		//// orders. A row carrying modifiers/instructions now bypasses the dedup, and the dedup itself
		//// only matches rows that carry none (f1e01ff1, 2026-03-24 "prevent merging items with
		//// different modifiers"; the re-wrap is the Biome pass, 3e25c3b6, 2026-03-28).
		//// linter formatting — 3e25c3b + f1e01ff
		// In restaurant mode, items with modifiers/instructions are always separate lines
		const hasModifiers = item.posa_item_modifiers || item.posa_special_instructions;
		//// Neoffice — a line that has been sent merges into nothing either: an incoming row read back from the server with its
		//// status joined an earlier line that waits, and Pending 3 became an unsent 5 (fix round 2).
		//// Neoffice — an offered line (task 24) never merges, and nothing merges into an offered row: a unit added
		//// to the cart is a paid one.
		//// Neoffice — `options.separateLine`: a dish that is about to be given its options (the till opens the options dialog on the line
		//// this adds) is a line of its own. Merged into a plain line it carried the options of the one added to the many already there
		//// (« 2× Rösti » with the egg), or the dialog opened on another line of that dish (asked on 18.12.2026).
		const existingItem = (hasModifiers || hasLeftForTheKitchen(item) || isOfferedRow(item) || options.separateLine)
			? null
			: invoiceItems.value.find(
					(i) =>
						!i.is_free_item &&
						//// Neoffice — never an offered row (task 24).
						!isOfferedRow(i) &&
						//// Neoffice — nor a dish of a menu: its price is the menu's, a dish added from the card is a line of its own (14.12.2026).
						!i.menu_group &&
						//// Neoffice — never a line paid by a package: a unit added is a paid one (G11, voie 1).
						!i.customer_package &&
						//// Neoffice — nor into a line announced at another price: the same service added at the counter is not what she booked (utils/announcedPrice.js)
						(i.announced_price ?? null) === (item.announced_price ?? null) &&
						i.item_code === item.item_code &&
						i.uom === itemUom &&
						//// Neoffice — and only into a line that names the same person: two « Cut » done by two hairdressers are two lines, each with its own commission, not one that
						//// takes the person of the first (NeoSalon, lot G1, product owner, 09.11.2026). Without a person on either (the option off) nothing changes.
						(i.sales_person || null) === (item.sales_person || null) &&
						!i.posa_item_modifiers &&
						!i.posa_special_instructions &&
						//// Neoffice — a line that has left for the kitchen never absorbs a new unit: a second round of the same
						//// drink became « x5 » on a line already Pending, billed and never sent to the bar. The new unit is a line
						//// of its own, which the kitchen dialog offers; a line not sent yet (no status, or Waiting) still merges
						//// (NeoResto lot 1, task 22, fix round 1).
						!hasLeftForTheKitchen(i) &&
						//// Neoffice — and only into a line that bills the same way when the item brings its terms (fix round 2).
						(!carriesPriceTerms || samePriceTerms(i, item))
			  );

		if (existingItem) {
			// Store old values before update for incremental cache adjustment
			// Use price_list_rate for subtotal calculations (before discount)
			// IMPORTANT: Calculate oldAmount using same rounding as cache to ensure consistency
			const oldPriceListRate = existingItem.price_list_rate || existingItem.rate;
			const oldAmount = roundCurrency(
				existingItem.quantity * roundCurrency(oldPriceListRate)
			);
			const oldTax = existingItem.tax_amount || 0;
			const oldDiscount = existingItem.discount_amount || 0;

			// For serial items, merge the serial numbers
			if (existingItem.has_serial_no && item.serial_no) {
				const existingSerials = existingItem.serial_no
					? existingItem.serial_no.split("\n").filter((s) => s.trim())
					: [];
				const newSerials = item.serial_no.split("\n").filter((s) => s.trim());
				// Combine serials (avoid duplicates)
				const allSerials = [...new Set([...existingSerials, ...newSerials])];
				existingItem.serial_no = allSerials.join("\n");
				// For serial items, quantity must match serial count
				existingItem.quantity = allSerials.length;
			} else {
				existingItem.quantity += quantity;
			}
			//// Neoffice — two rows of a table's order on one line of the cart: it stands for both (utils/sharedOrder.js)
			if (item.stored_rows?.length) existingItem.order_rows = [...(existingItem.order_rows || []), ...item.stored_rows];
			recalculateItem(existingItem);

			// Update cache incrementally (new values - old values)
			// Use rounded price_list_rate for subtotal to match ERPNext
			const priceListRate = existingItem.price_list_rate || existingItem.rate;
			_cachedSubtotal.value +=
				roundCurrency(existingItem.quantity * roundCurrency(priceListRate)) - oldAmount;
			_cachedTotalTax.value += (existingItem.tax_amount || 0) - oldTax;
			_cachedTotalDiscount.value += (existingItem.discount_amount || 0) - oldDiscount;
		} else {
			const newItem = {
				item_code: item.item_code,
				item_name: item.item_name,
				rate: item.rate || item.price_list_rate || 0,
				price_list_rate: item.price_list_rate || item.rate || 0,
				quantity: quantity,
				discount_amount: 0,
				discount_percentage: 0,
				//// Neoffice — the terms of the line this one extends: the rate set by hand and the discount in percent
				//// (NeoResto lot 1, task 22, fix round 2).
				...(carriesPriceTerms ? carriedPriceTerms(item) : {}),
				tax_amount: 0,
				amount: quantity * (item.rate || item.price_list_rate || 0),
				stock_qty: item.stock_qty || 0,
				image: item.image,
				//// Neoffice — a restaurant card item can be given a colour instead of a photo, and the cart
				//// thumbnail paints that colour rather than upstream's grey placeholder, so the value has to
				//// ride from the card click into the cart line (983130d3, 2026-03-25 "cart color thumbnails,
				//// image upload, and card item color propagation").
				//// cart color thumbnails, image upload, and card item color propagation — 983130d
				custom_color: item.custom_color,
				//// Neoffice — upstream copied uom, stock_uom and conversion_factor as the source gave them, and
				//// a source that knew only some of them (a restaurant card entry, a menu course, an order read
				//// back from the server) made a line the edit dialog could not read: « Nos » in its header and
				//// an empty unit select. The missing part is derived from the rest, never invented, and
				//// item_uoms (below) comes with it (NeoResto lot 1, task 22).
				...unitsOf(item),
				warehouse: item.warehouse,
				actual_batch_qty: item.actual_batch_qty || 0,
				has_batch_no: item.has_batch_no || 0,
				has_serial_no: item.has_serial_no || 0,
				batch_no: item.batch_no,
				batch_expiry_date: item.batch_expiry_date, // Cart meta row only, not sent to the server
				serial_no: item.serial_no,
				//// Neoffice — item_uoms, the line's other units, now comes with its uom and stock_uom from unitsOf (above).
				// Add item_group and brand for offer eligibility checking
				item_group: item.item_group,
				brand: item.brand,
				// Resolved barcode flag - prevents editing qty/uom/rate for weighted/priced barcodes
				is_resolved_barcode: item.is_resolved_barcode || false,
				// Stock validation fields — needed for qty increase checks in cart
				// Prefer Bin qty (original_stock). Grid actual_qty is remaining after cart reserve.
				actual_qty: item.original_stock ?? item.actual_qty ?? 0,
				original_stock: item.original_stock ?? item.actual_qty ?? 0,
				is_stock_item: item.is_stock_item ?? 1,
				is_bundle: item.is_bundle || false,
				allow_negative_stock: item.allow_negative_stock || 0,
				//// Neoffice — restaurant fields carried on the cart line itself. Upstream has no table
				//// service, so a line reloaded from a table's server draft lost its modifiers, its free-text
				//// instruction, the station that has to cook it and the KDS state it had already reached — a
				//// dish already marked Ready fell back to Pending when the table was re-validated (2f0b4b8f,
				//// 2026-03-21; f3e620c2, 2026-03-22 "preserve item kds_status on re-validation"; the modifier
				//// fields come from 4df0caf1, 2026-03-21, Phase 4A).
				//// table draft loading fails silently due to async clearCart race — 2f0b4b8 + f3e620c (+1 more)
				// Restaurant fields
				posa_special_instructions: item.posa_special_instructions || "",
				posa_item_modifiers: item.posa_item_modifiers || "",
				preparation_station: item.preparation_station || "",
				kds_status: item.kds_status || "",
				//// Neoffice — the course the line belongs to (NeoResto lot 1, service families): from the article's group, or the
				//// waiter's choice for this line, or the order read back from the server.
				service_family: item.service_family || "",
				//// Neoffice — the group of the lines of one guest's menu: the cart and the note show them as one line (gastro menus, layer 1, 13.12.2026)
				menu_group: item.menu_group || "",
				//// Neoffice — what this dish of a guest's menu costs more than the menu (gastro menus, layer 3, 13.12.2026)
				menu_supplement: item.menu_supplement || 0,
				//// Neoffice — whether the line left ahead of its course (the kitchen prepares ahead) and when the room called it (NeoResto lot 1, the service rhythm, Daniel, 01.11):
				//// the cart names the next course to call from them. The server stamps the call; the cart only reads it.
				kds_ahead: item.kds_ahead ? 1 : 0,
				kds_called_at: item.kds_called_at || null,
				//// Neoffice — the rows of the table's order this line stands for (utils/sharedOrder.js). Given by whoever reads the order (`stored_rows`), never copied from a line of the cart:
				//// a unit added from a line is a line of its own
				...(item.stored_rows?.length ? { order_rows: [...item.stored_rows] } : {}),
				_modifiers_applied: item._modifiers_applied || 0,
				// Optional item-level Sales Person (commission attribution)
				sales_person: item.sales_person || null,
				sales_person_name: item.sales_person_name || null,
				//// Neoffice — what the cart line says of its price when it could not be what the till is set to (an appointment collected at the announced price, offline, with none kept): a note under the line
				...(item.price_note ? { price_note: item.price_note } : {}),
				//// Neoffice — the most a unit of the line may cost, what was announced at booking (utils/announcedPrice.js)
				...(item.announced_price != null ? { announced_price: item.announced_price } : {}),
				//// Neoffice — the person was given by the head of the cart, not chosen for this line (see askTheKindOf in the cart store)
				...(item.sales_person_posed ? { sales_person_posed: true } : {}),
				//// Neoffice — the item's VAT maps for this till as the server sends them (pos_next.api.items): for the
				//// till's own tax category, and for a takeaway order (null where the till has no takeaway rule). An item
				//// read from the offline cache may carry another till's: only this till's are taken (vatMapsFor).
				item_tax_rate: vatMapsFor(item, posProfile.value)?.item_tax_rate,
				takeaway_item_tax_rate: vatMapsFor(item, posProfile.value)?.takeaway_item_tax_rate,
			};
			invoiceItems.value.push(newItem);
			//// Neoffice — a line that comes offered (a table's draft, a held cart) stays offered: its flag, its list
			//// price, 100 % off (task 24). Nothing for a paid line.
			Object.assign(newItem, offeredLineFields(item));
			//// Neoffice — a line that comes paid by a package (a held cart) stays so: its package, its words, 100 % off (G11, voie 1).
			if (item.customer_package) {
				Object.assign(newItem, {
					customer_package: item.customer_package,
					package_label: item.package_label || null,
					package_remaining: item.package_remaining ?? null,
					//// Neoffice — whose package it is: the line gives it back when the ticket goes to somebody else (posCart.setCustomer)
					package_customer: item.package_customer || null,
					discount_percentage: 100,
				});
			}
			// Recalculate the newly added item to apply taxes
			recalculateItem(newItem);

			// Update cache incrementally (add new item values)
			// Use rounded price_list_rate for subtotal to match ERPNext
			const priceListRate = newItem.price_list_rate || newItem.rate;
			_cachedSubtotal.value += roundCurrency(
				newItem.quantity * roundCurrency(priceListRate)
			);
			_cachedTotalTax.value += newItem.tax_amount || 0;
			_cachedTotalDiscount.value += newItem.discount_amount || 0;
			//// Neoffice — a line that comes without its VAT maps reads them from the item cache (takeTaxMapsFromCache).
			if (newItem.item_tax_rate == null) takeTaxMapsFromCache(newItem);
		}
	}

	/**
	 * Removes an item from the invoice
	 * @param {string} itemCode - The item code to remove
	 * @param {string|null} uom - Optional UOM to match when same item exists with different UOMs.
	 *                            If provided, only removes the item with matching item_code AND uom.
	 *                            If null, removes the first item matching item_code.
	 */
	//// Neoffice — the signature changed: removeItem(itemCode) became removeItem(itemOrCode), so a
	//// caller can hand over the cart ROW itself. Upstream removed by item_code and filtered every
	//// matching row out of the array, deleting all the identical dishes at once — data loss as
	//// soon as the same item sits twice with different modifiers (7e1376a3, 2026-03-31 "modifier
	//// dialog opens correct item (findLast), remove deletes only one item (by ref)"). The JSDoc
	//// just above still describes upstream's string-only itemCode parameter.
	//// modifier dialog opens correct item (findLast), remove deletes only on… — 7e1376a
	function removeItem(itemOrCode, uom = null) {
		// Accept either an item object reference or item_code string
		let itemToRemove;
		//// Neoffice — upstream removeItem takes an item_code and then FILTERS every row that
		//// matches it, so deleting one dish deleted all the identical ones. In restaurant mode
		//// the same item ordered twice with different modifiers is deliberately two lines, so
		//// that is data loss. It now also accepts the row object itself and splices that single
		//// row by identity (7e1376a3, 2026-03-31 "modifier dialog opens correct item
		//// (findLast), remove deletes only one item (by ref)").
		if (typeof itemOrCode === "object" && itemOrCode !== null) {
			// Direct object reference — find exact match by identity
			//// Neoffice — the cart shows copies of its lines (nestFreeRows): follow a copy back to its
			//// row (utils/cartRow.js), or the line would not be found and stay (osiris, 30.10.2026).
			itemToRemove = cartRowOf(itemOrCode);
		} else if (uom) {
			itemToRemove = invoiceItems.value.find(
				//// Neoffice — same rewrite (7e1376a3): the parameter is itemOrCode now, not itemCode. And a code names the
				//// paid line, never an offered row (task 24): the stepper going down to 0 removes the line it shows.
				(i) => i.item_code === itemOrCode && i.uom === uom && !isOfferedRow(i)
			);
		} else {
			//// Neoffice — same rewrite (7e1376a3): the parameter is itemOrCode now, not itemCode; never an offered row (task 24).
			itemToRemove = invoiceItems.value.find((i) => i.item_code === itemOrCode && !isOfferedRow(i));
		}

		//// Neoffice — a line that is not in the cart changes nothing: the totals' running sums below were
		//// lowered before the splice looked for the line, so an unknown line took its amount off the totals.
		const removeAt = itemToRemove ? invoiceItems.value.indexOf(itemToRemove) : -1;
		if (removeAt >= 0) {
			//// optimize invoice totals and item catalog loading — 368754f
			// Update cache incrementally (subtract removed item values)
			const isManuallyEdited = itemToRemove.is_rate_manually_edited === 1;
			//// Neoffice — Biome reformat only, no behaviour change: upstream's one-line ternary re-wrapped
			//// and its redundant parentheses dropped (458d81a9, 2026-03-20). The effective-rate logic
			//// itself is upstream's (368754f3, 2025-10-12, before the fork point) — the legacy line above
			//// names that commit but does not mark a divergence. Re-run `biome check --write` on
			//// upstream's file at the next merge rather than resolving this hunk by hand.
			const effectiveRate = isManuallyEdited
				? itemToRemove.rate
				: itemToRemove.price_list_rate || itemToRemove.rate;
			_cachedSubtotal.value -= roundCurrency(
				itemToRemove.quantity * roundCurrency(effectiveRate)
			);
			_cachedTotalTax.value -= itemToRemove.tax_amount || 0;
			_cachedTotalDiscount.value -= itemToRemove.discount_amount || 0;

			// Return serial numbers back to cache if item has serials
			if (itemToRemove.serial_no && itemToRemove.has_serial_no) {
				//// Neoffice — serials are returned using the row's OWN item_code: the caller may have
				//// passed the row object, in which case the old parameter was not a code at all
				//// (7e1376a3, 2026-03-31).
				serialStore.returnSerials(itemToRemove.item_code, itemToRemove.serial_no);
			}

			//// Neoffice — splice the one row that was found instead of filtering the array by
			//// item_code, which wiped every line of the same dish (7e1376a3, 2026-03-31).
			// Remove only this exact item (by reference, not by item_code)
			//// Neoffice — the index is looked up once, before the totals move (above).
			invoiceItems.value.splice(removeAt, 1);
			handOnMenuPrice(itemToRemove);
			//// Neoffice — noted after the price is handed on (see noteMenuDishTakenOff)
			noteMenuDishTakenOff(itemToRemove);
		}
	}

	//// Neoffice — one line of a guest's menu carries its price (gastro menus). Removing that line took the whole price off the
	//// ticket and left the other dishes at 0 (tester, 14.12.2026): the price goes to the next dish of the same menu, and falls
	//// with the last one.
	function handOnMenuPrice(removed) {
		if (!removed?.menu_group) return;
		const price = menuPriceOn(removed);
		if (price <= 0) return;
		const heir = invoiceItems.value.find((line) => line.menu_group === removed.menu_group && !line.is_free_item);
		if (heir) changeMenuRate(heir, price);
	}

	//// Neoffice — adds to (or takes from) the unit price of a line of a menu, the cached totals with it
	function changeMenuRate(line, delta) {
		const before = line.is_rate_manually_edited === 1 ? line.rate : line.price_list_rate || line.rate;
		const oldAmount = roundCurrency(line.quantity * roundCurrency(before));
		const oldTax = line.tax_amount || 0;
		const oldDiscount = line.discount_amount || 0;

		const after = roundCurrency((Number(before) || 0) + delta);
		line.price_list_rate = after;
		line.rate = after;
		recalculateItem(line);

		_cachedSubtotal.value += roundCurrency(line.quantity * after) - oldAmount;
		_cachedTotalTax.value += (line.tax_amount || 0) - oldTax;
		_cachedTotalDiscount.value += (line.discount_amount || 0) - oldDiscount;
	}

	//// Neoffice — what a menu dish leaves behind when it is taken off: a restaurant may want the waiter asked about the price
	//// (Restaurant.menu_dish_removal, 14.12.2026). Noted while other dishes of the menu remain and it still has a price.
	const menuDishTakenOff = ref(null);

	function menuPriceLineOf(group) {
		return invoiceItems.value.find(
			(line) => line.menu_group === group && !line.is_free_item && menuPriceOn(line) > 0
		);
	}

	function noteMenuDishTakenOff(removed) {
		if (!removed?.menu_group) return;
		const carrier = menuPriceLineOf(removed.menu_group);
		if (!carrier) return;
		menuDishTakenOff.value = {
			group: removed.menu_group,
			itemCode: removed.item_code,
			itemName: removed.item_name,
			menuName: menuTitleOf(removed),
			price: menuPriceOn(carrier),
		};
	}

	//// Neoffice — takes an amount off what is left of the price of a menu, never more than it
	function takeOffMenuPrice(group, amount) {
		const carrier = menuPriceLineOf(group);
		if (!carrier) return;
		const off = Math.min(Number(amount) || 0, menuPriceOn(carrier));
		if (off > 0) changeMenuRate(carrier, -off);
	}

	/**
	 * Updates the quantity of an item in the invoice
	 * @param {string} itemCode - The item code to update
	 * @param {number} quantity - The new quantity value
	 * @param {string|null} uom - Optional UOM to match when same item exists with different UOMs.
	 *                            If provided, only updates the item with matching item_code AND uom.
	 *                            If null, updates the first item matching item_code.
	 * @param {Object|null} [row] - //// Neoffice — the exact line to update, when the caller has it (NeoResto lot 1, task 22, fix round 1)
	 */
	function updateItemQuantity(itemCode, quantity, uom = null, row = null) {
		let item;
		//// Neoffice — the row the caller means, when it hands it over: the same dish can sit twice in a table's
		//// cart (the line the kitchen has and the line that waits), and the first of them is not always the one
		//// whose stepper was pressed (NeoResto lot 1, task 22, fix round 1).
		if (row && invoiceItems.value.indexOf(row) >= 0) {
			item = row;
		} else if (uom) {
			//// Neoffice — the stepper's quantity is the paid line's, never an offered row's (task 24).
			item = invoiceItems.value.find(
				(i) => i.item_code === itemCode && i.uom === uom && !i.is_free_item && !isOfferedRow(i)
			);
		} else {
			//// Neoffice — the paid line's, never an offered row's (task 24).
			item = invoiceItems.value.find((i) => i.item_code === itemCode && !i.is_free_item && !isOfferedRow(i));
		}

		if (item) {
			// Store old values before update for incremental cache adjustment
			// Use effective rate (manually edited rate or price_list_rate)
			const isManuallyEdited = item.is_rate_manually_edited === 1;
			//// Neoffice — Biome formatter pass shipped with the de-branding commit: line reflow,
			//// double quotes, trailing commas, Number.parseInt over the global. No behaviour
			//// change anywhere in this file — at the next upstream merge take upstream's version
			//// wholesale and re-run the formatter, do not hand-merge these hunks
			//// (458d81a9, 2026-03-20 "remove BrainWise branding, add restaurant mode, and code
			//// formatting").
			const effectiveRate = isManuallyEdited ? item.rate : item.price_list_rate || item.rate;
			const oldAmount = roundCurrency(item.quantity * roundCurrency(effectiveRate));
			const oldTax = item.tax_amount || 0;
			const oldDiscount = item.discount_amount || 0;
			const oldQuantity = item.quantity;

			const newQuantity = Number.parseFloat(quantity) || 1;

			// Handle serial number items - adjust serials when quantity changes
			if (item.has_serial_no && item.serial_no) {
				const serialList = item.serial_no.split("\n").filter((s) => s.trim());

				if (newQuantity < oldQuantity) {
					// Quantity decreased - return excess serials to cache
					const serialsToReturn = serialList.slice(newQuantity);
					const serialsToKeep = serialList.slice(0, newQuantity);

					if (serialsToReturn.length > 0) {
						serialStore.returnSerials(itemCode, serialsToReturn);
						item.serial_no = serialsToKeep.join("\n");
					}
				}
				// Note: Increasing quantity for serial items requires selecting new serials
				// which should be handled by reopening the serial dialog
			}

			item.quantity = newQuantity;
			recalculateItem(item);

			// Update cache incrementally (new values - old values)
			// Use effective rate for manually edited items
			_cachedSubtotal.value +=
				roundCurrency(item.quantity * roundCurrency(effectiveRate)) - oldAmount;
			_cachedTotalTax.value += (item.tax_amount || 0) - oldTax;
			_cachedTotalDiscount.value += (item.discount_amount || 0) - oldDiscount;
		}
	}

	function updateItemRate(itemCode, rate, isManualEdit = false) {
		const item = invoiceItems.value.find((i) => i.item_code === itemCode);
		if (item) {
			// Store old values before update for incremental cache adjustment
			// Use effective rate (manually edited rate or price_list_rate)
			const wasManuallyEdited = item.is_rate_manually_edited === 1;
			//// Neoffice — same Biome pass (458d81a9): reflow only, no behaviour change.
			const oldEffectiveRate = wasManuallyEdited
				? item.rate
				: item.price_list_rate || item.rate;
			const oldAmount = roundCurrency(item.quantity * roundCurrency(oldEffectiveRate));
			const oldTax = item.tax_amount || 0;
			const oldDiscount = item.discount_amount || 0;

			const newRate = Number.parseFloat(rate) || 0;

			// Update rate but PRESERVE price_list_rate (original catalog price)
			// This maintains auditability - we can always see the original price
			item.rate = newRate;
			// price_list_rate is NOT updated - it remains the original catalog price

			// Track manual rate edits for audit purposes
			const originalPriceListRate = item.price_list_rate || oldEffectiveRate;
			if (isManualEdit && newRate !== originalPriceListRate) {
				item.is_rate_manually_edited = 1;
				item.original_rate = originalPriceListRate;
			}

			recalculateItem(item);

			// Update cache incrementally (new values - old values)
			// Use the new rate for manually edited items
			const isNowManuallyEdited = item.is_rate_manually_edited === 1;
			//// Neoffice — same Biome pass (458d81a9): reflow only, no behaviour change.
			const newEffectiveRate = isNowManuallyEdited
				? item.rate
				: item.price_list_rate || item.rate;
			//// Neoffice — same Biome pass (458d81a9): reflow only, no behaviour change.
			_cachedSubtotal.value +=
				roundCurrency(item.quantity * roundCurrency(newEffectiveRate)) - oldAmount;
			_cachedTotalTax.value += (item.tax_amount || 0) - oldTax;
			_cachedTotalDiscount.value += (item.discount_amount || 0) - oldDiscount;
		}
	}

	function updateItemDiscount(itemCode, discountPercentage) {
		const item = invoiceItems.value.find((i) => i.item_code === itemCode);
		if (item) {
			// Validate discount percentage (0-100)
			let validDiscount = Number.parseFloat(discountPercentage) || 0;
			if (validDiscount < 0) validDiscount = 0;
			if (validDiscount > 100) validDiscount = 100;

			// Store old values before update for incremental cache adjustment
			// Use effective rate (manually edited rate or price_list_rate)
			const isManuallyEdited = item.is_rate_manually_edited === 1;
			//// Neoffice — same Biome pass (458d81a9): reflow only, no behaviour change.
			const effectiveRate = isManuallyEdited ? item.rate : item.price_list_rate || item.rate;
			const oldAmount = roundCurrency(item.quantity * roundCurrency(effectiveRate));
			const oldTax = item.tax_amount || 0;
			const oldDiscount = item.discount_amount || 0;

			item.discount_percentage = validDiscount;
			item.discount_amount = 0; // Let recalculateItem compute it
			recalculateItem(item);

			// Update cache incrementally (new values - old values)
			// Use effective rate for manually edited items
			_cachedSubtotal.value +=
				roundCurrency(item.quantity * roundCurrency(effectiveRate)) - oldAmount;
			_cachedTotalTax.value += (item.tax_amount || 0) - oldTax;
			_cachedTotalDiscount.value += (item.discount_amount || 0) - oldDiscount;
		}
	}

	function calculateDiscountAmount(discount, baseAmount = null) {
		/**
		 * ⭐ SINGLE SOURCE OF TRUTH FOR ALL DISCOUNT CALCULATIONS ⭐
		 *
		 * This function centralizes discount calculation logic.
		 * All components should use this for consistency.
		 *
		 * IMPORTANT: Discounts are ALWAYS calculated on SUBTOTAL (before tax)
		 * This ensures tax is applied AFTER discount, which is the correct order.
		 *
		 * Calculation Order:
		 * 1. Subtotal (item total)
		 * 2. - Discount (calculated here)
		 * 3. = Net Amount
		 * 4. + Tax (on net amount)
		 * 5. = Grand Total
		 *
		 * @param {Object} discount - { percentage, amount, offer }
		 * @param {Number} baseAmount - Base amount to calculate on (defaults to subtotal)
		 * @returns {Number} Calculated discount amount
		 */
		if (!discount) return 0;

		const base = baseAmount !== null ? baseAmount : subtotal.value;

		if (discount.percentage > 0) {
			// Percentage discount on SUBTOTAL (before tax)
			return roundCurrency((base * discount.percentage) / 100);
		} else if (discount.amount > 0) {
			// Fixed amount discount
			return roundCurrency(discount.amount);
		}

		return 0;
	}

	function applyDiscount(discount) {
		/**
		 * Apply discount as Additional Discount (grand total level)
		 * This prevents conflicts with item-level pricing rules
		 * @param {Object} discount - { percentage, amount, name, code, apply_on }
		 */
		if (!discount) return;

		// Store coupon code for tracking
		couponCode.value = discount.code || discount.name;

		const baseAmount =
			typeof discount.base_amount === "number" ? discount.base_amount : subtotal.value;

		// Use centralized calculation to handle percentage/amount and clamping
		let discountAmount = calculateDiscountAmount(discount, baseAmount);

		// Clamp discount to the same base the coupon was calculated against
		if (discountAmount > baseAmount) {
			discountAmount = baseAmount;
		}

		// Ensure non-negative
		if (discountAmount < 0) {
			discountAmount = 0;
		}

		// Apply discount as Additional Discount on grand total
		// This preserves item-level pricing rules while applying coupon discount
		additionalDiscount.value = discountAmount;
		couponTakesMoney.value = discountAmount > 0; //// Neoffice — see it above
		couponIsACard.value = Boolean(discount.isGiftCard);

		// Rebuild cache after applying additional discount
		rebuildIncrementalCache();
	}

	function removeDiscount() {
		/**
		 * Remove additional discount (coupon discount)
		 */
		// Clear additional discount
		additionalDiscount.value = 0;

		// Clear coupon code
		couponCode.value = null;
		couponIsACard.value = false; //// Neoffice — see it above

		// Rebuild cache after removing discount
		rebuildIncrementalCache();
	}

	//// Neoffice — the invoice's taxes and totals, as ERPNext computes them (NeoResto lot 1, tasks 10-11, Ruling 70: the
	//// screen, the provisional ticket and the receipt printed offline equal the submitted invoice, to the cent). Upstream
	//// added up the rates of the till's tax rows and taxed every line at that one rate (calculateTotalTaxRate, removed
	//// here), each line rounded on its own and before the header discount: no item's own rate was ever read, a Swiss till
	//// laid out item by item (its rows at 0, each item's template giving 8.1 % or 2.6 %) showed no VAT at all, and the
	//// sum of rounded lines could be a cent or two away from the invoice. invoiceTotals runs ERPNext's own computation
	//// (utils/invoiceTaxes.js) on the rows the till sends: each row's rate replaced by the item's own rate for its account
	//// (its VAT map, the takeaway one while the cart is a takeaway order), each line's net rounded, each tax row rounded
	//// once over the cart, the header discount spread over the nets, an inclusive price kept as it is.

	//// Neoffice — the line's VAT map in effect: its takeaway map while the cart is a takeaway order (null where the till
	//// has no takeaway rule), else its own; none (null) leaves the till's rows at their rates, as ERPNext does.
	function itemTaxRateOf(item) {
		const takeaway = isTakeaway.value ? item.takeaway_item_tax_rate : null;
		return takeaway != null ? takeaway : (item.item_tax_rate ?? null);
	}

	//// Neoffice — the tax rows as the invoice holds them: POS Settings' tax_inclusive puts every row but an « Actual » one
	//// inside the price, whatever the template says (sales_invoice_hooks.apply_tax_inclusive).
	const invoiceTaxRows = computed(() =>
		(taxRules.value || []).map((row) => ({
			...row,
			included_in_print_rate: taxInclusive.value && row.charge_type !== "Actual" ? 1 : 0,
		}))
	);

	//// Neoffice — what the header discount applies to: the POS Profile's choice, which ERPNext gives the invoice
	//// (set_pos_fields), else its own default. The payloads carry it, so that the server computes what the till shows.
	const applyDiscountOn = computed(
		() => shiftState.value?.pos_profile?.apply_discount_on || "Grand Total"
	);

	//// Neoffice — a cart line as the till sends it (formatItemsForSubmission), with its VAT map in effect.
	function invoiceRowOf(item) {
		return {
			rate: item.is_free_item ? 0 : computeBackendRate(item),
			price_list_rate: item.is_free_item ? 0 : roundCurrency(item.price_list_rate || item.rate),
			discount_percentage: roundCurrency(item.discount_percentage || 0),
			discount_amount: roundCurrency(item.discount_amount || 0),
			pricing_rules: stringifyPricingRules(item.pricing_rules),
			//// Neoffice — held at the price announced: sent at that rate, without the offer that left it dearer (formatItemsForSubmission)
			...(isHeldAtTheAnnouncedPrice(item) ? { pricing_rules: "" } : {}),
			...(takesThePlaceOfTheOffers(item) ? { pricing_rules: "" } : {}), //// Neoffice — idem (formatItemsForSubmission)
			qty: item.quantity || item.qty || 1,
			item_tax_rate: itemTaxRateOf(item),
			//// Neoffice — a line at the fixed price of an offer is sent without its percentage (formatItemsForSubmission): the invoice keeps the rate it is given
			...(isAtAFixedPrice(item) ? { discount_percentage: 0, discount_amount: 0 } : {}),
		};
	}

	//// Neoffice — the invoice the cart will be: ERPNext's taxes and totals of the rows the till sends.
	const invoiceTotals = computed(() =>
		calculateTaxesAndTotals({
			items: invoiceItems.value.map(invoiceRowOf),
			taxes: invoiceTaxRows.value,
			discountAmount: effectiveHeaderDiscount.value || 0,
			applyDiscountOn: applyDiscountOn.value,
			roundRowWiseTax: getPrecision().round_row_wise_tax,
		})
	);

	//// Neoffice — what a gift card may cover: the amount due BEFORE the coupon or the manual discount, VAT included. A card is
	//// money already paid, so it pays the VAT of the sale as well; the coupon dialog capped it on the grand total minus the tax,
	//// and a card worth more than the sale left the VAT of the sale to pay (a 150.00 card on a 76.60 sale left 5.75, the VAT
	//// rounded to the 0.05). A rule's header discount stays in the figure (it comes first, and a coupon is not combined with
	//// it). ERPNext cannot take a discount above the base it is applied on: a POS Profile that applies it on the net total
	//// keeps the card under the net total. Not rounded to the 0.05 of the cash: the card pays the invoice's grand total to the
	//// cent and nothing stays to collect.
	const amountDueBeforeAdditionalDiscount = computed(() => {
		const totals = calculateTaxesAndTotals({
			items: invoiceItems.value.map(invoiceRowOf),
			taxes: invoiceTaxRows.value,
			discountAmount: bypassRuleDiscount.value ? 0 : ruleHeaderDiscount.value || 0,
			applyDiscountOn: applyDiscountOn.value,
			roundRowWiseTax: getPrecision().round_row_wise_tax,
		});
		return roundCurrency(applyDiscountOn.value === "Net Total" ? totals.net_total : totals.grand_total);
	});

	//// Neoffice — the same amount without the VAT: what a « Net Total » percentage coupon is read against (maintenance#4038).
	const netDueBeforeAdditionalDiscount = computed(() => {
		const totals = calculateTaxesAndTotals({
			items: invoiceItems.value.map(invoiceRowOf),
			taxes: invoiceTaxRows.value,
			discountAmount: bypassRuleDiscount.value ? 0 : ruleHeaderDiscount.value || 0,
			applyDiscountOn: applyDiscountOn.value,
			roundRowWiseTax: getPrecision().round_row_wise_tax,
		});
		return roundCurrency(totals.grand_total - totals.total_taxes_and_charges);
	});

	//// Neoffice — what the cart owes before any header discount (a rule's, a card's, the cashier's), on the base the discount is
	//// applied on: the most a header discount can take (effectiveHeaderDiscount).
	const amountDueBeforeAnyHeaderDiscount = computed(() => {
		const totals = calculateTaxesAndTotals({
			items: invoiceItems.value.map(invoiceRowOf),
			taxes: invoiceTaxRows.value,
			discountAmount: 0,
			applyDiscountOn: applyDiscountOn.value,
			roundRowWiseTax: getPrecision().round_row_wise_tax,
		});
		return roundCurrency(applyDiscountOn.value === "Net Total" ? totals.net_total : totals.grand_total);
	});

	//// Neoffice — one line alone through the same computation: its amount, net and VAT, which the line shows. The cart's
	//// totals are invoiceTotals', where the header discount is spread and each tax row rounded once.
	function lineTotals(item) {
		const alone = calculateTaxesAndTotals({
			items: [invoiceRowOf(item)],
			taxes: invoiceTaxRows.value,
			roundRowWiseTax: getPrecision().round_row_wise_tax,
		});
		const [line] = alone.items;
		return { amount: line.amount, net_amount: line.net_amount, tax_amount: alone.total_taxes_and_charges };
	}

	//// Neoffice — the cart's VAT per account, as the invoice's tax rows hold it after the header discount.
	const taxesByAccount = computed(() => {
		const accounts = [];
		for (const tax of invoiceTotals.value.taxes) {
			const seen = accounts.find((row) => row.account_head === tax.account_head);
			if (seen) {
				seen.tax_amount = roundCurrency(seen.tax_amount + tax.tax_amount_after_discount_amount);
			} else {
				accounts.push({
					account_head: tax.account_head,
					description: tax.description,
					tax_amount: tax.tax_amount_after_discount_amount,
				});
			}
		}
		//// Neoffice — in the order of the till's tax rows, the invoice's.
		return accounts;
	});

	//// Neoffice — tax every line again: the order turned to take away, or back.
	function retaxAllItems() {
		for (const item of invoiceItems.value) recalculateItem(item);
		rebuildIncrementalCache();
	}

	//// Neoffice — whatever turns the order to take away (posCart's $patch, its clearCart), the lines follow at once.
	watch(isTakeaway, retaxAllItems, { flush: "sync" });

	//// Neoffice — a line that comes without its VAT maps (a dish of the restaurant's card, a guest's order reloaded from
	//// the server) reads them from the item cache, where the catalogue the till caches keeps them by till
	//// (utils/offline/vatMaps.js), and is taxed again. Until then, and for an item the cache does not hold for this till,
	//// it keeps the till's own rates.
	async function takeTaxMapsFromCache(line) {
		let cached = null;
		try {
			cached = await getCachedItem(line.item_code);
		} catch {
			return;
		}
		const maps = cached ? vatMapsFor(cached, posProfile.value) : null;
		if (!maps) return;
		// The line as the cart holds it (reactive), if it is still there and still without its maps
		const row = invoiceItems.value.find((item) => toRaw(item) === toRaw(line));
		if (!row || row.item_tax_rate != null) return;
		row.item_tax_rate = maps.item_tax_rate;
		row.takeaway_item_tax_rate = maps.takeaway_item_tax_rate;
		recalculateItem(row);
		rebuildIncrementalCache();
	}

	function rebuildIncrementalCache() {
		/**
		 * Rebuild cache from scratch - used when bulk operations modify all items
		 * (e.g., loading tax rules, applying discounts to all items)
		 */
		_cachedSubtotal.value = 0;
		_cachedTotalTax.value = 0;
		_cachedTotalDiscount.value = 0;

		for (const item of invoiceItems.value) {
			// Use manually edited rate if set, otherwise use price_list_rate
			const isManuallyEdited = item.is_rate_manually_edited === 1;
			//// Neoffice — same Biome pass (458d81a9): reflow only, no behaviour change.
			const effectiveRate = isManuallyEdited ? item.rate : item.price_list_rate || item.rate;
			_cachedSubtotal.value += roundCurrency(item.quantity * roundCurrency(effectiveRate));
			_cachedTotalTax.value += item.tax_amount || 0;
			_cachedTotalDiscount.value += item.discount_amount || 0;
		}

		_cachedTotalPaid.value = 0;
		for (const payment of payments.value) {
			_cachedTotalPaid.value += payment.amount || 0;
		}
	}

	/**
	 * Recalculates all pricing fields for an invoice item.
	 *
	 * This function is the single source of truth for item-level calculations,
	 * ensuring consistency between UI display and backend invoice data.
	 *
	 * Calculation Flow:
	 * 1. Base Amount    = price_list_rate × quantity
	 * 2. Discount       = Applied based on percentage or fixed amount
	 * 3. Net Amount     = Base Amount - Discount (may include/exclude tax)
	 * 4. Tax Amount     = Calculated based on tax_inclusive mode
	 * 5. Final Amount   = Stored in item.amount for backend processing
	 *
	 * Important Design Decisions:
	 * - item.rate always reflects the original list price (price_list_rate)
	 * - Discounts are stored separately (discount_amount, discount_percentage)
	 * - This allows UI to display original prices with clear discount visibility
	 * - Backend receives calculated net rate (amount/quantity) for accurate totals
	 *
	 * Tax Modes:
	 * - Tax Inclusive: Price includes tax. Extract net = gross / (1 + tax_rate)
	 * - Tax Exclusive: Tax added on top. Tax = net × tax_rate
	 *
	 * @param {Object} item - Invoice item object with quantity, rates, and discount fields
	 */
	function recalculateItem(item) {
		// Determine the base unit price
		// If rate was manually edited, use the edited rate; otherwise use price_list_rate
		const isManuallyEdited = item.is_rate_manually_edited === 1;
		//// Neoffice — same Biome pass (458d81a9): reflow only, no behaviour change.
		const effectiveRate = isManuallyEdited ? item.rate : item.price_list_rate || item.rate;
		const roundedRate = roundCurrency(effectiveRate);
		//// Neoffice — an offer at a fixed price, or an amount off taken without the network: its percentage follows the price of the line (utils/fixedOfferPrice.js)
		//// Neoffice — and what they leave never costs more than the price announced at booking (utils/announcedPrice.js)
		letGoOfTheAnnouncedPrice(item);
		followTheFixedPrice(item);
		followTheAmountOff(item);
		holdAtTheAnnouncedPrice(item); //// Neoffice — see above
		const baseAmount = roundCurrency(item.quantity * roundedRate);

		// Calculate discount from either percentage or fixed amount
		// A fixed-amount discount also gets a derived percentage (for display and
		// the payload). Remember that the percentage was derived, so the next
		// recalc (e.g. a qty change) keeps the fixed amount instead of re-reading
		// the stale percentage as a real percentage discount. Any caller that
		// writes a different percentage, or clears the amount, leaves amount mode.
		const amountMode =
			item.discount_mode === "amount" &&
			item.discount_amount > 0 &&
			(!(item.discount_percentage > 0) ||
				item.discount_percentage === item._derived_discount_percentage);
		let discountAmount = 0;
		// Friends & Family (PN-130): the server's line amount is authoritative —
		// a capped line carries an unrounded %, so recomputing would drift.
		const fnfAmount = isManuallyEdited ? null : fnfLockedDiscountAmount(item, baseAmount);
		if (fnfAmount !== null) {
			discountAmount = fnfAmount;
		} else if (!amountMode && item.discount_percentage > 0) {
			//// Neoffice — ours: a percentage is taken on the line's whole amount; upstream's price a unit goes with its recomputed prices
			discountAmount = roundCurrency((baseAmount * item.discount_percentage) / 100);
			// Stacked percentages stop at the line's value (100%), never beyond it.
			if (item.discount_percentage > 100) item.discount_percentage = 100;
			item.discount_mode = "percentage";
			//// Neoffice — no amount was asked for: a percentage is (see the requested amount below).
			item._requested_discount_amount = undefined;
		} else if (item.discount_amount > 0) {
			//// Neoffice — the amount the cashier asked for. The line shows the one the invoice can hold (below), which
			//// the next recalculation must not take for a new request, or a quantity changed back and forth would move
			//// it a cent at a time.
			//// Upstream has the same rule since develop 74d22c81 (requestedDiscountAmount): its function and its field are used.
			discountAmount = roundCurrency(requestedDiscountAmount(item));
			item._requested_discount_amount = discountAmount;
			// Sync percentage when amount is provided directly
			//// Neoffice — from the amount asked for, as upstream: it is what the payload carries, and the percentage
			//// ERPNext recomputes the rate of a line with pricing rules from (invoiceTaxes.invoiceLine), so the line
			//// below is computed with it.
			item.discount_percentage = baseAmount > 0 ? (discountAmount / baseAmount) * 100 : 0;
			item.discount_mode = "amount";
			item._derived_discount_percentage = item.discount_percentage;
		} else {
			item.discount_mode = null;
			//// Neoffice — no discount: nothing asked for either.
			item._requested_discount_amount = undefined;
		}
		// Stacked discounts stop at the line's value (100%), never beyond it.
		if (discountAmount > baseAmount) {
			discountAmount = baseAmount;
			item.discount_percentage = Math.min(item.discount_percentage || 0, 100);
		}

		//// Neoffice — the line as the invoice holds it (NeoResto lot 1, Ruling 70). The till sends a unit rate at the cent,
		//// as ERPNext's rate field holds it (invoiceUnitRate), and ERPNext makes the line of it: amount = rate × quantity,
		//// rounded. Upstream showed its own line (the list price less a rounded discount) and sent a rate rounded apart, a
		//// cent away from it (7 % off 3 × 10.81: 30.16 shown, 30.15 invoiced), and an inclusive till sent the list price
		//// for a rate the cashier had edited. The discount a line shows is now the one its invoice line holds, and the
		//// amount ERPNext's (the price the customer pays on a till whose prices include the tax, as the receipt prints
		//// it; upstream put the net there, which a line now keeps in net_amount). Its VAT is its own (lineTotals); the
		//// cart's VAT and grand total are invoiceTotals'.
		item._invoice_rate = invoiceUnitRate(item, roundedRate, discountAmount);
		const line = lineTotals(item);
		const invoiceDiscount = roundCurrency(baseAmount - line.amount);
		item.discount_amount = invoiceDiscount;
		item._unit_discount_amount = invoiceDiscount;

		// Update item fields with rounded values
		//// Neoffice — the line's VAT and net as the invoice computes them (lineTotals above).
		item.tax_amount = line.tax_amount;
		item.net_amount = line.net_amount;
		// For manually edited rates, preserve the edited rate; otherwise use price_list_rate
		if (!isManuallyEdited) {
			item.rate = effectiveRate; // Preserve original price for display
		}
		// If manually edited, item.rate is already set to the edited value
		item.amount = line.amount;
	}

	//// Neoffice — added function (NeoResto lot 1, Ruling 70): the unit rate the till sends for a line, at the cent like
	//// ERPNext's rate field. A percentage takes ERPNext's own formula (calculate_item_values: list price × (1 − %)), an
	//// amount is spread over the units; a free line is sold at 0.
	function invoiceUnitRate(item, unitPrice, discountAmount) {
		if (item.is_free_item) return 0;
		const qty = item.quantity || item.qty || 1;
		if (item.discount_mode === "percentage" && item.discount_percentage > 0) {
			return roundCurrency(unitPrice * (1 - item.discount_percentage / 100));
		}
		if (discountAmount > 0) return roundCurrency(unitPrice - discountAmount / qty);
		return unitPrice;
	}

	/**
	 * Compute the rate to send to ERPNext based on tax mode.
	 * - Tax-inclusive: gross rate (price - discount, before tax extraction)
	 * - Tax-exclusive: net rate (amount / qty, after discount)
	 */
	function computeBackendRate(item) {
		//// Neoffice — the unit rate recalculateItem worked out for the invoice (invoiceUnitRate), which the line and the
		//// cart's totals are computed from (Ruling 70). Upstream rounded a rate of its own here (list price less the
		//// discount per unit; on a till without tax, the net per unit), a cent away from the line it showed.
		if (item._invoice_rate !== undefined) return item._invoice_rate;
		const qty = item.quantity || item.qty || 1;
		const priceListRate = item.price_list_rate || item.rate || 0;
		const discountAmount = item.discount_amount || 0;

		if (taxInclusive.value) {
			// Gross rate: price minus per-unit discount
			return roundCurrency(priceListRate - discountAmount / qty);
		}
		// Net rate: total amount divided by quantity
		return qty > 0 ? roundCurrency((item.amount || 0) / qty) : item.rate || 0;
	}

	/**
	 * Convert pricing_rules to comma-separated string.
	 * Handles: array, string, or empty value.
	 */
	function stringifyPricingRules(pricingRules) {
		if (!pricingRules) return "";
		if (Array.isArray(pricingRules)) return pricingRules.join(",");
		return String(pricingRules);
	}

	/**
	 * Format cart items for server submission.
	 * Used by both online and offline flows for consistent formatting.
	 *
	 * Legacy carts could mark same-item BOGO only via `free_qty` on the paid line.
	 * Sales Invoice Item has no `free_qty` field — ERPNext expects a second row with
	 * is_free_item=1. When there is no matching dedicated free row, synthesize one.
	 *
	 * @param {Array} items - Raw cart items
	 * @returns {Array} Items formatted for ERPNext Sales Invoice
	 */
	//// Neoffice — `named`: each line says the rows of the table's order it stands for (utils/sharedOrder.js)
	function formatItemsForSubmission(items, { named = false } = {}) {
		const isAppliedCouponLine = (item) =>
			item.discount_source === "coupon" &&
			item.coupon_code &&
			item.coupon_code === couponCode.value;
		const mapRow = (item) => ({
			item_code: item.item_code,
			item_name: item.item_name,
			qty: item.quantity || item.qty || 1,
			rate: item.is_free_item ? 0 : computeBackendRate(item),
			//// Neoffice — same Biome pass (458d81a9): reflow only, no behaviour change.
			price_list_rate: item.is_free_item
				? 0
				: roundCurrency(item.price_list_rate || item.rate),
			uom: item.uom,
			warehouse: item.warehouse,
			batch_no: item.batch_no,
			serial_no: item.serial_no,
			use_serial_batch_fields: item.batch_no || item.serial_no ? 1 : 0,
			conversion_factor: item.conversion_factor || 1,
			//// Neoffice — a line at the fixed price of an offer goes without the percentage it makes: read again at two decimals, 60.00 for a 999.00 article (93.99 %) would be billed 60.04
			discount_percentage: isAtAFixedPrice(item) ? 0 : roundCurrency(item.discount_percentage || 0),
			discount_amount: roundCurrency(item.discount_amount || 0),
			discount_source: item.discount_source || "", //// Neoffice — what gave the discount: the limit of the till holds the one the cashier typed (pos_next/line_discount_limit.py)
			pricing_rules: stringifyPricingRules(item.pricing_rules),
			//// Neoffice — held at the price announced at booking: that price is what gave the discount, not the offer of today that left the line dearer (it is not used up either)
			...(isHeldAtTheAnnouncedPrice(item) ? { pricing_rules: "", discount_source: ANNOUNCED_PRICE } : {}),
			//// Neoffice — sold with a coupon that took the place of the offers: none of them is recorded or used up, and the rate stays the one of the coupon (ERPNext makes it again from a
			//// percentage at two decimals on a line that names a rule) (maintenance#4038)
			...(takesThePlaceOfTheOffers(item) ? { pricing_rules: "" } : {}),
			//// Neoffice — and the line still says the most it may cost: a sale made without the network can be opened again and changed
			...(mostItMayCost(item) === null ? {} : { announced_price: mostItMayCost(item) }),
			// Manual rate edit tracking for audit logging
			is_rate_manually_edited: item.is_rate_manually_edited || 0,
			original_rate: item.original_rate || null,
			is_free_item: item.is_free_item || 0,
			//// Neoffice — an offered row reaches the server flagged (task 24): rate 0, its list price kept, 100 % off.
			posa_is_offered: isOfferedRow(item) ? 1 : 0,
			//// Neoffice — a line paid by a session of a package reaches the server with its package (G11, voie 1): the site refuses at the submission a package line
			//// that is not worth 0.00, of another customer, expired, not covered or with no session left, and counts the session there.
			customer_package: item.customer_package || null,
			//// Neoffice — restaurant fields carried into the submission payload. Upstream has no
			//// table service, so a submitted line lost its modifiers, its free-text instruction, the
			//// station that has to cook it and the KDS state it had already reached — re-validating
			//// a table reset a dish already marked Ready back to Pending (e005b94b Phase 3
			//// preparation stations; 4df0caf1 Phase 4A structured modifiers, both 2026-03-21;
			//// f3e620c2, 2026-03-22 "preserve item kds_status on re-validation").
			posa_special_instructions: item.posa_special_instructions || "",
			posa_item_modifiers: item.posa_item_modifiers || "",
			preparation_station: item.preparation_station || "",
			kds_status: item.kds_status || "",
			//// Neoffice — the lines of one guest's menu travel with their group, so that the stored order, the note and a table opened again show the menu as one line (gastro menus, layer 1, 13.12.2026). Only a line of a menu says it: every other payload is what it was.
			...(item.menu_group ? { menu_group: item.menu_group } : {}),
			//// Neoffice — what the dish costs more than the menu travels with it (gastro menus, layer 3, 13.12.2026)
			...(item.menu_supplement ? { menu_supplement: item.menu_supplement } : {}),
			// Lines discounted by a line-level coupon; posnext_promotions re-checks them on validate.
			posnext_coupon_code: isAppliedCouponLine(item) ? item.coupon_code : null,
			posnext_coupon_discount: isAppliedCouponLine(item)
				? Math.max(
						roundCurrency((item.discount_amount || 0) - preCouponLineDiscount(item)),
						0
				  )
				: 0,
			sales_person: item.sales_person || null,
			//// Neoffice — the shop's share of the line, per unit: the server takes it off the line and prices the sale again with the shop's own functions.
			...shopLineFields(item),
			//// Neoffice — see `named` above
			...(named && item.order_rows?.length ? { order_rows: [...item.order_rows] } : {}),
		});

		const out = [];
		for (const item of items) {
			out.push(mapRow(item));
			const fq = Number.parseFloat(item.free_qty) || 0;
			if (!item.is_free_item && fq > 0) {
				//// Neoffice — ours: a gift of the same article is written as its own free line here
				const u = item.uom || item.stock_uom;
				const hasDedicatedFree = items.some(
					(i) =>
						i.is_free_item &&
						i.item_code === item.item_code &&
						(i.uom || i.stock_uom) === u
				);
				if (!hasDedicatedFree) {
					out.push({
						item_code: item.item_code,
						item_name: item.item_name,
						qty: fq,
						rate: 0,
						price_list_rate: 0,
						uom: item.uom,
						warehouse: item.warehouse,
						batch_no: item.batch_no,
						serial_no: item.serial_no,
						use_serial_batch_fields: item.batch_no || item.serial_no ? 1 : 0,
						conversion_factor: item.conversion_factor || 1,
						discount_percentage: 0,
						discount_amount: 0,
						pricing_rules: stringifyPricingRules(item.pricing_rules),
						is_rate_manually_edited: 0,
						original_rate: null,
						is_free_item: 1,
						// Inherit parent line SP so free rows never block coverage
						sales_person: item.sales_person || null,
					});
				}
			}
		}
		return out;
	}

	function addPayment(payment) {
		const amount = Number.parseFloat(payment.amount) || 0;
		payments.value.push({
			mode_of_payment: payment.mode_of_payment,
			amount: amount,
			type: payment.type,
		});
		// Update cache incrementally
		_cachedTotalPaid.value += amount;
	}

	function removePayment(index) {
		if (payments.value[index]) {
			// Update cache incrementally (subtract removed payment)
			_cachedTotalPaid.value -= payments.value[index].amount || 0;
		}
		payments.value.splice(index, 1);
	}

	function updatePayment(index, amount) {
		if (payments.value[index]) {
			// Store old value before update for incremental cache adjustment
			const oldAmount = payments.value[index].amount || 0;
			const newAmount = Number.parseFloat(amount) || 0;

			payments.value[index].amount = newAmount;

			// Update cache incrementally (new value - old value)
			_cachedTotalPaid.value += newAmount - oldAmount;
		}
	}

	//// Neoffice — kept with `validateCartItemsResource` (see its note): upstream v3.0.0 deleted it.
	async function validateStock() {
		/**
		 * Validate stock availability before submission
		 * Returns array of errors if stock is insufficient
		 */
		// Use toRaw() to ensure we get current, non-reactive values (prevents stale cached quantities)
		const rawItems = toRaw(invoiceItems.value);

		const items = rawItems.map((item) => ({
			item_code: item.item_code,
			qty: item.quantity,
			warehouse: item.warehouse,
			conversion_factor: item.conversion_factor || 1,
			stock_qty: item.quantity * (item.conversion_factor || 1),
			is_stock_item: item.is_stock_item !== false, // default to true
		}));

		try {
			const result = await validateCartItemsResource.submit({
				items: items,
				pos_profile: posProfile.value,
			});
			return result || [];
		} catch (error) {
			console.error("Stock validation error:", error);
			return [];
		}
	}

	function serializeInvoicePayments(rawPayments) {
		return rawPayments
			.filter((payment) => !payment?.is_customer_credit)
			.map((payment) => ({
				mode_of_payment: payment.mode_of_payment,
				amount: payment.amount,
				type: payment.type,
				//// Neoffice — how many notes of another currency this payment is made of, and their rate (asked on 2026-12-21)
				...notesFields(payment),
				//// Neoffice — the payment the terminal took, by its name (PaymentDialog, onTerminalSucceeded): the site gives back that one when the ticket is
				//// brought back, and prints its card mentions. Left out here, it took the latest payment of the same amount (26.12.2026)
				...(payment.card_payment_intent ? { card_payment_intent: payment.card_payment_intent } : {}),
			}));
	}

	function buildCustomerCreditPayload(rawPayments) {
		const creditPayments = rawPayments.filter((payment) => payment?.is_customer_credit);

		if (!creditPayments.length) {
			return {
				invoicePayments: serializeInvoicePayments(rawPayments),
				redeemedCustomerCredit: 0,
				customerCreditDict: [],
			};
		}

		const creditSources = new Map();
		for (const payment of creditPayments) {
			for (const credit of payment.credit_details || []) {
				if (!credit?.type || !credit?.credit_origin) continue;
				const key = `${credit.type}:${credit.credit_origin}`;
				if (!creditSources.has(key)) {
					creditSources.set(key, credit);
				}
			}
		}

		const redeemedCustomerCredit = roundCurrency(
			creditPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
		);

		let remainingCreditToAllocate = redeemedCustomerCredit;
		const customerCreditDict = [];

		for (const credit of creditSources.values()) {
			if (remainingCreditToAllocate <= 0) break;

			const availableCredit = roundCurrency(
				Number(credit.available_credit ?? credit.total_credit ?? 0)
			);
			if (availableCredit <= 0) continue;

			const creditToRedeem = Math.min(availableCredit, remainingCreditToAllocate);
			if (creditToRedeem <= 0) continue;

			customerCreditDict.push({
				...credit,
				credit_to_redeem: roundCurrency(creditToRedeem),
			});
			remainingCreditToAllocate = roundCurrency(remainingCreditToAllocate - creditToRedeem);
		}

		if (remainingCreditToAllocate > 0.01) {
			throw new Error("Unable to allocate the selected customer credit");
		}

		return {
			invoicePayments: serializeInvoicePayments(rawPayments),
			redeemedCustomerCredit,
			customerCreditDict,
		};
	}

	//// Neoffice — not taken: upstream's « Create Only Sales Order » goes with its recomputed prices
	async function saveDraft(targetDoctype = "Sales Invoice") {
		/**
		 * Save invoice as draft (Step 1)
		 * This creates the invoice with docstatus=0
		 */
		// Use toRaw() to ensure we get current, non-reactive values (prevents stale cached quantities)
		//// Neoffice — not taken: upstream's « Create Only Sales Order » goes with its recomputed prices
		const rawItems = toRaw(invoiceItems.value);
		const rawPayments = toRaw(payments.value);
		const { invoicePayments } = buildCustomerCreditPayload(rawPayments);

		const invoiceData = {
			doctype: targetDoctype,
			pos_profile: posProfile.value,
			posa_pos_opening_shift: posOpeningShift.value,
			customer: resolveCustomerName(),
			items: formatItemsForSubmission(rawItems),
			payments: invoicePayments,
			//// Neoffice — the draft payload sends ERPNext's own discount_amount, not upstream's
			//// additional_discount_amount: with the wrong field the gift-card / coupon reduction never
			//// reached the document (b657e65f, 2026-01-30). The value is the EFFECTIVE header discount, so
			//// a transaction-rule discount reaches the draft as well (44ea4e9a, 2026-07-09).
			//// use discount_amount instead of additional_discount_amount for gift ca… — b657e65
			// Document-level discount for coupons and gift cards
			discount_amount: effectiveHeaderDiscount.value || 0,
			coupon_code: codeOfTheSale.value,
			//// Neoffice — ERPNext clears discount_amount on a saved invoice, so a gift card looked
			//// fully spent whatever the ticket was worth and its balance was never restored on
			//// cancel. The amount actually used is persisted in its own field, and the coupon is
			//// upper-cased to match the native Coupon Code we migrated to (56877dce, 2026-01-14
			//// "persist gift card amount used for reliable balance tracking").
			posa_coupon_code: codeOfTheSale.value?.toUpperCase() ?? null,
			posa_gift_card_amount_used: paidByTheCard.value,
			//// Neoffice — what the discount applies to, the basis the till computed the totals on (Ruling 70).
			apply_discount_on: applyDiscountOn.value,
			is_pos: 1,
			update_stock: 1,
			//// Neoffice — what the till says of the shop's discounts: the codes, and the total it showed (the server refuses the sale if it prices them otherwise now).
			...shopSaleFields({
				active: shopActive.value,
				codes: shopCodes.value,
				items: rawItems,
				orderDiscount: shopOrderDiscount.value,
			}),
		};

		if (targetDoctype === "Sales Order") {
			//// Neoffice — not taken: upstream's « Create Only Sales Order » goes with its recomputed prices
			const today = new Date().toISOString().split("T")[0];
			invoiceData.delivery_date = today;
			invoiceData.transaction_date = today;
		}

		const result = await updateInvoiceResource.submit({ data: invoiceData });
		return result?.data || result;
	}

	//// Neoffice — added function (no upstream equivalent), NeoResto lot 1, task 11. What a takeaway sale's payment
	//// carries to the server: the order's flag and number, which give the invoice the takeaway tax category of the till's
	//// restaurant (pos_next.restaurant.takeaway_tax), the very rates its lines were taxed at here. Nothing for a sale on
	//// site. The draft the payment saves first never carries them: a takeaway draft is a kitchen ticket to the kitchen
	//// screen and the takeaway counter, where the payment's own draft would show as a second order.
	function takeawaySaleFields() {
		return isTakeaway.value ? { is_takeaway: 1, takeaway_number: takeawayNumber.value || null } : {};
	}

	/**
	 * The server answered "this sale already exists" (or the recovery check found it). If the cart
	 * was edited after an attempt under this key, that sale may be a different basket than the one
	 * on screen. Returns the error to show when the totals disagree, otherwise null.
	 */
	function mismatchWithExistingSale(existing) {
		if (!submitRequests.edited()) return null;
		const existingTotal = Number(existing?.grand_total);
		if (!Number.isFinite(existingTotal)) return null;
		const cartTotal = grandTotal.value;
		if (Math.abs(roundCurrency(existingTotal) - roundCurrency(cartTotal)) < 0.005) {
			log.warn("An edited cart matched the earlier sale by total", { name: existing.name });
			return null;
		}
		const error = new Error(
			`Invoice ${existing.name} (total ${formatCurrency(
				existingTotal
			)}) was already created from an earlier attempt of this sale, but the cart now totals ${formatCurrency(
				cartTotal
			)}. Check Invoice History. If that invoice is correct, clear the cart. If it is not, cancel it there and press pay again.`
		);
		error.duplicateMismatch = true;
		error.existingInvoice = existing.name;
		return error;
	}

	//// Neoffice — not taken: upstream keeps an unanswered payment in the browser; ours asks the server for the sale by its request key (#2296)
	async function submitInvoice(
		targetDoctype = "Sales Invoice",
		deliveryDate = null,
		writeOffAmount = 0,
		//// Neoffice — two parameters upstream's submitInvoice does not take. Loyalty points redeemed
		//// in the payment dialog and the restaurant tip typed on the terminal are both decided at
		//// payment time, so they have to travel down to submit_invoice or the money is collected and
		//// never posted (104959e6, 2026-03-19 "native loyalty points redemption in POS payment
		//// dialog"; e9d1622a, 2026-03-23 "pass tip_amount through full payment chain"). Upstream's
		//// own two (credit sale, receivable account) follow them.
		loyaltyData = null,
		tipAmount = 0,
		isCreditSale = false,
		receivableAccount = null,
		//// Neoffice — the appointment of a salon this sale collects (its booking), told to the server with the payment: it closes the appointment's time and, for a sale that
		//// was made offline, replaces the appointment's draft (NeoSalon, step 2, lot G4; pos_next.api.appointments.after_a_sale).
		appointment = null,
		//// Neoffice — the day of that appointment: the server reads the cashier's right to it in the day view of that day
		appointmentDate = null,
		//// Neoffice — the cashier keeps what the customer paid online beyond the sale as her credit, because she asked: otherwise the gateway gives it back on her card (voie 4, 19.11.2026)
		keepOnlineSurplusAsCredit = false,
		//// Neoffice — « On the room » (hotel restaurant): the stay the whole sale goes on, `{ reservation }`. The server asks the hotel app, which puts it on the bill.
		roomCharge = null,
		//// Neoffice — the order of the table this payment settles (24.12.2026): looked for on the table alone, one paid at another device was not found, and one moved to another table neither
		paysOrder = null
	) {
		/**
		 * Two-step submission process with mutex protection:
		 * 1. Create/update draft invoice
		 * 2. Validate stock and submit
		 *
		 * The mutex prevents duplicate invoice creation from:
		 * - Rapid double-clicks on payment buttons
		 * - Concurrent submissions from multiple UI interactions
		 * - Credit sales where full amount goes on account
		 *
		 * @param {string} targetDoctype - The document type to create (Sales Invoice or Sales Order)
		 * @param {string|null} deliveryDate - Delivery date for Sales Orders
		 * @param {number} writeOffAmount - Amount to write off (small remaining balances)
		 */
		// Set once the cashier has been told this attempt timed out: the request may still
		// finish later, and must then leave the (possibly new) cart and guard alone.
		const attempt = { abandoned: false, key: null, summary: null };
		return await submitGate
			.run(async () => {
				// Check if already submitting (belt and suspenders with mutex)
				if (isSubmitting.value) {
					log.warn("Invoice submission already in progress, skipping duplicate request");
					return null;
				}

				isSubmitting.value = true;

				try {
					// Step 1: Create invoice draft
					// Use toRaw() to ensure we get current, non-reactive values (prevents stale cached quantities)
					//// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back, and asks for a sale without an answer by its request key (#2296)
					const rawItems = toRaw(invoiceItems.value);
					const rawPayments = toRaw(payments.value);
					const rawSalesTeam = toRaw(salesTeam.value);
					const { invoicePayments, redeemedCustomerCredit, customerCreditDict } =
						buildCustomerCreditPayload(rawPayments);
					//// Neoffice — the payment of a table says what the till read of its order (utils/sharedOrder.js, 24.12.2026): changed at another device since, it is refused, and the
					//// bill is read again before the guest pays
					const read = restaurantTable.value?.name ? orderRead.value : null;
					if (read) nameTheLines(rawItems);
					//// Neoffice — a terminal has already taken the money of this payment: it is not refused, the bill is booked as it was charged and what another device added since stays to be
					//// paid on the table (shared_orders.py)
					const charged = rawPayments.some((payment) => payment?.is_locked);
					//// Neoffice — the money of an order that exists before its payment (a table's, a takeaway's, a phone's cart, an appointment's) goes on it with the booking (25.12.2026): written with
					//// the draft, a payment refused or cut in the middle left the order « already paid » of a sale nobody had booked. What a terminal has taken is on it at once.
					const moneyAtTheBooking =
						targetDoctype === "Sales Invoice" && !charged && Boolean(restaurantTable.value?.name || shopCartInvoice.value);

					const invoiceData = {
						doctype: targetDoctype,
						pos_profile: posProfile.value,
						posa_pos_opening_shift: posOpeningShift.value,
						customer: resolveCustomerName(),
						//// Neoffice — restaurant_table was only ever set by update_invoice (Valider), never by
						//// the submit payload, so the backend could not release the table and it stayed Occupied
						//// after the ticket was paid (45435e47, 2026-03-24 "pass restaurant_table to
						//// submit_invoice via useInvoice").
						restaurant_table: restaurantTable.value?.name || null,
						//// Neoffice — the covers of the table (NeoResto lot 1): the key only when a number is set, never an invalid value
						...coversPayload(restaurantCovers.value),
						//// Neoffice — the beeper handed to the guest (NeoResto, beepers layer 1): the key only when a number is set
						...beeperPayload(restaurantBeeper.value),
						//// Neoffice — the note being paid (NeoResto lot 1, notes): the key only when the table has several notes or the note is not the first, so a table with one note is saved exactly as before
						...notePayload({ table: restaurantTable.value, rank: restaurantNote.value, notes: restaurantNotes.value }),
						...(read
							? { read_order: { ...read, customer: read.customer || defaultCustomerName.value, ...(charged ? { charged: 1 } : {}) } }
							: {}),
						...(read && paysOrder ? { pays_order: paysOrder } : {}), //// Neoffice — see the parameter above
						items: formatItemsForSubmission(rawItems, { named: Boolean(read) }),
						payments: invoicePayments,
						//// Neoffice — same effective header discount as the draft payload above: a
						//// transaction-rule discount has to reach the submitted document too, and the field is
						//// discount_amount, not additional_discount_amount (b657e65f, 2026-01-30; 44ea4e9a).
						// Document-level discount for coupons and gift cards
						discount_amount: effectiveHeaderDiscount.value || 0,
						coupon_code: codeOfTheSale.value,
						//// Neoffice — same persisted gift-card amount and upper-cased native Coupon Code as the
						//// draft payload above (56877dce, 2026-01-14).
						posa_coupon_code: codeOfTheSale.value?.toUpperCase() ?? null,
						posa_gift_card_amount_used: paidByTheCard.value,
						//// Neoffice — what the discount applies to, the basis the till computed the totals on (Ruling 70).
						apply_discount_on: applyDiscountOn.value,
						is_pos: 1,
						update_stock: 1, // Critical: Ensures stock is updated
						//// Neoffice — same shop fields as the draft payload above.
						...shopSaleFields({
							active: shopActive.value,
							codes: shopCodes.value,
							items: rawItems,
							orderDiscount: shopOrderDiscount.value,
						}),
					};

					// "Pay on Receivable Account": route the invoice's debit_to to a chosen AR
					if (receivableAccount) {
						invoiceData.receivable_account = receivableAccount;
					}

					//// Neoffice — a phone's cart is sold as the draft it already is (see shopCartInvoice)
					if (shopCartInvoice.value && targetDoctype === "Sales Invoice") {
						invoiceData.name = shopCartInvoice.value;
					}

					//// Neoffice — a POS "Sales Order" submitted without a delivery date failed ERPNext's
					//// mandatory-date validation in front of the customer. Both dates now default to today
					//// (b6dd7f10, 2026-05-28 "reapply bug A/B/E fixes").
					if (targetDoctype === "Sales Order") {
						const today = new Date().toISOString().split("T")[0];
						invoiceData.delivery_date = deliveryDate || today;
						invoiceData.transaction_date = today;
					}

					// Add sales_team if provided
					if (rawSalesTeam && rawSalesTeam.length > 0) {
						invoiceData.sales_team = rawSalesTeam.map((member) => ({
							sales_person: member.sales_person,
							allocated_percentage: member.allocated_percentage || 0,
						}));
					}

					//// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back, and asks for a sale without an answer by its request key (#2296)
					const submitData = {
						change_amount:
							remainingAmount.value < 0 ? Math.abs(remainingAmount.value) : 0,
						write_off_amount: writeOffAmount || 0,
						//// Neoffice — loyalty redemption and the restaurant tip travel with the submit call.
						//// Upstream carries neither here, so points redeemed in the payment dialog and a tip
						//// typed on the terminal were silently dropped (104959e6, 2026-03-19 native loyalty
						//// redemption; e9d1622a, 2026-03-23 tip_amount through the full payment chain).
						loyalty: loyaltyData || null,
						tip_amount: tipAmount || 0,
						// Pass cashier invoice-level team explicitly — never rely on the
						// draft's rebuilt sales_team (item-level SPs aggregated in).
						sales_team:
							rawSalesTeam && rawSalesTeam.length > 0
								? rawSalesTeam.map((member) => ({
										sales_person: member.sales_person,
										allocated_percentage: member.allocated_percentage || 0,
								  	//// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back, and asks for a sale without an answer by its request key (#2296)
								  }))
								: [],
					};

					//// Neoffice — the appointment this payment collects (see the parameter above)
					if (appointment) {
						submitData.appointment = appointment;
						if (appointmentDate) submitData.appointment_date = appointmentDate;
					}

					if (redeemedCustomerCredit > 0 && customerCreditDict.length > 0) {
						submitData.redeemed_customer_credit = redeemedCustomerCredit;
						submitData.customer_credit_dict = customerCreditDict;
					}
					//// Neoffice — the manager's approval of the offered rows rides with the payment, where a rule asks for one
					//// (task 24): the server's gate spends it on this invoice (before_submit).
					Object.assign(submitData, authorizationFieldsFor(rawItems));
					if (isCreditSale && invoicePayments.length === 0) {
						submitData.is_credit_sale = 1;
					}
					//// Neoffice — see the parameter above (voie 4, 19.11.2026)
					if (keepOnlineSurplusAsCredit) {
						submitData.keep_online_surplus_as_credit = 1;
					}
					//// Neoffice — see the parameter above: a room is a credit sale (no payment row) whose customer the hotel app sets
					if (roomCharge?.reservation) {
						submitData.room_charge = { reservation: roomCharge.reservation };
						submitData.is_credit_sale = 1;
					}

					// Same payload => same key, so a retry after a client timeout is
					// de-duplicated by the server instead of creating a second invoice.
					submitData.client_request_id = submitRequests.idFor(
						checkoutKeyPayload(invoiceData, submitData)
					);
					attempt.key = submitData.client_request_id;
					// Not part of the fingerprint above: it is derived from it. The server uses it to
					// give this cart one draft, however many times the request arrives.
					invoiceData.draft_key = submitRequests.draftKey();
					if (moneyAtTheBooking) invoiceData.payments_at_the_booking = 1; //// Neoffice — see above
					attempt.draftKey = invoiceData.draft_key; //// Neoffice — see `unanswered` above
					attempt.summary = {
						posProfile: posProfile.value,
						total: grandTotal.value,
						itemCount: rawItems.length,
						customer: resolveCustomerName(),
						doctype: targetDoctype,
						guardName: checkoutGuardName({
							posProfile: posProfile.value,
							user: currentUserId(),
							shift: posOpeningShift.value,
						}),
					};
					// Written BEFORE the request: if this tab dies mid-sale, the next page still
					// knows which key to ask the server about. While this tab (or any live tab)
					// holds the checkout slot the banner leaves it alone.
					checkoutAttempts.record({
						key: attempt.key,
						...attempt.summary,
						inFlight: true,
					});

					//// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back, and asks for a sale without an answer by its request key (#2296)
					// The draft of this cart: its name and totals come back, never the document. Each press of
					// Pay on the same unchanged cart (same key) reuses the draft of the first attempt: no second
					// draft, no second invoice-number lock.
					const createDraft = async () => {
						const draftInvoice = await retryOnDeadlock(
							() => updateInvoiceResource.submit({ data: invoiceData }),
							{ onRetry: logDeadlockRetry }
						);

						//// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back, and asks for a sale without an answer by its request key (#2296)
						const draft =
							draftInvoice &&
							typeof draftInvoice === "object" &&
							"data" in draftInvoice
								? draftInvoice.data
								: draftInvoice;
						if (!draft || !draft.name) {
							throw new Error(
								"Failed to create draft invoice - no invoice name returned"
							);
						}

						submitRequests.rememberDraft(draft);
						//// Neoffice — the order as this cart has just written it: a payment tried again with a changed cart is measured against it
						if (read) orderRead.value = readingOfTheSaved(invoiceData);
						return draft;
					};

					//// Neoffice — what a payment adds to the name of its draft, kept where our server code reads it: the table and the covers, the note being
					//// paid (its rank finds the note's draft again if the till lost its name), the coupon code, and a takeaway order's flag and
					//// number, which the draft step never carries (takeawaySaleFields: a takeaway draft is a kitchen ticket, and the payment's own
					//// draft would show as a second order). A key is there only when it has a value, so a plain sale sends the name alone, as
					//// upstream does (e62e69e5's ORIGINAL cart payload is no longer sent: the draft is what the server saved).
					const paymentFields = {
						...(invoiceData.restaurant_table ? { restaurant_table: invoiceData.restaurant_table } : {}),
						...coversPayload(restaurantCovers.value),
						//// Neoffice — and the beeper handed to the guest, sent with the table and the covers (NeoResto, beepers layer 1).
						...beeperPayload(restaurantBeeper.value),
						...(invoiceData.restaurant_note === undefined
							? {}
							: { restaurant_note: invoiceData.restaurant_note }),
						...(invoiceData.coupon_code ? { coupon_code: invoiceData.coupon_code } : {}),
						...takeawaySaleFields(),
					};

					// The server loads the draft by name: that name is all it is sent
					const submitDraft = (draft) =>
						retryOnDeadlock(
							() =>
								submitInvoiceResource.submit({
									//// Neoffice — the payment's own fields (takeaway flag and number) ride with the draft's name: the draft step never carries them
									invoice: { doctype: targetDoctype, name: draft.name, ...paymentFields },
									//// Neoffice — and the total of a table's bill as its draft was saved: a dish another device adds in between is not booked as unpaid (24.12.2026); and the money of
									//// an order (moneyAtTheBooking, above)
									data: {
										...submitData,
										...(read ? { draft_total: draft.grand_total } : {}),
										...(moneyAtTheBooking ? { payments: invoicePayments } : {}),
									},
								}),
							{ onRetry: logDeadlockRetry }
						);

					let invoiceDoc = submitRequests.draft();
					const reusedDraft = Boolean(invoiceDoc);
					if (reusedDraft) {
						log.info("Reusing the draft of the previous attempt", {
							name: invoiceDoc.name,
						});
					} else {
						invoiceDoc = await createDraft();
					}

					try {
						let result;
						try {
							//// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back, and asks for a sale without an answer by its request key (#2296)
							result = await submitDraft(invoiceDoc);
						} catch (error) {
							// A remembered draft may have been deleted since:
							// make it again from the cart, once, and submit that, under the same key
							const type = error?.exc_type || submitInvoiceResource.error?.exc_type;
							//// Neoffice — or the bill of a table was changed at another device since its draft was saved (24.12.2026): it is saved again, which says what changed
							const changed = read && type === "OrderChangedError";
							if (!changed && (!reusedDraft || type !== "DoesNotExistError")) throw error;
							log.warn(changed ? "The bill changed since its draft was saved; saving it again" : "The remembered draft is gone; creating it again", {
								name: invoiceDoc.name,
							});
							invoiceDoc = await createDraft();
							result = await submitDraft(invoiceDoc);
						}

						// Check if resource has error (frappe-ui pattern)
						if (submitInvoiceResource.error) {
							const resourceError = submitInvoiceResource.error;
							console.error("Submit invoice resource error:", resourceError);

							// Create a detailed error object
							const detailedError = new Error(
								resourceError.message || "Invoice submission failed"
							);
							detailedError.exc_type = resourceError.exc_type;
							detailedError._server_messages = resourceError._server_messages;
							detailedError.httpStatus = resourceError.httpStatus;
							//// Neoffice — see utils/checkoutErrors.js
							detailedError.status = resourceError.status;
							detailedError.messages = resourceError.messages;

							throw detailedError;
						}

						// The sale exists, whether or not this screen still waits for it: an earlier
						// attempt with this key that was left "unknown" is now settled.
						checkoutAttempts.settle(attempt.key);
						//// Neoffice — what another device had changed of a bill already charged, for the page to tell the waiter (24.12.2026)
						if (result && invoiceDoc.changed_elsewhere) result = { ...result, changed_elsewhere: invoiceDoc.changed_elsewhere };
						// "Duplicate prevented" after the cart was edited: that sale may be a different
						// basket. Keep the cart and the key; the cashier decides.
						if (result?.duplicate_prevented) {
							const mismatch = mismatchWithExistingSale(result);
							if (mismatch) throw mismatch;
						}
						if (!attempt.abandoned) {
							submitRequests.reset();
							resetInvoice({ refreshCustomer: false });
						}
						return result;
					} catch (error) {
						// If resource has error data, extract and attach it
						if (submitInvoiceResource.error) {
							//// Neoffice — the debug dump of the whole resource error (exc_type, _server_messages,
							//// every key, the stringified messages) is not written here: it was removed on PR #96 review
							//// feedback, and only the properties re-attached to the thrown error remain, so the caller
							//// still gets the server message (41a70bb7, 2026-01-14 "address PR #96 review feedback" —
							//// "Remove debug console.log/trace statements from useInvoice.js"). Upstream still logs it.
							const resourceError = submitInvoiceResource.error;

							// Attach all resource error properties to the error
							error.exc_type = resourceError.exc_type || error.exc_type;
							error._server_messages = resourceError._server_messages;
							error.httpStatus = resourceError.httpStatus;
							error.messages = resourceError.messages;
							error.exception = resourceError.exception;
							//// Neoffice — the `console.log` of the attached messages that stood after this block is gone too (41a70bb7)
							error.data = resourceError.data;
						}

						throw error;
					}
				} catch (error) {
					//// Neoffice — same debug-log removal (41a70bb7): the outer catch rethrows without logging first.
					throw error;
				} finally {
					if (!attempt.abandoned) isSubmitting.value = false;
				}
			})
			.then((outcome) => (outcome === SKIPPED ? null : outcome))
			.catch(async (error) => {
				const { kind, outcome } = classifyCheckoutError(error);
				if (kind !== "other") log.warn("Checkout failed", { kind, type: error?.exc_type });
				// Only an UNKNOWN outcome needs the server asked. A server error with an exception
				// type was rolled back (nothing to recover); an error raised by this screen never
				// reached the server.
				if (outcome !== "unknown") {
					// A refusal that carries an exception type means this request did not commit,
					// except "still being processed": then the FIRST request may yet commit.
					if (outcome === "rolled_back" && !isSyncInProgress(error)) {
						checkoutAttempts.settle(attempt.key);
					}
					throw error;
				}

				const timedOut = isSubmitTimeoutError(error);
				if (timedOut) {
					// The gate gave up, but the first request keeps running on the server.
					// Release the guard so the cashier is never stuck.
					attempt.abandoned = true;
					isSubmitting.value = false;
					//// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back, and asks for a sale without an answer by its request key (#2296)
				}
				//// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back, and asks for a sale without an answer by its request key (#2296)
				const requestId = attempt.key || submitRequests.current();
				log.warn("Checkout outcome unknown; checking the server", { requestId, kind });

				// Offline, the server cannot be asked. The key stays, so a retry is still safe.
				const recovered = isOffline()
					? null
					: await recoverTimedOutSubmit(requestId, {
							check: (id) =>
								call("pos_next.api.invoices.check_offline_invoice_synced", {
									offline_id: id,
								}),
					  });
				if (recovered) {
					checkoutAttempts.settle(requestId);
					const mismatch = mismatchWithExistingSale(recovered);
					if (mismatch) throw mismatch;
					submitRequests.reset();
					resetInvoice({ refreshCustomer: false });
					return recovered;
				}

				// Not found (yet). Pressing pay again with the SAME cart is safe: the same key makes
				// the server return the invoice if it completes, rather than creating a second one.
				// An edited cart is a different sale and is not covered by that promise.
				error.outcomeUnknown = true;
				if (timedOut) error.timeoutUnresolved = true;
				//// Neoffice — see `unanswered` above
				if (requestId) unanswered = { offline_id: requestId, draft_key: attempt.draftKey, total: attempt.summary?.total, itemCount: attempt.summary?.itemCount };
				// Remember it beyond this page: a reload or a restart must not lose the fact that this
				// sale may exist. Never waits for the browser's storage and never fails the checkout.
				if (requestId && attempt.summary) {
					checkoutAttempts.record({
						//// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back, and asks for a sale without an answer by its request key (#2296)
						key: requestId,
						...attempt.summary,
						inFlight: false,
					});
				}
				//// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back, and asks for a sale without an answer by its request key (#2296)
				error.message = `${error.message}. The sale may still be processing on the server: check Invoice History before retrying. Pressing pay again with the same cart will not create a duplicate.`;
				throw error;
			}); // End of submitGate.run
	}

	//// Neoffice — added function (no upstream equivalent). The attempt nobody answered of the cart as it stands (24.12.2026): the sale the device keeps in its place is the same one, by its key and
	//// by its draft, and the site, which may have booked it, books it once. An edited cart is another sale.
	/** @returns {{ offline_id: string, draft_key: string }|null} */
	function begunCheckout() {
		if (!unanswered || unanswered.offline_id !== submitRequests.current()) return null;
		const { total, itemCount, ...begun } = unanswered;
		return total === grandTotal.value && itemCount === invoiceItems.value.length ? begun : null;
	}

	/**
	 * Sets the default customer from POS Profile if available.
	 * This is called when resetting/clearing the cart to auto-select
	 * the default customer configured in the POS Profile.
	 *
	 * @param {string|null} profileCustomer - Optional customer from the active shift profile (sync seed)
	 */
	async function setDefaultCustomer(profileCustomer = null) {
		customer.value = null;
		defaultCustomerName.value = profileCustomer || null;

		if (profileCustomer) {
			customer.value = {
				name: profileCustomer,
				customer_name: profileCustomer,
			};
		}

		// Only fetch default customer if we have a POS Profile
		if (!posProfile.value) {
			return;
		}

		//// Neoffice — what the cart holds while the profile's customer is asked: an answer that comes back after a customer was
		//// set in between (a table opened, whose order has its own customer: the cart is cleared, then filled) leaves that
		//// customer in place. It replaced it with the till's default customer, or left the header with no name (neoffice-maintenance#2163).
		const placeholder = customer.value;
		try {
			const result = await getDefaultCustomerResource.submit({
				pos_profile: posProfile.value,
			});

			// Set the default customer if one is configured
			//// Neoffice — `customer.value === placeholder`: see placeholder above.
			if (result && result.customer && customer.value === placeholder) {
				defaultCustomerName.value = result.customer;
				// Create customer object matching the structure from customer selection
				customer.value = {
					name: result.customer,
					customer_name: result.customer_name || result.customer,
					customer_group: result.customer_group,
				};
			}
		} catch (error) {
			//// auto-load default customer from POS Profile — ecd66b4
			//// Neoffice — the console.log that reported "no default customer" was removed: the catch is
			//// deliberately silent (a POS Profile with no default customer is normal) and the line fired
			//// on every POS boot for those profiles (41a70bb7, 2026-01-14 "address PR #96 review
			//// feedback"). Upstream develop's offline fallback onto the cached profile's customer is kept.
			// Offline or request failed: use the default customer from the cached POS Profile
			const fallback = shiftState.value.pos_profile?.customer;
			//// Neoffice — `customer.value === placeholder`: see placeholder above.
			if (fallback && customer.value === placeholder) {
				customer.value = { name: fallback, customer_name: fallback };
			}
			//// Neoffice — no `else` branch here, unlike upstream: it logged "No default customer set in POS Profile",
			//// which is the normal case for a profile without a default customer (see the note at the top of this catch).
		}
	}

	/**
	 * Resets the invoice to a clean state.
	 * If a POS Profile is active and has a default customer, it will be pre-selected.
	 */
	/**
	 * @param {{ refreshCustomer?: boolean }} [options] A completed sale passes false: the screen
	 *   clears the cart right after, which reloads the default customer once.
	 */
	function resetInvoice({ refreshCustomer = true } = {}) {
		// A cleared or completed cart ends the checkout in progress: its retry key and its draft must
		// not be inherited by a later, identical-looking cart.
		submitRequests.reset();
		invoiceItems.value = [];
		payments.value = [];
		//// Neoffice — the phone's draft dies with the ticket (scanning in the shop)
		shopCartInvoice.value = null;
		additionalDiscount.value = 0;
		//// Neoffice — the rule discount and the per-ticket bypass must die with the ticket:
		//// leaving them set would carry one customer's transaction discount into the next sale
		//// (44ea4e9a, 2026-07-09).
		ruleHeaderDiscount.value = 0;
		bypassRuleDiscount.value = false;
		resetShopDiscounts(); // //// Neoffice — the codes and the order discount of the shop die with the ticket
		couponCode.value = null;
		couponTakesMoney.value = true;
		couponIsACard.value = false; //// Neoffice — see it above

		// Reset incremental cache
		_cachedSubtotal.value = 0;
		_cachedTotalTax.value = 0;
		_cachedTotalDiscount.value = 0;
		_cachedTotalPaid.value = 0;

		// Set default customer from POS Profile if available
		if (refreshCustomer) setDefaultCustomer();
	}

	/**
	 * Clears the cart and resets to default state.
	 * If a POS Profile is active and has a default customer, it will be pre-selected.
	 * @param {{ returnSerials?: boolean }} [options]
	 *   When false (post-submit), sold serials stay consumed in durable cache.
	 *   Default true restores serials for abandoned / cleared carts.
	 */
	async function clearCart({ returnSerials = true } = {}) {
		// A cleared cart ends the checkout in progress: its key and draft must not be inherited by a
		// later cart that happens to look the same.
		submitRequests.reset();
		// Return serials only when the cart is abandoned — not after a successful sale
		if (returnSerials) {
			for (const item of invoiceItems.value) {
				if (item.has_serial_no && item.serial_no) {
					serialStore.returnSerials(item.item_code, item.serial_no);
				}
			}
		}

		invoiceItems.value = [];
		payments.value = [];
		//// Neoffice — the phone's draft dies with the ticket (scanning in the shop)
		shopCartInvoice.value = null;
		additionalDiscount.value = 0;
		//// Neoffice — same reset on the clear-cart path, for the same reason (44ea4e9a).
		ruleHeaderDiscount.value = 0;
		bypassRuleDiscount.value = false;
		resetShopDiscounts(); // //// Neoffice — the codes and the order discount of the shop die with the ticket
		couponCode.value = null;
		couponTakesMoney.value = true;
		couponIsACard.value = false; //// Neoffice — see it above

		// Reset incremental cache
		_cachedSubtotal.value = 0;
		_cachedTotalTax.value = 0;
		_cachedTotalDiscount.value = 0;
		_cachedTotalPaid.value = 0;

		// Set default customer from POS Profile if available
		setDefaultCustomer();
	}

	async function loadTaxRules(profileName, posSettings = null) {
		/**
		 * Load tax rules from POS Profile and tax inclusive setting from POS Settings
		 */
		//// Neoffice — no till, no question: a person who signs out while the till opens leaves this one to be asked after her (403, 25.12.2026)
		if (!profileName) {
			taxRules.value = [];
			return [];
		}
		// Only the latest load applies: an older one that answers late (a connection that
		// flapped) must not undo it (review M3)
		const generation = ++taxRulesGeneration;
		const stale = () => generation !== taxRulesGeneration;
		try {
			const cacheKey = `tax_rules:${profileName}`;
			// IndexedDB is a browser API: loaded when needed, not at module load
			const offlineDb = () => import("@/utils/offline/db");
			try {
				const result = await getTaxesResource.submit({ pos_profile: profileName });
				if (stale()) return taxRules.value;
				taxRules.value = result?.data || result || [];
				taxRulesNeedReload.value = false;
				// Kept for an offline start: without them every line is taxed 0 (D-R4-02)
				if (profileName) {
					const rules = JSON.parse(JSON.stringify(taxRules.value));
					await offlineDb()
						.then(({ setSetting }) => setSetting(cacheKey, rules))
						.catch(() => {});
				}
			} catch (error) {
				if (stale()) return taxRules.value;
				taxRulesNeedReload.value = true;
				const cached = profileName
					? await offlineDb()
							.then(({ getSetting }) => getSetting(cacheKey, null))
							.catch(() => null)
					: null;
				if (stale()) return taxRules.value;
				if (!Array.isArray(cached)) throw error;
				console.warn("Tax rules from the offline cache:", error?.message || error);
				taxRules.value = cached;
			}

			// Load tax inclusive setting from POS Settings if provided
			if (posSettings && posSettings.tax_inclusive !== undefined) {
				taxInclusive.value = posSettings.tax_inclusive || false;
			}

			// Recalculate all items with new tax rules and tax inclusive setting
			invoiceItems.value.forEach((item) => recalculateItem(item));

			// Rebuild cache after bulk operation
			rebuildIncrementalCache();

			return taxRules.value;
		} catch (error) {
			// Rules already loaded are kept: a failed reload must not untax the cart
			console.error("Error loading tax rules:", error);
			return taxRules.value;
		}
	}

	function setTaxInclusive(value) {
		/**
		 * Set tax inclusive mode and recalculate all items
		 */
		taxInclusive.value = value;

		// Recalculate all items with new tax inclusive setting
		invoiceItems.value.forEach((item) => recalculateItem(item));

		// Rebuild cache after bulk operation
		rebuildIncrementalCache();
	}

	//// Neoffice — added function, no upstream equivalent. Reloading a table's order from the
	//// server has to reproduce the lines exactly as the server holds them; going through addItem
	//// would merge two identical dishes the guests ordered separately and would drop the
	//// modifiers, preparation station and KDS status the server returns (707a330c, 2026-04-01
	//// "replaceAllItems bypasses addItem dedup, get_table_order returns kds_status+image").
	//// replaceAllItems bypasses addItem dedup, get_table_order returns kds_s… — 707a330
	/**
	 * Replace all cart items at once from server data.
	 * Bypasses addItem dedup logic — used for guest update reloads.
	 */
	function replaceAllItems(serverItems) {
		invoiceItems.value = serverItems.map((item) => {
			const newItem = {
				item_code: item.item_code,
				item_name: item.item_name,
				rate: item.rate || 0,
				price_list_rate: item.rate || 0,
				quantity: item.qty || 1,
				//// Neoffice — the unit of the line as the server holds it, with the item's others: the line
				//// used to be given « Nos » when its row named no unit, and carried no stock unit nor other
				//// unit at all (NeoResto lot 1, task 22).
				...unitsOf(item),
				image: item.image || "",
				//// Neoffice — the group of the article, as a table opens (composables/useOpenTable, 25.12.2026)
				item_group: item.item_group,
				//// Neoffice — a non-stock item stays one when the order is read back (get_table_order sends the flag): a "+" on the line made the
				//// unit a stock item (addItemToInvoice defaults it to 1) and the stock validation refused a service or a non-stock dish
				//// (neoffice-maintenance#2080). A stock item, or a server that sends no flag, keeps the line as it was.
				...(item.is_stock_item === 0 || item.is_stock_item === false ? { is_stock_item: 0 } : {}),
				kds_status: item.kds_status || "Pending",
				posa_item_modifiers: item.posa_item_modifiers || "",
				posa_special_instructions: item.posa_special_instructions || "",
				preparation_station: item.preparation_station || "",
				//// Neoffice — the course the line was ordered under, as the server holds it (NeoResto lot 1, service families).
				service_family: item.service_family || "",
				//// Neoffice — the group of the lines of one guest's menu, as the server holds it (gastro menus, layer 1, 13.12.2026)
				menu_group: item.menu_group || "",
				//// Neoffice — what the dish costs more than the menu, as the server holds it (gastro menus, layer 3, 13.12.2026)
				menu_supplement: item.menu_supplement || 0,
				//// Neoffice — whether the line left ahead of its course and when the room called it, as the server holds them (the service rhythm, NeoResto lot 1)
				kds_ahead: item.kds_ahead ? 1 : 0,
				kds_called_at: item.kds_called_at || null,
				//// Neoffice — the row of the order this line stands for (utils/sharedOrder.js)
				...(item.name ? { order_rows: [item.name] } : {}),
				//// Neoffice — the server's rate already holds the options: the line knows how much of it they make, so
				//// saving them again moves the price by the change only (was 0: a « no side −1.50 » re-saved with a remark
				//// took the 1.50 off a second time; NeoResto lot 1, task 27, fix round 1).
				_modifiers_applied: modifiersPriceAdjustment(item.posa_item_modifiers),
				tax_rate: 0,
				tax_amount: 0,
				discount_percentage: 0,
				discount_amount: 0,
				//// Neoffice — the line's VAT maps for this till when the server sends them (NeoResto lot 1, task 11).
				item_tax_rate: vatMapsFor(item, posProfile.value)?.item_tax_rate,
				takeaway_item_tax_rate: vatMapsFor(item, posProfile.value)?.takeaway_item_tax_rate,
			};
			//// Neoffice — its discount and the price it was taken on (see orderRowTerms, 25.12.2026)
			Object.assign(newItem, orderRowTerms(item));
			//// Neoffice — an offered row of the order comes back offered: its flag, its list price, 100 % off (task 24).
			Object.assign(newItem, offeredLineFields(item));
			//// Neoffice — a line that comes paid by a package (a held cart) stays so: its package, its words, 100 % off (G11, voie 1).
			if (item.customer_package) {
				Object.assign(newItem, {
					customer_package: item.customer_package,
					package_label: item.package_label || null,
					package_remaining: item.package_remaining ?? null,
					discount_percentage: 100,
				});
			}
			recalculateItem(newItem);
			return newItem;
		});
		rebuildIncrementalCache();
		//// Neoffice — the lines that came without their VAT maps read them from the item cache (takeTaxMapsFromCache).
		for (const line of invoiceItems.value) {
			if (line.item_tax_rate == null) takeTaxMapsFromCache(line);
		}
	}

	return {
		// State
		invoiceItems,
		customer,
		payments,
		//// Neoffice — exposed so posCart can keep the selected table in sync with the invoice
		//// being built (45435e47, 2026-03-24).
		restaurantTable,
		//// Neoffice — the covers of the table, exposed so posCart owns the setter and the reset (NeoResto lot 1)
		restaurantCovers,
		//// Neoffice — the beeper of the ticket, exposed so posCart owns the setter and the reset (NeoResto, beepers layer 1)
		restaurantBeeper,
		//// Neoffice — the note of the table, exposed so posCart owns the setters and the reset (NeoResto lot 1, notes)
		restaurantNote,
		restaurantNoteName,
		restaurantNotes,
		//// Neoffice — what the till read of the table's order, exposed so posCart owns the setters and the reset (24.12.2026)
		orderRead,
		//// Neoffice — the phone's draft the sale submits (scanning in the shop), set through posCart
		shopCartInvoice,
		salesTeam,
		posProfile,
		posOpeningShift,
		additionalDiscount,
		//// Neoffice — exposed for posCart.applyHeaderDiscountFromServer / setBypassRuleDiscount
		//// and for the submit build in POSSale.vue (44ea4e9a, 2026-07-09).
		ruleHeaderDiscount,
		bypassRuleDiscount,
		effectiveHeaderDiscount,
		//// Neoffice — the shop's discounts (see the refs above)
		shopCodes,
		shopOrderDiscount,
		shopActive,
		shopStatus,
		resetShopDiscounts,
		couponCode,
		couponTakesMoney, //// Neoffice — see the five above
		couponIsACard,
		takenByTheCoupon,
		paidByTheCard,
		codeOfTheSale,
		taxRules,
		taxRulesNeedReload,
		taxInclusive,
		//// Neoffice — the takeaway order and its number (posCart exposes them as its own), the cart's VAT per account,
		//// and what a takeaway sale's payment carries (NeoResto lot 1, task 11).
		isTakeaway,
		takeawayNumber,
		taxesByAccount,
		takeawaySaleFields,
		//// Neoffice — the invoice the cart will be (ERPNext's computation) and its discount basis (Ruling 70).
		invoiceTotals,
		applyDiscountOn,
		isSubmitting,

		// Computed
		subtotal,
		totalTax,
		//// Neoffice — not taken: it serves functions of upstream's that are not here
		totalDiscount,
		grandTotal,
		//// Neoffice — not taken: it serves functions of upstream's that are not here
		totalPaid,
		remainingAmount,
		canSubmit,
		//// Neoffice — the gift-card discount used to be computed on the raw subtotal, so a card
		//// worth more than the price left after pricing rules failed validation. This exposes
		//// the net total after item-level discounts as the correct cap (8e06bb9c, 2026-01-16).
		netTotalBeforeAdditionalDiscount,
		amountDueBeforeAdditionalDiscount,
		netDueBeforeAdditionalDiscount, //// Neoffice — maintenance#4038

		// Actions
		addItem,
		//// Neoffice — replaceAllItems bypasses addItem's dedup on purpose: reloading a table's
		//// draft from the server must reproduce the lines as the server holds them, not merge
		//// two identical dishes that were ordered separately (707a330c, 2026-04-01).
		replaceAllItems,
		removeItem,
		//// Neoffice — the price of a menu one of whose dishes was taken off (14.12.2026)
		menuDishTakenOff,
		takeOffMenuPrice,
		updateItemQuantity,
		updateItemRate,
		updateItemDiscount,
		calculateDiscountAmount,
		applyDiscount,
		removeDiscount,
		addPayment,
		removePayment,
		updatePayment,
		//// Neoffice — see validateCartItemsResource (upstream v3.0.0 no longer exports it).
		validateStock,
		saveDraft,
		submitInvoice,
		begunCheckout, //// Neoffice — 24.12.2026
		resetInvoice,
		clearCart,
		setDefaultCustomer,
		loadTaxRules,
		setTaxInclusive,
		recalculateItem,
		rebuildIncrementalCache,
		formatItemsForSubmission,
		//// Neoffice — not taken: it serves functions of upstream's that are not here
		resolveUomPricing,

		// Resources
		updateInvoiceResource,
		submitInvoiceResource,
		//// Neoffice — see validateCartItemsResource.
		validateCartItemsResource,
		applyOffersResource,
		getItemDetailsResource,
		getTaxesResource,
	};
}
