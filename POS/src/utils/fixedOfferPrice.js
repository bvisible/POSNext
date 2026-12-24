// //// Neoffice — added file (no upstream equivalent). An offer at a fixed price (« 60.00 instead of 85.00 », a Pricing Rule « Rate ») on a line of the cart (24.12.2026).
// //// Without the network, upstream writes the price in the line's `rate`, which the cart's own computation (useInvoice.recalculateItem) puts back to the list price at once; with it, the
// //// cart does not read the price the server answers. Either way the offer was listed as applied and the line kept its full price. The line carries the offer as the percentage it makes,
// //// worked out again from its list price at each computation (a quantity, a unit that changes).

const number = (value) => Number.parseFloat(value) || 0;

const hasRules = (item) => [].concat(item?.pricing_rules || []).some(Boolean);

const typedByHand = (item) => item.is_rate_manually_edited === 1;

const listed = (item) => number(item.price_list_rate) || number(item.rate);

/** A fixed price is given for the stock unit, as ERPNext reads it: a box of six costs six times. Never above the list price. */
const priceAt = (rate, item) =>
	Math.min(number(rate) * (number(item.conversion_factor) || 1), listed(item));

/** What a unit of the line costs with an offer at a fixed price; out of reach on a price the cashier typed by hand, which stays. */
export const fixedPriceOf = (offer, item) =>
	typedByHand(item) ? Number.POSITIVE_INFINITY : priceAt(offer.rate, item);

/** The unit price of a line that is at the fixed price of its offer. */
export const unitAtTheFixedPrice = (item) => priceAt(item._fixed_offer_rate, item);

const percentageOf = (item) => {
	const price = listed(item);
	return price > 0 ? ((price - unitAtTheFixedPrice(item)) / price) * 100 : 0;
};

/** Puts a line at the fixed price of an offer; the caller tags it with the rule and calculates it again. */
export function putAtTheFixedPrice(item, offer) {
	item._fixed_offer_rate = number(offer.rate);
	item.discount_amount = 0;
	item.discount_percentage = item._fixed_offer_percentage = percentageOf(item);
}

/** Whether a line holds the discount its fixed price makes (a window may give it back at two decimals): whoever takes the offer off it, or gives it another discount, leaves that price. */
const holdsTheFixedPrice = (item) =>
	item?._fixed_offer_rate > 0 &&
	hasRules(item) &&
	Math.abs(number(item.discount_percentage) - item._fixed_offer_percentage) < 0.005 &&
	(item._fixed_offer_percentage > 0 || !(item.discount_amount > 0));

export const isAtAFixedPrice = (item) => holdsTheFixedPrice(item) && !typedByHand(item);

/** Before a line is calculated: the percentage its fixed price makes of the price it has now. A price typed by hand takes the place of the offer. */
export function followTheFixedPrice(item) {
	if (!holdsTheFixedPrice(item)) return;
	if (typedByHand(item)) {
		Object.assign(item, {
			discount_percentage: 0,
			discount_amount: 0,
			pricing_rules: [],
			_fixed_offer_rate: 0,
		});
		return;
	}
	item.discount_percentage = item._fixed_offer_percentage = percentageOf(item);
}

/** The answer of the server for a line (apply_offers says the fixed price of the line's unit): the exact price, where a percentage read at two decimals would be some cents away. */
export function takeTheServersFixedPrice(item, fixedRate) {
	if (!(number(fixedRate) > 0)) return;
	putAtTheFixedPrice(item, { rate: number(fixedRate) / (number(item.conversion_factor) || 1) });
}
