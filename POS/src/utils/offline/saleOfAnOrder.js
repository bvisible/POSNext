//// Neoffice — added file (no upstream equivalent). The bill of a table, or of a takeaway, is taken in cash while the network is cut (asked on 24.12.2026).
////
//// Upstream's queue keeps the sale as a whole cart that belongs to nobody: the order of the table stayed open on the site, to be paid a second time, and the kitchen was asked at any hour for
//// dishes eaten long before. The sale now says which order it pays and what this till had read of it (pos_next/restaurant/shared_orders.py), and asks the kitchen for the dishes it never heard
//// of only as long as the order itself would have left (ordersToSend.js).

import { asATry, newSend } from "@/utils/sharedOrder"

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
 *   (`dishes_asked_at`, for `asItLeaves`). `place`: what the waiter calls it, for this device alone
 */
export function saleOf({ payload, cart, kitchenHas, at, label }, items) {
	const isHeld = (line) => !line.is_free_item && !(line.order_rows?.[0] in kitchenHas)
	const read = payload.read_order
	return {
		...Object.fromEntries(OF_THE_ORDER.filter((field) => payload[field]).map((field) => [field, payload[field]])),
		...(cart.currentDraftId ? { pays_order: cart.currentDraftId } : {}),
		place: label,
		// `charged`: a refusal would not give the money back, so what others ordered since stays on the table, to be paid there. The sale names itself the last of the saves nobody answered:
		// the site writes its draft before it books it, and one that failed there is sent again
		...(read ? { read_order: { ...read, charged: 1, tries: [...(read.tries || []), asATry({ ...payload, items })] } } : {}),
		items: items.map((line) => (isHeld(line) ? { ...line, kds_status: "Waiting" } : line)),
		...(items.some(isHeld) ? { dishes_asked_at: at } : {}),
	}
}

/** An order whose sale is taken back, as it waits again. The server may have written the draft of that sale, its dishes held back: the order leaves under a new name, and says the one it had. */
export function withoutItsSale({ sale: _sale, ...order }) {
	const { payload, cart } = order
	const again = { ...payload, send_id: newSend() }
	if (!payload.read_order) return { ...order, payload: again }
	const tries = [...(payload.read_order.tries || []), asATry(payload)]
	again.read_order = { ...payload.read_order, tries }
	return { ...order, payload: again, cart: { ...cart, orderRead: { ...cart.orderRead, tries: [...tries, asATry(again)] } } }
}

/**
 * A sale of the device's queue as it is sent.
 *
 * @param {Object} sale
 * @param {() => Promise<string>} numberOfATakeaway - Asks the server for one; the sale does not leave without it
 */
export async function asItLeaves({ dishes_asked_at: askedAt, place: _place, ...sale }, numberOfATakeaway) {
	if (sale.takeaway_number === NO_NUMBER_YET) sale.takeaway_number = await numberOfATakeaway()
	if (!askedAt || Date.now() - askedAt > BY_ITSELF_FOR_MS) return sale
	const items = sale.items.map((line) => (line.kds_status === "Waiting" ? { ...line, kds_status: "Pending" } : line))
	return { ...sale, kds_status: "Pending", items }
}

/**
 * What a sale of the device's queue is called: its table first, or its number to take away, which is how a waiter looks for it; then its customer.
 *
 * @param {{ data: Object }} sale
 * @param {Array<{ name: string, table_name: string }>} tables - Those of the floor; none in a shop
 */
export function nameOfTheSale({ data }, tables = []) {
	const number = data.takeaway_number === NO_NUMBER_YET ? __("Takeaway") : data.takeaway_number
	const place = number || tables.find(({ name }) => name === data.restaurant_table)?.table_name
	return [place, data.customer || __("Walk-in Customer")].filter(Boolean).join(" · ")
}
