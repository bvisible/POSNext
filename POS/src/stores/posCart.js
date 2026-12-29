import {
	allowsAutoDiscountStacking,
	getProductStrategyForOffer,
	getStrategyForOffer,
	offerStrategyOrder,
} from "@/utils/offerStrategies";
//// Neoffice — without the network, a line takes the offer that leaves it cheaper (leaveTheWeakerOffers below).
import { coversTheLine, isCheaperWithTheHouses, isOffTheWholeSale, strongerOfferOf, theOneOffTheSale, waitsForTheOffer } from "@/utils/offerOfTheLine";
//// Neoffice — a coupon made for some articles, on its lines alone (maintenance#4038)
import { foundAgain, heldByTheCoupon, isARuleOfSomeArticles, linesOfTheCoupon, unitLess, unitWithoutTheCoupon, unitWithTheRule } from "@/utils/couponOnSomeArticles";
import { waitBeforeAskingAgain } from "@/utils/askAgain"; //// Neoffice — see that file
//// Neoffice — and an offer at a fixed price is taken at its price, never above what the line costs without it (applyOfflinePriceDiscount below).
import { fixedPriceOf, isAtAFixedPrice, putAtTheFixedPrice, takeOffEachPiece, unitAtTheFixedPrice } from "@/utils/fixedOfferPrice";
//// Neoffice — the price announced at booking is the most a line costs
import { mostItMayCost } from "@/utils/announcedPrice";
import { useInvoice } from "@/composables/useInvoice";
import {
	COUPON_DISCOUNT_SOURCE,
	fixedCouponLineDiscount,
	hasFixedCouponDiscount,
	isCouponLine,
	preCouponDiscount,
	//// Neoffice — not taken: it serves functions of upstream's that are not here
	restorePreCouponDiscount,
	//// Neoffice — not taken: it serves functions of upstream's that are not here
	stashPreCouponDiscount,
} from "@/utils/couponLines";
import { getPrecision } from "@/utils/currency";
//// Neoffice — the shop's discounts the server priced, on the cart's lines (utils/shopDiscounts.js)
import {
	addCodeTo,
	addShopDiscount,
	removeCodeFrom,
	shopLineOf,
	stripShopDiscount,
	withoutShopShare,
} from "@/utils/shopDiscounts";
import { useCustomerSearchStore } from "@/stores/customerSearch"; //// Neoffice — the group of the customer of the sale (whatTheTillKnowsOf)
import { usePOSOffersStore } from "@/stores/posOffers";
import { usePOSSettingsStore } from "@/stores/posSettings";
//// Neoffice — the person a new line is given, and the kind of what it sells (NeoSalon, lot G1; stores/whoServes.js, utils/itemKinds.js)
import { useWhoServesStore } from "@/stores/whoServes";
import { kindOf, loadItemKinds, PRODUCT } from "@/utils/itemKinds";
import { usePOSShiftStore } from "@/stores/posShift";
import { usePOSUIStore } from "@/stores/posUI"; //// Neoffice — a price does not move while it is being paid (priceAgain)
import { parseError } from "@/utils/errorHandler";
import {
	shouldValidateItemStock,
	checkStockAvailability,
	getCartStockQtyForItem,
	rowStockQty,
} from "@/utils/stockValidator";
import {
	//// Neoffice — not taken: it serves functions of upstream's that are not here
	resolveFreeItemMinQty,
	syncCartFreeItems,
	withCarvedQtyRestored,
} from "@/utils/gwpSameItemFreeRows";
import { offlineState } from "@/utils/offline/offlineState";
//// Neoffice — « Offert » (NeoResto lot 1, task 24): an offered row is never a paid line the cart addresses by item code.
import { isOfferedRow } from "@/utils/offeredRows";
import { canTakeOptionsForSome } from "@/utils/optionGroups";
//// Neoffice — a line the kitchen has, changed since: see utils/changedSentLines (24.12.2026)
import { changedSentLines as changedSentLinesOf, forgetWhatWasSent, heldLinesOf, holdWhatWasSent } from "@/utils/changedSentLines";
//// Neoffice — a dish of a menu keeps its quantity (gastro menus, tester, 14.12.2026)
import { isMenuLine } from "@/utils/menuGroups";
//// Neoffice — a line a package pays is left alone by the offers engine like an offered row (NeoSalon lots G11, voie 1; the audit of 18.11).
import { isFixedRow, isPackageRow } from "@/utils/packageRows";
//// Neoffice — the covers of a table: a valid number or none, and what the order payload carries for it (NeoResto lot 1, covers).
import { coversPayload, normalizeCovers } from "@/utils/coverCounts";
//// Neoffice — the beeper handed to the guest of the order (NeoResto, beepers layer 1)
import { beeperPayload, normalizeBeeper } from "@/utils/beeperNumbers";
//// Neoffice — the notes of a table (.1, .2): the rank, the name and the payload keys, in one pure module (NeoResto lot 1, notes).
import { cleanNoteName, effectiveRank, normalizeNotes, notePayload, withPendingNote } from "@/utils/tableNotes";
//// Neoffice — added import. CHF has no coin below 0.05, so the cart computes a rounded grand
//// total plus the rounding-adjustment line shown beside it; upstream charges the raw total
//// (4fdb5df4, 2026-04-04 "rounding total, tips visibility, cash quick amounts"). roundCurrency
//// also serves the gift-card base capped on the net total after pricing rules (8e06bb9c,
//// 2026-01-16).
//// rounding total, tips visibility, cash quick amounts — 4fdb5df + 8e06bb9
//// Neoffice — formatCurrency for the coupon's minimum (maintenance#4040)
import { formatCurrency, roundTotal, roundCurrency } from "@/utils/currency";
import {
	isFreePromoRow,
	scaleRateForUomChange,
	shouldPreserveRateOnUomChange,
} from "@/utils/uomPricingLock";
//// Neoffice — a line that has left for the kitchen takes no new unit and is no line to merge into (task 22, fix round 1).
import { hasLeftForTheKitchen, keepTheSendOf } from "@/utils/lineKitchenState";
//// Neoffice — the dishes taken off an order after they had left for the kitchen (NeoResto lot 1, product owner, 03.11.2026: « Back » after the removal of a sent dish lost it without a word).
import { removedSentLines as removedSentLinesOf, sentLinesOf } from "@/utils/removedSentLines";
//// Neoffice — what the till read of a table's order, said with each save of it (24.12.2026)
import { asATry, nameTheLines, readingOfTheSaved, rowsRead } from "@/utils/sharedOrder";
import { atTheKitchen } from "@/utils/atTheKitchen";
//// Neoffice — the service family of a cart line (NeoResto lot 1): the group's family given to a line when it is added, and the waiter's own choice for one line.
import { SERVICE_FAMILIES, canChangeFamily, familyOfGroup } from "@/utils/serviceFamilies";
import { useToast } from "@/composables/useToast";
import { call } from "@/utils/apiWrapper";
import { isPromotionsAppInstalled, promoApi } from "@/utils/promoApi";
import {
	//// Neoffice — not taken: it serves functions of upstream's that are not here
	annotateFnfLine,
	clearFnfAnnotations,
	indexFnfLines,
	isFnfAllowedForProfile,
	isFnfLine,
	mergeServerLine,
	fnfEmailBlockMessage,
	//// Neoffice — not taken: it serves functions of upstream's that are not here
	normalizeEligibility,
	normalizeFnfResult,
	pickLocalizedMessage,
	stampFnfLine,
	resolveHeaderDiscount,
	stripFnfLine,
} from "@/utils/friendsAndFamily";
import { defineStore } from "pinia";
//// Neoffice — `shallowRef`: what was read of a table's order is replaced, never changed in place (24.12.2026)
import { computed, nextTick, ref, shallowRef, toRaw, watch } from "vue";

//// remove BrainWise branding, add restaurant mode, and code formatting — 458d81a
/**
 * Creates an async task queue that ensures only one operation runs at a time.
 * Subsequent calls while processing will be queued and the latest one executed.
 */
function createAsyncQueue() {
	let isProcessing = false;
	let pendingTask = null;
	let currentAbortController = null;

	return {
		/**
		 * Enqueue a task. If already processing, replaces any pending task.
		 * @param {Function} taskFn - Async function to execute
		 * @returns {Promise} Resolves when task completes or is superseded
		 */
		async enqueue(taskFn) {
			// If currently processing, queue this as the next task (replacing any pending)
			if (isProcessing) {
				pendingTask = taskFn;
				return;
			}

			isProcessing = true;
			currentAbortController = new AbortController();

			try {
				await taskFn(currentAbortController.signal);
			} finally {
				isProcessing = false;
				currentAbortController = null;

				// Process pending task if any
				if (pendingTask) {
					const next = pendingTask;
					pendingTask = null;
					await this.enqueue(next);
				}
			}
		},

		/**
		 * Cancel current operation and clear pending tasks
		 */
		cancel() {
			if (currentAbortController) {
				currentAbortController.abort();
			}
			pendingTask = null;
		},

		/**
		 * Check if queue is currently processing
		 */
		get isProcessing() {
			return isProcessing;
		},

		/**
		 * Check if there's a pending task
		 */
		get hasPending() {
			return pendingTask !== null;
			//// Neoffice — the whole file went through our Biome formatter pass (458d81a9,
			//// 2026-03-20 "remove BrainWise branding, add restaurant mode, and code formatting"):
			//// tabs, double quotes, trailing commas, parenthesised arrow params, 80-column rewrap.
			//// Upstream runs no formatter, so most hunks below are that pass and change no
			//// behaviour — every marker reading "Biome reformat only" is one of them. At the next
			//// upstream merge, take their code and re-run Biome instead of resolving these by hand.
		},
	};
}

