//// Neoffice — added file (no upstream equivalent). An order validated while nobody answers stays on the device, and leaves by itself once the server is back (asked on 24.12.2026, the day after
//// ten minutes without the Internet in a restaurant: can the waiter go on typing, and does his pad send what he took when it finds the Wi-Fi again?).
////
//// Every « Validate » is written here before it leaves, and is gone once the server has answered. One nobody answered stays:
////
//// - one at most for each group of a table: validated again, the newer takes its place;
//// - when the network died on the way, nobody knows whether the server wrote it. The same send is written once (`send_id`), and its lines keep their names (utils/sharedOrder.js): a newer one
////   finds them, and takes off the ones the waiter removed meanwhile;
//// - it leaves by itself for half an hour. After that the guests may be gone: the waiter says so;
//// - one the server refuses (the table was paid or cancelled meanwhile) stays with the reason, for the waiter to settle;
//// - one whose money was taken without the network goes with its sale (utils/offline/sync.js) and is only remembered here as paid, until that sale has left.
import { shallowRef } from "vue"
import { classifyCheckoutError } from "@/utils/checkoutErrors"
import { isClosedSessionError } from "@/utils/closedSession"
import { isNoAnswer, reasonOf } from "@/utils/noAnswer"
import { randomUuid } from "@/utils/submitRequestId"
import { BY_ITSELF_FOR_MS } from "./saleOfAnOrder"
import { toSendShelf } from "./serviceStore"

/** A till never waits longer for the memory of its own device. */
const MEMORY_WITHIN_MS = 2000
/** Said of the person or of the page, not of the order: a login that expired is signed in again, and the order leaves then. */
const OF_THE_PERSON = new Set(["AuthenticationError", "CSRFTokenError", "PermissionError", "SessionExpired"])
const TRIED_AGAIN = new Set(["deadlock", "snapshot_conflict", "lock_wait_timeout", "server_unavailable"])

/** The name of an order on the device: a group of a table, or a takeaway by its own name. */
export const keyOf = ({ table, note, takeaway }) => (table ? `${table}:${note || 1}` : `takeaway:${takeaway}`)

export const isTooOld = (order) => Date.now() - order.at > BY_ITSELF_FOR_MS

// IndexedDB copies its rows, which it cannot do of the cart's reactive lines
const plain = (value) => JSON.parse(JSON.stringify(value))

/** Whether the server said no to this very order. Everything else is tried again: an error that names no exception may come after the order was written. */
function isRefused(error) {
	if (!error.exc_type || isNoAnswer(error) || isClosedSessionError(error) || OF_THE_PERSON.has(error.exc_type)) return false
	return !TRIED_AGAIN.has(classifyCheckoutError({ exc_type: error.exc_type, message: error.message, httpStatus: error.status }).kind)
}

/** Whether an order asks for anything the one before it did not. */
function asksForMore(payload, before) {
	// The lines of a takeaway name no row
	const nameOf = (line) => line.order_rows?.[0] || line.item_code
	const asked = new Map(before.payload.items.map((line) => [nameOf(line), line.qty]))
	return payload.items.some((line) => !(line.qty <= asked.get(nameOf(line))))
}

/** The value of a promise of the device's memory, or null when it fails or takes too long. */
function within(promise) {
	const tooLate = new Promise((resolve) => setTimeout(resolve, MEMORY_WITHIN_MS, null))
	return Promise.race([Promise.resolve(promise).then((value) => ({ value }), () => null), tooLate])
}

/** The dishes the waiter took off since an earlier try are said as read: the server takes them off, if that try had reached it. */
function sayWhatWasTakenOff(payload, before) {
	if (!payload.read_order || !before?.payload.read_order) return
	const rows = payload.read_order.rows
	const here = new Set(payload.items.flatMap((line) => line.order_rows || []))
	const say = (name, qty) => {
		if (!here.has(name) && !(name in rows)) rows[name] = qty
	}
	for (const [name, qty] of Object.entries(before.payload.read_order.rows)) say(name, qty)
	if (!before.tried) return
	for (const line of before.payload.items) for (const name of line.order_rows || []) say(name, line.qty)
}

/**
 * @param {{ post: (payload: Object) => Promise<Object>, shelf?: typeof toSendShelf }} options - `post` saves an order on the server (update_invoice)
 */
