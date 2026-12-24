// //// Neoffice — added file (no upstream equivalent). An offer at a fixed price (« 60.00 instead of 85.00 », a Pricing Rule « Rate ») that a till without the network gives itself (24.12.2026).
// //// Upstream writes the price in the line's `rate`, which the cart's own computation (useInvoice.recalculateItem) puts back to the list price at once: the offer was listed as applied and
// //// the line kept its full price. The line carries the offer as the percentage it makes, worked out again from its list price at each computation (a quantity, a unit that changes).

const number = (value) => Number.parseFloat(value) || 0;

const hasRules = (item) => [].concat(item?.pricing_rules || []).some(Boolean);

/** The price of a unit before the offers: the one set by hand when there is one, else the list price. */
const listed = (item) =>
	item.is_rate_manually_edited === 1
		? number(item.rate)
		: number(item.price_list_rate) || number(item.rate);

/** A fixed price is given for the stock unit, as ERPNext reads it: a box of six costs six times. Never above what the line costs without the offer. */
const priceAt = (rate, item, price) =>
	Math.min(number(rate) * (number(item.conversion_factor) || 1), price);

/** What a unit of the line costs with an offer at a fixed price. */
export const fixedPriceOf = (offer, item) => priceAt(offer.rate, item, listed(item));

/** Puts a line at the fixed price of an offer; the caller tags it with the rule and calculates it again. */
export function putAtTheFixedPrice(item, offer) {
	item._fixed_offer_rate = number(offer.rate);
	item.discount_amount = 0;
	item.discount_percentage = item._fixed_offer_percentage = percentageOf(item);
}

const percentageOf = (item) => {
	const price = listed(item);
	return price > 0 ? ((price - priceAt(item._fixed_offer_rate, item, price)) / price) * 100 : 0;
};

/** Whether a line is still at the price its offer fixed: whoever takes the offer off it, or gives it another discount, leaves that price. */
export const isAtAFixedPrice = (item) =>
	item?._fixed_offer_rate > 0 &&
	hasRules(item) &&
	item.discount_percentage === item._fixed_offer_percentage &&
	(item.discount_percentage > 0 || !(item.discount_amount > 0));

/** Before a line is calculated: the percentage its fixed price makes of the price it has now. */
export function followTheFixedPrice(item) {
	if (isAtAFixedPrice(item))
		item.discount_percentage = item._fixed_offer_percentage = percentageOf(item);
}
