//// Neoffice — added file (no upstream equivalent). The bill of a table, or of a takeaway, is taken in cash while the network is cut (asked on 24.12.2026).
////
//// Upstream's queue keeps the sale as a whole cart that belongs to nobody: the order of the table stayed open on the site, to be paid a second time, and the kitchen was asked at any hour for
//// dishes eaten long before. The sale now says which order it pays and what this till had read of it (pos_next/restaurant/shared_orders.py), and asks the kitchen for the dishes it never heard
//// of only as long as the order itself would have left (ordersToSend.js).

/** How long an order leaves by itself after it was validated. */
export const BY_ITSELF_FOR_MS = 30 * 60 * 1000
/** The number of a takeaway begun without the network, until the server gives it one. */
export const NO_NUMBER_YET = "T-???"

/** What the sale takes over from the order as « Validate » would have sent it. */
const OF_THE_ORDER = ["restaurant_table", "restaurant_note", "restaurant_note_name", "restaurant_covers", "restaurant_beeper", "draft_key"]

/**
 * @param {Object} order - The order that is paid (`toPay`, ordersToSend.js)
 * @param {Array<Object>} items - Its lines as the sale carries them, named
 * @returns {Object} What the sale says of its order: `pays_order` when the server has it, the lines with the dishes the kitchen was never asked for held back, and since when they are wanted
 *   (`dishes_asked_at`, for `asItLeaves`)
 */
export function saleOf({ payload, cart, kitchenHas, at }, items) {
	const isHeld = (line) => !line.is_free_item && !(line.order_rows?.[0] in kitchenHas)
	return {
		...Object.fromEntries(OF_THE_ORDER.filter((field) => payload[field]).map((field) => [field, payload[field]])),
		...(cart.currentDraftId ? { pays_order: cart.currentDraftId } : {}),
		// `charged`: a refusal would not give the money back, so what others ordered since stays on the table, to be paid there
		...(payload.read_order ? { read_order: { ...payload.read_order, charged: 1 } } : {}),
		items: items.map((line) => (isHeld(line) ? { ...line, kds_status: "Waiting" } : line)),
		...(items.some(isHeld) ? { dishes_asked_at: at } : {}),
	}
}

/**
 * A sale of the device's queue as it is sent.
 *
 * @param {Object} sale
 * @param {() => Promise<string>} numberOfATakeaway - Asks the server for one; the sale does not leave without it
 */
export async function asItLeaves({ dishes_asked_at: askedAt, ...sale }, numberOfATakeaway) {
	if (sale.takeaway_number === NO_NUMBER_YET) sale.takeaway_number = await numberOfATakeaway()
	if (!askedAt || Date.now() - askedAt > BY_ITSELF_FOR_MS) return sale
	const items = sale.items.map((line) => (line.kds_status === "Waiting" ? { ...line, kds_status: "Pending" } : line))
	return { ...sale, kds_status: "Pending", items }
}