export function ordersToSend({ post, shelf = toSendShelf }) {
	/** What waits, the oldest first: `{ key, table, note, takeaway, label, at, payload, cart, kitchenHas, tried, refused?, why? }` (`refused`: the server's reason; `why`: what kept it here at the last try) */
	const list = shallowRef([])
	/** What was paid here and whose sale has not left yet: the same, with the `sale` that takes it along (its `offline_id`). */
	const paid = shallowRef([])
	/** The order of a table that waits: of the group asked for, else of the lowest one that has something to send. */
	function find(table, note = null) {
		const ofTheTable = list.value.filter((order) => order.table === table && (note === null || order.note === note))
		return ofTheTable.sort((a, b) => a.note - b.note)[0]
	}

	const show = (orders) => {
		list.value = [...orders].sort((a, b) => a.at - b.at)
	}
	const others = (key) => list.value.filter((order) => order.key !== key)
	async function stays(order) {
		await within(shelf.put(order))
		show([...others(order.key), order])
	}
	async function goes(key) {
		await within(shelf.take(key))
		if (list.value.some((order) => order.key === key)) show(others(key))
	}

	const waiting = (key) => list.value.find((order) => order.key === key)
	const paidAs = (key) => paid.value.find((order) => keyOf(order) === key)

	/** What the device keeps of an order. `before`: the same order as it last knew it, which the server may have, and whose dishes the kitchen was not told either. */
	function made(validated, before) {
		const { table = null, note, takeaway = null, label } = validated
		const { payload, cart, kitchenHas = {} } = plain(validated)
		payload.send_id = `${randomUuid()}:s1`
		sayWhatWasTakenOff(payload, before)
		return { key: keyOf(validated), table, note: note || 1, takeaway, label, at: Date.now(), payload, cart, kitchenHas: before?.kitchenHas || kitchenHas }
	}

	// One at a time: an order validated again while the one before it is on its way waits for its answer
	let last = Promise.resolve()
	function inTurn(work) {
		const turn = last.then(work)
		last = turn.catch(() => {})
		return turn
	}

	/**
	 * Sends an order the waiter has just validated.
	 *
	 * @param {{ table?: string, note?: number, takeaway?: string, label: string, payload: Object, cart: Object, kitchenHas?: Object }} validated - `cart`: what gives the order back to
	 *   the waiter; `kitchenHas`: what the kitchen had of it when he opened it (utils/atTheKitchen.js)
	 * @returns {Promise<{ answer: Object }|{ kept: Object }>} The server's answer, or the order as it stays on the device. A refusal is thrown and this one is not kept
	 */
	function send(validated) {
		const key = keyOf(validated)
		const seen = waiting(key)
		return inTurn(async () => {
			const before = waiting(key)
			// The one before it may just have left. This one may have reached the server until the answer comes, or the page is loaded again
			const order = { ...made(validated, before || (seen && { ...seen, tried: true }) || paidAs(key)), tried: true }
			const written = await within(shelf.put(order))
			try {
				const answer = await post(order.payload)
				await goes(key)
				return { answer }
			} catch (error) {
				if (written && isNoAnswer(error)) {
					const kept = { ...order, tried: !error.notSent }
					await stays(kept)
					return { kept }
				}
				// The cart is still in front of the waiter; what waited before it still does
				await (before ? stays(before) : goes(key))
				throw error
			}
		})
	}

	async function leave(order) {
		try {
			const answer = await post(order.payload)
			await goes(order.key)
			return { answer }
		} catch (error) {
			if (isRefused(error)) {
				const refused = { ...order, refused: reasonOf(error) }
				await stays(refused)
				return { refused }
			}
			const kept = { ...order, tried: order.tried || !error.notSent, why: isNoAnswer(error) ? null : reasonOf(error) }
			await stays(kept)
			return { kept }
		}
	}

	/** Sends what waits, one after the other, as long as the server answers. Left alone: what was refused, what is too old, and what `skip` says. */
	async function sendWhatWaits({ skip = () => false } = {}) {
		const done = { sent: [], refused: [] }
		for (const { key } of list.value) {
			const outcome = await inTurn(async () => {
				const order = waiting(key)
				if (!order || order.refused || isTooOld(order) || skip(order)) return {}
				const result = await leave(order)
				if (result.answer) done.sent.push({ order, answer: result.answer })
				else if (result.refused) done.refused.push(result.refused)
				return result
			})
			if (outcome.kept) break
		}
		return done
	}

	/** Sends one the waiter asks for, however old it is and whatever was answered before: `{ answer }`, `{ refused: order }` or `{ kept: order }`. */
	function sendOne(key) {
		return inTurn(async () => {
			const order = waiting(key)
			return order ? leave(order) : {}
		})
	}

	/**
	 * The order whose money the waiter is taking without the network, for its sale to say what it pays. Nothing is kept of it before the sale is (`isPaid`).
	 *
	 * @param {Parameters<typeof send>[0]} validated
	 * @returns {Object} The order; `at`: since when its dishes are asked for
	 */
	function toPay(validated) {
		const before = waiting(keyOf(validated)) || paidAs(keyOf(validated))
		const order = { ...made(validated, before), tried: Boolean(before?.tried) }
		return before && !asksForMore(order.payload, before) ? { ...order, at: before.at } : order
	}

	const forget = async (gone) => {
		for (const { key } of gone) await within(shelf.take(key))
		if (gone.length) paid.value = paid.value.filter((order) => !gone.some(({ key }) => key === order.key))
	}

	/** The sale of an order is on the device: the order leaves with it, and no longer by itself. */
	function isPaid(order, sale) {
		return inTurn(async () => {
			const remembered = { ...order, key: `paid:${sale}`, sale }
			await within(shelf.put(remembered))
			const before = paid.value.filter((one) => keyOf(one) === order.key)
			paid.value = [...paid.value, remembered]
			await forget(before)
			await goes(order.key)
		})
	}

	/** The orders whose sale has left are forgotten. @param {() => Promise<Array<string>>} salesThatWait - The sales that are still on the device */
	async function forgetThePaid(salesThatWait) {
		const known = paid.value
		if (!known.length) return
		const there = new Set(await salesThatWait())
		await forget(known.filter(({ sale }) => !there.has(sale)))
	}

	/** The sale of an order is taken back: the order waits to be sent again. Answers it, or null when that sale paid no order. */
	function isNotPaid(sale) {
		return inTurn(async () => {
			const remembered = paid.value.find((order) => order.sale === sale)
			if (!remembered) return null
			const { sale: _sale, ...order } = remembered
			const key = keyOf(order)
			// Validated again since: that one is the order as the waiter wants it
			if (!waiting(key)) await stays({ ...order, key })
			await forget([remembered])
			return waiting(key)
		})
	}

	async function load() {
		const kept = (await within(shelf.all()))?.value || []
		show(kept.filter((order) => !order.sale))
		paid.value = kept.filter((order) => order.sale)
	}

	return { list, paid, find, send, sendWhatWaits, sendOne, drop: goes, toPay, isPaid, isNotPaid, forgetThePaid, load }
}