//// Neoffice — not taken: it serves functions of upstream's that are not here
export const usePOSCartStore = defineStore("posCart", () => {
	// Use the existing invoice composable for core functionality
	const {
		invoiceItems,
		customer,
		subtotal,
		totalTax,
		totalDiscount,
		grandTotal,
		//// Neoffice — pulled out of useInvoice for the coupon / gift-card dialog: a gift card must be
		//// capped on the total AFTER item-level pricing rules, not on the raw subtotal, or a card
		//// worth more than the discounted price made ERPNext refuse the invoice (8e06bb9c, 2026-01-16
		//// "calculate discount on net total after pricing rules").
		//// calculate discount on net total after pricing rules — 8e06bb9
		netTotalBeforeAdditionalDiscount,
		//// Neoffice — what a gift card may cover, VAT included: handed to the coupon dialog, which capped a card on the total
		//// without the VAT and left the VAT of the sale to pay.
		amountDueBeforeAdditionalDiscount,
		netDueBeforeAdditionalDiscount, //// Neoffice — maintenance#4038
		posProfile,
		posOpeningShift,
		payments,
		salesTeam,
		additionalDiscount,
		//// Neoffice — upstream knows a single header discount: the manual/coupon
		//// additionalDiscount. An ERPNext Pricing Rule with apply_on=Transaction also returns a
		//// header-level amount, and letting it write additionalDiscount would inflate
		//// posa_gift_card_amount_used. These three refs keep the rule amount apart, with a
		//// per-ticket bypass so the cashier can still override it (44ea4e9a, 2026-07-09
		//// "apply transaction-level rule discount in the cart"; 4d61216b, same day, adds the UI).
		ruleHeaderDiscount,
		bypassRuleDiscount,
		effectiveHeaderDiscount,
		//// Neoffice — the shop's discounts (useInvoice)
		shopCodes,
		shopOrderDiscount,
		shopActive,
		shopStatus,
		resetShopDiscounts,
		taxInclusive,
		isSubmitting,
		addItem: addItemToInvoice,
		//// Neoffice — destructured so the store can expose it: reloading a table's order from the
		//// server has to reproduce the server's lines verbatim rather than go through addItem's dedup
		//// (472293d7, 2026-04-01; the function itself is 707a330c, 2026-04-01).
		//// destructure replaceAllItems from useInvoice in posCart store — 472293d
		replaceAllItems,
		removeItem,
		//// Neoffice — the price of a menu one of whose dishes was taken off (14.12.2026)
		menuDishTakenOff,
		takeOffMenuPrice,
		updateItemQuantity: baseUpdateItemQuantity,
		submitInvoice: baseSubmitInvoice,
		begunCheckout, //// Neoffice — the payment the network left in the middle, for the device to take over (24.12.2026)
		clearCart: clearInvoiceCart,
		//// Neoffice — useInvoice keeps its own restaurantTable ref and the store mirrors every change
		//// into it (setRestaurantTable below), because submit_invoice reads the table from the
		//// payload: without it the backend never released the table, which stayed Occupied after the
		//// ticket was paid (45435e47, 2026-03-24).
		//// pass restaurant_table to submit_invoice via useInvoice (was missing,… — 45435e4
		restaurantTable: baseRestaurantTable,
		//// Neoffice — the covers of the table are useInvoice's ref, exposed below as the store's own, as the takeaway flag is: submit_invoice reads the number from there (NeoResto lot 1, covers).
		restaurantCovers,
		//// Neoffice — the beeper handed to the guest is useInvoice's ref too, exposed below as the store's own (NeoResto, beepers layer 1).
		restaurantBeeper,
		//// Neoffice — the note of the table (rank, name, the server's notes) are useInvoice's refs too: the payment saves its draft on the right note (NeoResto lot 1, notes).
		restaurantNote,
		restaurantNoteName,
		restaurantNotes: serverNotes,
		//// Neoffice — what the till read of the table's order is useInvoice's ref too: the payment says it as well (utils/sharedOrder.js)
		orderRead,
		//// Neoffice — the server draft of a phone's cart the sale submits (scanning in the shop, composables/useShopCart)
		shopCartInvoice,
		//// Neoffice — the takeaway order and its number are useInvoice's refs, exposed below as the store's own: the
		//// lines are taxed and the sale paid there, at the takeaway rates and with the order's flag and number (NeoResto
		//// lot 1, task 11). The cart's VAT per account and the payment's takeaway fields come from there too.
		isTakeaway,
		takeawayNumber,
		taxesByAccount,
		takeawaySaleFields,
		//// Neoffice — the discount basis the till computes with, which the offline payment sends too (Ruling 70).
		applyDiscountOn,
		loadTaxRules,
		taxRulesNeedReload,
		setTaxInclusive,
		setDefaultCustomer,
		applyDiscount,
		removeDiscount,
		couponCode,
		couponTakesMoney, //// Neoffice — what the site is told of the coupon (useInvoice)
		couponIsACard,
		takenByTheCoupon,
		paidByTheCard,
		codeOfTheSale,
		applyOffersResource,
		getItemDetailsResource,
		resolveUomPricing,
		recalculateItem,
		rebuildIncrementalCache,
		formatItemsForSubmission,
		//// Neoffice — not taken: it serves functions of upstream's that are not here
	} = useInvoice();

	const offersStore = usePOSOffersStore();
	const settingsStore = usePOSSettingsStore();

	//// Neoffice — upstream charges the raw grand total. Swiss cash has no coin below CHF
	//// 0.05, so what is actually collected is rounded to the currency's smallest fraction
	//// (read from the Currency doctype through the bootstrap API) and the difference is shown
	//// as its own line in the cart — unless the profile disables rounding (4fdb5df4,
	//// 2026-04-04 "rounding total, tips visibility, cash quick amounts").
	// Rounded grand total (applies currency fraction rounding when enabled)
	const roundedGrandTotal = computed(() => {
		if (settingsStore.disableRoundedTotal) return grandTotal.value;
		return roundTotal(grandTotal.value);
	});

	const roundingAdjustment = computed(() => {
		return roundCurrency(roundedGrandTotal.value - grandTotal.value);
	});

	// Additional cart state
	const pendingItem = ref(null);
	const pendingItemQty = ref(1);
	const appliedOffers = ref([]);
	const appliedCoupon = ref(null);
	const selectionMode = ref("uom"); // 'uom' or 'variant'
	const currentDraftId = ref(null);
	const targetDoctype = ref("Sales Invoice");
	//// Neoffice — not taken: upstream's « Create Only Sales Order » goes with its recomputed prices

	// Friends & Family (PN-130). The server decides everything; the cart only
	// mirrors its last answer for badges, breakdowns and cashier messages.
	const fnfEligibility = ref(null); // normalizeEligibility() for the current customer
	const fnfResult = ref(null); // normalizeFnfResult() of the last cart evaluation
	// Set when an order coupon beat F&F (calculate_coupon_discount →
	// suppress_friends_and_family): { code, message, message_en, message_ar }.
	const fnfCouponOverride = ref(null);
	let fnfEligibilityKey = null; // customer the cached eligibility belongs to
	let fnfEligibilityRequest = 0;

	// Offer processing state management
	const offerProcessingState = ref({
		//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
		isProcessing: false, // True while any offer operation is running
		isAutoProcessing: false, // True during automatic offer processing
		lastProcessedAt: 0, // Timestamp of last successful processing
		lastCartHash: "", // Hash of cart state when last processed
		error: null, // Last error if any
		retryCount: 0, // Number of consecutive failures
	});

	// Generation counter to track cart changes and invalidate stale operations
	let cartGeneration = 0;

	// Async queue for sequential offer processing
	const offerQueue = createAsyncQueue();

	// Computed for backward compatibility and UI binding
	//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
	const isProcessingOffers = computed(() => offerProcessingState.value.isProcessing);

	/**
	 * Generates a comprehensive hash of the current cart state.
	 * Used to detect ANY change that might affect offer eligibility.
	 */
	/**
	 * Offers-loop guard. Signature of what decides offer eligibility from the
	 * cashier's side (paid lines + customer) — deliberately excludes discounts,
	 * free rows and appliedOffers, which the offer engine itself rewrites.
	 */
	function offerCartSignature() {
		const paid = withCarvedQtyRestored(invoiceItems.value)
			//// Neoffice — an offered row decides no offer (task 24), nor a line a package pays (G11).
			.filter((i) => !i.is_free_item && !isFixedRow(i))
			.map(
				(i) =>
					`${i.item_code}:${i.quantity}:${i.uom || ""}:${
						i.price_list_rate || i.rate || 0
					}`
			)
			.join("|");
		return `${paid}::${customer.value?.name || customer.value || "none"}`;
	}

	// offer code -> offerCartSignature() at the moment it was removed as no
	// longer eligible. Auto-apply skips it until the cart really changes, so a
	// removal can never be undone by the very next pass on the same cart.
	const removedOfferSignatures = new Map();

	function rememberRemovedOffers(offers) {
		const sig = offerCartSignature();
		for (const o of offers || []) {
			const code = o?.code || o?.name;
			if (code) removedOfferSignatures.set(code, sig);
		}
	}

	function wasRemovedForCurrentCart(code) {
		const sig = removedOfferSignatures.get(code);
		if (sig === undefined) return false;
		if (sig === offerCartSignature()) return true;
		removedOfferSignatures.delete(code);
		return false;
	}

	function generateCartHash() {
		const items = invoiceItems.value;
		const parts = [
			// Item details: code, quantity, uom, discount
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			items
				.map(
					(i) =>
						`${i.item_code}:${i.quantity}:${i.uom || ""}:${i.discount_percentage || 0}`
				)
				.join("|"),
			// Total item count
			items.length.toString(),
			// Subtotal (rounded to avoid floating point issues)
			Math.round((subtotal.value || 0) * 100).toString(),
			// Customer
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			customer.value?.name || customer.value || "none",
			// Applied offers count
			appliedOffers.value.length.toString(),
		];
		//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
		return parts.join("::");
	}

	// Toast composable
	//// Neoffice — not taken: it serves functions of upstream's that are not here
	const { showSuccess, showError, showWarning } = useToast();

	// Computed
	const itemCount = computed(() => invoiceItems.value.length);
	const isEmpty = computed(() => invoiceItems.value.length === 0);
	const hasCustomer = computed(() => !!customer.value);

	//// Neoffice — a product asks for no person while the till does not follow the products by person (NeoSalon, lot G1): the site says what an item is, once per item and per
	//// screen. The line added meanwhile was given the person who serves; when the answer is « product », the person given (not one the cashier chose) is taken off again.
	function askTheKindOf(item) {
		if (!settingsStore.enableSalesPersons || !posProfile.value || !item?.item_code) return;
		if (kindOf(item.item_code) !== undefined) return;
		loadItemKinds(posProfile.value, [item.item_code]).then(() => {
			if (kindOf(item.item_code) !== PRODUCT || settingsStore.trackProductSalesByPerson) return;
			for (const line of invoiceItems.value) {
				if (line.item_code !== item.item_code || !line.sales_person_posed) continue;
				line.sales_person = null;
				line.sales_person_name = null;
				line.sales_person_posed = false;
			}
		});
	}

	// Actions
	//// Neoffice — `options.asksOptions`: the dish is about to be given its options, which the till asks on the line this adds. The line is
	//// its own, never merged into a plain one, and is remembered until the options dialog closes (settleOptionsLine); see useInvoice.addItem
	//// (asked on 18.12.2026: a supplement belongs to one dish, and one dish only).
	function addItem(item, qty = 1, _autoAdd = false, currentProfile = null, options = {}) {
		//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
		if (
			currentProfile &&
			settingsStore.shouldEnforceStockValidation() &&
			shouldValidateItemStock(item)
		) {
			// Only this SKU (paid + free rows of the same item). A free gift of a
			// different product must not inflate requested qty (Iphone 17 x6 +
			// Aqua Water free x1 is 6 phones, not 7).
			const totalQty =
				getCartStockQtyForItem(invoiceItems.value, item.item_code) +
				rowStockQty(item, qty);
			const warehouse = item.warehouse || currentProfile.warehouse;

			const check = checkStockAvailability(item, totalQty, warehouse);
			if (!check.available) {
				throw new Error(check.error);
			}
		}

		//// Neoffice — a line takes the service family of its article's group when it is added, whichever way it is added (the item
		//// grid, a card, a menu, a scan): the till is handed the resolved family of every group once and never walks the group tree.
		//// A family the item already carries (an order read back, the waiter's choice) is kept (NeoResto lot 1, service families).
		if (!item.service_family) {
			const family = familyOfGroup(item.item_group);
			if (family) item = { ...item, service_family: family };
		}
		//// Neoffice — a line is given the person who serves (« Who did the work? » above the cart) unless it already has one: the cart then holds who did what, and two lines
		//// of the same article done by two people stay two lines (NeoSalon, lot G1, product owner, 09.11.2026). Nothing when the option is off, which is the case of every till today.
		const serving = useWhoServesStore().personForNewLine(item);
		if (serving) item = { ...item, ...serving };
		addItemToInvoice(item, qty, options.asksOptions ? { separateLine: true } : undefined);
		if (options.asksOptions) {
			const added = invoiceItems.value.findLast((line) => line.item_code === item.item_code);
			if (added) awaitingOptions.add(toRaw(added));
		}
		//// Neoffice — and ask once what the item is, for the person it asks for (NeoSalon, lot G1)
		askTheKindOf(item);
		//// Neoffice — restaurant editing of a cart line, none of which upstream has. hasUnsentChanges
		//// tracks what has not yet been fired to the kitchen (8aa35c29, 2026-03-20), and the two
		//// functions below write the free-text instruction and the structured modifier JSON,
		//// re-applying the modifier price adjustment in place so a second edit replaces the first
		//// instead of stacking (4df0caf1, 2026-03-21 Phase 4A; 87b37ffd, 2026-03-23, recalculates so
		//// the Grand Total follows; c6c81bf1, 2026-03-27, quantity from an option; f1b2c434,
		//// 2026-03-31, addresses the row by index since duplicates of a dish are legitimate).
		//// Phase 4A - structured item modifiers with groups, options, and price… — 4df0caf + 458d81a (+6 more)
		hasUnsentChanges.value = true;
	}

	//// Neoffice — fix round 2: the changes of the details dialog whose raise of a sent line has been applied. The cart applies the
	//// dialog's change itself and hands the same object to its parent, which applies it again: on a line that waits that is
	//// harmless, on a sent line the second pass added the units a second time. Keyed by the change object, so a later raise
	//// made with a new object adds its own units (NeoResto lot 1, task 22).
	const appliedRaises = new WeakSet();

	//// Neoffice — fix round 3: the changes of the details dialog already dealt with, applied or reported. A row handed over that the cart
	//// no longer holds is either one the first pass of the same change merged away (nothing to say) or one a refresh of the cart
	//// replaced while the dialog was open (the cashier must hear that nothing was changed, once, not once per pass).
	const settledChanges = new WeakSet();

	//// Neoffice — the lines added to be given their options, which the options dialog has not closed on yet (asked on 18.12.2026)
	const awaitingOptions = new WeakSet();

	// Whether a line carries a supplement, an option or a remark: the dialog writes « [] » when nothing was chosen
	function holdsOptions(line) {
		if (String(line.posa_special_instructions || "").trim()) return true;
		try {
			const chosen = JSON.parse(line.posa_item_modifiers || "[]");
			return Array.isArray(chosen) ? chosen.length > 0 : Boolean(chosen);
		} catch {
			return Boolean(line.posa_item_modifiers);
		}
	}

	/**
	 * The options dialog closed on a line the till added to be given its options. A dish given a supplement (or any option, or a remark)
	 * stays a line of its own, with its supplement under it: the supplement is on that dish and on no other. A dish given nothing joins
	 * the plain line of that dish, as it would have without the options (asked on 18.12.2026: « 2 rösti avec un œuf en supplément »
	 * did not say which rösti had the egg).
	 * @param {Object} row - The cart row the dialog was opened on
	 * @returns {boolean} Whether the line was merged into a plain one
	 */
	function settleOptionsLine(row) {
		const line = invoiceItems.value.find((l) => l === row || toRaw(l) === toRaw(row));
		if (!line || !awaitingOptions.has(toRaw(line))) return false;
		awaitingOptions.delete(toRaw(line));
		// A dish whose price is still to be typed is not merged: the price dialog follows, on this line
		if (holdsOptions(line) || !(Number(line.rate) > 0)) return false;
		const plain = { ...line, posa_item_modifiers: "", posa_special_instructions: "", _modifiers_applied: 0 };
		const quantity = line.quantity;
		removeItem(line);
		addItemToInvoice(plain, quantity);
		return true;
	}

	//// Neoffice — the « + » of a dish of a menu has no price of its own to bill (14.12.2026)
	function warnMenuLineQuantity() {
		showWarning(__("This dish is part of a menu: take one more from the card."));
	}

	function warnRowGone() {
		showWarning(__("This line is no longer in the cart (the cart was refreshed). Please try again."));
	}

	//// Neoffice — units added to a line that has left for the kitchen: they go on a line of their own, as a plain add of the same
	//// dish, never on the line the kitchen has; the new line has no status, so the kitchen dialog offers it (NeoResto lot 1,
	//// task 22, fix round 1). Fix round 2: the unit is billed as the line it comes from (its rate set by hand, its discount),
	//// so it is merged only into a line that waits and bills the same way, and a new line takes those terms. The caller has
	//// checked the stock for the raise, so this is the add without that check.
	function addUnitsOnANewLine(line, quantity) {
		addItemToInvoice(
			{ ...line, kds_status: "" },
			Math.round(quantity * 10000) / 10000,
			{ sameTermsOnly: true }
		);
		hasUnsentChanges.value = true;
	}

	//// Neoffice — one unit more of a dish whose line carries a special note or options (the « + » of the cart): the unit is a PLAIN one, on the plain line that waits when there is one
	//// (addItem merges it) or on a line of its own, never on the noted line: « 1× steak saignant » plus a tap is « 1× saignant, 1× steak », not « 2× saignant » (the product owner,
	//// 08.11.2026). It is billed at the dish's own price (the options' adjustment taken off), on the same terms as the line it comes from (a rate set by hand, a discount), and it checks the stock.
	/**
	 * @param {Object} row - The cart row of the line that carries the note
	 * @returns {boolean} Whether a unit was added
	 */
	function addAPlainUnitOf(row) {
		const line = invoiceItems.value.find((l) => l === row || toRaw(l) === toRaw(row));
		if (!line) {
			warnRowGone();
			return false;
		}
		//// Neoffice — a dish of a menu is one dish: a unit more would be billed at what the menu's line carries (0, or the menu's price), never the dish's (tester, 14.12.2026)
		if (isMenuLine(line)) {
			warnMenuLineQuantity();
			return false;
		}
		if (settingsStore.shouldEnforceStockValidation() && shouldValidateItemStock(line)) {
			const totalQty = getCartStockQtyForItem(invoiceItems.value, line.item_code) + rowStockQty(line, 1);
			const check = checkStockAvailability(line, totalQty);
			if (!check.available) {
				showWarning(check.error);
				return false;
			}
		}
		const own = Math.max(0, (Number(line.rate) || 0) - (Number(line._modifiers_applied) || 0));
		addItemToInvoice(
			{
				...line,
				rate: own,
				price_list_rate: own,
				posa_special_instructions: "",
				posa_item_modifiers: "",
				_modifiers_applied: 0,
				kds_status: "",
			},
			1,
			{ sameTermsOnly: true }
		);
		hasUnsentChanges.value = true;
		return true;
	}

	//// Neoffice — an option added afterwards goes to the units it is for (asked on 23.12.2026: two beers, one with grenadine; the option was written on the whole
	//// line, so on both). The units leave their line for one of their own, right under it, which the options are then written on. Nothing else changes: same price,
	//// same remark, same state at the kitchen (a drink already sent is not sent a second time).
	/**
	 * @param {Object} row - The cart row of the line
	 * @param {number} units - The units the options are for
	 * @returns {Object|null} The row to write the options on: the new one, or the line itself when they are for all of it (or it cannot be split); null when it is gone
	 */
	function takeUnitsForOptions(row, units) {
		const at = invoiceItems.value.findIndex((l) => l === row || toRaw(l) === toRaw(row));
		if (at < 0) return null;
		const line = invoiceItems.value[at];
		const taken = Math.floor(Number(units)) || 0;
		if (taken < 1 || taken >= line.quantity || !canTakeOptionsForSome(line)) return line;
		//// Neoffice — units of a line the kitchen has: a change to validate, and no new send (24.12.2026)
		holdWhatWasSent(line);
		const own = { ...toRaw(line), quantity: taken, posa_item_modifiers: "" };
		// A row of its own: nothing of the line's identity nor of a discount it derived (as an offered part, utils/offeredRows.js)
		//// Neoffice — `order_rows` too: the row of the table's order stays with the line the units leave (utils/sharedOrder.js)
		for (const key of ["name", "idx", "_derived_discount_percentage", "posa_row_id", "order_rows"]) delete own[key];
		//// Neoffice — told to the server, which keeps them in the send of their line (24.12.2026)
		keepTheSendOf(own, line);
		line.quantity -= taken;
		recalculateItem(line);
		invoiceItems.value.splice(at + 1, 0, own);
		const added = invoiceItems.value[at + 1];
		recalculateItem(added);
		rebuildIncrementalCache();
		hasUnsentChanges.value = true;
		return added;
	}

	/**
	 * Update special instructions on an item (restaurant mode).
	 */
	function updateItemInstructions(itemCode, uom, instructions) {
		const item = uom
			? invoiceItems.value.find((i) => i.item_code === itemCode && i.uom === uom)
			: invoiceItems.value.find((i) => i.item_code === itemCode);

		if (item) {
			//// Neoffice — a line the kitchen has: a change to validate (24.12.2026)
			holdWhatWasSent(item);
			item.posa_special_instructions = instructions;
			hasUnsentChanges.value = true;
		}
	}

	//// Neoffice — the waiter gives one line another service family (« une entrée prise en plat »), until the line has left for the
	//// kitchen: the family a line was sent under is the one the kitchen has. By row, like every change of a restaurant line.
	/**
	 * @param {Object} row - The cart row of the line
	 * @param {string} family - One of SERVICE_FAMILIES
	 * @returns {boolean} Whether the line was changed
	 */
	function setServiceFamily(row, family) {
		const line = invoiceItems.value.find((l) => l === row || toRaw(l) === toRaw(row));
		if (!line || !SERVICE_FAMILIES.includes(family) || !canChangeFamily(line)) return false;
		//// Neoffice — the course of a dish held back, already in the saved order: a change to validate (24.12.2026)
		holdWhatWasSent(line);
		line.service_family = family;
		hasUnsentChanges.value = true;
		return true;
	}

	/**
	 * Update item modifiers with structured JSON and adjust price.
	 */
	function updateItemModifiers(
		itemCode,
		uom,
		modifiersJson,
		instructions,
		priceAdjustment,
		quantityValue = 0,
		itemIndex = -1
	) {
		// Use index if provided (avoids matching wrong item when duplicates exist)
		const item =
			itemIndex >= 0 && itemIndex < invoiceItems.value.length
				? invoiceItems.value[itemIndex]
				: uom
				? invoiceItems.value.find((i) => i.item_code === itemCode && i.uom === uom)
				: invoiceItems.value.find((i) => i.item_code === itemCode);

		if (item) {
			//// Neoffice — a line the kitchen has: a change to validate (24.12.2026)
			holdWhatWasSent(item);
			item.posa_item_modifiers = modifiersJson;
			item.posa_special_instructions = instructions;
			//// Neoffice — the adjustment the line carries is replaced by the new one, either way: a lowering (« no
			//// side − 1.50 ») was applied only when it replaced an earlier adjustment, never as the first one
			//// nor after the options went back to zero, so the dish kept its full price (NeoResto lot 1, task 27).
			const applied = Number(item._modifiers_applied) || 0;
			const adjustment = Number(priceAdjustment) || 0;
			if (adjustment !== applied) {
				//// Neoffice — never below zero (task 27, fix round 1): the line keeps what its options really took
				//// off, so taking the option back gives the dish its own price again.
				const own = (item.rate || 0) - applied;
				item.rate = Math.max(0, own + adjustment);
				item.price_list_rate = item.rate;
				//// Neoffice — the adjustment the line now carries, whichever way it went (see above).
				item._modifiers_applied = Math.round((item.rate - own) * 1e6) / 1e6;
				//// Neoffice — what was announced at booking is for what she booked: an option added since comes on top of it (utils/announcedPrice.js)
				if (item.announced_price != null) item.announced_price = Math.max(0, item.announced_price + item._modifiers_applied - applied);
			}
			// Apply quantity from option if set
			if (quantityValue > 0) {
				item.quantity = quantityValue;
			}
			// Recalculate item totals and rebuild cache so Grand Total updates immediately
			recalculateItem(item);
			rebuildIncrementalCache();
			hasUnsentChanges.value = true;
		}
	}

	/**
	 * Update item quantity with stock validation.
	 * Wraps useInvoice.updateItemQuantity to enforce stock limits
	 * when the user clicks +/- or types a new quantity.
	 * The quantity is the paid units. Same-SKU gifts are added ON TOP as a
	 * separate free row (never carved); only legacy carved rows
	 * (gwp_same_item_row === 1, from older drafts) are folded back in here.
	 */
	function updateItemQuantity(itemCode, quantity, uom = null, row = null) {
		//// Neoffice — fix round 3: a row handed over that the cart no longer holds (a refresh replaced the cart) is no reason to
		//// change another line of that item and unit: nothing is changed, and the cashier is told.
		if (row && invoiceItems.value.indexOf(row) < 0) {
			warnRowGone();
			return;
		}
		const item =
			//// Neoffice — the row the cart means, when it hands it over: the same dish can sit twice in a table's cart (the
			//// line the kitchen has, the line that waits), and the first line of that item and unit is not always the one
			//// whose stepper was pressed. A caller with no row keeps the lookup (NeoResto lot 1, task 22, fix round 1).
			row
				? row
				: uom
					? invoiceItems.value.find(
							//// Neoffice — the stepper's quantity is the paid line's, never an offered row's (task 24).
							(i) => i.item_code === itemCode && i.uom === uom && !i.is_free_item && !isOfferedRow(i)
						)
					: //// Neoffice — the paid line's, never an offered row's (task 24).
						invoiceItems.value.find((i) => i.item_code === itemCode && !i.is_free_item && !isOfferedRow(i));

		if (!item) return;

		const newQty = Number.parseFloat(quantity) || 1;
		//// Neoffice — and no quantity raised by the field or the stepper (same reason, 14.12.2026)
		if (isMenuLine(item) && newQty > item.quantity) {
			warnMenuLineQuantity();
			return;
		}
		//// Neoffice — the quantity of a dish held back, already in the saved order: a change to validate (24.12.2026). A line the kitchen has is counted by `removedSentLines`.
		if (item.kds_status === "Waiting") holdWhatWasSent(item);
		//// Neoffice — a line paid by sessions of a package is paid for the quantity the site agreed to: another quantity gives the package back, and the line is a
		//// paid one again (the cashier uses the package once more for the new quantity). NeoSalon lots G11, voie 1.
		//// Neoffice — but a line paid by the LAST session of its package keeps it when units are added: they are paid, on a line beside it. The « + » on a cut the loyalty programme gives
		//// took the free one away and asked for two at the full price (24.12.2026).
		const paidBesideTheLastSession =
			Boolean(item.customer_package) && newQty > item.quantity && item.package_remaining === 0;
		if (item.customer_package && newQty !== item.quantity && !paidBesideTheLastSession) {
			clearPackageOfLine(item);
		}
		// Same-item gift rows carved out of this line
		const carved = invoiceItems.value.filter(
			(i) =>
				i.is_free_item &&
				Number(i.gwp_same_item_row) === 1 &&
				i.item_code === itemCode &&
				i.uom === item.uom
		);
		const lineQty =
			item.quantity +
			carved.reduce((sum, i) => sum + (Number.parseFloat(i.quantity) || 0), 0);

		// Only validate when quantity is increasing
		//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
		if (
			newQty > lineQty &&
			settingsStore.shouldEnforceStockValidation() &&
			shouldValidateItemStock(item)
		) {
			const otherLinesQty =
				getCartStockQtyForItem(invoiceItems.value, item.item_code) -
				rowStockQty(item, lineQty);
			const totalQty = otherLinesQty + rowStockQty(item, newQty);
			const check = checkStockAvailability(item, totalQty);
			if (!check.available) {
				showWarning(check.error);
				return;
			}
		}

		//// Neoffice — see paidBesideTheLastSession above: a new line of its own, or the paid line of the same article that is already there (addItem merges it, never into a package's line)
		if (paidBesideTheLastSession) {
			const paid = { ...toRaw(item), kds_status: "" };
			clearPackageOfLine(paid);
			addItemToInvoice(paid, Math.round((newQty - item.quantity) * 10000) / 10000);
			hasUnsentChanges.value = true;
			return;
		}

		//// Neoffice — a line that has left for the kitchen never takes a new unit: raised from 4 to 5, the 5th was billed on a
		//// line the kitchen had already, and never sent. The difference goes on a line of its own (addItem merges it into the
		//// line that waits when there is one), which the kitchen dialog offers; the sent line stays at what the kitchen has
		//// (NeoResto lot 1, task 22, fix round 1).
		if (hasLeftForTheKitchen(item) && newQty > item.quantity) {
			addUnitsOnANewLine(item, newQty - item.quantity);
			return;
		}

		// Typed qty replaces a legacy carved split; the next offer pass adds the gift on top
		if (carved.length) {
			invoiceItems.value = invoiceItems.value.filter((i) => !carved.includes(i));
		}
		//// Neoffice — the line is handed over, so the base update changes THAT line (NeoResto lot 1, task 22, fix round 1).
		baseUpdateItemQuantity(itemCode, quantity, uom, item);
		hasUnsentChanges.value = true;
	}

	//// Neoffice — money ALREADY taken from the customer by a terminal or QR
	//// payment whose sale is not yet booked. It lives in the store, not in the
	//// payment dialog, because every way out of a sale must be able to see it:
	//// closing the payment dialog, clearing the cart, starting a new sale. It
	//// used to live only in the dialog, so closing that dialog made the money
	//// invisible — 18.08: two payments collected, no sale, no warning
	//// anywhere. Reproduced on osiris the next morning (PI-2026-00000075).
	const collectedUnbooked = ref([]);
	const collectedUnbookedTotal = computed(() =>
		roundCurrency(collectedUnbooked.value.reduce((sum, e) => sum + (e.amount || 0), 0))
	);
	function noteCollected(entry) {
		collectedUnbooked.value.push(entry);
	}
	/** Call once the money is accounted for — booked, cancelled or refunded. */
	function clearCollected() {
		collectedUnbooked.value = [];
	}

	// A cart loaded from a draft leaves its serials held by that draft
	//// Neoffice — this function is async in our fork (see the note inside): upstream called
	//// clearCart fire-and-forget, and selecting a table then loading its draft raced that
	//// un-awaited cleanup (2f0b4b8f, 2026-03-21 "table draft loading fails silently due to async
	//// clearCart race"). Upstream develop's returnSerials option is kept.
	//// table draft loading fails silently due to async clearCart race — 2f0b4b8
	//// Neoffice — `stillCorrects`: the order is only read again, and the sale it corrects is still the one (see correctedSale)
	async function clearCart({ returnSerials = !currentDraftId.value, stillCorrects = false } = {}) {
		// Cancel any pending offer processing
		debouncedProcessOffers.cancel();
		offerQueue.cancel();

		//// Neoffice — upstream calls clearCart() fire-and-forget. Selecting a table and then
		//// loading its draft raced that un-awaited cleanup: the draft was wiped right after being
		//// loaded, silently. clearCart is async now and every caller awaits it (2f0b4b8f,
		//// 2026-03-21 "table draft loading fails silently due to async clearCart race").
		//// No `customer.value = null` after it either: useInvoice's clearCart puts the POS
		//// Profile's default customer back, and nulling it here raced that restore (6269ceec,
		//// 2026-04-05 "restore default customer after completing a sale").
		await clearInvoiceCart({ returnSerials });
		offerHeaderDiscount.value = 0;
		//// Neoffice — the next sale starts with the account's own person again (« Who did the work? », NeoSalon, lot G1)
		useWhoServesStore().newSale();

		offersStore.clearOneTimeContext();
		appliedOffers.value = [];
		appliedCoupon.value = null;
		fnfEligibility.value = null;
		fnfEligibilityKey = null;
		fnfResult.value = null;
		fnfCouponOverride.value = null;
		currentDraftId.value = null;
		targetDoctype.value = "Sales Invoice";
		//// Neoffice — restaurant / takeaway / guest-order state has no upstream equivalent, so
		//// upstream's clearCart leaves it behind and the NEXT ticket inherits the previous table,
		//// its KDS status and whatever a guest had already paid by QR (458d81a9 2026-03-20
		//// restaurant mode; 644ad918 2026-03-26 takeaway; 6d7195f4 2026-03-30 guest paid amount;
		//// 1c05e7c7 2026-04-01 tips shown separately).
		//// Neoffice — the table goes through its setter: useInvoice keeps a mirror of it (see
		//// setRestaurantTable) and submit_invoice reads THAT copy, so clearing only the store's own
		//// ref let the ticket after a paid table ticket be saved on the same table.
		setRestaurantTable(null);
		//// Neoffice — the number of people belongs to the table that is gone, and so does the question asked about it (NeoResto lot 1, covers): the next table starts with none.
		restaurantCovers.value = null;
		coversAsk.value = null;
		//// Neoffice — and the beeper belongs to the guest that is gone, and so does the question about it (NeoResto, beepers layer 1).
		restaurantBeeper.value = null;
		beeperAsk.value = null;
		//// Neoffice — and so does the note: the next table opens on its first note, with no name, and the question about moving lines or naming a group dies with the table (NeoResto lot 1, notes).
		restaurantNote.value = 1;
		restaurantNoteName.value = "";
		serverNotes.value = [];
		noteAsk.value = null;
		isTakeaway.value = false;
		takeawayNumber.value = "";
		kdsStatus.value = "Pending";
		hasUnsentChanges.value = false;
		//// Neoffice — a cleared cart holds no dish that had left for the kitchen.
		sentLinesAtOpen.value = [];
		kitchenHas.value = {};
		//// Neoffice — nor anything read of an order
		orderRead.value = null;
		readFromTheDevice.value = null;
		keptOrder.value = null;
		if (!stillCorrects) corrects(null); //// Neoffice — see correctedSale
		//// Neoffice — idem for the courses held back (24.12.2026)
		heldLinesAtOpen.value = [];
		guestPaidAmount.value = 0;
		guestTipAmount.value = 0;
		//// Neoffice — the check of a phone's paid cart ends with its ticket (scanning in the shop, lot 4)
		shopCartCheck.value = null;
		shopCartCheckOpen.value = false;
		shopCart.value = null;
		//// Neoffice — and so does the appointment that was taken over: its draft is no longer the cart's (NeoSalon, step 2, lot G4)
		appointment.value = null;

		// Reset offer processing state
		//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
		offerProcessingState.value.lastCartHash = "";
		offerProcessingState.value.error = null;
		offerProcessingState.value.retryCount = 0;

		// Sync the empty snapshot
		syncOfferSnapshot();
	}

	//// Neoffice — not taken: upstream's « Create Only Sales Order » goes with its recomputed prices
	function setTargetDoctype(doctype) {
		targetDoctype.value = doctype;
		//// Neoffice — not taken: upstream's « Create Only Sales Order » goes with its recomputed prices
	}

	const deliveryDate = ref("");
	const writeOffAmount = ref(0);
	//// Neoffice — cart state upstream has none of: the tip and the loyalty redemption chosen in
	//// the payment dialog, the restaurant table the ticket belongs to, takeaway mode and its
	//// number, the KDS status, the "not yet sent to the kitchen" flag, and what the guests already
	//// settled from their phones (104959e6, 2026-03-19; e9d1622a, 2026-03-23; 8aa35c29,
	//// 2026-03-20; 644ad918, 2026-03-26 takeaway; 6d7195f4 / 214125e5, 2026-03-30 guest payments).
	//// The two setters below exist because the production bundle turns the destructured
	//// posProfile / posOpeningShift into const bindings, so assigning them from a component threw
	//// at the till while dev mode worked (b44f194b, 2026-03-21).
	//// use setter functions for posProfile/posOpeningShift to avoid const as… — b44f194 + 458d81a (+6 more)
	const tipAmount = ref(0);
	const loyaltyData = ref(null);
	const restaurantTable = ref(null);
	//// Neoffice — the question « How many people? » is open on this table: "open" (asked by itself when the table was opened empty), "change" (asked from the header), null (not asked). It lives with the table so that
	//// clearing the cart closes it (NeoResto lot 1, covers; composables/useCovers).
	const coversAsk = ref(null);
	//// Neoffice — the question « Which beeper? » is open on this order: "open" (asked by itself when a table was opened empty), "change" (asked from the header), "wait" (it is the next question, behind
	//// « How many people? »), null (not asked). It lives with the order so that clearing the cart closes it (NeoResto, beepers layer 1; composables/useBeeper).
	const beeperAsk = ref(null);
	//// Neoffice — the order of the table was read from this device, the network being cut: `{ at }`, since when, null when the device never had it; null for an order of the server (24.12.2026)
	const readFromTheDevice = ref(null);
	//// Neoffice — this cart is an order validated without the network, which waits on the device and was given back to the waiter (utils/offline/ordersToSend.js, 24.12.2026)
	const keptOrder = shallowRef(null);
	//// Neoffice — the sale made without the network that this cart corrects, `{ queueId, offlineId, letGo, takenBy }` (`takenBy`: who was signed in when it was taken in hand): it stays on the device until the cart is paid or left (utils/offline/saleInHand.js,
	//// 24.12.2026). The page of the till held it, and leaving the cart did not end it: the next bill, of another table, took the place of that sale, which was never booked
	const correctedSale = shallowRef(null);
	function corrects(sale) {
		correctedSale.value?.letGo();
		correctedSale.value = sale;
	}
	//// Neoffice — the question about a note of the table (NeoResto lot 1, notes; composables/useTableNotes): { kind: "move", to, count } asks whether the lines not sent follow the waiter to another note, { kind: "name", rank }
	//// asks the name of a note, null is no question. It lives with the table so that clearing the cart closes it.
	const noteAsk = ref(null);
	//// Neoffice — isTakeaway and takeawayNumber are no longer the store's own refs: they are useInvoice's (destructured
	//// at the top of the store), where the lines are taxed and the sale is paid (NeoResto lot 1, task 11).
	const kdsStatus = ref("Pending");
	const hasUnsentChanges = ref(false);
	//// Neoffice — what had left for the kitchen when the order of the table was read back (NeoResto lot 1, product owner, 03.11.2026): a dish taken off since is known by comparing
	//// the cart with it (`removedSentLines`), and « Back » asks before it drops the removal. See utils/removedSentLines.
	const sentLinesAtOpen = ref([]);
	const removedSentLines = computed(() => removedSentLinesOf(sentLinesAtOpen.value, invoiceItems.value));
	//// Neoffice — and the lines the kitchen has that the waiter changed since (an option, a remark, the price): « Validate » saves them, « Back » asks (24.12.2026)
	const heldLinesAtOpen = ref([]);
	const changedSentLines = computed(() => changedSentLinesOf(invoiceItems.value, heldLinesAtOpen.value));
	//// Neoffice — what the kitchen had of the order when it was put in the cart, line by line (utils/atTheKitchen.js, 24.12.2026)
	const kitchenHas = shallowRef({});
	const guestPaidAmount = ref(0);
	const guestTipAmount = ref(0);
	//// Neoffice — scanning in the shop (lot 4): a cart the customer paid on the phone, taken over, waits for the seller's check
	//// (components/shop/ShopCartControl.vue): its code, the lines it was paid for, what was paid; and whether the check is open.
	const shopCartCheck = ref(null);
	const shopCartCheckOpen = ref(false);
	//// Neoffice — the cart of a phone this sale is, `{ code, invoice }`, paid on it or not, or null: a ticket put on hold keeps it (composables/useShopCart, 28.12.2026)
	const shopCart = ref(null);
	//// Neoffice — the appointment of a salon taken over by the till (composables/useAppointment): { booking, invoice, customer_name, starts_at, ends_at }, or null. Its draft is the one the
	//// payment submits (shopCartInvoice); the cart says whose appointment it is, and the payment is refused without the network (NeoSalon, step 2, lot G4).
	const appointment = ref(null);

	function setPosProfile(profile) {
		posProfile.value = profile;
	}

	function setPosOpeningShift(shift) {
		posOpeningShift.value = shift;
	}

	function setDeliveryDate(date) {
		deliveryDate.value = date;
	}

	function setWriteOffAmount(amount) {
		writeOffAmount.value = amount || 0;
	}

	//// Neoffice — setters for cart state upstream does not carry: ERPNext-native loyalty
	//// redemption chosen in the payment dialog (104959e6, 2026-03-19), the restaurant table
	//// the ticket belongs to — mirrored into useInvoice so submit_invoice can release it
	//// (45435e47, 2026-03-24) — and the per-ticket KDS status plus the "changes not yet sent
	//// to the kitchen" flag (8aa35c29 / e005b94b, 2026-03-20/21).
	function setLoyaltyData(data) {
		loyaltyData.value = data || null;
	}

	//// Neoffice — added function of ours (tables); upstream keeps its unanswered payments here: not taken: upstream keeps an unanswered payment in the browser; ours asks the server for the sale by its request key (#2296)
	function setRestaurantTable(table) {
		restaurantTable.value = table;
		baseRestaurantTable.value = table;
	}

	//// Neoffice — how many people are seated at the table (NeoResto lot 1, covers): a whole number from 1 to 99, null for none. Anything else is no number, and is stored as none, so that a payload never carries an invalid value.
	function setRestaurantCovers(covers) {
		restaurantCovers.value = normalizeCovers(covers);
	}

	//// Neoffice — the number of the beeper handed to the guest (NeoResto, beepers layer 1): a whole number from 1 to 99, null for none. Anything else is no number, and is stored as none, so that a payload never carries an invalid one.
	function setRestaurantBeeper(beeper) {
		restaurantBeeper.value = normalizeBeeper(beeper);
	}

	//// Neoffice — the note of the table in front of the waiter (NeoResto lot 1, notes): its rank (1 for none), its name, and the notes the server told of the table. A new note exists only here, in the cart, until its first « Valider »:
	//// `restaurantNotes` is the server's list plus that note, which is "pending" while the server does not have it.
	function setRestaurantNote(rank) {
		restaurantNote.value = effectiveRank(rank);
	}

	//// Neoffice — added function of ours (tables); upstream keeps its unanswered payments here: not taken: upstream keeps an unanswered payment in the browser; ours asks the server for the sale by its request key (#2296)
	function setRestaurantNoteName(name) {
		restaurantNoteName.value = cleanNoteName(name);
	}

	//// Neoffice — added function of ours (tables); upstream keeps its unanswered payments here: not taken: upstream keeps an unanswered payment in the browser; ours asks the server for the sale by its request key (#2296)
	function setRestaurantNotes(notes) {
		serverNotes.value = normalizeNotes(notes);
	}

	//// Neoffice — added function of ours (tables); upstream keeps its unanswered payments here: not taken: upstream keeps an unanswered payment in the browser; ours asks the server for the sale by its request key (#2296)
	/** Changes what the cart knows of a note the server has (its name after a rename): the list is the server's, only its entry for that rank moves. */
	function patchRestaurantNote(rank, patch) {
		const wanted = effectiveRank(rank);
		serverNotes.value = serverNotes.value.map((note) => (note.note === wanted ? { ...note, ...patch } : note));
	}

	const restaurantNotes = computed(() => withPendingNote(serverNotes.value, restaurantNote.value, restaurantNoteName.value));

	//// Neoffice — added function of ours (kitchen); upstream keeps its unanswered payments here, see setRestaurantNotes
	function setKdsStatus(status) {
		kdsStatus.value = status;
	}

	function markChangesSent() {
		hasUnsentChanges.value = false;
		//// Neoffice — saved: what the lines say now is what the kitchen has (24.12.2026)
		forgetWhatWasSent(invoiceItems.value);
		heldLinesAtOpen.value = heldLinesOf(invoiceItems.value);
	}

	//// Neoffice — called once the order of a table has been put in the cart: the lines the kitchen has now are the ones a removal is measured against (see `removedSentLines`).
	function rememberSentLines() {
		sentLinesAtOpen.value = sentLinesOf(invoiceItems.value);
		//// Neoffice — idem for the courses held back (24.12.2026)
		heldLinesAtOpen.value = heldLinesOf(invoiceItems.value);
		//// Neoffice — and line by line: what the waiter tells the cook in a cut is measured against it
		nameTheLines(toRaw(invoiceItems.value));
		kitchenHas.value = atTheKitchen(invoiceItems.value);
	}

	//// Neoffice — what the till read of the table's order (utils/sharedOrder.js, 24.12.2026): called once the order is in the cart with everything the cart shows of it. A server that does
	//// not join by row, or a cart that is no table's, reads nothing, and is saved as it always was.
	/** @param {Object|null} order - The answer of open_table / get_table_order */
	function rememberTheOrderRead(order) {
		const rows = restaurantTable.value?.name ? rowsRead(order) : null;
		orderRead.value = rows && {
			rows,
			customer: customer.value?.name || customer.value || null,
			restaurant_table: restaurantTable.value.name,
			restaurant_note: restaurantNote.value,
			// What the server holds: the people the waiter counted before a guest's order came in are a change of his, still to be written
			restaurant_covers: order.covers ?? null,
			restaurant_beeper: order.beeper ?? null,
		};
	}

	/** The order as this cart has just written it, for the save that follows on the same cart (a payment after a send). `payload` is what was saved. */
	function rememberTheOrderSaved(payload) {
		//// Neoffice — with the saves made since, which nobody has answered yet (24.12.2026)
		if (orderRead.value && payload?.read_order) orderRead.value = readingOfTheSaved(payload, orderRead.value.tries);
	}

	//// Neoffice — added. The site reads two hundred of them at the most (MAX_TRIES)
	const TRIES_NAMED = 100;
	/** This cart is about to be saved, and nobody may ever say whether it was: the next save of it names this one. `payload` is what is saved, with its `send_id`. */
	function rememberTheSend(payload) {
		if (orderRead.value && payload.read_order) orderRead.value = { ...orderRead.value, tries: [...(orderRead.value.tries || []), asATry(payload)].slice(-TRIES_NAMED) };
	}

	//// Neoffice — the whole order in front of the waiter, to keep it on the device when nobody answers (utils/offline/ordersToSend.js) and to give it back as he validated it: its lines are not
	//// added again one by one, which would price and place them anew (24.12.2026).
	const ofTheOrder = {
		customer,
		currentDraftId,
		kdsStatus,
		orderRead,
		restaurantCovers,
		restaurantBeeper,
		restaurantNote,
		restaurantNoteName,
		serverNotes,
		guestPaidAmount,
		guestTipAmount,
		isTakeaway,
		takeawayNumber,
		additionalDiscount,
		appliedOffers,
		appliedCoupon,
		couponTakesMoney, //// Neoffice — or its order would no longer name a coupon that takes nothing off
	};

	/** @param {(lines: Array<Object>) => Array<Object>} [only] - The lines that are validated, when they are not all of the cart's */
	function copyOfTheOrder(only = (lines) => lines) {
		// The lines keep their names, so that the same line sent twice is one line
		nameTheLines(toRaw(invoiceItems.value));
		const values = Object.fromEntries(Object.entries(ofTheOrder).map(([name, held]) => [name, held.value]));
		return JSON.parse(JSON.stringify({ ...values, lines: only(invoiceItems.value) }));
	}

	/** @param {{ key: string, cart: Object }} order - An order of the device, its `cart` made by `copyOfTheOrder` */
	async function giveTheOrderBack(order, table) {
		await clearCart();
		setRestaurantTable(table);
		for (const [name, held] of Object.entries(ofTheOrder)) if (order.cart[name] !== undefined) held.value = order.cart[name];
		invoiceItems.value = order.cart.lines.map((line) => ({ ...line }));
		//// Neoffice — the sale names its coupon by its code, which clearCart took off with the rest (29.12.2026)
		couponCode.value = appliedCoupon.value?.code || null;
		couponIsACard.value = Boolean(appliedCoupon.value?.isGiftCard); //// Neoffice — a gift card pays beside an offer (useInvoice)
		nameTheCouponOfItsLines();
		rebuildIncrementalCache();
		syncOfferSnapshot();
		// Validated already: what he adds, changes or takes off from here on is said against that, as it is of an order the kitchen has
		markChangesSent();
		rememberSentLines();
		keptOrder.value = order;
	}

	/** The order this cart adds to was paid or cancelled at another device: the dishes added here, held back ones included, are to validate again. */
	function theOrderIsClosed() {
		const read = orderRead.value?.rows || {};
		for (const line of invoiceItems.value) if (!(line.order_rows?.[0] in read)) line.kds_status = "";
	}

	/** The order in front of the waiter is one the server has now: it has left by itself while he went on typing, or with his payment. What he did since is still to be validated. */
	function theKeptOrderHasLeft(payload, answer) {
		keptOrder.value = null;
		//// Neoffice — emptied, it was cancelled: what he orders from here on is a new one (24.12.2026)
		if (answer.cancelled) currentDraftId.value = null;
		else if (!currentDraftId.value && answer.name) currentDraftId.value = answer.name;
		rememberTheOrderSaved(payload);
	}

	async function submitInvoice(options = {}) {
		if (invoiceItems.value.length === 0) {
			showWarning(__("Cart is empty"));
			return;
		}
		if (!customer.value) {
			showWarning(__("Please select a customer"));
			return;
		}

		// Capture one-time offer redemptions before submission can clear the cart.
		const customerName = customer.value?.name || customer.value || null;
		const oneTimeRuleNames = appliedOffers.value
			.filter((o) => o.offer?.one_time_per_customer)
			.map((o) => o.code)
			.filter(Boolean);
		const wasOffline = offlineState.isOffline;

		//// Neoffice — a takeaway ticket has no table to find its draft by: the payment settles the draft the kitchen was told about
		//// (currentDraftId, kept when paying sent the unsent lines), as a phone's cart is sold as the draft it already is
		//// (shopCartInvoice). Without its name the payment saved a SECOND draft and submitted that one, leaving the first as a ghost
		//// ticket on the takeaway counter and in the kitchen (neoffice-maintenance#1972). Only a restaurant takeaway ticket: there
		//// currentDraftId is a server invoice name (a retail ticket's is a local draft id), and a table finds its draft by the table.
		if (isTakeaway.value && !restaurantTable.value?.name && currentDraftId.value && !shopCartInvoice.value) {
			shopCartInvoice.value = currentDraftId.value;
		}

		//// Neoffice — upstream submits with (doctype, deliveryDate, writeOff) only. Loyalty points
		//// redeemed at payment time and the restaurant tip are decided inside the payment dialog,
		//// so they must travel the whole chain down to submit_invoice or they are silently dropped
		//// from the invoice (104959e6 2026-03-19 loyalty; e9d1622a 2026-03-23 "pass tip_amount
		//// through full payment chain").
		const result = await baseSubmitInvoice(
			targetDoctype.value,
			deliveryDate.value,
			writeOffAmount.value,
			//// Neoffice — loyalty redemption and restaurant tip travel with the submit (see above).
			loyaltyData.value,
			tipAmount.value,
			Boolean(options.isCreditSale),
			options.receivableAccount || null,
			//// Neoffice — the appointment of a salon this sale collects (NeoSalon, step 2, lot G4)
			appointment.value?.booking || null,
			appointment.value?.starts_at?.slice(0, 10) || null,
			//// Neoffice — the cashier keeps the online surplus as the customer's credit because she asked (voie 4, 19.11.2026)
			Boolean(options.keepOnlineSurplusAsCredit),
			//// Neoffice — the stay a hotel restaurant puts the whole sale on (`{ reservation }`); null for any other sale
			options.roomCharge || null,
			//// Neoffice — the order of the table this payment settles (24.12.2026)
			restaurantTable.value?.name ? currentDraftId.value : null
		);
		// Reset write-off amount and loyalty after successful submission
		if (result) {
			writeOffAmount.value = 0;
			//// Neoffice — the loyalty redemption and the tip are one-shot: leaving them set after a
			//// successful submit would re-apply the previous customer's points and re-charge their tip on
			//// the next ticket (104959e6, 2026-03-19; e9d1622a, 2026-03-23).
			//// native loyalty points redemption in POS payment dialog — 104959e + e9d1622
			loyaltyData.value = null;
			tipAmount.value = 0;
		}
		return result;
	}

	async function createSalesOrder() {
		return await submitInvoice();
	}
	//// submit sales order on checkout. — 257a5c2

	function syncOneTimeContextForCurrentCustomer() {
		const shiftStore = usePOSShiftStore();
		const customerName = customer.value?.name || customer.value || null;
		const defaultCustomer = shiftStore.currentProfile?.customer;
		const isWalkIn = !customerName || customerName === defaultCustomer;

		//// Neoffice — with the group and the territory of the customer, whose discount a reserved one is without the network (24.12.2026)
		return offersStore.loadOneTimeContextForCustomer(customerName, { isWalkIn, isOf: whatTheTillKnowsOf(customerName) });
	}

	//// Neoffice — the customer of the sale as the till's list has it, when the sale only names it: the walk-in customer, a table or a draft opened again
	function whatTheTillKnowsOf(customerName) {
		if (!customerName || customer.value?.customer_group) return customer.value || {};
		return useCustomerSearchStore().allCustomers.find((one) => one.name === customerName) || {};
	}

	/** //// Neoffice — whether the till can tell the group of the customer of the sale; nobody named is a passer-by. */
	function theTillKnowsWhoPays() {
		const name = currentCustomerName();
		return !name || Boolean(whatTheTillKnowsOf(name).customer_group);
	}

	function currentCustomerName() {
		return customer.value?.name || customer.value || null;
	}

	/**
	 * Fetch F&F eligibility for the current customer (PN-125 endpoint).
	 * Cached per customer; pass force=true to re-ask the server. Informational:
	 * pricing is re-checked server-side on every apply / invoice save.
	 */
	/** POS Profile "Allow F&F" — off means no F&F calls, badges or stamps on this profile. */
	function friendsAndFamilyAllowed() {
		//// Neoffice — not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
		return isFnfAllowedForProfile(usePOSShiftStore().currentProfile);
	}

	async function refreshFriendsAndFamilyEligibility(force = false) {
		const customerName = currentCustomerName();
		const method = promoApi.checkFriendsAndFamilyEligibility();
		if (!customerName || !method || !friendsAndFamilyAllowed()) {
			fnfEligibility.value = null;
			fnfEligibilityKey = customerName;
			return null;
		}
		//// Neoffice — not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
		if (!force && fnfEligibilityKey === customerName) {
			return fnfEligibility.value;
		}
		if (offlineState.isOffline) {
			// Keep the last answer for the same customer; nothing for a new one.
			if (fnfEligibility.value?.customer !== customerName) fnfEligibility.value = null;
			return fnfEligibility.value;
		}

		const requestId = ++fnfEligibilityRequest;
		try {
			const response = await call(method, {
				customer: customerName,
				pos_profile: posProfile.value || undefined,
			});
			if (requestId !== fnfEligibilityRequest || currentCustomerName() !== customerName) {
				return fnfEligibility.value; // customer changed meanwhile
			}
			fnfEligibility.value = normalizeEligibility(response, customerName);
			fnfEligibilityKey = customerName;
		} catch (error) {
			console.error("Error checking Friends & Family eligibility:", error);
			if (requestId === fnfEligibilityRequest) {
				fnfEligibility.value = null;
				fnfEligibilityKey = null; // retry on the next evaluation
			}
		}
		return fnfEligibility.value;
	}

	/** UI language (useLocale() keeps <html lang> in sync; it can't be called inside a store). */
	function currentUiLocale() {
		return globalThis.document?.documentElement?.lang || "en";
	}

	/**
	 * Re-check F&F for the current customer after something server-side changed
	 * (e.g. the email was just OTP-verified) and re-price the cart.
	 */
	async function recheckFriendsAndFamily() {
		const eligibility = await refreshFriendsAndFamilyEligibility(true);
		if (invoiceItems.value.length > 0) triggerOfferProcessing(true);
		return eligibility;
	}

	//// Neoffice — not taken: upstream's price check before the payment window reads the draft its server priced again; ours opens on the draft's own totals
	async function setCustomer(selectedCustomer) {
		const previous = currentCustomerName();
		customer.value = selectedCustomer;
		//// Neoffice — before anything prices the cart for the new customer
		giveBackThePackagesOfAnother();
		//// Neoffice — removing the customer must drop the transaction-rule header discount: the rule
		//// is customer-group driven and the offer recompute is skipped when there is no customer, so
		//// the amount lingered as a phantom discount on the ticket. Found in live testing on osiris
		//// with a B2B 10% rule (a377b2c4, 2026-07-09 "clear transaction-rule header discount when the
		//// customer is removed").
		//// clear stale transaction-rule header discount on customer removal — feature b
		// A customer-group pricing rule can't qualify without a customer, and the
		// offer recompute is skipped when there is none — so drop the rule discount
		// here to avoid a phantom header discount lingering in the cart. A newly
		// selected customer recomputes offers normally and re-applies if eligible.
		if (!selectedCustomer) {
			ruleHeaderDiscount.value = 0;
			rebuildIncrementalCache();
		}
		const [, eligibility] = await Promise.all([
			syncOneTimeContextForCurrentCustomer(),
			refreshFriendsAndFamilyEligibility(true),
		]);
		//// Neoffice — not taken: upstream's price check before the payment window reads the draft its server priced again; ours opens on the draft's own totals
		const emailBlock = fnfEmailBlockMessage(eligibility);
		//// Neoffice — not taken: upstream's price check before the payment window reads the draft its server priced again; ours opens on the draft's own totals
		if (emailBlock && currentCustomerName() !== previous) {
			//// Neoffice — not taken: upstream's price check before the payment window reads the draft its server priced again; ours opens on the draft's own totals
			showWarning(emailBlock);
		}
		if (eligibility?.eligible && currentCustomerName() !== previous) {
			//// Neoffice — not taken: upstream's price check before the payment window reads the draft its server priced again; ours opens on the draft's own totals
			showSuccess(
				pickLocalizedMessage(eligibility.customerMessage, currentUiLocale()) ||
					//// Neoffice — not taken: upstream's price check before the payment window reads the draft its server priced again; ours opens on the draft's own totals
					__("Friends & Family customer — {0}% discount", [
						String(eligibility.discountPercentage),
					])
			);
		}
	}

	async function loadDefaultCustomer() {
		const shiftStore = usePOSShiftStore();
		const profileCustomer =
			shiftStore.currentProfile?.customer || shiftStore.profileCustomer || null;
		await setDefaultCustomer(profileCustomer);
		await Promise.all([
			syncOneTimeContextForCurrentCustomer(),
			refreshFriendsAndFamilyEligibility(true),
		]);
	}

	function setPendingItem(item, qty = 1, mode = "uom") {
		pendingItem.value = item;
		pendingItemQty.value = qty;
		selectionMode.value = mode;
	}

	function clearPendingItem() {
		pendingItem.value = null;
		pendingItemQty.value = 1;
		selectionMode.value = "uom";
	}

	// Discount & Offer Management
	// An order discount and a whole-cart coupon share the header, so only one applies at a time
	//// Neoffice — stays 0 in our fork: the transaction-rule discount lives in ruleHeaderDiscount
	//// (applyHeaderDiscountFromServer below). While a rule applies its amount is the header discount
	//// (useInvoice's effectiveHeaderDiscount), and a whole-cart coupon or gift card stays applied and
	//// stored in additionalDiscount, back in force when the rule stops or the cashier bypasses it.
	//// Upstream's "remove the coupon / refuse it" guards built on this ref therefore never fire here
	//// (merge of 2026-10-28).
	const offerHeaderDiscount = ref(0);

	//// Neoffice — added: what the cart says the coupon takes off, 0 under an offer on the whole ticket (neoffice-maintenance#4340, 29.12.2026). A gift card says its own part: it adds up with the offer
	const appliedCouponTakesOff = computed(() => (isLineLevelCoupon(appliedCoupon.value) ? appliedCoupon.value.amount : takenByTheCoupon.value));
	//// and whether that offer is in its place: the cart, the row of what the customer saves and the window of the coupons all ask it here
	const couponSetAside = computed(() => isWholeCartCoupon(appliedCoupon.value) && !appliedCoupon.value.isGiftCard && couponTakesMoney.value && !takenByTheCoupon.value);

	function isWholeCartCoupon(coupon) {
		return Boolean(coupon) && !isLineLevelCoupon(coupon);
	}

	function applyDiscountToCart(discount) {
		// PN-128/130: an order coupon that beat Friends & Family replaces it —
		// drop the F&F line stamps so the two are never combined in the cart.
		if (discount?.suppress_friends_and_family) {
			fnfCouponOverride.value = {
				code: discount.code || discount.name || "",
				message: discount.fnf_message?.message || "",
				message_en: discount.fnf_message?.message_en || "",
				message_ar: discount.fnf_message?.message_ar || "",
			};
			stripAllFriendsAndFamily();
		} else {
			fnfCouponOverride.value = null;
		}
		if (isLineLevelCoupon(discount)) {
			if (appliedCoupon.value && !isLineLevelCoupon(appliedCoupon.value)) {
				removeDiscount();
			}
			const amount = applyCouponLineUpdates(
				discount.code,
				discount.line_updates,
				discount.coupon
			);
			couponCode.value = discount.code;
			appliedCoupon.value = { ...discount, amount };
			showSuccess(__("{0} applied successfully", [discount.name]));
			return;
		}
		if (offerHeaderDiscount.value > 0) {
			showWarning(
				__("{0} can't be combined with the order discount already applied", [
					discount.name,
				])
			);
			return false;
		}
		clearCouponLines();
		applyDiscount(discount);
		appliedCoupon.value = discount;
		//// Neoffice — an offer on the whole ticket is in the place of this coupon (neoffice-maintenance#4340, 29.12.2026): it was « applied successfully », took nothing off, and nobody said so
		if (couponSetAside.value) {
			showWarning(__("{0} can't be combined with the order discount already applied", [discount.name]));
			return;
		}
		showSuccess(__("{0} applied successfully", [discount.name]));
	}

	/**
	 * The grand total a held cart charges when resumed, or null when it is not this one:
	 * a hold keeps the lines and a line coupon, and offers re-apply their own order
	 * discount, but an order-level coupon or a manual header discount is not kept, so
	 * the draft list must sum the lines instead (review R1-m1).
	 */
	function resumableGrandTotal() {
		if (isWholeCartCoupon(appliedCoupon.value)) return null;
		//// Neoffice — the discount of a rule lives apart (ruleHeaderDiscount): what is left in additionalDiscount is typed by hand, and a rule set aside for this ticket or a shop code is not kept either
		if ((Number(additionalDiscount.value) || 0) > 0 || bypassRuleDiscount.value) return null;
		if (shopOrderDiscount.value > 0) return null;
		return grandTotal.value;
	}

	//// restore draggable divider functionality in POS layout — 2aafa99
	function removeDiscountFromCart() {
		const hadFnfOverride = Boolean(fnfCouponOverride.value);
		appliedOffers.value = [];
		if (isLineLevelCoupon(appliedCoupon.value)) {
			clearCouponLines();
			couponCode.value = null;
		} else {
			removeDiscount();
		}
		appliedCoupon.value = null;
		fnfCouponOverride.value = null;
		showSuccess(__("Discount has been removed from cart"));
		// Bring Friends & Family back now that the coupon is gone.
		if (hadFnfOverride) forceRefreshOffers();
	}

	/**
	 * The server refused the cart's coupon at Checkout (Coupon Not Applicable, e.g. used
	 * up by another cashier since it was applied, D-R3-08): drop it and re-price.
	 * Returns whether a coupon was dropped.
	 */
	function dropRefusedCoupon() {
		const coupon = appliedCoupon.value;
		if (!coupon && !couponCode.value) return false;
		if (isLineLevelCoupon(coupon)) {
			clearCouponLines();
			couponCode.value = null;
		} else {
			removeDiscount();
		}
		appliedCoupon.value = null;
		fnfCouponOverride.value = null;
		forceRefreshOffers();
		return true;
	}

	/** Drop every F&F stamp in the cart (coupon won, program ended, customer changed…). */
	//// Neoffice — not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
	function stripAllFriendsAndFamily({ keepAnnotations = false } = {}) {
		let changed = false;
		for (const item of invoiceItems.value) {
			//// Neoffice — not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
			if (stripFnfLine(item)) {
				changed = true;
				recalculateItem(item);
			}
			if (!keepAnnotations) clearFnfAnnotations(item);
		}
		if (changed) rebuildIncrementalCache();
		return changed;
	}

	/**
	 * Mirror an F&F-only evaluation (apply_friends_and_family_discount) onto
	 * the cart: stamp lines F&F wins, strip stale stamps elsewhere.
	 */
	function applyFriendsAndFamilyOnlyResult(result) {
		const lines = indexFnfLines(result);
		invoiceItems.value.forEach((item, index) => {
			//// Neoffice — not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
			const line = lines.get(index);
			if (line?.applies && !fnfCouponOverride.value) {
				stampFnfLine(item, line);
			} else {
				stripFnfLine(item);
				annotateFnfLine(item, line || null);
			}
			recalculateItem(item);
		});
		rebuildIncrementalCache();
	}

	/**
	 * No promotion needed a server round-trip, but F&F may still apply (or a
	 * stale F&F stamp must be removed). Uses the dedicated F&F endpoint so the
	 * cart shows the discount before the invoice is saved.
	 */
	async function evaluateFriendsAndFamilyOnly(currentProfile, signal = null, generation = 0) {
		const hasFnfLines = invoiceItems.value.some(isFnfLine);
		const eligible = Boolean(fnfEligibility.value?.eligible);
		//// Neoffice — not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
		const method = promoApi.applyFriendsAndFamilyDiscount();

		if (!method || invoiceItems.value.length === 0 || !friendsAndFamilyAllowed()) {
			stripAllFriendsAndFamily();
			fnfResult.value = null;
			return;
		}
		if (fnfCouponOverride.value) {
			stripAllFriendsAndFamily();
			fnfResult.value = null;
			return;
		}
		if (!eligible && !hasFnfLines && fnfEligibility.value) {
			// Known-ineligible customer and nothing to clean up.
			if (fnfResult.value) {
				fnfResult.value = null;
				for (const item of invoiceItems.value) clearFnfAnnotations(item);
			}
			return;
		}
		if (!eligible && !hasFnfLines) return;

		const payload = buildOfferEvaluationPayload(currentProfile);
		//// Neoffice — not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
		const response = await call(method, {
			customer: payload.customer,
			items: payload.items,
			mutate: 1,
			pos_profile: posProfile.value || undefined,
		});
		if (signal?.aborted || (generation > 0 && generation < cartGeneration)) return;
		//// Neoffice — not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices

		const result = normalizeFnfResult(response);
		fnfResult.value = result?.eligible ? result : null;
		applyFriendsAndFamilyOnlyResult(result);
	}

	// Line-level coupons (priced by posnext_promotions) discount only their eligible lines.
	// Those lines are tagged so the server can re-check them on submit.
	const COUPON_REVALIDATE_MAX_WAIT_MS = 5000;
	let couponRevalidateTimer = null;
	let couponRevalidateSeq = 0;

	function isLineLevelCoupon(coupon) {
		return Boolean(coupon?.line_level);
	}

	// The coupon is always priced against the lines as they are without it.
	function buildCouponItemsPayload() {
		return toRaw(invoiceItems.value).map((item) => {
			const pre = preCouponDiscount(item);
			return {
				item_code: item.item_code,
				item_group: item.item_group,
				brand: item.brand,
				qty: item.quantity,
				uom: item.uom,
				// At currency precision, as the invoice row sends it (a UOM change leaves 10/3)
				price_list_rate: roundCurrency(item.price_list_rate || item.rate),
				rate: item.rate,
				amount: item.amount,
				discount_percentage: pre.discount_percentage || 0,
				discount_amount: pre.discount_amount || 0,
				pricing_rules: normalizePricingRules(item.pricing_rules).join(","),
				is_free_item: item.is_free_item || 0,
				is_already_discounted: pre.is_already_discounted || 0,
				discount_source: pre.discount_source || "",
				coupon_code: "",
				//// Neoffice — what the site needs to weigh the coupon on the line (pos_next/coupon_lines.py): its unit, what a unit is sold at without the coupon, and what keeps the line
				conversion_factor: item.conversion_factor || 1,
				warehouse: item.warehouse,
				is_rate_manually_edited: item.is_rate_manually_edited || 0,
				sold_at: unitWithoutTheCoupon(item),
				is_fixed: isFixedRow(item) ? 1 : 0,
				shop_discount: shopLineOf(item),
				earns_a_gift: earnsAGift(item) ? 1 : 0,
				//// Neoffice — not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
			};
		});
	}

	/** //// Neoffice — whether a line has an article given for it by an offer: it keeps the gift, never the coupon beside it. */
	const earnsAGift = (item) =>
		appliedOffers.value.some(({ offer }) => offer?.offer === "Give Product" && offer.apply_on !== "Transaction" && coversTheLine(offer, item) && earnsIt(offer, item));

	/** //// Neoffice — a coupon of ours made for some articles: its rule is a Pricing Rule, which the till can weigh by itself. */
	const isOnItsArticles = (coupon) => isLineLevelCoupon(coupon) && Boolean(coupon.coupon?.pricing_rule);
	const ruleOfTheCoupon = (coupon) =>
		(coupon?.coupon?.pricing_rule && offersStore.everyOffer.find((offer) => offer.name === coupon.coupon.pricing_rule && isARuleOfSomeArticles(offer))) || null;
	/** //// Neoffice — whether the rule of the coupon is kept for other customers than the one of the sale; one whose group the till does not know is left to the site. */
	const isKeptForAnother = (rule) => Boolean(rule) && offersStore.isReservedForAnother(theTillKnowsWhoPays() ? rule : { customer: rule.customer });

	/** //// Neoffice — before the till prices the cart by itself: the coupon leaves its lines, which take the offers they earn. Answers what each line held, null when there is nothing to put back. */
	function takeTheCouponOffItsLines() {
		if (!isOnItsArticles(appliedCoupon.value)) return null;
		const held = new Map(toRaw(invoiceItems.value).map((item) => [toRaw(item), heldByTheCoupon(item)]));
		clearCouponLines();
		return held;
	}

	/** //// Neoffice — then it takes those it leaves cheaper than their offer. A rule the till does not know stays on the lines that held it; one that the site alone can judge too, while the cart has
	 * //// what it asks for. */
	function putTheCouponOnItsLines(held) {
		if (!held) return;
		const coupon = appliedCoupon.value;
		const rule = ruleOfTheCoupon(coupon);
		const isKnown = Boolean(rule) && !rule.only_online;
		const isForAnother = isKeptForAnother(rule);
		const isEarned = !isForAnother && (!rule || (isKnown && !rule.mixed_conditions) || offersStore.isStillEarned(rule));
		const unitWithTheCoupon = (item) => {
			if (!isEarned) return null;
			if (isKnown) return coversTheLine(rule, item) && earnsIt(rule, item) ? unitWithTheRule(rule, item) : null;
			const percentage = held.get(toRaw(item)) ?? null;
			return percentage === null ? null : unitLess(percentage, item);
		};
		const { covered, updates } = linesOfTheCoupon(invoiceItems.value, unitWithTheCoupon, (item) => shopLineOf(item) > 0 || earnsAGift(item));
		if (updates.length > 0) {
			const amount = applyCouponLineUpdates(coupon.code, updates, coupon.coupon);
			appliedCoupon.value = { ...coupon, amount, line_updates: updates };
			nameTheCouponOfItsLines();
			return;
		}
		couponCode.value = null;
		appliedCoupon.value = null;
		showWarning(
			__("Coupon {0} removed: {1}", [
				coupon.code,
				isForAnother
					? __("Reserved for other customers")
					: covered > 0
						? __("A better discount already applies — the coupon was not applied.")
						: __("Cart no longer meets requirements"),
			])
		);
	}

	/** //// Neoffice — the sale names a coupon made for some articles while one of its lines has it, and no longer: it was used up by a sale it took nothing off. */
	function nameTheCouponOfItsLines() {
		if (isOnItsArticles(appliedCoupon.value)) couponCode.value = invoiceItems.value.some(isCouponLine) ? appliedCoupon.value.code : null;
	}

	/**
	 * //// Neoffice — a part of the ticket is about to be paid (stores/posSelection.js): the coupon made for some articles, to put back with the rest of the ticket (restoreLineCoupon), null when
	 * //// there is none. It leaves the cart when no line of the part has it.
	 */
	function couponToPutBack(lines, part) {
		const coupon = appliedCoupon.value;
		if (!isOnItsArticles(coupon)) return null;
		if (!part.some(isCouponLine)) {
			appliedCoupon.value = null;
			couponCode.value = null;
		}
		return { ...coupon, line_updates: lines.filter(isCouponLine).map((item) => ({ line_key: -1, item_code: item.item_code, discount_percentage: item.discount_percentage })) };
	}

	/** //// Neoffice — the shop takes its share off this line, priced again by the site when the sale is saved: the line keeps it, never the coupon beside it. */
	function leaveTheLineToTheShop(item, serverItem) {
		if (!isCouponLine(item) || !(Number(serverItem?.shop_discount) > 0)) return;
		dropCouponFromLine(item);
		scheduleCouponRevalidation();
	}

	function dropCouponFromLine(item) {
		restorePreCouponDiscount(item);
		item.coupon_code = null;
		item.coupon_stacked = null; //// Neoffice — see takesThePlaceOfTheOffers (utils/couponLines.js)
		item.coupon_fixed_discount = null;
		item.coupon_percentage_cap = null;
		//// Neoffice — not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
		recalculateItem(item);
	}

	function clearCouponLines() {
		let changed = false;
		for (const item of invoiceItems.value) {
			if (item.discount_source !== COUPON_DISCOUNT_SOURCE) continue;
			dropCouponFromLine(item);
			changed = true;
		}
		if (changed) rebuildIncrementalCache();
	}

	/**
	 * Apply server line_updates (from validate_coupon) to the cart.
	 * line_key is the 0-based index of the line in the items payload.
	 * @returns {number} total coupon discount now on the cart
	 */
	function applyCouponLineUpdates(code, lineUpdates, coupon) {
		clearCouponLines();
		const couponPercentage =
			coupon?.discount_type === "Percentage" ? Number(coupon.discount_percentage) || 0 : 0;
		let total = 0;
		for (const update of lineUpdates || []) {
			const item = invoiceItems.value[update.line_key];
			// Cart changed while the request was in flight; the revalidation watcher catches up.
			//// Neoffice — a coupon never lands on an offered row: it stays at 100 % (task 24).
			if (!item || item.item_code !== update.item_code || isFixedRow(item)) continue;
			const percentage = Number.parseFloat(update.discount_percentage) || 0;
			const fixedAmount =
				percentage > 0 ? 0 : Number.parseFloat(update.discount_amount) || 0;
			// A stacked line's discount includes what it already had, so the coupon % is no cap for it.
			const stacked = Boolean(update.stacked);
			item.coupon_stacked = stacked; //// Neoffice — see takesThePlaceOfTheOffers (utils/couponLines.js)
			//// Neoffice — not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
			stashPreCouponDiscount(item);
			item.discount_percentage = percentage;
			item.discount_amount = fixedAmount;
			item.coupon_fixed_discount = percentage > 0 ? null : fixedAmount;
			//// Neoffice — not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
			item.coupon_percentage_cap =
				percentage > 0 || stacked ? null : couponPercentage || null;
			item.discount_source = COUPON_DISCOUNT_SOURCE;
			item.coupon_code = code;
			recalculateItem(item);
			//// Neoffice — not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
			// The server names the coupon's own share coupon_only_discount (older builds: coupon_discount_amount)
			const couponPart = Number.parseFloat(
				update.coupon_only_discount ?? update.coupon_discount_amount
			);
			total += Number.isFinite(couponPart) ? couponPart : item.discount_amount;
		}
		rebuildIncrementalCache();
		return roundCurrency(total);
	}

	// Keep fixed coupon lines within their allocation after a local quantity/UOM change.
	function capFixedCouponLines() {
		const { currency } = getPrecision();
		let changed = false;
		for (const item of invoiceItems.value) {
			if (!hasFixedCouponDiscount(item)) continue;
			const allowed = fixedCouponLineDiscount(item, currency);
			if (Math.abs((item.discount_amount || 0) - allowed) < 1e-9) continue;
			item.discount_percentage = 0;
			item.discount_amount = allowed;
			recalculateItem(item);
			changed = true;
		}
		if (changed) rebuildIncrementalCache();
	}

	//// Neoffice — added function (no upstream equivalent). What a sale kept on this device says of its coupon (29.12.2026). `applied_coupon` stays here, for a correction: an amount the cashier
	//// typed over the one of the coupon is kept as hers. The site is told no code when the coupon took nothing off, an offer on the whole sale in its place or the amount typed down to 0:
	//// it would count a use, and take from a gift card what the customer never had.
	function couponOfTheSale() {
		const coupon = appliedCoupon.value ? JSON.parse(JSON.stringify(appliedCoupon.value)) : null;
		const taken = additionalDiscount.value || 0;
		const code = codeOfTheSale.value; //// Neoffice — the payment made with the network says the same (useInvoice, neoffice-maintenance#4340)
		if (isWholeCartCoupon(coupon)) {
			if (Math.abs(taken - (coupon.amount || 0)) >= 0.01) {
				Object.assign(coupon, { amount: taken, percentage: 0, type: "Amount" });
				if (coupon.isGiftCard) coupon.remainingBalance = roundCurrency((coupon.availableBalance || 0) - taken);
			}
		}
		//// Neoffice — with what a gift card paid
		return { coupon_code: code, posa_coupon_code: code?.toUpperCase() ?? null, posa_gift_card_amount_used: paidByTheCard.value, applied_coupon: coupon };
	}

	/**
	 * Re-attach a scoped coupon saved with a held cart, or drop its line discounts
	 * when the coupon itself was not saved (they must never outlive the coupon).
	 */
	function restoreLineCoupon(coupon) {
		//// Neoffice — a coupon or gift card on the whole cart is saved with the held ticket too (stores/posDrafts): it is
		//// applied again here, and the watcher below prices it on what is then owed (maintenance#3236, #4038).
		//// Neoffice — a ticket put on hold when every coupon was taken off the whole cart: one made for some articles goes on its lines (maintenance#4038)
		if (isWholeCartCoupon(coupon) && ruleOfTheCoupon(coupon)) coupon = { ...coupon, line_level: true, percentage: 0, line_updates: [] };
		if (isWholeCartCoupon(coupon)) {
			clearCouponLines();
			applyDiscount(coupon);
			appliedCoupon.value = coupon;
			return;
		}
		//// Neoffice — the lines of a ticket come back at their price, without their coupon (heldLineTerms): it is put back on those the ticket says, then weighed again like any change of the cart
		if (isOnItsArticles(coupon)) {
			const updates = foundAgain(coupon.line_updates, invoiceItems.value);
			const amount = applyCouponLineUpdates(coupon.code, updates, coupon.coupon);
			appliedCoupon.value = { ...coupon, amount, line_updates: updates };
			nameTheCouponOfItsLines();
			scheduleCouponRevalidation();
			return;
		}
		const code = coupon?.code;
		const hasLines =
			Boolean(code) &&
			invoiceItems.value.some((item) => isCouponLine(item) && item.coupon_code === code);
		if (isLineLevelCoupon(coupon) && hasLines) {
			for (const item of invoiceItems.value) {
				if (isCouponLine(item) && item.coupon_code !== code) {
					dropCouponFromLine(item);
				}
			}
			appliedCoupon.value = coupon;
			couponCode.value = code;
			capFixedCouponLines();
			rebuildIncrementalCache();
			scheduleCouponRevalidation();
			return;
		}
		clearCouponLines();
		if (isLineLevelCoupon(appliedCoupon.value)) {
			appliedCoupon.value = null;
			couponCode.value = null;
		}
	}

	function scheduleCouponRevalidation() {
		if (couponRevalidateTimer) clearTimeout(couponRevalidateTimer);
		couponRevalidateTimer = setTimeout(() => {
			couponRevalidateTimer = null;
			revalidateLineCoupon();
		}, 400);
	}

	async function revalidateLineCoupon() {
		const coupon = appliedCoupon.value;
		// Offline carts keep their tagged lines; the server re-checks them when the invoice syncs.
		if (!isLineLevelCoupon(coupon) || offlineState.isOffline) return;

		const seq = ++couponRevalidateSeq;
		const waitUntil = Date.now() + COUPON_REVALIDATE_MAX_WAIT_MS;
		while (offerProcessingState.value.isProcessing && Date.now() < waitUntil) {
			await new Promise((resolve) => setTimeout(resolve, 100));
			if (seq !== couponRevalidateSeq) return;
		}

		try {
			const result = await call(promoApi.validateCoupon(), {
				coupon_code: coupon.code,
				customer: customer.value?.name || customer.value,
				company: usePOSShiftStore().currentProfile?.company,
				pos_profile: posProfile.value || undefined,
				items: JSON.stringify(buildCouponItemsPayload()),
				//// Neoffice — not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
			});
			if (seq !== couponRevalidateSeq || appliedCoupon.value?.code !== coupon.code) return;

			if (!result?.valid) {
				//// Neoffice — not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
				clearCouponLines();
				couponCode.value = null;
				appliedCoupon.value = null;
				//// Neoffice — not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
				showWarning(
					__("Coupon {0} removed: {1}", [
						coupon.code,
						result?.message || __("Cart no longer meets requirements"),
					])
				);
				return;
			}

			const amount = applyCouponLineUpdates(coupon.code, result.line_updates, coupon.coupon);
			appliedCoupon.value = {
				...appliedCoupon.value,
				amount,
				line_updates: result.line_updates,
			};
			nameTheCouponOfItsLines(); //// Neoffice
		} catch (error) {
			console.error("Error re-validating coupon:", error);
			showWarning(
				__("Could not re-check coupon {0}. It will be validated again on payment.", [
					coupon.code,
				])
			);
		}
	}

	//// Neoffice — our gift cards are coupons whose amount can cover the whole ticket. When the
	//// coupon came back from restored state, additionalDiscount did not come with it and the
	//// payment dialog refused to finalise a zero grand total. This watcher re-syncs the
	//// discount once Vue has settled — flush "post" + nextTick, because running earlier hits a
	//// store that is not built yet (d151bfd5, 2026-01-12 "allow payment completion when
	//// discount covers total").
	// Watch appliedCoupon to ensure additionalDiscount stays in sync
	// This handles cases where appliedCoupon is restored from state but additionalDiscount is lost
	// Using flush: 'post' to ensure the watcher runs after Vue updates and store is fully initialized
	watch(
		appliedCoupon,
		(newCoupon) => {
			//// Neoffice — a line-level coupon (upstream develop, priced by posnext_promotions) already
			//// discounts its lines: copying its amount into the header discount would count it twice.
			if (newCoupon && !isLineLevelCoupon(newCoupon) && newCoupon.amount > 0) {
				// Always sync the discount to ensure consistency
				// Use nextTick to ensure the store and composable are ready
				nextTick(() => {
					if (additionalDiscount.value !== newCoupon.amount) {
						applyDiscount(newCoupon);
					}
				});
			} else if (!newCoupon && additionalDiscount.value > 0) {
				// Clear the discount if coupon is removed
				removeDiscount();
			}
		},
		{ immediate: true, flush: "post" }
	);

	//// Neoffice — the discount of a coupon, a gift card or a manual amount follows the cart. It was capped only when it was applied: take
	//// lines off, or let an offer lower the price, and the discount stayed above what is owed — a negative total, and a payment window stuck on
	//// a « paid online » surplus that never was (a card of 150.00 on a cart of 76.60, then two lines removed: Total -46.60; maintenance#3201).
	//// It only goes down, never up: the amount the cashier chose is hers (a gift card has its own rule, below). A cart with no line is left alone: a restored draft sets the cart in
	//// two steps, and an empty cart has nothing to be capped on.
	//// Neoffice — and a percentage coupon follows the cart both ways, on its own base (VAT included for « Grand Total »):
	//// the till is its only owner now that the offers engine no longer prices it a second time (maintenance#4038).
	//// Only while the discount is still the coupon's own figure: an amount the cashier typed over it stays hers.
	watch([amountDueBeforeAdditionalDiscount, netDueBeforeAdditionalDiscount, () => invoiceItems.value.length], ([due, net, lineCount]) => {
		if (!lineCount || isLineLevelCoupon(appliedCoupon.value)) return;
		const promo = appliedCoupon.value;
		const couponBase = Math.max(promo?.apply_on === "Grand Total" ? due : net, 0);
		//// Neoffice — a cart brought under the coupon's minimum loses the coupon, with the words it was refused with at entry;
		//// the minimum was only read when the code was typed (maintenance#4040).
		const minimum = promo?.coupon?.min_amount || 0;
		if (minimum && roundCurrency(couponBase) < minimum) {
			removeDiscount();
			appliedCoupon.value = null;
			//// posProfile here is the profile NAME: the currency is read on the shift's profile, or the words said dollars.
			const currency = usePOSShiftStore().currentProfile?.currency;
			showWarning(__("This coupon requires a minimum purchase of {0}", [formatCurrency(minimum, currency)]));
			return;
		}
		//// Neoffice — an amount typed over the coupon is no longer the coupon's: leave it (maintenance#4038).
		const stillTheCoupons = Math.abs(additionalDiscount.value - (promo?.amount || 0)) < 0.01;
		//// Neoffice — a capped coupon travels as a fixed amount (percentage 0): its rate is on the coupon itself, so that it
		//// comes down again with the cart instead of staying at the cap (maintenance#4040).
		const rate = promo?.percentage || (promo?.type === "Percentage" ? promo.coupon?.discount_percentage : 0) || 0;
		if (promo && !promo.isGiftCard && rate > 0 && stillTheCoupons) {
			const full = roundCurrency((couponBase * rate) / 100);
			const cap = promo.coupon?.max_amount || 0;
			const capped = cap > 0 && full > cap;
			const amount = capped ? cap : full;
			if (amount === additionalDiscount.value) return;
			//// Neoffice — percentage 0 while capped, so that nothing recomputes it uncapped (maintenance#4040).
			appliedCoupon.value = { ...promo, percentage: capped ? 0 : rate, amount, base_amount: couponBase };
			additionalDiscount.value = amount;
			rebuildIncrementalCache();
			return;
		}
		const ceiling = Math.max(roundCurrency(due), 0);
		//// Neoffice — a gift card that gives all it can goes on doing so, up or down (neoffice-maintenance#4340, 29.12.2026): with an offer on the whole ticket it pays what is left, and the total was not
		//// the same whether the offer came before the card or after it, nor once the offer was taken off again. An amount the cashier typed over it stays hers.
		const givesAllItCan = (card) => Math.abs(additionalDiscount.value - Math.min(card.availableBalance || 0, card.base_amount || 0)) < 0.005;
		if (promo?.isGiftCard && givesAllItCan(promo)) {
			const amount = Math.min(promo.availableBalance || 0, ceiling);
			if (amount === promo.amount && ceiling === promo.base_amount) return;
			appliedCoupon.value = { ...promo, amount, base_amount: ceiling, remainingBalance: roundCurrency((promo.availableBalance || 0) - amount) };
			additionalDiscount.value = amount;
			rebuildIncrementalCache();
			return;
		}
		if (additionalDiscount.value <= ceiling) return;
		const coupon = appliedCoupon.value;
		if (coupon) {
			appliedCoupon.value = {
				...coupon,
				amount: ceiling,
				base_amount: coupon.isGiftCard ? coupon.base_amount : ceiling, //// Neoffice — hers still: not taken for all the card can give
				...(coupon.isGiftCard
					? { remainingBalance: roundCurrency((coupon.availableBalance || 0) - ceiling) }
					: {}),
			};
		}
		additionalDiscount.value = ceiling;
		rebuildIncrementalCache();
	});

	//// Neoffice — `keepUndecided`: a line the waiter has not decided (no kitchen status) goes to the server as it is, so that the
	//// server decides it by the rule of the service families; otherwise it goes as Pending, as it always did (NeoResto lot 1).
	//// Neoffice — the payload to the offers carries the lines WITHOUT the shop's share (the server prices that base and gives the share back), and asks for the shop's discounts.
	//// Neoffice — `sharedOrder`: the payload of a save of a table's order says what the till read of it, and which rows each line stands for (utils/sharedOrder.js, 24.12.2026). Never
	//// given for the offers, which only price a cart.
	function buildOfferEvaluationPayload(currentProfile, { sharedOrder = false, ...options } = {}) {
		const read = sharedOrder && restaurantTable.value?.name ? orderRead.value : null;
		if (read) nameTheLines(toRaw(invoiceItems.value));
		const payload = buildOfferEvaluationPayloadWithoutShop(currentProfile, options);
		const raw = withCarvedQtyRestored(toRaw(invoiceItems.value));
		return {
			...payload,
			//// Neoffice — what was read of the table's order, and the rows each line stands for: the server joins, it no longer replaces (24.12.2026)
			...(read ? { read_order: { ...read, customer: read.customer || currentProfile?.customer } } : {}),
			items: payload.items.map((line, index) => ({
				...(raw[index] ? withoutShopShare(line, raw[index]) : line),
				...(read ? { order_rows: [...(raw[index]?.order_rows || [])] } : {}),
			})),
			price_shop_discounts: 1,
			shop_codes: [...shopCodes.value],
		};
	}

	function buildOfferEvaluationPayloadWithoutShop(currentProfile, { keepUndecided = false } = {}) {
		// Use toRaw() to ensure we get current, non-reactive values (prevents stale cached quantities)
		// Carved same-SKU free units count as paid demand (see withCarvedQtyRestored)
		const rawItems = withCarvedQtyRestored(toRaw(invoiceItems.value));

		return {
			//// Neoffice — ours: the offers are asked for the cart as the till shows it; not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
			doctype: "Sales Invoice",
			pos_profile: posProfile.value,
			customer: customer.value?.name || customer.value || currentProfile?.customer,
			company: currentProfile?.company,
			//// Neoffice — the offer-evaluation payload carries the restaurant context so a Pricing Rule
			//// can be scoped to dine-in versus takeaway; upstream's payload is retail-only (458d81a9
			//// 2026-03-20 restaurant mode; 644ad918 2026-03-26 "takeaway module").
			restaurant_table: restaurantTable.value?.name,
			//// Neoffice — the covers of the table (NeoResto lot 1): every « Valider » carries the number, so the order keeps it; the key is left out when none is set
			...coversPayload(restaurantCovers.value),
			//// Neoffice — the beeper handed to the guest (NeoResto, beepers layer 1): every « Valider » carries it, so the order keeps it; the key is left out when none is set
			...beeperPayload(restaurantBeeper.value),
			//// Neoffice — the note of the table (NeoResto lot 1, notes): the rank when the table has several notes or the note is not the first, so the order lands on its own note; its name too while the note has no order yet.
			//// A table with its one first note is saved exactly as before.
			...notePayload({
				table: restaurantTable.value,
				rank: restaurantNote.value,
				name: restaurantNoteName.value,
				notes: serverNotes.value,
				withName: !currentDraftId.value,
			}),
			is_takeaway: isTakeaway.value ? 1 : 0,
			takeaway_number: takeawayNumber.value || "",
			kds_status: kdsStatus.value,
			selling_price_list: currentProfile?.selling_price_list,
			currency: currentProfile?.currency,
			// A whole-cart coupon's amount is not sent, so the server can't echo it back as an order discount
			discount_amount: isWholeCartCoupon(appliedCoupon.value)
				? 0
				: additionalDiscount.value || 0,
			coupon_code: appliedCoupon.value?.name || "",
			// Offers see coupon lines without the coupon; otherwise its discount reads as a manual one.
			items: rawItems.map((item) => {
				const pre = preCouponDiscount(item);
				return {
					item_code: item.item_code,
					item_name: item.item_name,
					qty: item.quantity,
					rate: item.rate,
					uom: item.uom,
					warehouse: item.warehouse,
					conversion_factor: item.conversion_factor || 1,
					//// Neoffice — per-line restaurant data (free-text instructions, the structured product
					//// options with their price adjustments, the preparation station, the KDS status) has to
					//// ride with the item into offer evaluation: dropping it here made a re-validated line lose
					//// its modifiers and its kitchen state (4df0caf1 2026-03-21 modifiers; e005b94b 2026-03-21
					//// stations; f3e620c2 2026-03-22 "preserve item kds_status on re-validation").
					posa_special_instructions: item.posa_special_instructions || "",
					posa_item_modifiers: item.posa_item_modifiers || "",
					preparation_station: item.preparation_station || "",
					kds_status: item.kds_status || (keepUndecided ? "" : "Pending"),
					//// Neoffice — units taken out of a line the kitchen has: the server keeps them in that line's send (24.12.2026)
					split_from_sent: item._split_from_sent ? 1 : 0,
					//// Neoffice — and which line of the order that is: the dish may have left in two rounds (25.12.2026)
					...(item._split_from_row ? { split_from_row: item._split_from_row } : {}),
					//// Neoffice — the course the line belongs to rides with it (NeoResto lot 1, service families).
					service_family: item.service_family || "",
					//// Neoffice — the group of the lines of one guest's menu rides with them (gastro menus, layer 1, 13.12.2026)
					menu_group: item.menu_group || "",
					//// Neoffice — what this dish of a guest's menu costs more than the menu (layer 3, 13.12.2026)
					menu_supplement: item.menu_supplement || 0,
					//// Neoffice — the mark of a line sent ahead of its course (the kitchen prepares ahead) goes with it; the server keeps it only for a food line it would have sent ahead itself, and stamps the call alone (NeoResto lot 1, the service rhythm)
					kds_ahead: item.kds_ahead ? 1 : 0,
					// At currency precision, as the invoice row sends it (a UOM change leaves 10/3)
					price_list_rate: roundCurrency(item.price_list_rate || item.rate),
					discount_percentage: pre.discount_percentage || 0,
					discount_amount: pre.discount_amount || 0,
					//// Neoffice — a table's draft holds the fixed price of an offer to the cent, as the payment sends it (useInvoice.formatItemsForSubmission)
					...(isAtAFixedPrice(item) ? { rate: unitAtTheFixedPrice(item), discount_percentage: 0, discount_amount: 0 } : {}),
					pricing_rules: item.pricing_rules || "",
					is_already_discounted: pre.is_already_discounted || 0,
					discount_source: pre.discount_source || "",
					coupon_code: "",
					//// Neoffice — what the line may not cost more than: the site adds the sale up with it (pos_next/announced_price.py)
					...(mostItMayCost(item) === null ? {} : { announced_price: mostItMayCost(item) }),
					//// Neoffice — ours: the offers are asked for the cart as the till shows it; not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
					item_group: item.item_group,
					brand: item.brand,
					amount: item.amount,
					is_free_item: item.is_free_item || 0,
					//// Neoffice — the table's draft saved from this payload (Valider) keeps its offered rows flagged (task 24).
					posa_is_offered: isOfferedRow(item) ? 1 : 0,
					//// Neoffice — the offers engine never sees a line a package pays (utils/packageRows.js, G11).
					customer_package: item.customer_package || null,
				};
			}),
		};
	}

	/** @returns {boolean} true when the line is a coupon line (handled here, its coupon kept) */
	function dropPromotionUnderCoupon(item) {
		if (!isCouponLine(item)) return false;
		if (hasPricingRules(item.pricing_rules)) {
			item.pricing_rules = [];
			item.is_accumulative_discount = 0;
			updatePreCouponDiscount(item, {
				discount_percentage: 0,
				discount_amount: 0,
				discount_source: "",
				is_already_discounted: 0,
			});
		}
		return true;
	}

	/**
	 * Offers changed the discount under a coupon line: keep the coupon on it and
	 * re-price the coupon against the line's new pre-coupon discount.
	 */
	function updatePreCouponDiscount(item, next) {
		const pre = preCouponDiscount(item);
		const changed =
			Number(pre.discount_percentage || 0) !== Number(next.discount_percentage || 0) ||
			(next.discount_percentage > 0
				? false
				: Number(pre.discount_amount || 0) !== Number(next.discount_amount || 0)) ||
			(pre.discount_source || "") !== (next.discount_source || "") ||
			Number(pre.is_already_discounted || 0) !== Number(next.is_already_discounted || 0);
		item.pre_coupon_discount = { ...next };
		if (changed) scheduleCouponRevalidation();
	}

	/**
	 * Check if pricing_rules has a value (handles string or array).
	 */
	function hasPricingRules(value) {
		if (!value) return false;
		if (Array.isArray(value)) return value.length > 0;
		//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
		return typeof value === "string" && value.trim().length > 0;
	}

	/**
	 * Normalize pricing_rules to an array. The server echoes it back as a
	 * comma-separated string (see useInvoice.js#stringifyPricingRules) —
	 * spreading a string directly (`[...str]`) splits it into individual
	 * characters instead of rule names, corrupting the field for offline
	 * stacking / merge logic below.
	 */
	function normalizePricingRules(value) {
		if (Array.isArray(value)) return [...value];
		if (typeof value === "string" && value.trim()) {
			return value
				.split(",")
				.map((s) => s.trim())
				.filter(Boolean);
		}
		return [];
	}

	/**
	 * Sync discounts from server response to cart items.
	 * Server returns items in same order as sent (handles duplicate SKUs).
	 */
	function applyDiscountsFromServer(serverItems, friendsAndFamily = null) {
		if (!Array.isArray(serverItems)) return false;

		let hasDiscounts = false;
		// F&F stamps are trusted only when the response's F&F block says the
		// line applies. Without a block (ineligible customer) the server echoes
		// the request lines back — an old F&F % must not survive as "manual".
		const fnfLines = indexFnfLines(friendsAndFamily);
		//// Neoffice — ours: the offers are asked for the cart as the till shows it; not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
		const fnfSuppressed = Boolean(fnfCouponOverride.value);
		fnfResult.value = friendsAndFamily?.eligible && !fnfSuppressed ? friendsAndFamily : null;

		//// Neoffice — the server was asked without the offered rows (useInvoice's applyOffersResource, task 24): its
		//// answer, in the same order, is read against the other rows, and an offered row keeps its 100 %.
		//// Neoffice — nor a line a package pays: the payload left it out too (G11, the audit of 18.11).
		invoiceItems.value.filter((item) => !isFixedRow(item)).forEach((item, index) => {
			const serverItem = serverItems[index] || {};
			const discountPct = Number.parseFloat(serverItem.discount_percentage) || 0;
			const discountAmt = Number.parseFloat(serverItem.discount_amount) || 0;
			const serverDiscounted =
				hasPricingRules(serverItem.pricing_rules) || discountPct > 0 || discountAmt > 0;

			leaveTheLineToTheShop(item, serverItem); //// Neoffice
			if (isCouponLine(item)) {
				if (serverDiscounted) {
					updatePreCouponDiscount(item, {
						discount_percentage: discountPct,
						discount_amount: discountAmt,
						discount_source: serverItem.discount_source || "",
						is_already_discounted: serverItem.is_already_discounted ? 1 : 0,
					});
				} else if (hasPricingRules(item.pricing_rules)) {
					// The promotion under the coupon no longer applies.
					updatePreCouponDiscount(item, {
						discount_percentage: 0,
						discount_amount: 0,
						discount_source: "",
						is_already_discounted: 0,
					});
				}
				item.pricing_rules = normalizePricingRules(serverItem.pricing_rules);
				//// Neoffice — ours: the offers are asked for the cart as the till shows it; not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
				item.free_qty = Number.parseFloat(serverItem.free_qty) || 0;
				//// Neoffice — ours: the offers are asked for the cart as the till shows it; not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
				item.gwp_free_qty = Number.parseFloat(serverItem.gwp_free_qty) || 0;
				item.is_accumulative_discount =
					serverItem.discount_source === "accumulative_promotion" ? 1 : 0;
				return;
			}

			//// Neoffice — the line as the ERP's offers left it, then the shop's share on top of it (the server priced it on that base).
			stripShopDiscount(item);
			const { discounted } = mergeServerLine(
				item,
				serverItems[index] || {},
				fnfLines.get(index),
				{
					fnfSuppressed,
				}
			);
			if (discounted) hasDiscounts = true;
			recalculateItem(item);
			//// Neoffice — the shop's share (priced by the server) goes on top of what the offers left; the till computes none
			if (addShopDiscount(item, serverItem.shop_discount, serverItem.shop_discount_rule)) {
				recalculateItem(item);
			}
		});

		rebuildIncrementalCache();
		return hasDiscounts;
	}

	/**
	 * Processes free items from backend offer response.
	 *
	 * ERPNext represents product discounts as separate SI rows: paid line(s) plus
	 * one or more rows with is_free_item=1 (see pricing_rule tests for same_item).
	 * We always add a dedicated free row so formatItemsForSubmission sends qty > 0
	 * for stock and accounting; annotating only free_qty on the paid line never
	 * reaches Sales Invoice Item (there is no free_qty field server-side).
	 *
	 * @param {Array} freeItems - Array of free items from backend (e.g., [{item_code, qty, uom, item_name}])
	 * @returns {void}
	 */
	function processFreeItems(freeItems) {
		// Restore qty previously carved into same-SKU free rows, then rebuild.
		// See syncCartFreeItems — gwp_same_item_row is client-only; skipping this
		// undercharges scanned units.
		// Same-SKU gifts are added on top of paid qty (never carved); min_qty kept for reference
		const withMinQty = (freeItems || []).map((free) => ({
			...free,
			min_qty:
				free.min_qty ??
				resolveFreeItemMinQty(free, offersStore.availableOffers, appliedOffers.value),
		}));
		invoiceItems.value = syncCartFreeItems(invoiceItems.value, withMinQty, {
			recalculateItem,
		});
		rebuildIncrementalCache();
	}

	/**
	 * Extracts and normalizes the offer response from backend
	 *
	 * @param {Object} response - Raw API response from backend
	 * @returns {Object} Normalized response with items, freeItems, appliedRules,
	 *                   and headerDiscount (transaction-scope discount).
	 *
	 * IMPORTANT: No fallback for appliedRules - we trust the backend's response.
	 * If backend returns empty applied_pricing_rules, it means NO offers were applied.
	 * Previously we had a fallback that caused false "applied" status.
	 */
	function parseOfferResponse(response) {
		const payload = response?.message || response || {};
		//// Neoffice — the server's answer says what the shop's discounts take off the whole order and what became of each typed code (null when no shop runs on the site). Every place that reads an answer of the offers gets it here, so none can forget it; the share of each line comes with the lines (applyDiscountsFromServer).
		applyShopBlock(payload.shop || null);
		// No block in an answer that was asked for one: no shop runs on this site, and the till does not ask again before it is reloaded.
		shopAbsent.value = !payload.shop;

		return {
			items: Array.isArray(payload.items) ? payload.items : [],
			freeItems: Array.isArray(payload.free_items) ? payload.free_items : [],
			// CRITICAL: Only trust explicitly returned rules - NO FALLBACK
			// If backend doesn't return applied_pricing_rules, NO offers were applied
			//// Neoffice — from here down to setBypassRuleDiscount: apply_offers also returns a
			//// transaction-scope (apply_on=Transaction) header discount, already resolved to an amount
			//// server-side. parseOfferResponse surfaces it, applyHeaderDiscountFromServer writes it into
			//// ruleHeaderDiscount — never into the coupon-driven additionalDiscount — and
			//// setBypassRuleDiscount hands the header discount to the cashier for one ticket and gives it
			//// back to the rule on the next recompute (44ea4e9a, 2026-07-09 "apply transaction-level rule
			//// discount in the cart"; 4d61216b, same day, adds the checkbox). The re-wrap of appliedRules
			//// itself is the Biome pass (458d81a9, 2026-03-20).
			appliedRules: Array.isArray(payload.applied_pricing_rules)
				? payload.applied_pricing_rules
				: [],
			// Header-level (transaction-scope) discount surfaced by the server when an
			// apply_on=Transaction Price rule fires. discountAmount is the resolved
			// SAR amount (already computed from % if the rule is percentage-based).
			// Zero/empty when no such rule applies.
			headerDiscount: {
				discountAmount: Number.parseFloat(payload.discount_amount) || 0,
				applyDiscountOn: payload.apply_discount_on || null,
			},
			// PN-130: F&F decision + best-discount explanation. null when the
			// server sent no F&F block (ineligible customer / program off).
			friendsAndFamily: normalizeFnfResult(
				payload.friends_and_family,
				payload.best_discount
			),
		};
	}

	//// Neoffice — upstream v2.0.0 ships the same transaction-rule header discount (8e6bc21c,
	//// 2026-05-14), but writes it into additionalDiscount — the field a coupon, a gift card or a
	//// manual discount also lives in — so the rule wiped what the cashier had typed. Ours keeps the
	//// rule amount in its own ruleHeaderDiscount, which is the header discount while the rule
	//// applies (useInvoice's effectiveHeaderDiscount; the coupon stays stored underneath), and
	//// lets the cashier hand the ticket back to a manual discount (setBypassRuleDiscount below;
	//// 44ea4e9a and 4d61216b, 2026-07-09). Upstream develop still writes it into additionalDiscount
	//// (through offerHeaderDiscount) and now drops a whole-cart coupon when a rule fires; ours keeps
	//// the coupon applied underneath the rule, so offerHeaderDiscount stays 0 here (see its
	//// declaration).
	//// apply the transaction-level rule discount (feature b) into its own ref
	// so it never collides with the coupon-driven additionalDiscount. When the
	// cashier has bypassed the rule on this ticket, we ignore the server value
	// and leave their manual/coupon additionalDiscount in charge.
	function applyHeaderDiscountFromServer(headerDiscount) {
		//// Neoffice — feat(offers): apply transaction-level rule discount in the cart (feature b, core) (44ea4e9a, 2026-07-09).
		if (bypassRuleDiscount.value) {
			// Cashier owns the header discount on this ticket — never overwrite.
			return;
		}
		//// Neoffice — feat(offers): apply transaction-level rule discount in the cart (feature b, core) (44ea4e9a, 2026-07-09).
		const amount = Number.parseFloat(headerDiscount?.discountAmount) || 0;
		if (ruleHeaderDiscount.value !== amount) {
			ruleHeaderDiscount.value = amount;
			rebuildIncrementalCache();
		}
	}

	//// Neoffice — feat(offers): apply transaction-level rule discount in the cart (feature b, core) (44ea4e9a, 2026-07-09).
	// Toggle the per-ticket "cashier may override the rule discount" flag. When
	// enabled the transaction rule stops driving the header discount and the
	// cashier's manual/coupon additionalDiscount takes over; when disabled the
	// rule regains control on the next offer recompute.
	function setBypassRuleDiscount(enabled) {
		bypassRuleDiscount.value = !!enabled;
		if (bypassRuleDiscount.value) {
			// Hand control to the cashier: drop the rule-driven amount so their
			// manual/coupon additionalDiscount takes over.
			ruleHeaderDiscount.value = 0;
			rebuildIncrementalCache();
		} else if (invoiceItems.value.length > 0) {
			// Rule regains control: recompute offers so it re-applies immediately.
			triggerOfferProcessing(true);
		} else {
			rebuildIncrementalCache();
		}
	}
	//// Neoffice — a deletion git aligns here: upstream develop ends applyHeaderDiscountFromServer with
	//// `additionalDiscount.value = offerHeaderDiscount.value`, not taken — the rule's amount never goes
	//// into the coupon / manual additionalDiscount (see applyHeaderDiscountFromServer above).

	function getAppliedOfferCodes() {
		return appliedOffers.value.map((entry) => entry.code);
	}

	function filterActiveOffers(appliedRuleNames = []) {
		if (!Array.isArray(appliedRuleNames) || appliedRuleNames.length === 0) {
			appliedOffers.value = [];
			return;
		}

		appliedOffers.value = appliedOffers.value.filter((entry) =>
			appliedRuleNames.includes(entry.code)
		);
	}

	async function applyOffer(offer, currentProfile, offersDialogRef = null) {
		if (!offer) {
			console.error("No offer provided");
			offersDialogRef?.resetApplyingState();
			return false;
		}

		const offerCode = offer.name;
		const existingCodes = getAppliedOfferCodes();
		const alreadyApplied = existingCodes.includes(offerCode);

		if (alreadyApplied) {
			return await removeOffer(offerCode, currentProfile, offersDialogRef);
		}

		if (!posProfile.value || invoiceItems.value.length === 0) {
			showWarning(__("Add items to the cart before applying an offer."));
			offersDialogRef?.resetApplyingState();
			return false;
		}

		// Cancel any pending auto-processing since user is manually applying
		debouncedProcessOffers.cancel();
		offerQueue.cancel();

		let result = false;

		await offerQueue.enqueue(async (signal) => {
			// Check if operation was cancelled
			if (signal?.aborted) return;

			try {
				offerProcessingState.value.isProcessing = true;
				offerProcessingState.value.error = null;

				const invoiceData = buildOfferEvaluationPayload(currentProfile);
				//// Neoffice — ours: an answer for a cart that changed meanwhile is thrown away whole (`sentHash`); upstream sorts its lines one by one
				const sentHash = generateCartHash();
				const offerNames = [...new Set([...existingCodes, offerCode])];

				const response = await applyOffersResource.submit({
					invoice_data: invoiceData,
					selected_offers: offerNames,
				});

				// Check if cancelled during API call
				if (signal?.aborted) return;

				// The cart changed while the request was in flight: the answer prices a cart
				// that is gone, so it is dropped, as the auto pass drops a stale answer (I-1r).
				if (generateCartHash() !== sentHash) {
					showWarning(__("The cart changed while the offer was being applied. Please apply it again."));
					offersDialogRef?.resetApplyingState();
					result = false;
					return;
				}

				//// Neoffice — headerDiscount added to the destructuring: the apply-offer path has to read the
				//// transaction-rule amount back out of the response and push it into ruleHeaderDiscount, or
				//// the rule fires server-side and the cart shows no discount at all (44ea4e9a, 2026-07-09).
				//// The re-wrap of the destructuring itself is the Biome pass (458d81a9, 2026-03-20).
				const {
					items: responseItems,
					freeItems,
					appliedRules,
					headerDiscount,
					friendsAndFamily,
				} = parseOfferResponse(response);
				//// Resolve race condition causing offer applied but cart not updating — 248de8f

				applyDiscountsFromServer(responseItems, friendsAndFamily);
				processFreeItems(freeItems);
				applyHeaderDiscountFromServer(headerDiscount);
				filterActiveOffers(appliedRules);

				const offerApplied = appliedRules.includes(offerCode);

				if (!offerApplied) {
					// No new offer applied - restore previous state without new offer
					if (existingCodes.length) {
						try {
							const rollbackResponse = await applyOffersResource.submit({
								invoice_data: invoiceData,
								selected_offers: existingCodes,
							});
							const {
								items: rollbackItems,
								freeItems: rollbackFreeItems,
								appliedRules: rollbackRules,
								headerDiscount: rollbackHeaderDiscount,
								friendsAndFamily: rollbackFriendsAndFamily,
							} = parseOfferResponse(rollbackResponse);

							applyDiscountsFromServer(rollbackItems, rollbackFriendsAndFamily);
							processFreeItems(rollbackFreeItems);
							applyHeaderDiscountFromServer(rollbackHeaderDiscount);
							filterActiveOffers(rollbackRules);
						} catch (rollbackError) {
							console.error("Error rolling back offers:", rollbackError);
						}
					}

					//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
					showWarning(__("Your cart doesn't meet the requirements for this offer."));
					offersDialogRef?.resetApplyingState();
					result = false;
					return;
				}

				const offerRuleCodes = appliedRules.includes(offerCode)
					? appliedRules.filter((ruleName) => ruleName === offerCode)
					: [offerCode];

				const updatedEntries = appliedOffers.value.filter(
					(entry) => entry.code !== offerCode
				);
				updatedEntries.push({
					name: offer.title || offer.name,
					code: offerCode,
					offer, // Store full offer object for validation
					source: "manual",
					applied: true,
					rules: offerRuleCodes,
					// Store constraints for quick validation
					min_qty: offer.min_qty,
					max_qty: offer.max_qty,
					min_amt: offer.min_amt,
					max_amt: offer.max_amt,
				});
				appliedOffers.value = updatedEntries;
				removedOfferSignatures.delete(offerCode);
				//// Neoffice — ours: an answer for a cart that changed meanwhile is thrown away whole (`sentHash`); upstream sorts its lines one by one

				offerProcessingState.value.lastProcessedAt = Date.now();

				// Wait for Vue reactivity to propagate before showing toast
				await nextTick();

				//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
				showSuccess(__("{0} applied successfully", [offer.title || offer.name]));
				result = true;
			} catch (error) {
				if (signal?.aborted) return;
				console.error("Error applying offer:", error);
				offerProcessingState.value.error = error.message;
				showError(__("Failed to apply offer. Please try again."));
				offersDialogRef?.resetApplyingState();
				result = false;
			} finally {
				offerProcessingState.value.isProcessing = false;
			}
		});

		return result;
	}

	function isPromotionDiscountSource(item) {
		return (
			Boolean(item?.discount_source) &&
			item.discount_source !== "manual_discount" &&
			item.discount_source !== COUPON_DISCOUNT_SOURCE &&
			!isFnfLine(item)
		);
	}

	function hasOrphanedOfferState() {
		if (offerHeaderDiscount.value > 0) return true;
		return invoiceItems.value.some(
			(item) =>
				item.is_free_item ||
				hasPricingRules(item.pricing_rules) ||
				isPromotionDiscountSource(item) ||
				item.is_accumulative_discount ||
				Number(item.free_qty) > 0 ||
				Number(item.gwp_free_qty) > 0
		);
	}

	/**
	 * No offer is applied any more: drop every line's promotion discount and its rules.
	 * A rule or promotion metadata left on a line would still block F&F in the F&F-only check.
	 */
	function dropOfferDiscountsFromLines() {
		invoiceItems.value.forEach((item) => {
			//// Neoffice — a line a package pays (or an offered row) is not the offers' to reset: it is at its 100 %, whatever a rule once said (G11, the audit of 18.11:
			//// a cart of package lines only leaves every applied offer with nothing to apply to, and the reset put the line back at its full price, still « Settled by the package »).
			if (isFixedRow(item)) return;
			if (dropPromotionUnderCoupon(item)) return;
			const hasRules = hasPricingRules(item.pricing_rules);
			const hasPromoSource = isPromotionDiscountSource(item);
			const hasAccumulative = Boolean(item.is_accumulative_discount);

			if (hasRules || hasPromoSource || hasAccumulative) {
				if (item.discount_source === "manual_discount" || isFnfLine(item)) {
					// Preserve manual / active F&F discounts; only clear stale promo tags.
					item.pricing_rules = [];
					item.is_accumulative_discount = 0;
					item.free_qty = 0;
					item.gwp_free_qty = 0;
					return;
				}
				item.discount_percentage = 0;
				item.discount_amount = 0;
				item.pricing_rules = [];
				item.is_already_discounted = 0;
				item.is_accumulative_discount = 0;
				item.discount_source = "";
				item.free_qty = 0;
				item.gwp_free_qty = 0;
				recalculateItem(item);
			} else if (Number(item.free_qty) > 0 || Number(item.gwp_free_qty) > 0) {
				item.free_qty = 0;
				item.gwp_free_qty = 0;
			}
		});
		rebuildIncrementalCache();
	}

	async function removeOffer(offer, currentProfile = null, offersDialogRef = null) {
		const offerCode = typeof offer === "string" ? offer : offer?.name || offer?.code;

		// Cancel any pending auto-processing
		debouncedProcessOffers.cancel();

		if (!offerCode) {
			// Remove all offers - immediate operation, no queue needed
			offerQueue.cancel();

			const removedCodes = appliedOffers.value.map((entry) => ({ code: entry.code }));
			appliedOffers.value = [];
			processFreeItems([]); // Remove all free items
			dropOfferDiscountsFromLines();
			//// Neoffice — clearing the offers must also drop the transaction-rule discount, or the
			//// header amount survives with no rule behind it (44ea4e9a, 2026-07-09). Through
			//// applyHeaderDiscountFromServer(null) like upstream develop, which clears our
			//// ruleHeaderDiscount and leaves a coupon, gift card or manual discount in place:
			//// the removeDiscount() we kept here wiped them too (merge of 2026-10-28).
			applyHeaderDiscountFromServer(null);
			if (removedCodes.length > 0) {
				rememberRemovedOffers(removedCodes);
			}
			offerProcessingState.value.lastCartHash = null;
			if (invoiceItems.value.length > 0) {
				debouncedProcessOffers();
			}
			await nextTick();
			showSuccess(__("Offer has been removed from cart"));
			offersDialogRef?.resetApplyingState();
			return true;
		}

		const remainingOffers = appliedOffers.value.filter((entry) => entry.code !== offerCode);
		const remainingCodes = remainingOffers.map((entry) => entry.code);

		if (remainingCodes.length === 0) {
			// All offers removed - immediate operation
			offerQueue.cancel();

			appliedOffers.value = [];
			processFreeItems([]); // Remove all free items
			dropOfferDiscountsFromLines();
			//// Neoffice — same on the "last offer removed" path: no rule left, no rule discount
			//// (44ea4e9a, 2026-07-09), and the coupon / manual discount stays (see above).
			applyHeaderDiscountFromServer(null);
			rememberRemovedOffers([{ code: offerCode }]);
			offerProcessingState.value.lastCartHash = null;
			if (invoiceItems.value.length > 0) {
				debouncedProcessOffers();
			}
			await nextTick();
			showSuccess(__("Offer has been removed from cart"));
			offersDialogRef?.resetApplyingState();
			return true;
		}

		//// Neoffice — without the network the till takes it off by itself; upstream asked the server, and said « Failed to update cart after removing offer » (24.12.2026)
		if (offlineState.isOffline) {
			offerQueue.cancel();
			takeBackTheOffers(appliedOffers.value.filter((entry) => entry.code === offerCode));
			rememberRemovedOffers([{ code: offerCode }]);
			offerProcessingState.value.lastCartHash = null;
			debouncedProcessOffers();
			await nextTick();
			showSuccess(__("Offer has been removed from cart"));
			offersDialogRef?.resetApplyingState();
			return true;
		}

		let result = false;

		await offerQueue.enqueue(async (signal) => {
			if (signal?.aborted) return;

			try {
				offerProcessingState.value.isProcessing = true;
				offerProcessingState.value.error = null;

				const invoiceData = buildOfferEvaluationPayload(currentProfile);
				//// Neoffice — ours: an answer for a cart that changed meanwhile is thrown away whole (`sentHash`); upstream sorts its lines one by one
				const sentHash = generateCartHash();

				const response = await applyOffersResource.submit({
					invoice_data: invoiceData,
					selected_offers: remainingCodes,
				});

				if (signal?.aborted) return;

				// The cart changed while the request was in flight: the answer is dropped, and
				// the offer comes off the list and off its lines (so it cannot stay on them, or
				// come back offline); the next pass, the one the change queued, prices the cart
				// with the offers left (I-1r, m-r2-1).
				if (generateCartHash() !== sentHash) {
					//// Neoffice — by our own helper: it takes the sale's header discount back too, and remembers the removal
					takeBackTheOffers(appliedOffers.value.filter((entry) => entry.code === offerCode));
					rememberRemovedOffers([{ code: offerCode }]);
					offerProcessingState.value.lastCartHash = null;
					debouncedProcessOffers();
					offersDialogRef?.resetApplyingState();
					result = true;
					return;
				}

				//// Neoffice — parseOfferResponse now also returns the server's header discount
				//// (discount_amount / apply_discount_on), which upstream's response shape ignored
				//// (44ea4e9a, 2026-07-09). The re-wrap of the destructuring is the Biome pass.
				const {
					items: responseItems,
					freeItems,
					appliedRules,
					headerDiscount,
					friendsAndFamily,
				} = parseOfferResponse(response);

				applyDiscountsFromServer(responseItems, friendsAndFamily);
				processFreeItems(freeItems);
				applyHeaderDiscountFromServer(headerDiscount);
				filterActiveOffers(appliedRules);

				appliedOffers.value = appliedOffers.value.filter((entry) =>
					remainingCodes.includes(entry.code)
				);
				rememberRemovedOffers([{ code: offerCode }]); //// Neoffice — as when it was the only one: the next pass on the same cart put it back

				offerProcessingState.value.lastProcessedAt = Date.now();

				await nextTick();
				showSuccess(__("Offer has been removed from cart"));
				offersDialogRef?.resetApplyingState();
				result = true;
			} catch (error) {
				if (signal?.aborted) return;
				console.error("Error removing offer:", error);
				offerProcessingState.value.error = error.message;
				showError(__("Failed to update cart after removing offer."));
				offersDialogRef?.resetApplyingState();
				result = false;
			} finally {
				offerProcessingState.value.isProcessing = false;
			}
		});

		return result;
	}

	//// Refactor reapplyOffer fn to Do everything in ONE synchronized pipeline — 752af25
	/**
	 * Validates applied offers and removes invalid ones when cart changes.
	 * Queues through offerQueue when invoked directly so it cannot race with
	 * auto offer processing.
	 * @param {Object} currentProfile - Current POS profile
	 * @param {AbortSignal} signal - Optional abort signal for cancellation
	 * @returns {boolean} True if any offers were removed
	 */
	async function reapplyOffer(currentProfile, signal = null) {
		//// Neoffice — ours: the pass runs inside the offers' queue, so two of them never cross
		const run = async (activeSignal) => {
			// Clear offers if cart is empty
			if (invoiceItems.value.length === 0 && appliedOffers.value.length) {
				appliedOffers.value = [];
				processFreeItems([]); // Remove all free items when cart is empty
				applyHeaderDiscountFromServer(null);
				return true;
			}

			//// Neoffice — ours: the pass runs inside the offers' queue, so two of them never cross
			// Only validate if there are applied offers
			if (appliedOffers.value.length === 0 || invoiceItems.value.length === 0) {
				return false;
			}

			//// Neoffice — ours: the pass runs inside the offers' queue, so two of them never cross
			// Check if operation was cancelled
			if (activeSignal?.aborted) return false;

			//// Neoffice — ours: the pass runs inside the offers' queue, so two of them never cross
			try {
				// Build current cart snapshot for validation
				const cartSnapshot = buildCartSnapshot();

				// Check each applied offer against current cart state
				const invalidOffers = [];
				for (const appliedOffer of appliedOffers.value) {
					const offer = appliedOffer.offer;
					if (!offer) continue;

					// Use offersStore to check eligibility
					offersStore.updateCartSnapshot(cartSnapshot);
					const { eligible, reason } = offersStore.checkOfferEligibility(offer);

					if (!eligible) {
						invalidOffers.push({
							...appliedOffer,
							reason,
						});
					}
				}
				//// Neoffice — ours: the pass runs inside the offers' queue, so two of them never cross

				//// Neoffice — ours: the pass runs inside the offers' queue, so two of them never cross
				// Check for cancellation
				if (activeSignal?.aborted) return false;

				//// Neoffice — upstream's own block, one level deeper: it runs inside the queue
				// If any offers are invalid, remove them and reapply remaining
				if (invalidOffers.length > 0) {
					const validOfferCodes = appliedOffers.value
						.filter((o) => !invalidOffers.find((inv) => inv.code === o.code))
						.map((o) => o.code);

					if (validOfferCodes.length === 0) {
						// All offers invalid - clear everything and re-evaluate F&F
						appliedOffers.value = [];
						processFreeItems([]);
						dropOfferDiscountsFromLines();
						applyHeaderDiscountFromServer(null);
						await evaluateFriendsAndFamilyOnly(currentProfile, activeSignal);
						if (activeSignal?.aborted) return false;
						offerProcessingState.value.lastCartHash = generateCartHash();
						offerProcessingState.value.lastProcessedAt = Date.now();
					} else {
						// Reapply only valid offers
						const invoiceData = buildOfferEvaluationPayload(currentProfile);
						const sentHash = generateCartHash();
						const response = await applyOffersResource.submit({
							invoice_data: invoiceData,
							selected_offers: validOfferCodes,
						});

						//// Neoffice — ours: the pass runs inside the offers' queue, so two of them never cross
						if (activeSignal?.aborted || generateCartHash() !== sentHash) return false;

						const {
							items: responseItems,
							freeItems,
							appliedRules,
							headerDiscount,
							friendsAndFamily,
						} = parseOfferResponse(response);

						applyDiscountsFromServer(responseItems, friendsAndFamily);
						processFreeItems(freeItems);
						applyHeaderDiscountFromServer(headerDiscount);
						filterActiveOffers(appliedRules);

						// Update appliedOffers to only include valid ones
						appliedOffers.value = appliedOffers.value.filter((entry) =>
							appliedRules.includes(entry.code)
						);
						offerProcessingState.value.lastCartHash = generateCartHash();
						offerProcessingState.value.lastProcessedAt = Date.now();
					}

					//// Neoffice — ours: the pass runs inside the offers' queue, so two of them never cross
					// Wait for Vue to update before showing toast
					await nextTick();

					// The line's saving row disappears; the offers popup lists what the cart lacks
					rememberRemovedOffers(invalidOffers);
					return true;
				}
				//// Neoffice — ours: the pass runs inside the offers' queue, so two of them never cross
				return false;
			} catch (error) {
				if (activeSignal?.aborted) return false;
				console.error("Error validating offers:", error);
				offerProcessingState.value.error = error.message;
				return false;
			}
		};

		//// Neoffice — ours: the pass runs inside the offers' queue, so two of them never cross
		if (signal) {
			return await run(signal);
		}

		//// Neoffice — ours: the pass runs inside the offers' queue, so two of them never cross
		debouncedProcessOffers.cancel();
		let removed = false;
		await offerQueue.enqueue(async (queuedSignal) => {
			if (queuedSignal?.aborted) return;
			try {
				offerProcessingState.value.isProcessing = true;
				offerProcessingState.value.error = null;
				removed = await run(queuedSignal);
			} finally {
				offerProcessingState.value.isProcessing = false;
			}
			//// Neoffice — ours: the pass runs inside the offers' queue, so two of them never cross
		});
		return removed;
	}

	/**
	 * Apply offers when offline using cached offer data.
	 * Calculates discounts client-side based on offer rules.
	 *
	 * In offline mode, we:
	 * 1. Check eligibility using posOffers.checkOfferEligibility
	 * 2. Apply discount percentage/amount directly to cart items
	 * 3. Handle free items (product discounts) via dedicated is_free_item rows (same as online)
	 * 4. Mark offers as applied (with source: "offline")
	 *
	 * Supports:
	 * - Discount Percentage (e.g., 10% off)
	 * - Discount Amount (e.g., $5 off)
	 * - Free Items (e.g., Buy 2 Get 1 Free)
	 */
	//// Neoffice — also for a cart the server does not answer for (`withoutAnswer`), though the till is not cut off: see priceWithoutTheServer
	function applyOffersOffline({ withoutAnswer = false } = {}) {
		//// Neoffice — upstream left here on an empty cart too, with the offers of the sale still listed: they leave with it (takeBackTheOffersItLost)
		if (!offersStore.hasFetched) {
			return;
		}

		// Verify we're actually offline
		//// Neoffice — see the function marker above: also runs for withoutAnswer (f9c7fde9 "fix(offers): a cart the server did not price is asked about again, and four prices are the server's own")
		if (!offlineState.isOffline && !withoutAnswer) {
			return; // Use online mode instead
		}

		try {
			offersStore.setPricesWithoutAnswer(withoutAnswer); //// Neoffice — whom an offer is for is the till's to say, network or not (posOffers.js, decidesAlone)
			// Build current cart snapshot
			const cartSnapshot = buildCartSnapshot();
			offersStore.updateCartSnapshot(cartSnapshot);

			//// Neoffice — the server's order (24.12.2026): the offers of the lines first, then the one offer the sale has off its whole, on what the lines cost by then. Upstream gave both in one go,
			//// a percentage off the whole sale being written on the lines that had nothing else: 96.00 for a cut at 60.00 and a care at 40.00 with « 10 % from 100.00 », 90.00 with the network.
			const alreadyThere = new Set(appliedOffers.value.map((entry) => entry.code));
			takeTheSalesPercentageOffItsLines();
			takeBackTheOffersItLost();
			applyTheOffersOfTheLines();
			applyTheOfferOfTheSale();

			const added = appliedOffers.value.filter((entry) => entry.source === "offline" && !alreadyThere.has(entry.code));
			if (added.length > 0) {
				// Rebuild cache after bulk changes
				rebuildIncrementalCache();
				if (!withoutAnswer) showSuccess(__("Offline: {0} applied", [added.map((entry) => entry.name).join(", ")]));
			}
		} catch (error) {
			console.error("Error applying offers offline:", error);
		} finally {
			offersStore.setPricesWithoutAnswer(false); //// Neoffice — the server is asked about every offer again
		}
	}

	/**
	 * //// Neoffice — upstream's applyOffersOffline from here on, for the offers of the lines and the gifts alone: the one off the whole sale comes after (applyTheOfferOfTheSale).
	 * @param {(offer: object, item: object) => boolean} setAside - offers a line does not take this time
	 */
	function applyTheOffersOfTheLines(setAside = () => false) {
		//// Neoffice — upstream's block, at the depth it has there: a merge lines up
		{
			// Get eligible auto offers
			//// Neoffice — but for one the cashier took off this cart: it came back three seconds later (24.12.2026)
			const eligibleOffers = offersStore.autoEligibleOffers.filter(
				(offer) => !isOffTheWholeSale(offer) && !wasRemovedForCurrentCart(offer.name)
			);

			if (eligibleOffers.length === 0) {
				return;
			}

			// Find new offers to apply (both price and product discounts)
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			const appliedOfferCodes = new Set(appliedOffers.value.map((o) => o.code));
			//// Neoffice — each line takes one of the offers that cover it: the stronger of two of the same rank, or the discount this customer has of her own (utils/offerOfTheLine.js). Upstream
			//// gives a line the first offer that comes, an article beside a discount, and keeps it when a better one joins (the customer chosen after the articles).
			const leftOut = leaveTheWeakerOffers(eligibleOffers, setAside);
			const newOffers = eligibleOffers.filter(
				//// Neoffice — one already on the cart is given to a line added since, which upstream left at its full price while the offer was listed (24.12.2026)
				(offer) =>
					!appliedOfferCodes.has(offer.name) ||
					leftOut.again.has(offer.name) ||
					//// Neoffice — and a gift follows the quantity bought: upstream kept the number given the first time (« 2 bought, 1 offered »: still 2 offered when 4 become 2)
					countsItsGifts(offer) ||
					invoiceItems.value.some((item) => !isFixedRow(item) && earnsIt(offer, item) && waitsForTheOffer(offer, item))
			);

			if (newOffers.length === 0) {
				//// Neoffice — ours: without the network the shop's offers and the hand discounts are worked out here too
				return;
			}

			//// Neoffice — removed newlyAppliedOffers (f9c7fde9 "fix(offers): a cart the server did not price is asked about again, and four prices are the server's own"): the offers applied are now read off the cart once in applyOffersOffline, not tracked here
			const orderedOffers = [...newOffers].sort(
				(a, b) => offerStrategyOrder(b) - offerStrategyOrder(a)
			);

			for (const offer of orderedOffers) {
				// Determine offer type: "Item Price" (discount) or "Give Product" (free item)
				//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
				const isProductDiscount = offer.offer === "Give Product";

				// Find eligible items based on offer.apply_on
				let eligibleItems = [];

				//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
				if (offer.apply_on === "Item Code") {
					const eligibleCodes = offer.eligible_items || [];
					eligibleItems = invoiceItems.value.filter((item) =>
						eligibleCodes.includes(item.item_code)
					);
					//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
				} else if (offer.apply_on === "Item Group") {
					const eligibleGroups = offer.eligible_item_groups || [];
					eligibleItems = eligibleGroups.includes("All Item Groups")
						? invoiceItems.value
						: invoiceItems.value.filter((item) =>
								eligibleGroups.includes(item.item_group)
						  );
				} else if (offer.apply_on === "Brand") {
					const eligibleBrands = offer.eligible_brands || [];
					eligibleItems = invoiceItems.value.filter((item) =>
						eligibleBrands.includes(item.brand)
					);
					//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
				} else if (offer.apply_on === "Transaction") {
					// Transaction-level discount applies to all items
					eligibleItems = invoiceItems.value;
				}
				//// Neoffice — an offered row is never discounted nor counted by an offer (task 24), nor a line a package pays (G11).
				eligibleItems = eligibleItems.filter((item) => !isFixedRow(item));
				//// Neoffice — nor given to a line that does not earn it by itself, as the server judges it: « 20 % from two pieces » is not for the one brush sold with two combs
				eligibleItems = eligibleItems.filter((item) => earnsIt(offer, item));
				//// Neoffice — nor a line that takes a stronger offer (above)
				eligibleItems = eligibleItems.filter(
					(item) => !leftOut.of.get(item)?.includes(offer.name) && !setAside(offer, item)
				);
				//// Neoffice — and one already on the cart touches the lines that wait for it alone
				if (
					appliedOfferCodes.has(offer.name) &&
					!leftOut.again.has(offer.name) &&
					!countsItsGifts(offer) //// Neoffice — a gift is counted on every line it covers
				)
					eligibleItems = eligibleItems.filter((item) => waitsForTheOffer(offer, item));

				//// Neoffice — every line takes a stronger offer than the article this one gave: the gift leaves, and its offer with it
				if (eligibleItems.length === 0 && countsItsGifts(offer)) takeBackTheOffers(appliedOffers.value.filter((entry) => entry.code === offer.name));
				if (eligibleItems.length === 0) continue;

				let offerApplied = false;

				if (isProductDiscount) {
					// === PRODUCT DISCOUNT (FREE ITEMS) ===
					// Paid lines only: free gift rows must not qualify for (or seed) more gifts
					offerApplied = applyOfflineFreeItem(
						offer,
						eligibleItems.filter((item) => !item.is_free_item)
					);
					//// Neoffice — nothing left to offer: the gift leaves, and its offer with it
					if (!offerApplied) takeBackTheOffers(appliedOffers.value.filter((entry) => entry.code === offer.name));
				} else {
					// === PRICE DISCOUNT ===
					offerApplied = applyOfflinePriceDiscount(offer, eligibleItems);
				}

				//// Neoffice — one already on the cart is given to one more line (above): it is not listed twice
				if (offerApplied && !appliedOfferCodes.has(offer.name)) {
					// Mark offer as applied
					appliedOffers.value.push(appliedOffline(offer)); //// Neoffice — upstream's object, written once
				}
			}

			//// Neoffice — see the block marker above: closes the merge-aligned block
		}
	}

	/** //// Neoffice — a sale kept from a till that wrote the percentage off the whole sale on its lines (before 24.12.2026): the lines are back at their prices, the percentage goes on the sale. */
	function takeTheSalesPercentageOffItsLines() {
		const known = [...offersStore.availableOffers, ...appliedOffers.value.map((entry) => entry.offer).filter(Boolean)];
		takeOffTheLines(new Set(known.filter(isOffTheWholeSale).map((offer) => offer.name)));
	}

	/**
	 * //// Neoffice — the one offer the sale has off its whole, where the server's answer puts it: earned by what the lines cost once their own offers are taken off, and worked out on that. Those
	 * //// the server named while the network was there are candidates too, even one the till would not judge by itself (24.12.2026).
	 */
	function applyTheOfferOfTheSale() {
		const sale = hersOrTheHouses();
		//// Neoffice — removed the function-wide "} catch (error) { console.error(...) }" (f9c7fde9 "fix(offers): a cart the server did not price is asked about again, and four prices are the server's own"): the try/catch now wraps only applyOffersOffline's call site, not this extracted logic
		const amount = sale ? whatItTakesOffTheSale(sale) : 0;
		if (sale) applyHeaderDiscountFromServer({ discountAmount: amount });
		//// Neoffice — one alone is off the sale: the others the till had put there leave it
		appliedOffers.value = appliedOffers.value.filter(
			({ offer, source, code }) => source !== "offline" || !offer || !isOffTheWholeSale(offer) || (amount > 0 && code === sale?.name)
		);
		if (amount > 0 && !bypassRuleDiscount.value && !appliedOffers.value.some((entry) => entry.code === sale.name)) appliedOffers.value.push(appliedOffline(sale));
	}

	/**
	 * //// Neoffice — a customer's own discount and what the house takes off the whole sale are never added up: the stronger counts, and she never pays more than everybody. The three ways to sell
	 * //// the cart are weighed as the server weighs them (pos_next/her_discount_or_the_houses.py): each line with her discount; her discount only where it is stronger than the percentage of the
	 * //// house; what everybody pays. The cheapest counts, hers when they cost the same. The lines are left as it sells them, and the offer the sale has off its whole is given back.
	 */
	function hersOrTheHouses() {
		const sale = theOfferOfTheSale();
		const hers = invoiceItems.value.filter((item) => !item.is_free_item && !isFixedRow(item) && holdsHerOwn(item));
		const houses = (offer) => isTheHouses(offer) && !wasRemovedForCurrentCart(offer.name);
		if (hers.length === 0 || (sale && !isTheHouses(sale)) || !offersStore.availableOffers.some(houses)) return sale;

		const own = herOwnOffers();
		//// Neoffice — these lines without her discount, with what the house gives them; what the whole cart costs then
		const without = (lines) => {
			takeOffTheLines(own, (item) => lines.has(item));
			applyTheOffersOfTheLines((offer, item) => Boolean(offer.customer) && lines.has(item));
			const there = theOfferOfTheSale();
			return { lines, sale: there, total: whatTheCartCosts(there) };
		};
		const withHers = { lines: new Set(), total: whatTheCartCosts(sale) };
		const asEverybody = without(new Set(hers));
		applyTheOffersOfTheLines();
		const ways = [withHers];
		const percentage = sale || asEverybody.sale;
		if (percentage) {
			const earned = offersStore.autoEligibleOffers.filter((offer) => !wasRemovedForCurrentCart(offer.name));
			const weaker = new Set(hers.filter((item) => isCheaperWithTheHouses(earned.filter((offer) => earnsIt(offer, item)), percentage, item)));
			if (weaker.size > 0 && weaker.size < hers.length) {
				ways.push(without(weaker));
				applyTheOffersOfTheLines();
			}
		}
		ways.push(asEverybody);
		//// Neoffice — of the ways to price this cart, the cheapest for the customer
		const cheapest = ways.reduce((best, way) => (way.total < best.total ? way : best));
		if (cheapest.lines.size > 0) without(cheapest.lines);
		leaveTheOffersNoLineHolds(own);
		return theOfferOfTheSale();
	}
	const whatTheCartCosts = (sale) =>
		roundCurrency(
			invoiceItems.value.filter((item) => !item.is_free_item).reduce((sum, item) => sum + soldAt(item), 0) - (sale ? whatItTakesOffTheSale(sale) : 0)
		);

	/** //// Neoffice — among the offers on the whole sale that the cart holds or earns now, the one it has (see theOneOffTheSale); null for none. */
	function theOfferOfTheSale() {
		offersStore.updateCartSnapshot(buildCartSnapshot());
		takeBackTheOffersItLost();
		const held = appliedOffers.value.filter(({ offer }) => offer && isOffTheWholeSale(offer));
		const given = held.filter((entry) => !entry.onlyNamed);
		const earned = offersStore.autoEligibleOffers.filter((offer) => isOffTheWholeSale(offer) && !wasRemovedForCurrentCart(offer.name));
		return theOneOffTheSale([...(given.length > 0 ? given : held).map((entry) => entry.offer), ...earned]);
	}

	/** //// Neoffice — whether an offer on the whole sale is what the house takes off everybody's. */
	const isTheHouses = (offer) => isOffTheWholeSale(offer) && !offer.customer;

	/** //// Neoffice — the offers of the cart made to this customer alone, on her articles. */
	const herOwnOffers = () =>
		new Set(appliedOffers.value.filter(({ offer }) => offer?.customer && !isOffTheWholeSale(offer)).map((entry) => entry.code));
	const holdsHerOwn = (item) => normalizePricingRules(item.pricing_rules).some((code) => herOwnOffers().has(code));

	/** //// Neoffice — what an offer takes off the whole sale: its amount, or its percentage of what the lines are sold at (the server is told each of them without its coupon). */
	function whatItTakesOffTheSale(sale) {
		const percentage = Number.parseFloat(sale.discount_percentage) || 0;
		//// Neoffice — what the house takes off the whole sale is not for the lines that keep her own discount: a percentage is for the others, an amount for a sale without any
		const sold = invoiceItems.value.filter((item) => !item.is_free_item && !isFixedRow(item));
		const lines = isTheHouses(sale) ? sold.filter((item) => !holdsHerOwn(item)) : sold;
		if (!(percentage > 0)) return lines.length < sold.length ? 0 : Number.parseFloat(sale.discount_amount) || 0;
		return (lines.reduce((sum, item) => sum + soldAt(item), 0) * percentage) / 100;
	}
	function soldAt(item) {
		if (!isCouponLine(item)) return Number.parseFloat(item.amount) || 0;
		const { discount_percentage: percentage, discount_amount: amount } = preCouponDiscount(item);
		const price = (item.quantity || 0) * (Number.parseFloat(item.is_rate_manually_edited === 1 ? item.rate : item.price_list_rate || item.rate) || 0);
		return roundCurrency(percentage > 0 ? price * (1 - percentage / 100) : price - (amount || 0));
	}

	/** //// Neoffice — an offer as the cart lists it once the till applied it by itself (upstream's object, for the two places that need it). */
	const appliedOffline = (offer) => ({
		name: offer.title || offer.name,
		code: offer.name,
		offer,
		source: "offline",
		applied: true,
		rules: [offer.name],
		min_qty: offer.min_qty,
		max_qty: offer.max_qty,
		min_amt: offer.min_amt,
		max_amt: offer.max_amt,
	});

	/** //// Neoffice — an offer that no line holds any more leaves the cart. */
	function leaveTheOffersNoLineHolds(codes) {
		const holds = (code) => invoiceItems.value.some((item) => [].concat(item.pricing_rules || []).includes(code));
		appliedOffers.value = appliedOffers.value.filter((entry) => !codes.has(entry.code) || holds(entry.code));
	}

	/**
	 * //// Neoffice — the offers a cart no longer earns leave it, without the network as with it: the quantity, the amount or the article they ask for is gone, or the customer they were reserved
	 * //// for. Upstream only ever adds offers offline: « 20 % from two pieces » stayed on the one that was left, and a passer-by named after a reseller kept the reseller's price (24.12.2026).
	 * //// For a customer whose group the till does not know, what the server gave while the network was there stays.
	 */
	function takeBackTheOffersItLost() {
		//// Neoffice — a line that no longer earns an offer loses it while the line beside it keeps it
		for (const { code, offer } of appliedOffers.value) if (offer) takeOffTheLines(new Set([code]), (item) => !keepsIt(offer, item));
		const knowsWhoPays = theTillKnowsWhoPays(); //// Neoffice — see there
		takeBackTheOffers(
			appliedOffers.value.filter(
				({ offer }) =>
					offer &&
					((knowsWhoPays && offersStore.isReservedForAnother(offer)) ||
						!offersStore.isStillEarned(offer))
			)
		);
	}

	/** //// Neoffice — takes offers off the cart: their gifts go, and each line they lowered is back at its price, a discount given by hand or by a coupon left in place. */
	function takeBackTheOffers(gone) {
		if (gone.length === 0) return;

		const codes = new Set(gone.map((entry) => entry.code));
		takeOffTheLines(codes);
		//// Neoffice — the server names every offer it was asked about, though one alone is off the sale: the one that stays, if any, is worked out again (applyTheOfferOfTheSale)
		if (gone.some((entry) => entry.offer?.apply_on === "Transaction")) applyHeaderDiscountFromServer(null);
		appliedOffers.value = appliedOffers.value.filter((entry) => !codes.has(entry.code));
		rebuildIncrementalCache();
		offersStore.updateCartSnapshot(buildCartSnapshot());
	}

	/** //// Neoffice — whether a line of the cart earns an offer: by itself, or with the others for an offer that adds them up (posOffers.js, isEarnedByTheLine). */
	const earnsIt = (offer, item) => offersStore.isEarnedByTheLine(offer, offerLine(item));

	/** //// Neoffice — whether a row keeps an offer it holds: the gift of an article stays with a line of that article that earns it. */
	const keepsIt = (offer, row) => {
		if (!row.is_free_item) return earnsIt(offer, row);
		return offer.same_item !== 1 || invoiceItems.value.some((item) => !item.is_free_item && item.item_code === row.item_code && earnsIt(offer, item));
	};

	/** //// Neoffice — takes offers off the rows that hold them, all of them or those `which` names: a gift goes, a line is back at its price or at the discount given by hand. */
	function takeOffTheLines(codes, which = () => true) {
		const held = new Set(
			invoiceItems.value.filter((item) => normalizePricingRules(item.pricing_rules).some((code) => codes.has(code)) && which(item))
		);
		if (held.size === 0) return;
		const holds = (item) => held.has(item);
		invoiceItems.value = invoiceItems.value.filter((item) => !(item.is_free_item && holds(item)));
		for (const item of invoiceItems.value) {
			//// Neoffice — a coupon keeps its line, without the offer that was under it; a price typed by the cashier stays the price of the line
			if (!holds(item) || isFixedRow(item) || dropPromotionUnderCoupon(item)) continue;
			const others = normalizePricingRules(item.pricing_rules).filter((code) => !codes.has(code));
			Object.assign(item, { free_qty: 0, gwp_free_qty: 0, is_accumulative_discount: 0 });
			if (item.discount_source === "manual_discount" || isFnfLine(item)) {
				item.pricing_rules = others;
				continue;
			}
			//// Neoffice — ours: without the network the shop's offers and the hand discounts are worked out here too
			if (item.is_rate_manually_edited !== 1) item.rate = item.price_list_rate || item.rate;
			Object.assign(item, { discount_percentage: 0, discount_amount: 0, discount_source: "", is_already_discounted: 0, pricing_rules: [] });
			recalculateItem(item);
		}
		//// Neoffice — what the sale itself loses with an offer is taken off by `takeBackTheOffers`: here the lines alone, for an offer may stay with the others
		rebuildIncrementalCache();
		offersStore.updateCartSnapshot(buildCartSnapshot());
	}

	/** //// Neoffice — whether the till counts the gifts of an offer itself, for the quantity bought (an application may count those of its own offers). */
	const countsItsGifts = (offer) => offer.offer === "Give Product" && !getProductStrategyForOffer(offer);

	/**
	 * //// Neoffice — the offers each line leaves out (`of`: line → names) because another one counts (the stronger of two of the same rank, 27.12.2026), and those already on the cart that a
	 * //// line takes now (`again`). A line that held a weaker one is put back at its price first, and an offer that no line holds any more leaves the cart.
	 */
	function leaveTheWeakerOffers(eligibleOffers, setAside) {
		const of = new Map();
		const again = new Set();
		const dropped = new Set();
		//// Neoffice — without the network an article is given only when it is in the cart already (applyOfflineFreeItem)
		const canGive = (code) => invoiceItems.value.some((item) => item.item_code === code);
		for (const item of invoiceItems.value) {
			if (isFixedRow(item) || item.is_free_item) continue;
			//// Neoffice — among the offers this line earns by itself: one it does not earn would leave it without the discount it has
			const stronger = strongerOfferOf(eligibleOffers.filter((offer) => earnsIt(offer, item) && !setAside(offer, item)), item, canGive);
			if (!stronger) continue;
			of.set(item, stronger.others);
			const held = Array.isArray(item.pricing_rules) ? item.pricing_rules : [];
			const weaker = held.length > 0 && held.every((name) => stronger.others.includes(name));
			if (!weaker || isCouponLine(item) || item.discount_source === "manual_discount") continue;
			held.forEach((name) => dropped.add(name));
			again.add(stronger.offer.name);
			item.rate = item.price_list_rate || item.rate;
			item.discount_percentage = 0;
			item.discount_amount = 0;
			item.pricing_rules = [];
			recalculateItem(item);
		}
		//// Neoffice — see leaveTheOffersNoLineHolds above: extracted so applyTheOfferOfTheSale can reuse it
		if (dropped.size > 0) leaveTheOffersNoLineHolds(dropped);
		return { of, again };
	}

	/**
	 * Apply price discount (percentage or amount) to eligible items offline
	 * @param {Object} offer - The offer to apply
	 * @param {Array} eligibleItems - Items eligible for the discount
	 * @returns {boolean} True if discount was applied
	 */
	function applyOfflinePriceDiscount(offer, eligibleItems) {
		const strategy = getStrategyForOffer(offer);
		if (strategy) {
			//// Neoffice — ours: without the network the shop's offers and the hand discounts are worked out here too
			return strategy.apply(offer, eligibleItems, { recalculateItem });
		}

		const discountType = offer.discount_type || offer.rate_or_discount;
		const discountPercentage = Number.parseFloat(offer.discount_percentage) || 0;
		const discountAmount = Number.parseFloat(offer.discount_amount) || 0;
		const rate = Number.parseFloat(offer.rate) || 0;

		let applied = false;
		//// Neoffice — ours: without the network the shop's offers and the hand discounts are worked out here too

		for (const item of eligibleItems) {
			const stacks =
				offer.promotion_type === "Auto Discount" && allowsAutoDiscountStacking(item);

			if (
				offer.promotion_type === "Auto Discount" &&
				item.is_already_discounted &&
				!stacks
			) {
				continue;
			}

			// Only apply if no existing pricing rule
			if (item.pricing_rules && item.pricing_rules.length > 0 && !stacks) continue;

			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			if (discountType === "Discount Percentage" && discountPercentage > 0) {
				if (stacks) {
					const base = Number.parseFloat(item.discount_percentage) || 0;
					const itemMax = Number.parseFloat(item.max_discount) || 0;
					const total = base + discountPercentage;
					item.discount_percentage = Math.min(total, itemMax > 0 ? itemMax : 100, 100);
					item.pricing_rules = [...(item.pricing_rules || []), offer.name];
				} else {
					item.discount_percentage = discountPercentage;
					item.pricing_rules = [offer.name];
				}
				recalculateItem(item);
				applied = true;
				//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			} else if (discountType === "Discount Amount" && discountAmount > 0) {
				if (stacks) {
					// Accumulate, capped at the line's own value (never discount below zero).
					const effectiveRate =
						item.is_rate_manually_edited === 1
							? item.rate
							: item.price_list_rate || item.rate;
					const baseAmount =
						(Number.parseFloat(item.quantity) || 0) *
						(Number.parseFloat(effectiveRate) || 0);
					const existing = Number.parseFloat(item.discount_amount) || 0;
					item.discount_amount = Math.min(existing + discountAmount, baseAmount);
					item.pricing_rules = [...(item.pricing_rules || []), offer.name];
				} else {
					//// Neoffice — off each piece, as the server takes it; upstream took it once off the line, whatever its quantity (utils/fixedOfferPrice.js)
					takeOffEachPiece(item, discountAmount);
					item.pricing_rules = [offer.name];
				}
				recalculateItem(item);
				applied = true;
				//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			} else if (discountType === "Rate" && rate > 0) {
				//// Neoffice — upstream wrote the price in `item.rate`, which recalculateItem puts back to the list price at once: the offer was listed as applied and the line kept its full price.
				//// The line is put at the price by utils/fixedOfferPrice.js. An offer that leaves it no cheaper than it is (a price above the list price, or above the stacked one) is not taken, nor one on a price typed by hand.
				const now = item.amount / item.quantity;
				if (!(fixedPriceOf(offer, item) < now)) continue;
				putAtTheFixedPrice(item, offer);
				// Two fixed-rate overrides can't be added together — combining them
				// means the customer keeps whichever is more favorable (lower).
				item.pricing_rules = stacks ? [...(item.pricing_rules || []), offer.name] : [offer.name];
				recalculateItem(item);
				applied = true;
			}
			//// Neoffice — the offer took the place of what the cashier had typed: the line leaves with the offer, not with « typed » on the offer's percentage (27.12.2026)
			if (!stacks && item.discount_source === "manual_discount" && item.pricing_rules?.includes(offer.name)) item.discount_source = "";
		}

		return applied;
	}

	//// Neoffice — ours: without the network the shop's offers and the hand discounts are worked out here too
	/**
	 * Apply free item (product discount) offer offline
	 * Handles: same_item (free item = purchased item) or specific free_item
	 *
	 * Satellite product types (Gift Pool, GWP) register via offerStrategies —
	 * this host only owns the plain free-item paths.
	 *
	 * Recursive logic:
	 * - recurse_for: Give free item for every N quantity
	 * - apply_recursion_over: Qty for which recursion isn't applicable
	 * - Example: recurse_for=2, apply_recursion_over=0, free_qty=1
	 *   -> For 6 items: (6-0)/2 * 1 = 3 free items
	 *
	 * @param {Object} offer - The offer to apply
	 * @param {Array} eligibleItems - Items eligible for the free item
	 * @returns {boolean} True if free item was applied
	 */
	function applyOfflineFreeItem(offer, eligibleItems) {
		const strategy = getProductStrategyForOffer(offer);
		if (strategy) {
			return strategy.apply(offer, eligibleItems, {
				recalculateItem,
				invoiceItems: invoiceItems.value,
			});
		}
		const freeQty = Number.parseFloat(offer.free_qty) || 0;
		const sameItem = offer.same_item === 1;
		const isRecursive = offer.is_recursive === 1;
		const recurseFor = Number.parseFloat(offer.recurse_for) || 0;
		//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
		const applyRecursionOver = Number.parseFloat(offer.apply_recursion_over) || 0;
		const freeItemCode = offer.free_item;

		if (freeQty <= 0) return false;

		let applied = false;

		if (sameItem) {
			// Free item is the same as the purchased item
			// E.g., "Buy 2 Get 1 Free" - the free item is the same item
			for (const item of eligibleItems) {
				let freeItemsToGive = freeQty;
				const minQty = Number.parseFloat(offer.min_qty) || 0;

				// Mirrors posnext_promotions get_gwp_same_item_free_qty: paid qty must
				// meet min_qty; the gift is added on top (never carved from paid qty).
				if (minQty > 0 && item.quantity < minQty) {
					freeItemsToGive = 0;
				} else if (isRecursive && recurseFor > 0) {
					// Recursive: for every recurseFor quantity, give freeQty free
					// Formula: floor((qty - apply_recursion_over) / recurse_for) * free_qty
					// E.g., Buy 2 Get 1 Free: recurse_for=2, free_qty=1
					//   For 6 items: floor((6-0)/2) * 1 = 3 free items
					const effectiveQty = Math.max(0, item.quantity - applyRecursionOver);
					const multiplier = Math.floor(effectiveQty / recurseFor);
					freeItemsToGive = multiplier * freeQty;
				} else if (!isRecursive && offer.min_qty > 0) {
					// Non-recursive: just check if min_qty is met, give freeQty once
					// E.g., Buy 2 Get 1 Free (non-recursive): for 6 items, still give 1 free
					if (item.quantity >= offer.min_qty) {
						freeItemsToGive = freeQty;
					} else {
						freeItemsToGive = 0;
					}
				}

				if (freeItemsToGive <= 0) {
					continue;
				}
				const uomKey = item.uom || item.stock_uom;
				const existingFreeRow = invoiceItems.value.find(
					(r) =>
						r.is_free_item &&
						r.item_code === item.item_code &&
						(r.uom || r.stock_uom) === uomKey
				);
				if (existingFreeRow) {
					existingFreeRow.quantity = freeItemsToGive;
					existingFreeRow.free_qty = freeItemsToGive;
					const prArr = normalizePricingRules(existingFreeRow.pricing_rules);
					if (!prArr.includes(offer.name)) prArr.push(offer.name);
					existingFreeRow.pricing_rules = prArr;
				} else {
					invoiceItems.value.push({
						item_code: item.item_code,
						item_name: item.item_name || item.item_code,
						rate: 0,
						price_list_rate: 0,
						quantity: freeItemsToGive,
						discount_amount: 0,
						discount_percentage: 0,
						tax_amount: 0,
						amount: 0,
						stock_qty: 0,
						uom: uomKey,
						stock_uom: item.stock_uom || uomKey,
						conversion_factor: item.conversion_factor || 1,
						is_free_item: 1,
						free_qty: freeItemsToGive,
						pricing_rules: [offer.name],
						warehouse: item.warehouse,
						sales_person: item.sales_person || null,
						sales_person_name: item.sales_person_name || null,
					});
				}
				applied = true;
			}
		} else if (freeItemCode) {
			// Free item is a specific different item
			// Find if the free item is already in the cart
			//// Neoffice — the row the server offered first, when there is one, and never one that is paid beside it
			const offeredRow = invoiceItems.value.find(
				(item) =>
					item.is_free_item &&
					item.item_code === freeItemCode &&
					normalizePricingRules(item.pricing_rules).includes(offer.name)
			);
			const freeItemInCart = offeredRow || invoiceItems.value.find(
				//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
				(item) => item.item_code === freeItemCode
			);

			if (freeItemInCart) {
				// Calculate free qty (same recursive logic applies)
				let freeItemsToGive = freeQty;

				if (isRecursive && recurseFor > 0) {
					// Calculate based on total eligible quantity
					const totalEligibleQty = eligibleItems.reduce(
						//// Neoffice — Biome reformat only: the reduce() call and the Math.max() below were
						//// re-wrapped, nothing changed (458d81a9, 2026-03-20).
						(sum, item) => sum + (item.quantity || 0),
						0
					);
					const effectiveQty = Math.max(
						0,
						totalEligibleQty - applyRecursionOver
						//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
					);
					const multiplier = Math.floor(effectiveQty / recurseFor);
					freeItemsToGive = multiplier * freeQty;
				}

				// Mark existing cart item as having free quantity
				//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
				//// Neoffice — or the number this offer gave before the quantity changed
				if (
					freeItemsToGive > 0 &&
					(!freeItemInCart.free_qty ||
						freeItemInCart.free_qty === 0 ||
						normalizePricingRules(freeItemInCart.pricing_rules).includes(offer.name))
				) {
					freeItemInCart.free_qty = freeItemsToGive;
					if (offeredRow) offeredRow.quantity = freeItemsToGive; //// Neoffice
					freeItemInCart.pricing_rules = freeItemInCart.pricing_rules || [];
					if (!freeItemInCart.pricing_rules.includes(offer.name)) {
						freeItemInCart.pricing_rules.push(offer.name);
					}
					applied = true;
				}
			}
			// Note: We don't add new items to cart offline - that would require
			// fetching item details. The free item will be added when back online.
		}

		return applied;
	}

	/**
	 * Gross and net amount of a single cart line, on the same basis the server
	 * uses when gating min_amt/max_amt.
	 *
	 * Mirrors buildOfferEvaluationPayload (which sends
	 * `price_list_rate: item.price_list_rate || item.rate`) and the net-rate
	 * derivation in apply_offers, which folds item discounts back into the
	 * pricing items as `price_list_rate * (1 - discount_percentage / 100)`
	 * before handing the cart total to ERPNext's transaction engine.
	 */
	function offerLineAmounts(item) {
		const qty = item.quantity || 0;
		const listRate = Number.parseFloat(item.price_list_rate || item.rate) || 0;
		const gross = qty * listRate;
		//// Neoffice — what an offer on the whole sale takes off a line (the till puts it there without the network) is no part of the total that earns it: 20 % « from 100.00 » left a sale of
		//// 110.00 at 88.00, too little for its own offer
		const rules = normalizePricingRules(item.pricing_rules);
		const offTheSale = appliedOffers.value.some(
			({ code, offer }) => offer?.apply_on === "Transaction" && rules.length === 1 && rules[0] === code
		);
		const discountPct = offTheSale ? 0 : Number.parseFloat(item.discount_percentage) || 0;
		//// Neoffice — at the cent, as the line is sold: 60.00 instead of 85.00 is 29.4117647… %, which gave 59.9999999… and lost an offer « from 100.00 » on a sale of exactly 100.00
		//// Neoffice — and at the price the cashier typed, when there is one: it is what the server adds up
		const price = item.is_rate_manually_edited === 1 ? qty * (Number.parseFloat(item.rate) || 0) : gross;
		return { gross, net: roundCurrency(price * (1 - discountPct / 100)) };
	}

	/** //// Neoffice — a line as an offer on its article is judged on it: the pieces it holds (a box of six is six, as the server counts it) at the list price. */
	const offerLine = (item) => ({
		item_code: item.item_code,
		item_group: item.item_group,
		brand: item.brand,
		quantity: (item.quantity || 0) * (Number.parseFloat(item.conversion_factor) || 1),
		amount: offerLineAmounts(item).gross,
	});

	/** Cart total after item-level discounts — the server's `doc.total`. */
	function offerNetSubtotal(items) {
		return items.reduce((sum, item) => sum + offerLineAmounts(item).net, 0);
	}

	/**
	 * Builds cart snapshot for offer validation.
	 * Paid lines only — free gifts must not inflate min_qty/max_qty/min_amt checks.
	 */
	function buildCartSnapshot() {
		//// Neoffice — nor offered rows: they qualify for no offer (task 24), nor a line a package pays (G11).
		const items = withCarvedQtyRestored(invoiceItems.value).filter(
			(item) => !item.is_free_item && !isFixedRow(item)
		);
		const totalQty = items.reduce((sum, item) => sum + (item.quantity || 0), 0);
		//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
		const itemCodes = items.map((item) => item.item_code);
		const itemGroups = items.map((item) => item.item_group).filter(Boolean);
		const brands = items.map((item) => item.brand).filter(Boolean);

		// Build quantity maps for accurate offer validation
		// itemQuantities: { item_code: total_qty } - quantity per item code
		const itemQuantities = {};
		// itemGroupQuantities: { item_group: total_qty } - quantity per item group
		const itemGroupQuantities = {};
		// brandQuantities: { brand: total_qty } - quantity per brand
		const brandQuantities = {};
		// Gross line amounts (qty * price_list_rate) per scope, for min_amt/max_amt
		const itemAmounts = {};
		const itemGroupAmounts = {};
		const brandAmounts = {};

		for (const item of items) {
			const qty = item.quantity || 0;
			const { gross } = offerLineAmounts(item);

			// Aggregate by item code
			if (item.item_code) {
				//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
				itemQuantities[item.item_code] = (itemQuantities[item.item_code] || 0) + qty;
				itemAmounts[item.item_code] = (itemAmounts[item.item_code] || 0) + gross;
			}

			// Aggregate by item group
			if (item.item_group) {
				//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
				itemGroupQuantities[item.item_group] =
					(itemGroupQuantities[item.item_group] || 0) + qty;
				itemGroupAmounts[item.item_group] =
					(itemGroupAmounts[item.item_group] || 0) + gross;
			}

			// Aggregate by brand
			if (item.brand) {
				brandQuantities[item.brand] = (brandQuantities[item.brand] || 0) + qty;
				brandAmounts[item.brand] = (brandAmounts[item.brand] || 0) + gross;
			}
		}

		return {
			subtotal: subtotal.value,
			itemCount: totalQty,
			itemCodes: [...new Set(itemCodes)],
			itemGroups: [...new Set(itemGroups)],
			brands: [...new Set(brands)],
			// Quantity maps for accurate min_qty/max_qty validation
			itemQuantities,
			itemGroupQuantities,
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			brandQuantities,
			// Amount bases for min_amt/max_amt validation
			netSubtotal: offerNetSubtotal(items),
			lines: items.map(offerLine), //// Neoffice
			itemAmounts,
			itemGroupAmounts,
			brandAmounts,
		};
	}

	/**
	 * Find a cart item by item_code and optionally by UOM
	 * @param {string} itemCode - Item code to find
	 * @param {string|null} uom - Optional UOM to match
	 * @returns {Object|undefined} Cart item or undefined
	 */
	function findCartItem(itemCode, uom = null, isFreeItem = undefined, row = null) {
		//// Neoffice — the row the caller means, when it hands it over (the dish can sit twice in a table's cart); a caller with
		//// no row keeps the lookup by item and unit (NeoResto lot 1, task 22, fix round 1).
		//// Neoffice — fix round 2: a row that was handed over and is no longer in the cart (the first of two applications of the
		//// same change merged it away) finds nothing: the lookup by item and unit would land on another line, a sent one.
		if (row) return invoiceItems.value.indexOf(row) >= 0 ? row : undefined;
		return invoiceItems.value.find((item) => {
			if (item.item_code !== itemCode) return false;
			//// Neoffice — an offered row is never the line an item code names (task 24).
			if (isOfferedRow(item)) return false;
			if (uom && item.uom !== uom) return false;
			// When same SKU has paid + free rows, match the intended line.
			if (isFreeItem !== undefined && Boolean(item.is_free_item) !== Boolean(isFreeItem)) {
				return false;
			}
			return true;
		});
	}

	/**
	 * Find an existing cart item with target UOM (for merge detection)
	 * @param {string} itemCode - Item code
	 * @param {string} targetUom - Target UOM to find
	 * @param {Object} excludeItem - Item to exclude from search
	 * @returns {Object|undefined} Existing item or undefined
	 */
	function findItemWithUom(itemCode, targetUom, excludeItem = null) {
		//// Neoffice — a line that has left for the kitchen is no line to merge into, nor one to merge away: its units are
		//// the kitchen's, a merge would move them onto a line that is sent again or hide new ones in a sent line
		//// (NeoResto lot 1, task 22, fix round 1).
		if (hasLeftForTheKitchen(excludeItem)) return undefined;
		//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
		return invoiceItems.value.find(
			(item) =>
				item.item_code === itemCode &&
				item.uom === targetUom &&
				item !== excludeItem &&
				// Never merge a paid line into (or from) a free promo row
				!item.is_free_item &&
				!excludeItem?.is_free_item &&
				//// Neoffice — a sent line is no merge target either (see the note above, fix round 1).
				!hasLeftForTheKitchen(item) &&
				//// Neoffice — nor into an offered row (task 24).
				!isOfferedRow(item)
		);
	}

	/**
	 * Remove an item from the cart
	 * @param {Object} cartItem - Item to remove
	 */
	function removeCartItem(cartItem) {
		const index = invoiceItems.value.indexOf(cartItem);
		if (index > -1) {
			invoiceItems.value.splice(index, 1);
		}
	}

	/**
	 * Merge source item into target item
	 * @param {Object} sourceItem - Item to merge from (will be removed)
	 * @param {Object} targetItem - Item to merge into
	 * @param {number} quantity - Quantity to add to target
	 * @returns {number} New total quantity
	 */
	function mergeItems(sourceItem, targetItem, quantity) {
		targetItem.quantity += quantity;
		recalculateItem(targetItem);
		removeCartItem(sourceItem);
		rebuildIncrementalCache();
		return targetItem.quantity;
	}

	/**
	 * Apply UOM metadata and pricing.
	 * Free / promo / manually-edited rates must NOT be replaced from the price
	 * list — that path bypasses the same lock as free-item rate editing (#1/#5).
	 * @param {Object} cartItem - Cart item to update
	 * @param {string} newUom - New UOM
	 * @param {number} qty - Quantity for pricing
	 */
	async function applyUomChange(cartItem, newUom, qty) {
		if (isFreePromoRow(cartItem)) {
			throw new Error(__("Free promotional items cannot be edited"));
		}

		const uomData = cartItem.item_uoms?.find((u) => u.uom === newUom);
		const conversionFactor = uomData?.conversion_factor || 1;
		const oldConversion = cartItem.conversion_factor || 1;

		cartItem.uom = newUom;
		cartItem.conversion_factor = conversionFactor;
		//// Neoffice — the price announced at booking was that of the unit booked (utils/announcedPrice.js)
		if (cartItem.announced_price != null) cartItem.announced_price = scaleRateForUomChange(cartItem.announced_price, oldConversion, conversionFactor);

		if (shouldPreserveRateOnUomChange(cartItem)) {
			cartItem.rate = scaleRateForUomChange(cartItem.rate, oldConversion, conversionFactor);
			cartItem.price_list_rate = scaleRateForUomChange(
				cartItem.price_list_rate,
				oldConversion,
				conversionFactor
			);
			return;
		}

		//// Neoffice — the factor the line had is handed over: it was already overwritten above, and the offline answer for an item the
		//// till keeps no copy of divided by the NEW factor and multiplied by it again (NeoResto lot 1, task 22, fix round 1).
		const pricing = await resolveUomPricing(cartItem, newUom, conversionFactor, qty, oldConversion);
		//// Neoffice — a unit nobody priced answers 0, which is no price: a dish priced by its card (not by the price list) took 0 for
		//// the new rate, or kept the rate of the first unit while the factor, and the stock taken, grew with the new one. The rate is
		//// scaled by the two factors, as a rate that must be kept is just above (NeoResto lot 1, task 22, fix round 1).
		if (!(Number(pricing?.rate) > 0)) {
			cartItem.rate = scaleRateForUomChange(cartItem.rate, oldConversion, conversionFactor);
			cartItem.price_list_rate = scaleRateForUomChange(
				cartItem.price_list_rate,
				oldConversion,
				conversionFactor
			);
			return;
		}
		cartItem.rate = pricing.rate;
		cartItem.price_list_rate = pricing.price_list_rate;
	}

	/**
	 * Change item UOM - merges if target UOM already exists
	 * @param {string} itemCode - Item code
	 * @param {string} newUom - New UOM to change to
	 * @param {string|null} currentUom - Current UOM (required when same item has multiple UOMs)
	 * @param {Object|null} [row] - //// Neoffice — the cart line to change, when the caller has it: a table's cart can hold the same dish twice (NeoResto lot 1, task 22, fix round 1)
	 */
	async function changeItemUOM(itemCode, newUom, currentUom = null, row = null) {
		try {
			//// Neoffice — the line of that row first, see the note on updateItemQuantity (fix round 1).
			const cartItem = findCartItem(itemCode, currentUom, false, row);
			if (!cartItem || cartItem.uom === newUom) return;
			if (isFreePromoRow(cartItem)) {
				showError(__("Free promotional items cannot be edited"));
				return;
			}

			// Check for existing item to merge with
			const existingItem = findItemWithUom(itemCode, newUom, cartItem);
			if (existingItem) {
				const totalQty = mergeItems(cartItem, existingItem, cartItem.quantity);
				//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
				showSuccess(__("Merged into {0} (Total: {1})", [newUom, totalQty]));
				return;
			}

			// Apply UOM change
			await applyUomChange(cartItem, newUom, cartItem.quantity);
			recalculateItem(cartItem);
			rebuildIncrementalCache();
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			showSuccess(__("Unit changed to {0}", [newUom]));
		} catch (error) {
			console.error("Error changing UOM:", error);
			showError(parseError(error) || __("Failed to update UOM. Please try again."));
		}
	}

	/**
	 * Update item details - handles UOM changes with merging
	 * @param {string} itemCode - Item code
	 * @param {Object} updates - Updated details
	 * @param {string|null} currentUom - Current UOM (required when same item has multiple UOMs)
	 * @param {Object|null} [row] - //// Neoffice — the cart line to update, when the caller has it: a table's cart can hold the same dish twice (NeoResto lot 1, task 22, fix round 1)
	 */
	//// Neoffice — a line paid by sessions of a package (NeoSalon lots G11, voie 1): the package it is in the name of, and the words the site gave it (« Settled by the
	//// package · 1 session »). The line keeps its price (struck through) at 100 % off, so it is worth 0.00; the site counts the session when the invoice is submitted.
	function clearPackageOfLine(item) {
		item.customer_package = null;
		item.package_label = null;
		item.package_remaining = null;
		//// Neoffice — see giveBackThePackagesOfAnother
		item.package_customer = null;
		item.discount_percentage = 0;
		item.discount_amount = 0;
	}

	//// Neoffice — a package pays the services of ONE customer: when the ticket goes to somebody else, or to nobody, its lines are paid ones again. The till kept « Free with the loyalty
	//// programme » at 0.00 for a customer who had nothing to receive, and the site refused the sale at the payment (24.12.2026). A line that does not say whose package it is (a cart held
	//// before that date) is left to the site.
	function giveBackThePackagesOfAnother() {
		const who = currentCustomerName();
		const lines = invoiceItems.value.filter(
			(line) => line.customer_package && line.package_customer && line.package_customer !== who
		);
		for (const line of lines) {
			clearPackageOfLine(line);
			recalculateItem(line);
		}
		if (lines.length) rebuildIncrementalCache();
	}

	//// Neoffice — some units of a line on a line of their own, right after it, the rest where they were: one of two cuts is free (InvoiceCart, 24.12.2026)
	/**
	 * @param {Object} row - The cart row
	 * @param {number} units - How many units leave it
	 * @returns {Object} The row that holds those units: the new one, or the row itself when they are all its units
	 */
	function setUnitsApart(row, units) {
		const index = invoiceItems.value.findIndex((line) => toRaw(line) === toRaw(row));
		if (index < 0 || !(units > 0) || units >= row.quantity) return row;
		const apart = { ...toRaw(row), quantity: units };
		//// Neoffice — `order_rows` too: idem (utils/sharedOrder.js)
		for (const key of ["name", "idx", "posa_row_id", "order_rows"]) delete apart[key];
		//// Neoffice — nor a new send for the kitchen (25.12.2026)
		keepTheSendOf(apart, row);
		row.quantity = Math.round((row.quantity - units) * 10000) / 10000;
		invoiceItems.value.splice(index + 1, 0, apart);
		const added = invoiceItems.value[index + 1];
		recalculateItem(row);
		recalculateItem(added);
		rebuildIncrementalCache();
		hasUnsentChanges.value = true;
		return added;
	}

	async function updateItemDetails(itemCode, updates, currentUom = null, row = null) {
		try {
			//// Neoffice — the line of that row first, see the note on updateItemQuantity (fix round 1).
			const cartItem = findCartItem(itemCode, currentUom, updates?.is_free_item, row);
			if (!cartItem) {
				//// Neoffice — a row that was handed over and is gone: the first application of this change merged it into another
				//// line and the second has nothing to do (fix round 2), or a refresh of the cart replaced it while the dialog was open
				//// and nothing was changed, which the cashier is told once (fix round 3).
				if (row) {
					if (!settledChanges.has(toRaw(updates))) {
						settledChanges.add(toRaw(updates));
						warnRowGone();
					}
					return false;
				}
				throw new Error("Item not found in cart");
			}

			// Free / GWP rows are owned by the promotion engine — refuse
			// cashier edits that would inflate free qty or change rate/UOM.
			if (cartItem.is_free_item) {
				throw new Error(__("Free promotional items cannot be edited"));
			}

			//// Neoffice — its price or its discount changed after it was sent: a change to validate (24.12.2026)
			holdWhatWasSent(cartItem);

			// Handle UOM change with potential merge
			if (updates.uom && updates.uom !== cartItem.uom) {
				const existingItem = findItemWithUom(itemCode, updates.uom, cartItem);
				if (existingItem) {
					const qtyToMerge = updates.quantity ?? cartItem.quantity;
					const totalQty = mergeItems(cartItem, existingItem, qtyToMerge);
					//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
					showSuccess(__("Merged into {0} (Total: {1})", [updates.uom, totalQty]));
					settledChanges.add(toRaw(updates));
					return true;
				}

				// Apply UOM change with new rate
				try {
					//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
					await applyUomChange(
						cartItem,
						updates.uom,
						updates.quantity ?? cartItem.quantity
					);
				} catch {
					// Fallback: just change UOM without rate update
					cartItem.uom = updates.uom;
				}
			}

			//// Neoffice — a quantity raised on a line that has left for the kitchen is not written on that line: the difference goes on
			//// a line of its own below, and the sent line keeps what the kitchen has (NeoResto lot 1, task 22, fix round 1). Fix round 2:
			//// the raise of a change that was already applied (see appliedRaises) is not applied, nor checked against the stock, again.
			const raisesSentLine =
				//// Neoffice — a dish of a menu takes no unit more, sent or not (14.12.2026)
				!isMenuLine(cartItem) &&
				updates.quantity !== undefined &&
				hasLeftForTheKitchen(cartItem) &&
				updates.quantity > cartItem.quantity;
			const raiseAlreadyApplied = raisesSentLine && appliedRaises.has(toRaw(updates));

			// Validate stock if quantity is being increased
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			if (
				updates.quantity !== undefined &&
				updates.quantity > cartItem.quantity &&
				//// Neoffice — not again for a raise already applied (fix round 2).
				!raiseAlreadyApplied &&
				settingsStore.shouldEnforceStockValidation() &&
				shouldValidateItemStock(cartItem)
			) {
				const otherLinesQty =
					getCartStockQtyForItem(invoiceItems.value, cartItem.item_code) -
					rowStockQty(cartItem);
				const totalQty = otherLinesQty + rowStockQty(cartItem, updates.quantity);
				const check = checkStockAvailability(cartItem, totalQty);
				if (!check.available) {
					throw new Error(check.error);
				}
			}

			//// Neoffice — the units a raise of a sent line asks for, none for a change already applied (fix round 2).
			const unitsAdded =
				raisesSentLine && !raiseAlreadyApplied ? updates.quantity - cartItem.quantity : 0;
			// Friends & Family lines: the % comes from F&F Settings and the
			// server re-decides it on every evaluation — never a cashier edit.
			const isFnf = isFnfLine(cartItem);

			// Apply other updates
			//// Neoffice — a sent line keeps its quantity: the units it was asked to gain go on a new line below (fix round 1).
			//// Neoffice — nor from the window of the line: a dish of a menu keeps its quantity (14.12.2026)
			const raisesMenuLine = isMenuLine(cartItem) && updates.quantity > cartItem.quantity;
			if (raisesMenuLine) warnMenuLineQuantity();
			if (updates.quantity !== undefined && !raisesSentLine && !raisesMenuLine) cartItem.quantity = updates.quantity;
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			if (updates.warehouse !== undefined) cartItem.warehouse = updates.warehouse;
			//// Neoffice — the package that pays the line, or none (G11, voie 1); with its discount of 100 % it is one change.
			if (updates.customer_package !== undefined) {
				cartItem.customer_package = updates.customer_package || null;
				cartItem.package_label = updates.package_label || null;
				cartItem.package_remaining = updates.package_remaining ?? null;
				//// Neoffice — whose package it is (giveBackThePackagesOfAnother)
				cartItem.package_customer = updates.customer_package ? currentCustomerName() : null;
				// The discount is the package's (100 %, worth 0.00) or nothing: its amount is worked out again from the percentage
				cartItem.discount_amount = 0;
				if (!updates.customer_package && updates.discount_percentage === undefined) cartItem.discount_percentage = 0;
				//// Neoffice — a line a package pays holds no rule of price or offer (the invoice then carries none for it): the rule that had priced it comes back with the session, through the
				//// offers' own pass over the cart, which reads the line again once it is given back (G11, the audit of 18.11: it stayed at the full price until the next change).
				if (updates.customer_package) {
					cartItem.pricing_rules = [];
					cartItem.is_already_discounted = 0;
					cartItem.is_accumulative_discount = 0;
					cartItem.discount_source = "";
				}
			}
			//// Neoffice — a line a package pays keeps its 100 % and its price: an ordinary edit of the discount or the rate does not reach it (G11, the audit of
			//// 18.11: a cashier's 50 % and a rule's 10 % left it at CHF 63.00 under « Settled by the package »). The way out is « Give the session back »,
			//// which is the package's own change (customer_package given above).
			const packageKeeps = isPackageRow(cartItem) && updates.customer_package === undefined;
			//// Neoffice — another discount typed on a line that has a coupon: the line has it, and the coupon takes the line back if it spares more. Upstream wrote the typed figure under the name
			//// of the coupon, beyond the limit of the till (maintenance#4038).
			if (isOnItsArticles(appliedCoupon.value) && isCouponLine(cartItem) && !packageKeeps && updates.discount_source === "manual_discount") {
				if (Math.abs((Number(updates.discount_percentage) || 0) - (Number(cartItem.discount_percentage) || 0)) > 0.005) {
					dropCouponFromLine(cartItem);
					scheduleCouponRevalidation();
				}
			}
			if (updates.discount_percentage !== undefined && !packageKeeps && !isFnf)
				cartItem.discount_percentage = updates.discount_percentage;
			//// Neoffice — the amount and the price the same way (G11, the audit of 18.11).
			if (updates.discount_amount !== undefined && !packageKeeps && !isFnf) {
				cartItem.discount_amount = updates.discount_amount;
				// What the cashier typed is the request, even the figure the line showed (G8).
				cartItem._unit_discount_amount = null;
			}
			//// Neoffice — that the cashier typed the discount stays on the line, as the window of the line says it: upstream writes it there and lost it here, so the server was told of a discount
			//// nobody typed and could not hold it to the limit of the till (pos_next/line_discount_limit.py, 27.12.2026). A line back to no discount says nothing any more.
			if (updates.discount_source === "manual_discount" && !packageKeeps && !isFnf && !isCouponLine(cartItem)) cartItem.discount_source = "manual_discount";
			if (cartItem.discount_source === "manual_discount" && !(Number(cartItem.discount_percentage) > 0) && !(Number(cartItem.discount_amount) > 0)) cartItem.discount_source = "";
			//// Neoffice — idem: a line a package pays keeps its price.
			if (updates.rate !== undefined && !packageKeeps) cartItem.rate = updates.rate;
			//// Neoffice — a gift card is sold as a zero-price line whose amount the cashier types in, so
			//// the cart must accept a rate on a line whose price_list_rate is 0 and mirror it there, or
			//// the edit was recalculated straight back to zero (fd901f84, 2026-01-14 "allow rate update
			//// for zero-price items in cart store"). Upstream's one-line `if (updates.rate !== undefined)`
			//// just above is now redundant with this block.
			//// allow rate update for zero-price items in cart store — fd901f8 + 458d81a
			if (updates.price_list_rate !== undefined)
				cartItem.price_list_rate = updates.price_list_rate;
			if (updates.rate !== undefined && !packageKeeps) {
				// Update rate (for zero-price items like gift cards)
				cartItem.rate = updates.rate;
				// Also update price_list_rate to keep consistency
				if (cartItem.price_list_rate === 0) {
					cartItem.price_list_rate = updates.rate;
				}
			}
			if (updates.serial_no !== undefined) cartItem.serial_no = updates.serial_no;
			//// Neoffice — the course of the line, chosen in the details dialog: the same field the chip on the line changes, and a line the
			//// kitchen has keeps the one it was sent under (service families, NeoResto lot 1).
			if (updates.service_family !== undefined && updates.service_family !== cartItem.service_family)
				setServiceFamily(cartItem, updates.service_family);
			// Track manual rate edits for audit purposes
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			if (updates.is_rate_manually_edited !== undefined)
				cartItem.is_rate_manually_edited = updates.is_rate_manually_edited;
			if (updates.original_rate !== undefined)
				cartItem.original_rate = updates.original_rate;
			if (updates.sales_person !== undefined) {
				//// Neoffice — a person the cashier chose for the line is no longer the one given to it (askTheKindOf above takes off only the second)
				cartItem.sales_person_posed = false;
				cartItem.sales_person = updates.sales_person || null;
				cartItem.sales_person_name = updates.sales_person
					? updates.sales_person_name || updates.sales_person
					: null;
			}

			recalculateItem(cartItem);
			//// Neoffice — the units raised on a sent line go on a line of its own (see unitsAdded above, fix round 1).
			if (unitsAdded) {
				addUnitsOnANewLine(cartItem, unitsAdded);
				appliedRaises.add(toRaw(updates));
			}
			rebuildIncrementalCache();
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			showSuccess(__("{0} updated", [cartItem.item_name]));
			settledChanges.add(toRaw(updates));
			return true;
		} catch (error) {
			console.error("Error updating item:", error);
			showError(parseError(error) || __("Failed to update item."));
			return false;
		}
	}

	// Performance: Cache previous item codes hash to avoid unnecessary recalculations
	let previousItemCodesHash = "";
	let cachedItemCodes = [];
	let cachedItemGroups = [];
	let cachedBrands = [];
	let cachedItemQuantities = {};
	let cachedItemGroupQuantities = {};
	let cachedBrandQuantities = {};
	let cachedItemAmounts = {};
	let cachedItemGroupAmounts = {};
	let cachedBrandAmounts = {};

	function syncOfferSnapshot() {
		// Only sync if values are initialized
		if (subtotal.value !== undefined && invoiceItems.value) {
			// Paid lines only — free gifts must not inflate min_qty/max_qty checks
			const paidItems = withCarvedQtyRestored(invoiceItems.value).filter(
				//// Neoffice — nor offered rows (task 24), nor a line a package pays (G11).
				(item) => !item.is_free_item && !isFixedRow(item)
			);

			// Create hash for paid item codes and quantities to detect actual changes.
			// price_list_rate is part of the key because the cached amount maps
			// below are money, not just counts — a price list change with an
			// otherwise identical cart must invalidate them.
			const currentHash = paidItems
				.map(
					(item) =>
						`${item.item_code}:${item.quantity}:${item.price_list_rate || item.rate}`
				)
				.join(",");

			// Only recalculate expensive operations if items actually changed
			if (currentHash !== previousItemCodesHash) {
				cachedItemCodes = paidItems.map((item) => item.item_code);
				cachedItemGroups = [
					...new Set(paidItems.map((item) => item.item_group).filter(Boolean)),
				];
				cachedBrands = [...new Set(paidItems.map((item) => item.brand).filter(Boolean))];

				// Build quantity maps for accurate offer validation
				cachedItemQuantities = {};
				cachedItemGroupQuantities = {};
				cachedBrandQuantities = {};
				cachedItemAmounts = {};
				cachedItemGroupAmounts = {};
				cachedBrandAmounts = {};

				for (const item of paidItems) {
					const qty = item.quantity || 0;
					const { gross } = offerLineAmounts(item);

					if (item.item_code) {
						//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
						cachedItemQuantities[item.item_code] =
							(cachedItemQuantities[item.item_code] || 0) + qty;
						cachedItemAmounts[item.item_code] =
							(cachedItemAmounts[item.item_code] || 0) + gross;
					}
					if (item.item_group) {
						//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
						cachedItemGroupQuantities[item.item_group] =
							(cachedItemGroupQuantities[item.item_group] || 0) + qty;
						cachedItemGroupAmounts[item.item_group] =
							(cachedItemGroupAmounts[item.item_group] || 0) + gross;
					}
					if (item.brand) {
						//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
						cachedBrandQuantities[item.brand] =
							(cachedBrandQuantities[item.brand] || 0) + qty;
						cachedBrandAmounts[item.brand] =
							(cachedBrandAmounts[item.brand] || 0) + gross;
					}
				}

				previousItemCodesHash = currentHash;
			}

			// Calculate total quantity (sum of all paid item quantities, not line count)
			const totalQty = paidItems.reduce((sum, item) => {
				return sum + (item.quantity || 0);
			}, 0);

			offersStore.updateCartSnapshot({
				subtotal: subtotal.value,
				itemCount: totalQty, // Total quantity, not number of line items
				itemCodes: cachedItemCodes,
				itemGroups: cachedItemGroups,
				brands: cachedBrands,
				itemQuantities: cachedItemQuantities,
				itemGroupQuantities: cachedItemGroupQuantities,
				brandQuantities: cachedBrandQuantities,
				// Recomputed every sync, not cached with the maps above: item
				// discounts change without any item/qty/price change (the server
				// stamps them back onto the cart after apply_offers).
				netSubtotal: offerNetSubtotal(paidItems),
				lines: paidItems.map(offerLine), //// Neoffice
				itemAmounts: cachedItemAmounts,
				itemGroupAmounts: cachedItemGroupAmounts,
				brandAmounts: cachedBrandAmounts,
			});
		}
	}

	//// Neoffice — the shop's discounts (Commera), priced by the server (apply_offers, `shop` block); the till computes none of them.
	// What the server said of the whole order: the order discount, the state of each typed code, or that the shop does not run here.
	const shopAbsent = ref(null);
	function applyShopBlock(shop) {
		shopActive.value = Boolean(shop) && !shop.error;
		shopOrderDiscount.value = shopActive.value ? Number(shop.order_discount) || 0 : 0;
		shopStatus.value = {
			codes: shop?.codes || [],
			error: shop?.error || null,
			allocations: shop?.allocations || [],
		};
		rebuildIncrementalCache();
	}

	// The lines priced by the shop alone: each takes its new share in place of the last one (the offers are not touched).
	function applyShopShares(serverItems) {
		invoiceItems.value
			.filter((item) => !isFixedRow(item))
			.forEach((item, index) => {
				const serverItem = serverItems?.[index] || {};
				leaveTheLineToTheShop(item, serverItem); //// Neoffice
				if (isCouponLine(item)) return;
				const had = shopLineOf(item) > 0;
				stripShopDiscount(item);
				if (had) recalculateItem(item);
				if (addShopDiscount(item, serverItem.shop_discount, serverItem.shop_discount_rule) || had) {
					recalculateItem(item);
				}
			});
		rebuildIncrementalCache();
	}

	// Offline, or when the server does not price the shop: the lines carry no share and the order no discount of the shop.
	function dropShopDiscounts() {
		if (shopActive.value || shopOrderDiscount.value > 0 || invoiceItems.value.some((item) => shopLineOf(item) > 0)) {
			applyShopShares([]);
			applyShopBlock(null);
		}
	}

	async function priceShopDiscountsOnly(currentProfile, signal, generation) {
		if (invoiceItems.value.length === 0) {
			applyShopBlock(null);
			return;
		}
		// A rule name no rule has: the ERP's offers price nothing in this call, only the shop does.
		const invoiceData = buildOfferEvaluationPayload(currentProfile);
		const response = await applyOffersResource.submit({
			invoice_data: invoiceData,
			selected_offers: ["__no_erp_offer__"],
		});
		if (signal?.aborted || (generation > 0 && generation < cartGeneration)) return;
		const { items: responseItems, shop } = parseOfferResponse(response);
		if (!shop) {
			dropShopDiscounts();
			return;
		}
		applyShopShares(responseItems);
		applyShopBlock(shop);
	}

	// A code typed at the till that the shop knows: it joins the sale, and the cart is priced again.
	async function addShopCode(code) {
		const next = addCodeTo(shopCodes.value, code);
		if (next.length === shopCodes.value.length) return false;
		shopCodes.value = next;
		forceRefreshOffers();
		await nextTick();
		return true;
	}

	function removeShopCode(code) {
		shopCodes.value = removeCodeFrom(shopCodes.value, code);
		forceRefreshOffers();
	}

	/**
	 * Core offer processing function that validates and auto-applies offers.
	 * Runs through the queue to ensure sequential execution.
	 * Uses offline mode when network is unavailable.
	 * @param {AbortSignal} signal - Abort signal for cancellation
	 * @param {number} generation - Cart generation when this was triggered
	 * @param {boolean} force - If true, process even if cart hash matches
	 * //// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
	 */
	async function processOffersInternal(signal = null, generation = 0, force = false) {
		// Check cancellation early
		if (signal?.aborted) return;

		// Check if this operation is stale (cart changed since this was queued)
		if (generation > 0 && generation < cartGeneration) {
			return; // Skip stale operation
		}

		// Only process offers if we have a POS profile
		// posProfile.value is the profile NAME (a string), not an object
		if (!posProfile.value) {
			return;
		}

		// Skip offer processing if POS Profile has ignore_pricing_rule enabled
		const shiftStore = usePOSShiftStore();
		if (shiftStore.currentProfile?.ignore_pricing_rule) {
			//// Neoffice — ours: an answer for a cart that changed meanwhile is thrown away whole (`sentHash`); upstream sorts its lines one by one
			return;
		}

		// Ensure offers are fetched before processing
		// This is critical for mobile view where InvoiceCart may not be mounted yet
		// IMPORTANT: This must happen BEFORE hash check, because if offers weren't
		// fetched on previous runs, we need to re-process even if cart hash matches
		const wasFetched = offersStore.hasFetched;
		// posProfile.value is the profile name string directly
		const profileName = posProfile.value;
		await offersStore.ensureOffersFetched(profileName);

		// Check cancellation after fetch
		if (signal?.aborted) return;

		// One-time-per-customer eligibility depends on async context (server
		// redemptions + identified flag). Await here so we never evaluate offers
		// before the customer gate is ready — setCustomer() alone can lose the
		// race with the debounced cart/customer watcher below.
		await Promise.all([
			syncOneTimeContextForCurrentCustomer(),
			// PN-130: cached per customer, so this is a no-op after setCustomer().
			refreshFriendsAndFamilyEligibility(),
		]);

		// Check cancellation after one-time context fetch
		if (signal?.aborted) return;

		// Generate current cart hash
		const currentHash = generateCartHash();

		// Skip if cart hasn't changed since last successful processing (unless forced)
		// Also force re-processing if offers were just fetched for the first time
		const justFetched = !wasFetched && offersStore.hasFetched;
		//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
		if (!force && !justFetched && currentHash === offerProcessingState.value.lastCartHash) {
			return;
		}

		// Update offer snapshot for eligibility checking
		syncOfferSnapshot();

		//// Neoffice — ours: an answer for a cart that changed meanwhile is thrown away whole (`sentHash`); upstream sorts its lines one by one
		// === OFFLINE MODE ===
		// When offline, use cached offers and apply discounts client-side
		if (offlineState.isOffline) {
			priceWithoutTheServer(); //// Neoffice — upstream's applyOffersOffline(), and what goes with it
			offerProcessingState.value.lastCartHash = generateCartHash();
			offerProcessingState.value.lastProcessedAt = Date.now();
			offerProcessingState.value.retryCount = 0; //// Neoffice — nobody is asked any more
			return;
		}

		// === ONLINE MODE ===
		// Get current profile from posProfile
		const currentProfile = {
			customer: customer.value?.name || customer.value,
			company: posProfile.value.company,
			selling_price_list: posProfile.value.selling_price_list,
			currency: posProfile.value.currency,
		};
		// True once apply_offers ran this pass (it evaluates F&F as well).
		let evaluatedOnServer = false;
		//// Neoffice — the sale this pass asks about. An answer that comes in the tenth of a second between a change and the pass it starts was put on the changed sale, and noted as its own: the next
		//// pass found nothing to do. The passer-by named after a reseller kept the reseller's price, and a second piece missed « 20 % from two pieces » (24.12.2026).
		const askedAbout = offerCartSignature();
		try {
			// 1. Identify invalid offers to remove (client-side check)
			const invalidOffers = [];

			for (const entry of appliedOffers.value) {
				if (entry.offer) {
					const { eligible } = offersStore.checkOfferEligibility(entry.offer);
					if (!eligible) invalidOffers.push(entry);
				}
			}

			// 2. Identify new eligible offers to apply (client-side check)
			//// Neoffice — and what the house takes off a whole sale her own discount has made too small for it: she never pays more than everybody, and the server is the one that weighs it
			//// (her_discount_or_the_houses.py). It read « 20 % from 100.00 » on the 95.00 left by her discount, and was asked nothing.
			const herDiscountCounts = invoiceItems.value.some((item) => !item.is_free_item && holdsHerOwn(item));
			const allEligibleOffers = [
				...new Set([
					...offersStore.allEligibleOffers,
					...(herDiscountCounts ? offersStore.availableOffers.filter((offer) => isTheHouses(offer) && !offer.coupon_based) : []),
				]),
			];
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			const currentAppliedCodes = new Set(appliedOffers.value.map((o) => o.code));
			const newOffers = allEligibleOffers.filter(
				(offer) =>
					!currentAppliedCodes.has(offer.name) && !wasRemovedForCurrentCart(offer.name)
			);

			// 3. Determine if we need to call the server
			// We MUST hit the server if:
			// - We have applied offers
			// - We have new auto-offers to apply
			// - We have invalid offers to remove
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			const invalidCodes = new Set(invalidOffers.map((o) => o.code));
			const validExistingCodes = appliedOffers.value
				.filter((o) => !invalidCodes.has(o.code))
				.map((o) => o.code);

			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			const newOfferCodes = newOffers.map((o) => o.name);
			const combinedCodes = [...new Set([...validExistingCodes, ...newOfferCodes])];

			// All applied offers became invalid (or orphaned offer tags/rows remain) and no new offers apply.
			if (
				combinedCodes.length === 0 &&
				(invalidOffers.length > 0 || hasOrphanedOfferState())
			) {
				appliedOffers.value = [];
				processFreeItems([]);
				dropOfferDiscountsFromLines();
				// Also clear any transaction-level header discount the server
				// previously surfaced — if no offers remain, no header discount applies.
				applyHeaderDiscountFromServer(null);

				if (invalidOffers.length > 0) {
					rememberRemovedOffers(invalidOffers);
				}
			} else if (combinedCodes.length > 0) {
				const invoiceData = buildOfferEvaluationPayload(currentProfile);
				//// Neoffice — ours: an answer for a cart that changed meanwhile is thrown away whole (`sentHash`); upstream sorts its lines one by one
				const response = await applyOffersResource.submit({
					invoice_data: invoiceData,
					selected_offers: combinedCodes,
				});

				// Check for cancellation or stale operation
				//// Neoffice — the main offer pipeline reads the server's header discount as well; the
				//// re-wrapped destructuring is the Biome pass (44ea4e9a, 2026-07-09).
				if (signal?.aborted || (generation > 0 && generation < cartGeneration)) return;
				//// Neoffice — the answer to a question asked again comes while the customer pays: see priceAgain
				if (generation === askedAgainBy && isBeingPaid()) {
					askWhenNobodyPays = true;
					return;
				}
				//// Neoffice — see `askedAbout`: the answer is about another sale, this one is asked about in its turn
				if (offerCartSignature() !== askedAbout) {
					debouncedProcessOffers();
					return;
				}

				//// Neoffice — headerDiscount is read out of the apply_offers response here too: it is the
				//// transaction-scope Pricing Rule amount that upstream's response shape never returned
				//// (44ea4e9a, 2026-07-09 "apply transaction-level rule discount in the cart").
				const {
					items: responseItems,
					freeItems,
					appliedRules,
					headerDiscount,
					friendsAndFamily,
				} = parseOfferResponse(response);

				// 4. Update cart items with new discounts

				applyDiscountsFromServer(responseItems, friendsAndFamily);
				evaluatedOnServer = true;
				processFreeItems(freeItems);
				applyHeaderDiscountFromServer(headerDiscount);

				// 5. Update appliedOffers list based on server confirmation
				const actuallyApplied = new Set(appliedRules);
				const nextAppliedOffers = [];

				// Handle existing ones
				for (const entry of appliedOffers.value) {
					//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
					if (
						!invalidOffers.find((inv) => inv.code === entry.code) &&
						actuallyApplied.has(entry.code)
					) {
						nextAppliedOffers.push(entry);
					}
				}

				// Handle new ones
				for (const offer of newOffers) {
					if (actuallyApplied.has(offer.name)) {
						nextAppliedOffers.push({
							name: offer.title || offer.name,
							code: offer.name,
							offer,
							source: "auto",
							applied: true,
							rules: [offer.name],
							min_qty: offer.min_qty,
							max_qty: offer.max_qty,
							min_amt: offer.min_amt,
							max_amt: offer.max_amt,
						});
					}
				}

				appliedOffers.value = nextAppliedOffers; //// Neoffice — before the question below, which reads whose they are
				//// Neoffice — the server names every offer on the whole sale it was asked about, though one alone is off it: the till goes on with that one when the network goes (theOfferOfTheSale)
				for (const entry of nextAppliedOffers) {
					if (entry.offer && isOffTheWholeSale(entry.offer))
						entry.onlyNamed = Math.abs(whatItTakesOffTheSale(entry.offer) - (headerDiscount?.discountAmount || 0)) > 0.02;
				}

				//// Neoffice — removed "appliedOffers.value = nextAppliedOffers;" here (f2e5614d "fix(offers): a customer's own discount and what the house takes off the whole sale are never added up"): moved above the loop so onlyNamed is computed on the offers already in appliedOffers.value
				// 6. UI Feedback
				if (invalidOffers.length > 0) {
					rememberRemovedOffers(invalidOffers);
				}
				// Newly applied offers show as savings on their cart lines
			} else if (invoiceItems.value.length === 0 && appliedOffers.value.length > 0) {
				// Cart cleared, reset offers
				appliedOffers.value = [];
				processFreeItems([]);
				//// Neoffice — the cart was emptied while offers were applied: drop the rule discount with
				//// them (44ea4e9a, 2026-07-09).
				ruleHeaderDiscount.value = 0; // clear any transaction-rule header discount
				rebuildIncrementalCache();
			}

			//// Neoffice — no ERP offer asked for the server: the shop's discounts still do (automatic ones, typed codes). The ERP's offers are told to price nothing.
			if (!evaluatedOnServer && shopAbsent.value !== true) {
				await priceShopDiscountsOnly(currentProfile, signal, generation);
				if (signal?.aborted || (generation > 0 && generation < cartGeneration)) return;
			}

			// PN-130: apply_offers was not needed for promotions — still let the
			// server apply (or strip) Friends & Family on this cart.
			if (!evaluatedOnServer) {
				await evaluateFriendsAndFamilyOnly(currentProfile, signal, generation);
				if (signal?.aborted || (generation > 0 && generation < cartGeneration)) return;
			}
			//// Neoffice — see `askedAbout`: a sale changed while the shop or Friends & Family answered is not priced yet
			if (offerCartSignature() !== askedAbout) return;
			if (pricedAlone) scheduleCouponRevalidation(); //// Neoffice — and the coupon the till weighed alone is asked about too
			pricedAlone = false; //// Neoffice
			// Update last processed hash on success
			offerProcessingState.value.lastCartHash = generateCartHash();
			offerProcessingState.value.lastProcessedAt = Date.now();
			offerProcessingState.value.retryCount = 0;
		} catch (error) {
			if (signal?.aborted) return;
			//// Neoffice — the cart changed meanwhile: the pass that waits asks about it as it is
			if (generation > 0 && generation < cartGeneration) return;
			//// Neoffice — upstream noted the failure here and went no further: the three tries of triggerOfferProcessing below never came, and the cart kept the price it had until somebody
			//// changed it (24.12.2026)
			throw error;
		}
	}

	//// Neoffice — a cart the server did not price (24.12.2026): whether the till worked its price out alone, the question to ask again, and whether it waits for the payment window to close
	let pricedAlone = false;
	let askAgainTimer = null;
	let askWhenNobodyPays = false;
	let askedAgainBy = 0; // the generation of that question
	const isBeingPaid = () => usePOSUIStore().showPaymentDialog === true;

	/** //// Neoffice — the cart at the price the till knows by itself. The shop's discounts are priced by the server alone: a sale made without it has none (nothing is computed here, no second engine). */
	function priceWithoutTheServer(options) {
		dropShopDiscounts();
		const held = takeTheCouponOffItsLines(); //// Neoffice — the coupon is weighed last, on what the offers left (maintenance#4038)
		applyOffersOffline(options);
		putTheCouponOnItsLines(held); //// Neoffice
		pricedAlone = invoiceItems.value.length > 0;
		offerProcessingState.value.lastCartHash = generateCartHash(); // the cart as the till left it: its own change is no reason to ask at once (triggerOfferProcessing)
	}

	/** //// Neoffice — asks for the prices of the cart again, once nobody is paying it: the price the customer was told does not move under the cashier's hand. */
	function priceAgain(force = true) {
		clearTimeout(askAgainTimer);
		if (isBeingPaid()) {
			askWhenNobodyPays = true;
			return;
		}
		askWhenNobodyPays = false;
		if (invoiceItems.value.length === 0) return;
		triggerOfferProcessing(force);
		askedAgainBy = cartGeneration;
	}

	/** //// Neoffice — before the payment window opens: a cart whose question was lost takes the price the till knows, rather than the one it had. */
	function settleThePrice() {
		if (offerProcessingState.value.retryCount > 0) priceWithoutTheServer({ withoutAnswer: true });
	}

	watch(
		() => usePOSUIStore().showPaymentDialog,
		(open) => {
			if (!open && askWhenNobodyPays) priceAgain();
		}
	);

	//// Neoffice — a cut that ends: what was priced without the server is asked about. A cut that begins: a cart that waits for its answer is priced without it. Upstream did neither.
	if (typeof offlineState.subscribe === "function") {
		offlineState.subscribe(({ isOffline }) => {
			if (isOffline ? offerProcessingState.value.retryCount > 0 : pricedAlone) priceAgain();
		});
	}

	/**
	 * Triggers offer processing with proper state management.
	 * @param {boolean} force - If true, bypass hash check and force processing
	 */
	function triggerOfferProcessing(force = false) {
		//// Neoffice — the cart only changed because the till priced it alone: the question waits for its turn (priceAgain), its answer must not move a price that is being paid
		if (!force && offerProcessingState.value.retryCount > 0 && generateCartHash() === offerProcessingState.value.lastCartHash) return;
		clearTimeout(askAgainTimer); // this pass asks
		// Increment generation to invalidate any in-flight operations
		const currentGen = ++cartGeneration;

		// Enqueue the processing task - queue handles concurrency
		offerQueue.enqueue(async (signal) => {
			try {
				offerProcessingState.value.isProcessing = true;
				offerProcessingState.value.isAutoProcessing = true;
				offerProcessingState.value.error = null;

				await processOffersInternal(signal, currentGen, force);
			} catch (error) {
				if (!signal?.aborted) {
					console.error("Error in offer processing:", error);
					offerProcessingState.value.error = error.message;
					const failures = ++offerProcessingState.value.retryCount;

					//// Neoffice — one lost question is asked again at once. From the second, the cart has the price the till knows by itself while the server is asked again (utils/askAgain.js): upstream
					//// meant three tries in a second and a half, then left the sale at its full price.
					offerProcessingState.value.lastCartHash = "";
					if (failures > 1 || isBeingPaid()) priceWithoutTheServer({ withoutAnswer: true });
					const wait = waitBeforeAskingAgain(error, failures);
					clearTimeout(askAgainTimer);
					if (wait !== null) askAgainTimer = setTimeout(priceAgain, wait);
				}
			} finally {
				offerProcessingState.value.isProcessing = false;
				offerProcessingState.value.isAutoProcessing = false;
			}
		});
	}

	/**
	 * Force refresh offers - clears state and reprocesses from scratch.
	 * Call this when you suspect offers are out of sync.
	 */
	function forceRefreshOffers() {
		// Cancel any pending operations
		debouncedProcessOffers.cancel();
		offerQueue.cancel();

		// Clear the hash to force reprocessing
		//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
		offerProcessingState.value.lastCartHash = "";
		offerProcessingState.value.error = null;
		offerProcessingState.value.retryCount = 0;

		// Trigger immediate processing
		triggerOfferProcessing(true);
	}

	/**
	 * Calculate dynamic debounce delay based on cart size.
	 * Small carts (1-3 items): 100ms - fast response
	 * Medium carts (4-10 items): 200ms - balanced
	 * Large carts (11+ items): 300ms - reduce API load
	 */
	function getDynamicDebounceDelay() {
		const itemCount = invoiceItems.value.length;
		if (itemCount <= 3) return 100;
		if (itemCount <= 10) return 200;
		return 300;
	}

	/**
	 * Debounced offer processing with dynamic delay based on cart size.
	 * Prevents race conditions while staying responsive for small carts.
	 */
	let debounceTimeoutId = null;
	function debouncedProcessOffers() {
		if (debounceTimeoutId) {
			clearTimeout(debounceTimeoutId);
		}
		debounceTimeoutId = setTimeout(() => {
			debounceTimeoutId = null;
			triggerOfferProcessing(false);
		}, getDynamicDebounceDelay());
	}

	// Add cancel and flush methods for compatibility
	debouncedProcessOffers.cancel = () => {
		if (debounceTimeoutId) {
			clearTimeout(debounceTimeoutId);
			debounceTimeoutId = null;
		}
	};

	debouncedProcessOffers.flush = () => {
		if (debounceTimeoutId) {
			clearTimeout(debounceTimeoutId);
			debounceTimeoutId = null;
			triggerOfferProcessing(false);
		}
	};

	//// Neoffice — not taken: upstream's « Create Only Sales Order » goes with its recomputed prices
	// Watch for ANY cart changes that might affect offer eligibility
	// This includes: items, quantities, customer, subtotal, etc.
	watch(
		[
			// Watch item count (additions/removals)
			() => invoiceItems.value.length,
			// Watch item details (quantity, code, uom changes)
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			() =>
				invoiceItems.value
					.map(
						(item) =>
							`${item.item_code}:${item.quantity}:${item.uom || ""}:${
								item.discount_percentage || 0
							}`
					)
					.join(","),
			// Watch subtotal changes
			subtotal,
			// Watch customer changes (some offers are customer-specific)
			() => customer.value?.name || customer.value,
		],
		(_newVals, oldVals) => {
			// Skip if this is initial render with empty cart
			if (!oldVals && invoiceItems.value.length === 0) {
				return;
			}

			// Use debounced processing to prevent race conditions
			// This batches rapid cart changes and ensures only one offer
			// processing operation runs at a time
			debouncedProcessOffers();
		},
		{ immediate: true, flush: "post" }
	);

	// Re-check a scoped coupon when the paid lines (qty, UOM, price, manual rate) or the customer change.
	watch(
		() =>
			isLineLevelCoupon(appliedCoupon.value)
				? `${invoiceItems.value
						.filter((item) => !item.is_free_item)
						.map(
							(item) =>
								`${item.item_code}:${item.quantity}:${item.uom || ""}:${
									item.price_list_rate || 0
								}:${item.is_rate_manually_edited ? item.rate : ""}`
						)
						.join(",")}::${customer.value?.name || customer.value || ""}`
				: null,
		(key, oldKey) => {
			if (!key || !oldKey || key === oldKey) return;
			capFixedCouponLines();
			nameTheCouponOfItsLines(); //// Neoffice
			scheduleCouponRevalidation();
		}
	);

	// An emptied cart drops its whole-cart coupon, which would otherwise push the total below zero
	watch(
		//// Neoffice — a cart left with offered rows only has nothing paid either (task 24), nor one left with lines a package pays (G11).
		() => invoiceItems.value.some((item) => !item.is_free_item && !isFixedRow(item)),
		(hasPaidItems) => {
			if (hasPaidItems || !appliedCoupon.value || isLineLevelCoupon(appliedCoupon.value))
				return;
			removeDiscount();
			appliedCoupon.value = null;
		}
	);

	//// Neoffice — not taken: it serves functions of upstream's that are not here
	// Re-check a whole-cart coupon for the new customer; say why when it is dropped
	watch(
		() => customer.value?.name || customer.value || null,
		//// Neoffice — not taken: it serves functions of upstream's that are not here
		async (name, oldName) => {
			const coupon = appliedCoupon.value;
			if (!coupon || isLineLevelCoupon(coupon) || name === oldName) return;
			//// Neoffice — no verdict without a customer: our customer card clears the customer on every
			//// "change customer" tap (4a0dd461), and a gift card is a bearer card that our validate_coupon
			//// accepts with no customer at all. Upstream develop dropped the coupon or gift card right
			//// there ("No customer selected"). The next customer picked is re-checked by this watcher,
			//// and the server re-validates the coupon at submit.
			if (!name) return;
			const result = name
				? await call(promoApi.validateCoupon(), {
						coupon_code: coupon.code,
						customer: name,
						company: usePOSShiftStore().currentProfile?.company,
						//// Neoffice — with the lines, for a coupon made for some articles (maintenance#4038)
						pos_profile: posProfile.value || undefined,
						items: JSON.stringify(buildCouponItemsPayload()),
				  }).catch(() => ({ valid: true }))
				: { valid: false, message: __("No customer selected") };
			//// Neoffice — a ticket put on hold when every coupon was taken off the whole cart: this one is for some articles, and goes on its lines (maintenance#4038)
			if (result?.valid && result.line_updates && appliedCoupon.value === coupon) {
				applyDiscountToCart({ ...coupon, line_level: true, percentage: 0, line_updates: result.line_updates });
				return;
			}
			if (result?.valid || appliedCoupon.value !== coupon) return;
			removeDiscount();
			appliedCoupon.value = null;
			showWarning(
				__("Coupon {0} removed: {1}", [
					coupon.code,
					result.message || __("Cart no longer meets requirements"),
				])
				//// Neoffice — not taken: upstream keeps the open cart in the browser and prices it again; ours holds a cart as a draft or on its table. not taken: upstream's price check before the payment window reads the draft its server priced again; ours opens on the draft's own totals
			);
		}
		//// Neoffice — not taken: upstream keeps the open cart in the browser and prices it again; ours holds a cart as a draft or on its table. not taken: upstream's price check before the payment window reads the draft its server priced again; ours opens on the draft's own totals
	);

	// Additional watcher for applied offers changes (to handle removal edge cases)
	watch(
		() => appliedOffers.value.length,
		(newLen, oldLen) => {
			// If offers were removed externally, sync the snapshot
			if (newLen < oldLen) {
				syncOfferSnapshot();
			}
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
		}
	);

	return {
		//// Neoffice — collected but not yet booked (see above)
		collectedUnbooked,
		collectedUnbookedTotal,
		noteCollected,
		clearCollected,

		// State
		invoiceItems,
		customer,
		subtotal,
		totalTax,
		totalDiscount,
		grandTotal,
		//// Neoffice — exposed to the cart and payment UI: the CHF 0.05-rounded total with its
		//// adjustment line (4fdb5df4, 2026-04-04), and the net total AFTER pricing rules, which is
		//// what a gift card must be capped on — capping on the raw subtotal let a card exceed the
		//// already discounted price and the invoice was refused (8e06bb9c, 2026-01-16).
		roundedGrandTotal,
		roundingAdjustment,
		netTotalBeforeAdditionalDiscount,
		//// Neoffice — what a gift card may cover, VAT included (see the destructuring above): the coupon dialog caps a card on it.
		amountDueBeforeAdditionalDiscount,
		netDueBeforeAdditionalDiscount, //// Neoffice — maintenance#4038
		posProfile,
		posOpeningShift,
		payments,
		salesTeam,
		additionalDiscount,
		//// Neoffice — the transaction-rule discount, its per-ticket bypass and the effective amount
		//// are exposed so the payment dialog can show the rule and let the cashier override it
		//// (44ea4e9a + 4d61216b, 2026-07-09).
		ruleHeaderDiscount,
		bypassRuleDiscount,
		effectiveHeaderDiscount,
		takenByTheCoupon, //// Neoffice — these for what the cart says of its coupon and of its gift card
		paidByTheCard,
		couponIsACard,
		appliedCouponTakesOff,
		couponSetAside,
		//// Neoffice — the shop's discounts: the codes typed, what the server said of them, and the calls that add or remove one
		shopCodes,
		shopOrderDiscount,
		shopActive,
		shopStatus,
		addShopCode,
		removeShopCode,
		applyHeaderDiscountFromServer,
		setBypassRuleDiscount,
		taxInclusive,
		pendingItem,
		pendingItemQty,
		appliedOffers,
		appliedCoupon,
		couponCode, //// Neoffice — its code: a sale kept without the network names it, and left without (29.12.2026)
		selectionMode,
		currentDraftId,
		//// Neoffice — scanning in the shop: the phone's draft the sale submits (useInvoice)
		shopCartInvoice,
		offerProcessingState, // Offer processing state for UI feedback
		fnfEligibility, // PN-130: F&F eligibility of the current customer
		fnfResult, // PN-130: last server F&F decision for the cart
		fnfCouponOverride, // PN-130: coupon that replaced F&F, if any
		//// Neoffice — not taken: it serves functions of upstream's that are not here

		// Computed
		itemCount,
		isEmpty,
		hasCustomer,
		isProcessingOffers, // True when any offer operation is in progress
		isSubmitting, // True when invoice submission is in progress (mutex protected)
		//// Neoffice — not taken: it serves functions of upstream's that are not here

		// Actions
		addItem,
		//// Neoffice — exported so the page can refill the cart from a table / guest order fetched from
		//// the server without going through addItem's dedup (707a330c, 2026-04-01).
		//// replaceAllItems bypasses addItem dedup, get_table_order returns kds_s… — 707a330
		replaceAllItems,
		removeItem,
		//// Neoffice — see MenuDishRemovalDialog (14.12.2026)
		menuDishTakenOff,
		takeOffMenuPrice,
		updateItemQuantity,
		//// Neoffice — one plain unit more of a dish whose line carries a note, see the function (the product owner, 08.11.2026)
		addAPlainUnitOf,
		//// Neoffice — see settleOptionsLine (asked on 18.12.2026)
		settleOptionsLine,
		setUnitsApart,
		clearCart,
		setCustomer,
		setDefaultCustomer: loadDefaultCustomer,
		setPendingItem,
		clearPendingItem,
		loadTaxRules,
		//// Neoffice — not taken: it serves functions of upstream's that are not here
		taxRulesNeedReload,
		setTaxInclusive,
		submitInvoice,
		begunCheckout, //// Neoffice — see useInvoice
		//// Neoffice — the production (minified) build turns the destructured posProfile /
		//// posOpeningShift into const bindings, so assigning them from a component threw at runtime
		//// while dev mode worked. The store exposes setters instead (b44f194b, 2026-03-21).
		setPosProfile,
		setPosOpeningShift,
		applyDiscountToCart,
		removeDiscountFromCart,
		dropRefusedCoupon,
		//// Neoffice — not taken: it serves functions of upstream's that are not here
		resumableGrandTotal,
		buildCouponItemsPayload,
		restoreLineCoupon,
		couponOfTheSale, //// Neoffice — 29.12.2026
		couponToPutBack, //// Neoffice — see stores/posSelection.js
		applyOffer,
		removeOffer,
		reapplyOffer,
		changeItemUOM,
		updateItemDetails,
		getItemDetailsResource,
		resolveUomPricing,
		recalculateItem,
		rebuildIncrementalCache,
		applyOffersResource,
		buildOfferEvaluationPayload,
		formatItemsForSubmission,

		// Sales Order feature
		targetDoctype,
		setTargetDoctype,
		//// Neoffice — not taken: it serves functions of upstream's that are not here
		createSalesOrder,
		deliveryDate,
		setDeliveryDate,

		// Write-off feature
		writeOffAmount,
		//// Neoffice — the tip is exposed to the payment dialog, which sets it before submit; it is
		//// posted on an Income Account, not as sales (e9d1622a, 2026-03-23 "pass tip_amount through
		//// full payment chain"; d08c57e7, same day, sets the account type).
		//// pass tip_amount through full payment chain (PaymentDialog → POSSale →… — e9d1622
		tipAmount,
		setWriteOffAmount,
		//// Neoffice — from here down: the loyalty setter and the whole restaurant / takeaway surface
		//// the pages bind to — the table a ticket belongs to, takeaway mode and its number, the KDS
		//// status, the "not yet sent to the kitchen" flag, and the modifier / instruction editors.
		//// Upstream POSNext is a retail POS and has none of it (104959e6, 2026-03-19 loyalty;
		//// 8aa35c29, 2026-03-20 Phase 1 restaurant; e005b94b, 2026-03-21 preparation stations;
		//// 4df0caf1, 2026-03-21 modifiers; 644ad918, 2026-03-26 takeaway; 6d7195f4, 2026-03-30 guest
		//// payments).
		setLoyaltyData,

		// Restaurant features
		restaurantTable,
		//// Neoffice — the people at the table, the question about them, and the setter (NeoResto lot 1, covers)
		restaurantCovers,
		coversAsk,
		setRestaurantCovers,
		//// Neoffice — the beeper handed to the guest, the question about it, and the setter (NeoResto, beepers layer 1)
		restaurantBeeper,
		beeperAsk,
		setRestaurantBeeper,
		//// Neoffice — the note of the table (.1, .2), its name, the notes the table has and the question asked about them (NeoResto lot 1, notes)
		restaurantNote,
		restaurantNoteName,
		restaurantNotes,
		noteAsk,
		setRestaurantNote,
		setRestaurantNoteName,
		setRestaurantNotes,
		patchRestaurantNote,
		isTakeaway,
		takeawayNumber,
		//// Neoffice — the cart's VAT per account, and the takeaway fields a sale saved offline carries (NeoResto lot 1,
		//// task 11; POSSale.vue's offline payment).
		taxesByAccount,
		takeawaySaleFields,
		//// Neoffice — the discount basis of the cart's totals, for the offline payment (Ruling 70).
		applyDiscountOn,
		kdsStatus,
		hasUnsentChanges,
		//// Neoffice — the dishes taken off since the table was opened, and the call that remembers what the kitchen had (see above).
		removedSentLines,
		changedSentLines,
		rememberSentLines,
		kitchenHas,
		//// Neoffice — what the till read of the table's order, and what it has just written of it (utils/sharedOrder.js)
		orderRead,
		rememberTheOrderRead,
		rememberTheOrderSaved,
		rememberTheSend, //// Neoffice — see there
		readFromTheDevice,
		//// Neoffice — an order kept on the device, and given back (utils/offline/ordersToSend.js)
		keptOrder,
		correctedSale,
		corrects,
		copyOfTheOrder,
		giveTheOrderBack,
		theKeptOrderHasLeft,
		theOrderIsClosed,
		guestPaidAmount,
		guestTipAmount,
		//// Neoffice — the check of a phone's paid cart (scanning in the shop, lot 4)
		shopCartCheck,
		shopCartCheckOpen,
		shopCart, //// Neoffice — see above
		//// Neoffice — the appointment taken over (NeoSalon, step 2, lot G4)
		appointment,
		updateItemInstructions,
		updateItemModifiers,
		//// Neoffice — the units an option is for, on a line of their own (asked on 23.12.2026)
		takeUnitsForOptions,
		//// Neoffice — the waiter's own course for one line (service families, NeoResto lot 1).
		setServiceFamily,
		setRestaurantTable,
		setKdsStatus,
		markChangesSent,

		// Utilities
		cancelPendingOfferProcessing: () => {
			debouncedProcessOffers.cancel();
			offerQueue.cancel();
		},
		forceRefreshOffers, // Force reprocess offers from scratch
		settleThePrice, //// Neoffice — before the payment window opens
		refreshFriendsAndFamilyEligibility,
		recheckFriendsAndFamily,
	};
});
