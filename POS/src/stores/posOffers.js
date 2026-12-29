import { promoApi } from "@/utils/promoApi";
import { loadOfferStrategyPlugins } from "@/utils/offerStrategies";
import { coversTheLine } from "@/utils/offerOfTheLine"; //// Neoffice — the lines an offer is judged on (theLineThatCounts)
import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { call } from "@/utils/apiWrapper";
import { isOffline } from "@/utils/offline";
import { offlineWorker } from "@/utils/offline/workerClient";
import {
	getOneTimeRedemptions,
	setOneTimeRedemptions,
	addOneTimeRedemptions,
} from "@/utils/offline/db";
import { usePOSShiftStore } from "@/stores/posShift";
import { usePOSSettingsStore } from "@/stores/posSettings";

/** Hours an offer list stays usable offline when POS Settings does not say (D-R4-01). */
export const DEFAULT_OFFLINE_OFFER_VALIDITY_HOURS = 24;

/** A cache-served offer list is fetched again at most this often after a failure. */
const OFFER_REFETCH_INTERVAL_MS = 60 * 1000;
//// Neoffice — a list the server gave longer ago than this is asked for again while the server answers (see ensureOffersFetched)
const OFFER_REREAD_AFTER_MS = 60 * 60 * 1000;

const defaultSnapshot = () => ({
	subtotal: 0,
	itemCount: 0,
	itemCodes: [],
	itemGroups: [],
	brands: [],
	// Quantity maps for accurate min_qty/max_qty validation
	itemQuantities: {}, // { item_code: qty }
	itemGroupQuantities: {}, // { item_group: qty }
	brandQuantities: {}, // { brand: qty }
	// Amount basis for min_amt/max_amt validation. The server does NOT use one
	// figure for every offer — see getEligibleItemAmount:
	//   apply_on = "Transaction"  -> netSubtotal (cart, after item discounts)
	//   apply_on = Item/Group/Brand -> gross amount of the matching lines only
	netSubtotal: 0,
	itemAmounts: {}, // { item_code: qty * price_list_rate }
	itemGroupAmounts: {}, // { item_group: qty * price_list_rate }
	brandAmounts: {}, // { brand: qty * price_list_rate }
	lines: [], //// Neoffice — each paid line for itself: { item_code, item_group, brand, quantity, amount }
});

function getDiscountSortValue(offer) {
	const percentage = Number.parseFloat(offer?.discount_percentage) || 0;
	if (percentage) {
		return percentage;
	}

	return Number.parseFloat(offer?.discount_amount) || 0;
}

