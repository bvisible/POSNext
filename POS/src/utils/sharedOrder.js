//// Neoffice — added file (no upstream equivalent). A table's order has several hands on it (asked on 24.12.2026, the day after a cut of the network in a full room). The cart holds the
//// whole order and « Validate » saves the whole cart: two waiters with the same table open wiped each other's dishes, a waiter wiped what a guest had just ordered from his phone, and a pad
//// back from a cut would do it with an older cart. The till now says, with each save of a table's order, what it had read of it (`read_order`) and which stored row each line stands for
//// (`order_rows`; a line born here names itself), and the server joins this waiter's changes to what the others did (pos_next/restaurant/shared_orders.py).
////
//// A save may never be answered: nobody here knows whether it arrived. The next ones name it (`tries`, in `read_order`), and the server, who knows, goes on from it or makes it void. Without
//// that a quantity changed twice in a cut was changed three times.

import { randomUuid } from "@/utils/submitRequestId"
import { rankLabel } from "@/utils/tableNotes"

const NAME_LENGTH = 12
const LETTERS = "abcdefghijklmnopqrstuvwxyz0123456789"
// The values of the order the cart sends back with every save, whether the waiter touched them or not (HEADER on the server)
const HEADER = ["customer", "restaurant_table", "restaurant_note", "restaurant_covers", "restaurant_beeper"]
// Quantities are told apart to four decimals, as the cart keeps them
const QTY_DUST = 0.00005

/** The name of a line born on this till: the one its row takes in the order, so that the same line sent twice, because an answer never came back, is one line. */
export function newRowName() {
	const bytes = new Uint8Array(NAME_LENGTH)
	if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes)
	else for (let at = 0; at < NAME_LENGTH; at++) bytes[at] = Math.floor(Math.random() * 256)
	return Array.from(bytes, (byte) => LETTERS[byte % LETTERS.length]).join("")
}

/**
 * Gives a name to every line of the cart that stands for no row yet. The cart's own lines are written, so that a line keeps its name from one try to the next.
 *
 * @param {Array<Object>|undefined} lines - The cart's lines, unwrapped
 */
export function nameTheLines(lines) {
	for (const line of lines || []) if (!line.order_rows?.length) line.order_rows = [newRowName()]
}

/**
 * The rows of an order as the server answered it, with the quantity of each; nothing (null) when the server does not join by row: the till then saves the order as it always did.
 *
 * @param {{ joined_by_row?: number, items?: Array<{ name: string, qty: number }> }|null|undefined} order - The answer of open_table / get_table_order
 * @returns {Record<string, number>|null}
 */
export function rowsRead(order) {
	if (!order?.joined_by_row) return null
	const rows = {}
	for (const item of order.items || []) {
		if (!item.name) return null
		rows[item.name] = Number(item.qty) || 0
	}
	return rows
}

/** The name of a save: the server writes it once, however often it comes. */
export const newSend = () => `${randomUuid()}:s1`

/** The order as a save makes it: its rows, and what the cart shows of it. */
function asItWrites(payload) {
	const { tries: _tries, charged: _charged, ...read } = payload.read_order || {}
	const rows = {}
	for (const line of payload.items || []) {
		// Several rows on one line were joined into the first of them
		for (const [at, name] of (line.order_rows || []).entries()) rows[name] = at === 0 ? Number(line.qty) || 0 : 0
	}
	const shown = Object.fromEntries(HEADER.filter((field) => payload[field] !== undefined).map((field) => [field, payload[field]]))
	return { ...read, ...shown, rows }
}

/** A save that may never be answered, as the next ones name it. @param {Object} payload - What is saved, with its `send_id` */
export const asATry = (payload) => ({ send_id: payload.send_id, ...asItWrites(payload) })

/**
 * What the cart has read of the order once it was saved and the cart goes on (a payment that follows a send): the order as this cart wrote it. What another device changed meanwhile is
 * not in it on purpose: the payment that follows is refused, and the table is read again.
 *
 * @param {Object} payload - The payload that was saved, with its `read_order` and the `order_rows` of its lines
 * @param {Array<{ send_id: string }>} [tries] - The saves this cart had made that nobody had answered (`asATry`): those made after this one are still to be named
 */
export function readingOfTheSaved(payload, tries = []) {
	const since = payload.send_id ? tries.slice(tries.findIndex((one) => one.send_id === payload.send_id) + 1) : []
	return { ...asItWrites(payload), ...(since.length ? { tries: since } : {}) }
}

