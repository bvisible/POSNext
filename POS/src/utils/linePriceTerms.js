//// Neoffice — added file (no upstream equivalent). The price terms of a cart line: a rate set by hand and a discount
//// (NeoResto lot 1, task 22, fix round 2). Units added to a line that has left for the kitchen go on a line of their
//// own, and that line must bill them as the first one does: a sent line at a hand-set 25 (list price 29) took a « + » as
//// a unit billed at 29, and a 10 % discount was lost on it. The same terms decide whether a new unit may be merged into
//// a line that waits: only into one that bills the same way.

const EPSILON = 0.0001

/**
 * What decides how one unit of a line is billed.
 *
 * @param {Object|null|undefined} line - A cart line
 * @returns {{manual: boolean, rate: number, discount: number}}
 *   `rate` is the rate set by hand when there is one, else the price list rate; `discount` is the discount in percent
 *   (a discount in amount has its percentage derived by the cart, so both kinds compare).
 */
export function priceTermsOf(line) {
	const manual = line?.is_rate_manually_edited === 1
	const rate = manual ? line?.rate : line?.price_list_rate || line?.rate
	return {
		manual,
		rate: Number(rate) || 0,
		discount: Number(line?.discount_percentage) || 0,
	}
}

/**
 * Whether two lines bill one unit the same way.
 *
 * @param {Object} a - A cart line
 * @param {Object} b - A cart line, or an item about to become one
 * @returns {boolean}
 */
export function samePriceTerms(a, b) {
	const first = priceTermsOf(a)
	const second = priceTermsOf(b)
	return (
		first.manual === second.manual &&
		Math.abs(first.rate - second.rate) < EPSILON &&
		Math.abs(first.discount - second.discount) < EPSILON
	)
}

/**
 * The fields a new line takes from the line whose units it extends, besides its rate and its list price.
 *
 * @param {Object} source - The line (or item) the new line carries the terms of
 * @returns {{discount_percentage: number, discount_source?: string, is_already_discounted?: number, is_rate_manually_edited?: number, original_rate?: number}}
 */
export function carriedPriceTerms(source) {
	const carried = { discount_percentage: Number(source?.discount_percentage) || 0 }
	// A discount the cashier gave stays the cashier's: the offers leave it alone, as they do on the line it comes from (25.12.2026)
	if (carried.discount_percentage && source.discount_source === "manual_discount") {
		carried.discount_source = source.discount_source
		carried.is_already_discounted = source.is_already_discounted ? 1 : 0
	}
	if (source?.is_rate_manually_edited === 1) {
		carried.is_rate_manually_edited = 1
		carried.original_rate = source.original_rate
	}
	return carried
}

/**
 * A row of a stored (queued) invoice as the cart takes it back. The rate of such a row is already net of the discount, and
 * the row carries the percentage as well, so a line that takes both can bill the discount twice or lose it:
 * - a row whose rate was set by hand (a hand-set 8.00 given 10 % off was queued at 7.20) keeps that rate, as the cart keeps
 *   the rate of such a line, and loses the percentage: with both it came back at 6.48;
 * - a row at the list price is billed by the cart from its list price and its percentage, so the percentage is what carries
 *   the discount: without it the line came back at the list price, more than the queued sale (a 9.00 row of a 10.00 list
 *   price came back at 10.00). The percentage is the row's own, or derived from its list price and its net rate when the
 *   row was discounted by an amount; the amount is left out, the percentage bills it. The row says so with
 *   `carries_price_terms`, which makes the cart take the terms of the row (as it does for a rate set by hand) and merge it only
 *   into a line that bills the same way (a row without a discount says so too);
 * - an offered row (100 % off) and a free row keep to the first rule: the cart gives them their own terms.
 * Every other term of the row is kept. The row it is given is not changed.
 *
 * @param {Object} row - A row of a stored invoice
 * @returns {Object} The row, as the cart takes it
 */
export function storedRowTerms(row) {
	if (row?.is_rate_manually_edited === 1 || row?.posa_is_offered || row?.is_free_item) {
		return { ...row, discount_percentage: 0 }
	}
	const list = Number(row?.price_list_rate) || 0
	const net = Number(row?.rate) || 0
	const asked = Number(row?.discount_percentage) || 0
	const derived = list > 0 && net >= 0 && net < list ? ((list - net) / list) * 100 : 0
	// Every other row says that the cart takes its terms, a row without a discount too: rows merge only when they bill the same way,
	// or a plain row would join a discounted line and be billed with its discount.
	return {
		...row,
		// The sale has been paid with this discount: a limit set at the till since does not hold it (utils/lineBeyondTheLimit.js, 27.12.2026), unless the cashier types it again
		...(row.discount_source === "manual_discount" ? { discount_source: "" } : {}),
		discount_percentage: Math.min(100, asked > 0 ? asked : derived),
		discount_amount: 0,
		carries_price_terms: true,
	}
}

/**
 * A row of a stored (queued) invoice as it was before a coupon came off it: the coupon is put back on the cart, and takes its share again (29.12.2026).
 *
 * @param {Object} row - A row of a stored invoice
 * @returns {Object} The row at its list price, or at the price typed by hand; the very same row when no coupon was on it
 */
export function storedRowWithoutItsCoupon(row) {
	if (row?.discount_source !== "coupon") return row
	const left = 1 - (Number(row.discount_percentage) || 0) / 100
	const typed = row.is_rate_manually_edited === 1 && left > 0 ? Math.round((Number(row.rate) / left) * 100) / 100 : 0
	return { ...row, rate: typed || Number(row.price_list_rate) || Number(row.rate) || 0, discount_percentage: 0, discount_amount: 0, discount_source: "" }
}

/**
 * What the cart takes of the price of a line it held aside itself (a ticket on hold, the rest of a ticket paid in part, the lines not sent when a table is read again): the price and the
 * discount the cashier gave it. Taken back without them, a line held at 54.05 was billed 108.10 (27.12.2026). What an offer gave is left out: the cart works the offers out again.
 *
 * @param {Object} line - A line of the cart, as it was when it was held
 * @returns {Object} The terms, to be laid over the line
 */
export function heldLineTerms(line) {
	return { ...carriedPriceTerms(line?.discount_source === "manual_discount" ? line : { ...line, discount_percentage: 0 }), carries_price_terms: true }
}

const HALF_A_CENT = 0.005

/**
 * What the cart takes of the discount of a line read back from an order of a table. The rate of the order is net: taken for the price of the
 * dish, an automatic offer came off it once more each time the table was opened (a coffee at 4.00 with 10 % off: 3.60, then 3.24; 25.12.2026).
 *
 * The percentage of the order, and the price it was taken on: the list price, or the one the rate comes from when a price had been typed by
 * hand. Nothing for a line whose order says no percentage: its rate stays its price. That is a price typed by hand or the fixed price of an
 * offer, which the order tells by the same two prices; an offered row has terms of its own.
 *
 * @param {Object} row - A line of the order, as open_table and get_table_order give it
 * @returns {{price_list_rate?: number, discount_percentage?: number}}
 */
export function orderRowTerms(row) {
	const percentage = Number(row?.discount_percentage) || 0
	if (percentage <= 0 || row.posa_is_offered) return {}
	const left = 1 - percentage / 100
	const list = Number(row.price_list_rate) || 0
	const net = Number(row.rate) || 0
	const offTheListPrice = Math.abs(list * left - net) <= HALF_A_CENT + EPSILON
	return { price_list_rate: offTheListPrice ? list : Math.round((net / left) * 100) / 100, discount_percentage: percentage }
}