export const usePOSOffersStore = defineStore("posOffers", () => {
	//// Neoffice — an offer made to one customer (`offer.customer`: « always 10 % » on her file) is hers alone. Upstream lists every rule as if it were for everybody, and without the network,
	//// where the till applies them itself, each customer took it. The others neither get it nor see it named (23.12.2026). `availableOffers` was a plain ref.
	const saleCustomer = ref(null);
	const everyOffer = ref([]);
	const availableOffers = computed({
		get: () =>
			everyOffer.value.filter(
				(offer) => !offer?.customer || offer.customer === saleCustomer.value
			),
		set: (offers) => {
			everyOffer.value = offers;
		},
	});
	//// Neoffice — the group and the territory of that customer, for the offers reserved for some (`customer_groups`, `territories`, told by pos_next/api/offers.py). With the network the server
	//// decides; without it the till does, and upstream gave a resellers' discount to every passer-by (24.12.2026). A customer the till knows nothing of has the offers of everybody.
	const saleCustomerIsOf = ref({ group: null, territory: null });

	function isReservedForAnother(offer) {
		const { group, territory } = saleCustomerIsOf.value;
		if (offer?.customer && offer.customer !== saleCustomer.value) return true;
		if (offer?.customer_groups && !offer.customer_groups.includes(group)) return true;
		return Boolean(offer?.territories && !offer.territories.includes(territory));
	}
	//// Neoffice — the till works the price out by itself: cut off, or the network is there and the server does not answer (posCart.js, applyOffersOffline). In the second case it did not ask whom an
	//// offer is for, and a server that restarts gave every passer-by « 10 % off the sale, for resellers » (27.12.2026).
	const pricesWithoutAnswer = ref(false);
	const decidesAlone = () => isOffline() || pricesWithoutAnswer.value;
	const cartSnapshot = ref(defaultSnapshot());
	const hasFetched = ref(false);
	// When the list was fetched from the server (a cached list: when it was cached), and
	// whether it came from the offline cache: online, such a list is fetched again.
	const offersFetchedAt = ref(0);
	const offersFromCache = ref(false);

	// One-time-per-customer context (mirrors the server gate in apply_offers).
	// `oneTimeCustomerIdentified` is false for the walk-in/default customer;
	// `redeemedOneTimeRules` holds rule names this customer has already used.
	const oneTimeCustomerIdentified = ref(false);
	const redeemedOneTimeRules = ref([]);

	function setOneTimeContext({ identified = false, redeemedRules = [] } = {}) {
		oneTimeCustomerIdentified.value = !!identified;
		redeemedOneTimeRules.value = Array.isArray(redeemedRules) ? redeemedRules : [];
	}

	function addRedeemedOneTimeRule(ruleName) {
		if (ruleName && !redeemedOneTimeRules.value.includes(ruleName)) {
			redeemedOneTimeRules.value = [...redeemedOneTimeRules.value, ruleName];
		}
	}

	function clearOneTimeContext() {
		saleCustomer.value = null; //// Neoffice — see `availableOffers`
		saleCustomerIsOf.value = { group: null, territory: null }; //// Neoffice — see `isReservedForAnother`
		oneTimeCustomerIdentified.value = false;
		redeemedOneTimeRules.value = [];
	}

	/**
	 * Load the one-time-per-customer context for the selected customer.
	 * Online: fetch redemptions from the server and refresh the offline cache.
	 * Offline: use whatever is cached (from a prior online select + offline
	 * checkouts on this device). The walk-in/default customer is never eligible.
	 *
	 * @param {string} customerName
	 * @param {{isWalkIn?: boolean}} opts
	 */
	//// Neoffice — `isOf` added: the group and the territory of the customer (see `isReservedForAnother`)
	async function loadOneTimeContextForCustomer(
		customerName,
		{ isWalkIn = false, isOf = {} } = {}
	) {
		saleCustomer.value = customerName || null; //// Neoffice — whose offers are listed (see `availableOffers`)
		saleCustomerIsOf.value = {
			group: isOf.customer_group || null,
			territory: isOf.territory || null,
		};
		if (!customerName || isWalkIn) {
			setOneTimeContext({ identified: false, redeemedRules: [] });
			return;
		}

		let redeemed = await getOneTimeRedemptions(customerName);

		if (!isOffline()) {
			try {
				const resp = await call(promoApi.getCustomerOneTimeRedemptions(), {
					customer: customerName,
				});
				const serverRules = resp?.message || resp || [];
				if (Array.isArray(serverRules)) {
					redeemed = Array.from(new Set([...(redeemed || []), ...serverRules]));
					await setOneTimeRedemptions(customerName, redeemed);
				}
			} catch (error) {
				// Keep cached redemptions if the server fetch fails.
				console.error("Error fetching one-time redemptions:", error);
			}
		}

		setOneTimeContext({ identified: true, redeemedRules: redeemed });
	}

	/**
	 * Persist one-time rule redemptions made during an offline checkout so the
	 * next offline sale to the same customer sees them.
	 *
	 * @param {string} customerName
	 * @param {string[]} ruleNames
	 */
	async function recordOfflineRedemptions(customerName, ruleNames = []) {
		if (!customerName || !ruleNames.length) return;
		await addOneTimeRedemptions(customerName, ruleNames);
		for (const ruleName of ruleNames) {
			addRedeemedOneTimeRule(ruleName);
		}
	}

	function updateCartSnapshot(snapshot = {}) {
		const subtotal = Number.parseFloat(snapshot.subtotal) || 0;
		const itemCount = Number.isFinite(snapshot.itemCount) ? snapshot.itemCount : 0;
		const itemCodes = Array.isArray(snapshot.itemCodes) ? snapshot.itemCodes : [];
		const itemGroups = Array.isArray(snapshot.itemGroups) ? snapshot.itemGroups : [];
		const brands = Array.isArray(snapshot.brands) ? snapshot.brands : [];

		// Quantity maps for accurate offer validation
		const itemQuantities =
			snapshot.itemQuantities && typeof snapshot.itemQuantities === "object"
				? snapshot.itemQuantities
				: {};
		const itemGroupQuantities =
			snapshot.itemGroupQuantities && typeof snapshot.itemGroupQuantities === "object"
				? snapshot.itemGroupQuantities
				: {};
		const brandQuantities =
			snapshot.brandQuantities && typeof snapshot.brandQuantities === "object"
				? snapshot.brandQuantities
				: {};

		// Amount maps mirroring the server's min_amt/max_amt bases.
		const asAmountMap = (value) => (value && typeof value === "object" ? value : {});
		const netSubtotal = Number.isFinite(Number.parseFloat(snapshot.netSubtotal))
			? Number.parseFloat(snapshot.netSubtotal)
			: subtotal;
		const itemAmounts = asAmountMap(snapshot.itemAmounts);
		const itemGroupAmounts = asAmountMap(snapshot.itemGroupAmounts);
		const brandAmounts = asAmountMap(snapshot.brandAmounts);

		cartSnapshot.value = {
			lines: Array.isArray(snapshot.lines) ? snapshot.lines : [], //// Neoffice — see `theLineThatCounts`
			subtotal,
			netSubtotal,
			itemAmounts,
			itemGroupAmounts,
			brandAmounts,
			itemCount,
			itemCodes,
			itemGroups,
			brands,
			itemQuantities,
			itemGroupQuantities,
			brandQuantities,
		};
	}

	function resetCartSnapshot() {
		cartSnapshot.value = defaultSnapshot();
	}

	function setAvailableOffers(offers = [], { fetchedAt = Date.now(), fromCache = false } = {}) {
		if (!Array.isArray(offers)) {
			availableOffers.value = [];
		} else {
			availableOffers.value = offers;
		}
		offersFetchedAt.value = fetchedAt;
		offersFromCache.value = fromCache;
		hasFetched.value = true;
	}

	function clearOffers() {
		availableOffers.value = [];
		hasFetched.value = false;
		offersFetchedAt.value = 0;
		offersFromCache.value = false;
	}

	/** POS Settings' offline validity of the offer list, in hours (D-R4-01). */
	function offlineOfferValidityHours() {
		const hours = Number.parseFloat(usePOSSettingsStore().settings?.offline_offer_validity_hours);
		return hours > 0 ? hours : DEFAULT_OFFLINE_OFFER_VALIDITY_HOURS;
	}

	/**
	 * Offline, a list older than its validity prices nothing: an offer ended on the server
	 * meanwhile must not keep being given away by a till that cannot ask (D-R4-01).
	 */
	function offersExpiredOffline() {
		if (!isOffline() || !offersFetchedAt.value) return false;
		return Date.now() - offersFetchedAt.value > offlineOfferValidityHours() * 3600 * 1000;
	}

	/** The offline cache of a profile's offers, with when it was written. */
	async function loadCachedOffers(posProfile) {
		const cached = (await offlineWorker.getCachedOffers(posProfile)) || [];
		const stamps = cached.map((offer) => Number(offer?._cached_at) || 0).filter(Boolean);
		setAvailableOffers(cached, { fetchedAt: stamps.length ? Math.min(...stamps) : 0, fromCache: true });
		return cached.length > 0;
	}

	//// Neoffice — an offer on articles is earned by one line alone, as ERPNext judges it (filter_pricing_rules), unless its rule adds the articles up (`mixed_conditions`). Upstream always added them
	//// up: « 20 % from two pieces » was given to one of each article without the network, which the server refuses, and « up to two pieces » was refused to them, which it gives (24.12.2026).
	const articlesOf = (offer) => ({ "Item Code": offer.eligible_items, "Item Group": offer.eligible_item_groups, Brand: offer.eligible_brands })[offer.apply_on] || [];
	const isJudgedByTheLine = (offer) => articlesOf(offer).length > 0 && !offer.mixed_conditions;

	/** //// Neoffice — whether a quantity and an amount are what an offer asks for, at the precision the server compares them with. */
	const isBetween = (value, from, to) => {
		const [at, min, max] = [value, from, to].map((number) => Number((Number(number) || 0).toFixed(9)));
		return at >= min && (max <= 0 || at <= max);
	};
	const meetsWhatItAsks = (offer, { quantity, amount }) =>
		isBetween(quantity, offer.min_qty, offer.max_qty) && isBetween(amount, offer.min_amt, offer.max_amt);

	/** //// Neoffice — whether a line of the cart (as `offerLine` of posCart.js says it) has what an offer on its article asks for; an offer that counts the whole cart is judged there. */
	const isEarnedByTheLine = (offer, line) => !isJudgedByTheLine(offer) || meetsWhatItAsks(offer, line);

	/** //// Neoffice — the line an offer is judged on: one that earns it, else the one that comes nearest (what is still missing is said from it). */
	function theLineThatCounts(offer) {
		const covered = (cartSnapshot.value.lines || []).filter((line) => coversTheLine(offer, line));
		const by = offer.min_qty || offer.max_qty ? "quantity" : "amount";
		return (
			covered.find((line) => meetsWhatItAsks(offer, line)) ||
			covered.reduce((most, line) => (line[by] > most[by] ? line : most), { quantity: 0, amount: 0 })
		);
	}

	/**
	 * Calculates the total quantity of eligible items in cart for an offer
	 * @param {Object} offer - The offer to check
	 * @returns {number} Total quantity of eligible items
	 */
	function getEligibleItemQuantity(offer) {
		const itemQuantities = cartSnapshot.value.itemQuantities || {};
		const itemGroupQuantities = cartSnapshot.value.itemGroupQuantities || {};
		const brandQuantities = cartSnapshot.value.brandQuantities || {};
		if (offer && isJudgedByTheLine(offer)) return theLineThatCounts(offer).quantity; //// Neoffice

		if (offer?.apply_on === "Item Code") {
			const eligibleItems = offer.eligible_items || [];
			if (eligibleItems.length > 0) {
				// Sum quantities of all eligible items in cart
				return eligibleItems.reduce((sum, itemCode) => {
					return sum + (itemQuantities[itemCode] || 0);
				}, 0);
			}
		} else if (offer?.apply_on === "Item Group") {
			const eligibleGroups = offer.eligible_item_groups || [];
			if (eligibleGroups.length > 0) {
				if (eligibleGroups.includes("All Item Groups")) {
					return cartSnapshot.value.itemCount || 0;
				}
				// Sum quantities of all items in eligible groups
				return eligibleGroups.reduce((sum, group) => {
					return sum + (itemGroupQuantities[group] || 0);
				}, 0);
			}
		} else if (offer?.apply_on === "Brand") {
			const eligibleBrands = offer.eligible_brands || [];
			if (eligibleBrands.length > 0) {
				// Sum quantities of all items from eligible brands
				return eligibleBrands.reduce((sum, brand) => {
					return sum + (brandQuantities[brand] || 0);
				}, 0);
			}
		}

		// For 'Transaction' offers or offers without specific item criteria,
		// use total cart quantity
		return cartSnapshot.value.itemCount || 0;
	}

	/**
	 * Resolves the amount an offer's min_amt/max_amt must be compared against.
	 *
	 * The server uses two different bases depending on the rule's scope, so a
	 * single cart figure cannot mirror it:
	 *
	 * - apply_on = "Transaction" -> ERPNext gates on `doc.total`
	 *   (apply_pricing_rule_on_transaction), i.e. the whole cart AFTER
	 *   item-level discounts. Comparing the gross subtotal here rejects offers
	 *   the server would grant.
	 * - apply_on = Item Code / Item Group / Brand -> ERPNext gates on
	 *   `qty * price_list_rate` of the MATCHING lines only (filter_pricing_rules),
	 *   at list price, ignoring discounts other rules put on those lines.
	 *   Comparing the whole cart here accepts offers the server would reject.
	 *
	 * This is the amount-side counterpart of getEligibleItemQuantity.
	 *
	 * @param {Object} offer - The offer to check
	 * @returns {number} Amount to compare against min_amt / max_amt
	 */
	function getEligibleItemAmount(offer) {
		const itemAmounts = cartSnapshot.value.itemAmounts || {};
		const itemGroupAmounts = cartSnapshot.value.itemGroupAmounts || {};
		const brandAmounts = cartSnapshot.value.brandAmounts || {};
		const sumOver = (keys, map) => keys.reduce((sum, key) => sum + (map[key] || 0), 0);
		if (offer && isJudgedByTheLine(offer)) return theLineThatCounts(offer).amount; //// Neoffice

		if (offer?.apply_on === "Item Code") {
			const eligibleItems = offer.eligible_items || [];
			if (eligibleItems.length > 0) {
				return sumOver(eligibleItems, itemAmounts);
			}
		} else if (offer?.apply_on === "Item Group") {
			const eligibleGroups = offer.eligible_item_groups || [];
			if (eligibleGroups.length > 0) {
				if (eligibleGroups.includes("All Item Groups")) {
					return cartSnapshot.value.subtotal || 0;
				}
				return sumOver(eligibleGroups, itemGroupAmounts);
			}
		} else if (offer?.apply_on === "Brand") {
			const eligibleBrands = offer.eligible_brands || [];
			if (eligibleBrands.length > 0) {
				return sumOver(eligibleBrands, brandAmounts);
			}
		} else if (offer?.apply_on === "Transaction") {
			// Post-item-discount cart total — what `doc.total` carries server-side.
			return cartSnapshot.value.netSubtotal || 0;
		}

		// Offers without usable scope metadata: fall back to the gross cart
		// subtotal, the pre-existing behaviour for every offer.
		return cartSnapshot.value.subtotal || 0;
	}

	/**
	 * Checks if an offer is eligible based on current cart state
	 * @param {Object} offer - The offer to check
	 * @returns {Object} {eligible: boolean, reason: string|null}
	 */
	function checkOfferEligibility(offer, { ignoreOneTime = false } = {}) {
		const itemCount = cartSnapshot.value.itemCount || 0;
		const cartItemCodes = cartSnapshot.value.itemCodes || [];
		const cartItemGroups = cartSnapshot.value.itemGroups || [];
		const cartBrands = cartSnapshot.value.brands || [];

		if (offersExpiredOffline()) {
			return {
				eligible: false,
				reason: __("Offers were last refreshed over {0} hours ago. Connect to refresh them.", [
					offlineOfferValidityHours(),
				]),
			};
		}

		// Check if cart is empty
		if (itemCount === 0) {
			return {
				eligible: false,
				reason: "Cart is empty",
			};
		}

		//// Neoffice — without the server the till keeps a reserved offer to the customers it is for, and gives none that only the server can judge (see `isReservedForAnother`, `only_online`)
		if (decidesAlone() && isReservedForAnother(offer)) {
			return { eligible: false, reason: __("Reserved for other customers") };
		}
		if (decidesAlone() && offer?.only_online) { //// Neoffice — see above
			return { eligible: false, reason: __("This offer needs the network") };
		}

		// One-time-per-customer gate (mirrors the server gate in apply_offers):
		// such offers require an identified (non walk-in) customer and must not
		// re-apply to a customer who has already redeemed them.
		if (offer?.one_time_per_customer && !ignoreOneTime) {
			if (!oneTimeCustomerIdentified.value) {
				return {
					eligible: false,
					reason: __("Select a customer to use this one-time offer"),
				};
			}
			if (redeemedOneTimeRules.value.includes(offer.name)) {
				return {
					eligible: false,
					reason: __("This one-time offer has already been used by this customer"),
				};
			}
		}

		// Check item eligibility based on apply_on FIRST
		// This determines which items are eligible for the offer
		let eligibleItemQty = itemCount; // Default to total cart qty for Transaction offers

		if (offer?.apply_on === "Item Code") {
			const eligibleItems = offer.eligible_items || [];
			if (eligibleItems.length > 0) {
				const hasEligibleItem = eligibleItems.some((item) => cartItemCodes.includes(item));
				if (!hasEligibleItem) {
					return {
						eligible: false,
						reason: __("Cart does not contain eligible items for this offer"),
					};
				}
				// Calculate quantity of eligible items only
				eligibleItemQty = getEligibleItemQuantity(offer);
			}
		} else if (offer?.apply_on === "Item Group") {
			const eligibleGroups = offer.eligible_item_groups || [];
			if (eligibleGroups.length > 0) {
				const hasEligibleGroup =
					eligibleGroups.includes("All Item Groups") ||
					eligibleGroups.some((group) => cartItemGroups.includes(group));
				if (!hasEligibleGroup) {
					return {
						eligible: false,
						reason: __("Cart does not contain items from eligible groups"),
					};
				}
				// Calculate quantity of items in eligible groups only
				eligibleItemQty = getEligibleItemQuantity(offer);
			}
		} else if (offer?.apply_on === "Brand") {
			const eligibleBrands = offer.eligible_brands || [];
			if (eligibleBrands.length > 0) {
				const hasEligibleBrand = eligibleBrands.some((brand) =>
					cartBrands.includes(brand)
				);
				if (!hasEligibleBrand) {
					return {
						eligible: false,
						reason: __("Cart does not contain items from eligible brands"),
					};
				}
				// Calculate quantity of items from eligible brands only
				eligibleItemQty = getEligibleItemQuantity(offer);
			}
		}
		// If apply_on is 'Transaction', eligibleItemQty remains as total cart qty

		// Check minimum quantity against ELIGIBLE items quantity
		// (e.g., "Buy 2 of Item A Get 1 Free" requires 2 of Item A, not 2 total items)
		if (offer?.min_qty && eligibleItemQty < offer.min_qty) {
			return {
				eligible: false,
				reason: __("At least {0} eligible items required", [offer.min_qty]),
			};
		}

		// Check maximum quantity against ELIGIBLE items quantity
		if (offer?.max_qty && eligibleItemQty > offer.max_qty) {
			return {
				eligible: false,
				reason: __("Maximum {0} eligible items allowed for this offer", [offer.max_qty]),
			};
		}

		// Check min/max amount against the same basis the server uses for this
		// offer's scope — net cart total for Transaction rules, gross amount of
		// the matching lines otherwise. See getEligibleItemAmount.
		const eligibleAmount = getEligibleItemAmount(offer);

		if (offer?.min_amt && eligibleAmount < offer.min_amt) {
			return {
				eligible: false,
				reason: __("Minimum cart value of {0} required", [offer.min_amt]),
			};
		}

		if (offer?.max_amt && eligibleAmount > offer.max_amt) {
			return {
				eligible: false,
				reason: __("Maximum cart value exceeded ({0})", [offer.max_amt]),
			};
		}

		return { eligible: true, reason: null };
	}

	//// Neoffice — whether the cart still meets what an offer it holds asks for (its articles, their quantity, an amount), whoever the customer is: the till without the network takes it back
	//// when it does not (posCart.js, takeBackTheOffersItLost)
	const isStillEarned = (offer) =>
		checkOfferEligibility({ ...offer, customer: null, customer_groups: null, territories: null, only_online: 0 }).eligible;

	const allEligibleOffers = computed(() => {
		return availableOffers.value.filter((offer) => {
			if (offer?.coupon_based) {
				return false;
			}

			const eligibility = checkOfferEligibility(offer);
			return eligibility.eligible;
		});
	});

	const allEligibleOffersSorted = computed(() => {
		return [...allEligibleOffers.value].sort((a, b) => {
			return getDiscountSortValue(b) - getDiscountSortValue(a);
		});
	});

	const autoEligibleOffers = computed(() => {
		return availableOffers.value.filter((offer) => {
			if (!offer?.auto || offer?.coupon_based) {
				return false;
			}

			const eligibility = checkOfferEligibility(offer);
			return eligibility.eligible;
		});
	});

	const autoEligibleCount = computed(() => autoEligibleOffers.value.length);

	/**
	 * One-time offers the cart meets but this (identified) customer already used, so
	 * the cart shows no discount for them; the cashier is told why (D-R2-17).
	 */
	const usedOneTimeOffers = computed(() => {
		if (!oneTimeCustomerIdentified.value) return [];
		return availableOffers.value.filter(
			(offer) =>
				offer?.one_time_per_customer &&
				!offer?.coupon_based &&
				redeemedOneTimeRules.value.includes(offer.name) &&
				checkOfferEligibility(offer, { ignoreOneTime: true }).eligible
		);
	});

	function getUnlockAmount(offer) {
		// Same basis as the eligibility gate, or the prompt would ask for an
		// amount that does not actually unlock the offer.
		const eligibleAmount = getEligibleItemAmount(offer);
		if (offer?.min_amt && eligibleAmount < offer.min_amt) {
			return offer.min_amt - eligibleAmount;
		}
		return 0;
	}

	// Track if we're currently fetching to prevent duplicate requests
	let fetchPromise = null;
	// When the last online fetch failed (review M9)
	let lastFailedFetchAt = 0;

	/**
	 * Ensures offers are fetched before offer processing.
	 * This is critical for mobile view where InvoiceCart (which loads offers)
	 * may not be mounted when items are first added to the cart.
	 *
	 * @param {string} posProfile - POS Profile name to fetch offers for
	 * @returns {Promise<boolean>} True if offers are available (fetched or cached)
	 */
	async function ensureOffersFetched(posProfile) {
		await loadOfferStrategyPlugins();

		// Skip fetching offers if POS Profile has ignore_pricing_rule enabled
		const shiftStore = usePOSShiftStore();
		if (shiftStore.currentProfile?.ignore_pricing_rule) {
			hasFetched.value = true;
			return false;
		}

		// If already fetched, return immediately. A list served from the offline cache is
		// fetched again once the server answers, but not on every cart pass after a failed
		// fetch: at most once a minute (Refresh and reconnect call refreshOffers, which
		// fetches at once).
		const retryCacheServed =
			offersFromCache.value && !isOffline() && Date.now() - lastFailedFetchAt >= OFFER_REFETCH_INTERVAL_MS;
		//// Neoffice — upstream reads the list once per page and dates it from there: a till left open since the day before had no offer at all from the first minute of a cut
		//// (offersExpiredOffline). Read again behind the cart, which never waits for it. To remove if upstream dates the list from its last proof on line.
		const readLongAgo =
			offersFetchedAt.value &&
			!isOffline() &&
			Date.now() - offersFetchedAt.value >= OFFER_REREAD_AFTER_MS &&
			Date.now() - lastFailedFetchAt >= OFFER_REFETCH_INTERVAL_MS;
		if (hasFetched.value && !retryCacheServed) {
			//// Neoffice — ours: the offers are read again each hour, without holding the first answer back
			if (readLongAgo && posProfile) fetchPromise ||= readTheOffers(posProfile);
			return true;
		}

		// If already fetching, wait for the existing request
		if (fetchPromise) {
			return fetchPromise;
		}

		// No profile means we can't fetch
		if (!posProfile) {
			return false;
		}

		// Start fetching
		//// Neoffice — the reading itself is readTheOffers, below: it is also done behind the cart
		fetchPromise = readTheOffers(posProfile);
		return fetchPromise;
	}

	//// Neoffice — upstream's own reading, taken out of ensureOffersFetched as it was
	function readTheOffers(posProfile) {
		return (async () => {
			try {
				if (isOffline()) {
					// Load offers from cache when offline
					return await loadCachedOffers(posProfile);
				}

				// Online: fetch from API
				const response = await call(promoApi.getOffers(), {
					pos_profile: posProfile,
				});

				const offers = response?.message ?? response;
				// Only a list is the server's answer: anything else is a failure, and the
				// offline cache is kept, never cleared by it (D-R4-01 review I-2)
				if (!Array.isArray(offers)) throw new Error("get_offers did not answer a list");
				setAvailableOffers(offers);

				// Cache offers for offline use; an empty list clears the cache, so an offer
				// that ended is not kept for the next offline start (D-R4-01). The plain
				// array: the worker cannot be sent the store's reactive copy.
				offlineWorker.cacheOffers(offers, posProfile).catch((error) => {
					console.warn("Offers not cached for offline use:", error?.message || error);
				});

				return true;
			} catch (error) {
				console.error("Error fetching offers:", error);
				lastFailedFetchAt = Date.now();
				//// Neoffice — read again behind the cart: the list the server gave this page stays, whatever the cache holds
				if (hasFetched.value && !offersFromCache.value) return true;
				// No answer (an offline start not detected yet): the cached list, fetched
				// again once the server answers (D-R4-02)
				try {
					return await loadCachedOffers(posProfile);
				} catch {
					hasFetched.value = true; // Mark as fetched to prevent infinite retries
					offersFromCache.value = true;
					return false;
				}
			} finally {
				fetchPromise = null;
			}
		})();
		//// Neoffice — ours: the offers are read again each hour, without holding the first answer back
	}

	/**
	 * Fetch the offer list from the server again and rewrite the offline cache (the
	 * header Refresh, D-R4-01). Offline there is nothing to fetch: the list is kept.
	 */
	async function refreshOffers(posProfile) {
		if (isOffline() || !posProfile) return false;
		if (fetchPromise) await fetchPromise;
		lastFailedFetchAt = 0;
		clearOffers();
		return ensureOffersFetched(posProfile);
	}

	return {
		// State
		availableOffers,
		everyOffer, //// Neoffice — those of the other customers too: the rule of a coupon is weighed whoever the customer has become (posCart.js, ruleOfTheCoupon)
		cartSnapshot,
		hasFetched,
		offersFromCache,
		oneTimeCustomerIdentified,
		redeemedOneTimeRules,

		// Computed
		allEligibleOffers,
		allEligibleOffersSorted,
		autoEligibleOffers,
		autoEligibleCount,
		usedOneTimeOffers,

		// Actions
		updateCartSnapshot,
		resetCartSnapshot,
		setAvailableOffers,
		clearOffers,
		checkOfferEligibility,
		isStillEarned, //// Neoffice
		isEarnedByTheLine, //// Neoffice
		getEligibleItemQuantity,
		getEligibleItemAmount,
		getUnlockAmount,
		ensureOffersFetched,
		refreshOffers,
		setOneTimeContext,
		addRedeemedOneTimeRule,
		clearOneTimeContext,
		loadOneTimeContextForCustomer,
		isReservedForAnother, //// Neoffice
		setPricesWithoutAnswer: (alone) => (pricesWithoutAnswer.value = alone), //// Neoffice — see `decidesAlone`
		recordOfflineRedemptions,
	};
});