/**
 * What another device did of the order since it was read, dish by dish, as the server says it after a save (`changed_elsewhere`).
 *
 * @param {Record<string, number>} read - The rows as they were read
 * @param {Array<{ name: string, item_code: string, item_name: string, qty: number }>} items - The rows as they are now
 * @param {Array<Object>} lines - The cart's lines, which name a dish that is gone
 */
export function whatOthersChanged(read, items, lines) {
	const added = []
	const removed = []
	const told = (dish, qty) => ({ item_code: dish.item_code, item_name: dish.item_name || dish.item_code, qty })
	const now = new Set()
	for (const row of items || []) {
		now.add(row.name)
		const more = (Number(row.qty) || 0) - (read[row.name] || 0)
		if (more > QTY_DUST) added.push(told(row, more))
		else if (more < -QTY_DUST) removed.push(told(row, -more))
	}
	const gone = Object.entries(read)
		.filter(([name, qty]) => !now.has(name) && qty > 0)
		.map(([name, qty]) => {
			const line = (lines || []).find((cartLine) => cartLine.order_rows?.includes(name))
			return line ? told(line, qty) : null
		})
	return { added, removed: [...gone.filter(Boolean), ...removed] }
}

/** The order this cart belongs to was paid or cancelled at another device: the server wrote nothing. */
export function isOrderClosedError(error) {
	return error?.exc_type === "OrderNoLongerOpenError"
}

/** The order was changed at another device, and the bill this till is about to take is no longer the right one. */
export function isOrderChangedError(error) {
	return error?.exc_type === "OrderChangedError"
}

/** The order of this cart is paid already, by a payment whose answer was lost: nothing is to be sent, nor paid a second time. */
export function isCheckoutCompletedError(error) {
	return error?.exc_type === "CheckoutAlreadyCompletedError"
}

/**
 * What another device had changed of the order, in one sentence for the waiter who has just saved it; empty when nobody else touched it.
 *
 * @param {{ changed_elsewhere?: { added: Array<{ item_name: string, qty: number }>, removed: Array<{ item_name: string, qty: number }> } }|undefined} answer - The answer of update_invoice
 * @param {Function} __ - The translation function
 */
export function othersChanged(answer, __) {
	const { added = [], removed = [] } = answer?.changed_elsewhere || {}
	const parts = []
	if (added.length) parts.push(__("Added: {0}.", [dishes(added)]))
	if (removed.length) parts.push(__("Taken off: {0}.", [dishes(removed)]))
	return parts.length ? [__("Changed at another device meanwhile."), ...parts].join(" ") : ""
}

/**
 * What others did of the order in front of the waiter since the cart read it, in one sentence for him: a dish more or less at another device, or a payment of the guests. Empty when nobody
 * touched it, and when the site, or the cart, does not say its rows.
 *
 * @param {Object} cart - The till's cart
 * @param {Object} order - The same order, as the site answers it now (get_table_order)
 * @param {Function} __ - The translation function
 */
export function changedSinceRead(cart, order, __) {
	if (!cart.orderRead || !rowsRead(order)) return ""
	const said = othersChanged({ changed_elsewhere: whatOthersChanged(cart.orderRead.rows, order.items, cart.invoiceItems) }, __)
	if (said) return said
	return Math.abs((order.paid_amount || 0) - (cart.guestPaidAmount || 0)) >= 0.005 ? __("A guest has paid a part of this bill meanwhile.") : ""
}

/**
 * The same of a bill whose money was already taken, by a terminal or without the network: it was booked as it was paid. What was ordered since is on a group of its own (`note`), still to
 * be paid; a dish taken off since was paid. Empty when nobody touched the order.
 */
export function othersChangedAfterThePayment(answer, __) {
	const { added = [], removed = [], note } = answer?.changed_elsewhere || {}
	const parts = []
	if (added.length) {
		parts.push(__("Ordered at another device after this bill was paid, still to be paid on the table ({0}): {1}.", [rankLabel(note), dishes(added)]))
	}
	if (removed.length) parts.push(__("Taken off at another device after this bill was paid: {0}.", [dishes(removed)]))
	return parts.join(" ")
}

function dishes(list) {
	return list.map((dish) => `${Math.round(dish.qty * 10000) / 10000} × ${dish.item_name}`).join(", ")
}
