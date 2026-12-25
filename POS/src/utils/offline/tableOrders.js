//// Neoffice — added file (no upstream equivalent). The open orders of the tables, kept on the device: a table opens without the network (asked on 24.12.2026, the day after ten minutes without
//// the Internet in a restaurant).
////
//// After each reading of the floor the till asks for the orders that changed since (pos_next/restaurant/orders_for_a_cut.py), and keeps them as `open_table` gives them. In a cut a table is
//// opened from there, by the very path that opens it online (composables/useOpenTable).
import { ordersShelf } from "./serviceStore"

/** The floor is read in bursts (three times a second when an order moves): the orders are asked for once the burst is over, */
const AFTER_MS = 2000
/** and not more often than this. */
const AT_MOST_EVERY_MS = 10000
/** An answer holds a dozen orders: more turns than a restaurant can need. */
const TURNS = 30
const LAST_GROUP = 99

/**
 * Keeps the open orders on the device.
 *
 * @param {{ ask: (known: Record<string, string>) => Promise<{ open: Object, orders: Object, more: boolean }|null>, shelf?: typeof ordersShelf }} options - `ask` asks the server, told what the
 *   device has; null when no till is open any more: nothing is kept
 */
export function keepTheOrders({ ask, shelf = ordersShelf }) {
	let timer = null
	let asking = null
	let askedAt = 0

	async function readThem() {
		const known = await shelf.stamps()
		for (let turn = 0; turn < TURNS; turn++) {
			const at = Date.now()
			const answer = await ask({ ...known })
			if (!answer) return
			const { open, orders, more } = answer
			await shelf.keep(open, orders, at)
			for (const order of Object.keys(orders)) known[order] = open[order]
			if (!more) return shelf.heard(Date.now())
			if (!Object.keys(orders).length) return
		}
	}

	/** Asks now. A server that does not answer, or a device with no room left, leaves the orders as they were kept. */
	function askNow() {
		askedAt = Date.now()
		asking ||= readThem()
			.catch(() => {})
			.finally(() => {
				asking = null
			})
		return asking
	}

	/** The floor was just read: whatever the number of readings, the orders are asked for once. */
	function askSoon() {
		timer ||= setTimeout(
			() => {
				timer = null
				askNow()
			},
			Math.max(AFTER_MS, askedAt + AT_MOST_EVERY_MS - Date.now()),
		)
	}

	function stop() {
		clearTimeout(timer)
		timer = null
	}

	return { askNow, askSoon, stop }
}

/** The order this till has just saved, as the server gave it back, or the one it emptied: a cut may come before the next reading. The save does not wait for the memory of the device. */
export function keepWhatWasSaved(payload, answer, shelf = ordersShelf) {
	if (answer?.order) shelf.written(answer.order).catch(() => {})
	else if (answer?.cancelled && payload.name) orderIsClosed(payload.name, shelf)
}

/** An order that was just paid at this till. */
export function orderIsClosed(name, shelf = ordersShelf) {
	shelf.closed(name).catch(() => {})
}

/**
 * The answer of `open_table` for a table, made from what the device keeps.
 *
 * @param {{ name: string, order_summary?: { notes_count?: number } }} table - A table of the floor
 * @param {number|null} [note] - The group asked for; the lowest one when none is
 * @param {{ paidHere?: Array<{ note: number, cart: { currentDraftId: string|null } }> }} [device] - `paidHere`: the orders of this table whose bill was paid on this device and whose sale has
 *   not left (ordersToSend.js). They are closed, though the server still has them open: the next guests are a group of their own
 * @returns {Promise<Object>} The order as it was last read, with `kept_at`: since when; or a new order, with `unknown_order`: the table is seated with an order this device never had
 */
export async function openedFromTheDevice(table, note = null, { paidHere = [], shelf = ordersShelf } = {}) {
	const rows = await Promise.resolve(shelf.ofTable(table.name)).catch(() => [])
	// Known by its name, or by its place when the server never answered with one
	const isPaid = ({ name, answer }) => paidHere.some((paid) => (paid.cart.currentDraftId ? paid.cart.currentDraftId === name : paid.note === answer.note))
	const groups = rows.filter((row) => !isPaid(row)).sort((a, b) => a.answer.note - b.answer.note)
	const notes = groups.map((row) => ({ ...row.answer.notes.find((group) => group.name === row.name) }))
	const kept = note === null ? groups[0] : groups.find((row) => row.answer.note === note)
	if (kept) return { ...structuredClone(kept.answer), notes, kept_at: kept.at }
	const taken = new Set([...groups.map((row) => row.answer.note), ...paidHere.map((paid) => paid.note)])
	const free = Array.from({ length: LAST_GROUP }, (_, index) => index + 1).find((rank) => !taken.has(rank)) ?? null
	return {
		name: null,
		items: [],
		customer: null,
		kds_status: null,
		is_new: true,
		covers: null,
		beeper: null,
		note: note && !taken.has(note) ? note : (free ?? 1),
		note_name: null,
		notes,
		next_note: free,
		// The server that gave the orders joins them by row (utils/sharedOrder.js)
		joined_by_row: 1,
		unknown_order: !groups.length && (table.order_summary?.notes_count || 0) > paidHere.filter((paid) => paid.cart.currentDraftId).length,
	}
}
