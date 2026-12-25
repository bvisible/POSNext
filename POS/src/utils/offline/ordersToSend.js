//// Neoffice — added file (no upstream equivalent). An order validated while nobody answers stays on the device, and leaves by itself once the server is back (asked on 24.12.2026, the day after
//// ten minutes without the Internet in a restaurant: can the waiter go on typing, and does his pad send what he took when it finds the Wi-Fi again?).
////
//// Every « Validate » is written here before it leaves, and is gone once the server has answered. One nobody answered stays:
////
//// - one at most for each group of a table: validated again, the newer takes its place;
//// - when the network died on the way, nobody knows whether the server wrote it (`tried`). The same send is written once (`send_id`), and a newer one names it (utils/sharedOrder.js);
//// - it leaves by itself for half an hour. After that the guests may be gone: the waiter says so;
//// - one the server refuses (the table was paid or cancelled meanwhile) stays with the reason, for the waiter to settle;
//// - one whose money was taken without the network goes with its sale (utils/offline/sync.js) and is only remembered here as paid, until that sale has left;
//// - two pages of the same till may keep one each for the same table: both stay, and each page follows what the other did of them (`load`).
import { shallowRef } from "vue"
import { atTheKitchen } from "@/utils/atTheKitchen"
import { isNoAnswer, isRefusal, reasonOf } from "@/utils/noAnswer"
import { isOrderClosedError } from "@/utils/sharedOrder"
import { BY_ITSELF_FOR_MS, withoutItsSale } from "./saleOfAnOrder"
import { toSendShelf } from "./serviceStore"

/** A till never waits longer for the memory of its own device. */
const MEMORY_WITHIN_MS = 2000

/** The name of an order on the device: a group of a table, or a takeaway by its own name. */
export const keyOf = ({ table, note, takeaway }) => (table ? `${table}:${note || 1}` : `takeaway:${takeaway}`)

export const isTooOld = (order) => Date.now() - order.at > BY_ITSELF_FOR_MS

// IndexedDB copies its rows, which it cannot do of the cart's reactive lines
const plain = (value) => JSON.parse(JSON.stringify(value))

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

const sendOf = (order) => order?.payload.send_id
const sameOnScreen = (orders, others) => {
	const said = ({ key, payload, tried, refused, why }) => [key, payload.send_id, tried, refused, why]
	return JSON.stringify(orders.map(said)) === JSON.stringify(others.map(said))
}

/**
 * @param {{ post: (payload: Object) => Promise<Object>, takeBack: (payload: Object) => Promise<{ written: boolean, name?: string }>, shelf?: typeof toSendShelf }} options - `post` saves an
 *   order on the server (update_invoice); `takeBack` has the server never write one, or say that it had it already (give_up_order)
 */
export function ordersToSend({ post, takeBack, shelf = toSendShelf }) {
	/** What waits, the oldest first: `{ key, table, note, takeaway, label, at, payload, cart, kitchenHas, tried, refused?, closed?, why? }` (`refused`: the server's reason; `closed`: its table was
	 *  paid or cancelled at another device, it can only be opened; `why`: what kept it here at the last try) */
	const list = shallowRef([])
	/** What was paid here and whose sale has not left yet: the same, with the `sale` that takes it along (its `offline_id`). */
	const paid = shallowRef([])
	/** The sends the device is known to hold. One of them that is no longer there has left, or was given up, at another page of this till. */
	const onTheDevice = new Set()

	/** The order of a table that waits: of the group asked for, else of the lowest one that has something to send. The last one, should two pages have kept theirs. */
	function find(table, note = null) {
		const ofTheTable = list.value.filter((order) => order.table === table && (note === null || order.note === note))
		return ofTheTable.sort((a, b) => a.note - b.note || b.at - a.at)[0]
	}

	const waiting = (key) => list.value.find((order) => order.key === key)
	const paidAs = (key) => paid.value.find((order) => keyOf(order) === key)
	const others = (key) => list.value.filter((order) => order.key !== key)
	const show = (orders) => {
		list.value = [...orders].sort((a, b) => a.at - b.at)
	}

	/** Writes an order on the device, in the place of the one it goes on from (`replaces`, its send). Answers whether it is there. */
	async function write(order, replaces) {
		const done = await within(shelf.put(order, replaces))
		if (!done) return false
		onTheDevice.add(sendOf(order))
		// Another page's, which was moved beside: it waits here too from now on
		if (done.value) {
			onTheDevice.add(sendOf(done.value))
			show([...others(done.value.key), done.value])
		}
		return true
	}
	async function stays(order, replaces = sendOf(waiting(order.key))) {
		await write(order, replaces)
		show([...others(order.key), order])
	}
	async function goes(key, send = sendOf(waiting(key))) {
		await within(shelf.take(key, send))
		if (waiting(key)) show(others(key))
	}

	/** What the device keeps of an order. `before`: the same order as it last knew it, whose dishes the kitchen was not told either. */
	function made(validated, before) {
		const { table = null, note, takeaway = null, label } = validated
		const { payload, cart, kitchenHas = {} } = plain(validated)
		return { key: validated.key || keyOf(validated), table, note: note || 1, takeaway, label, at: Date.now(), payload, cart, kitchenHas: before?.kitchenHas || kitchenHas }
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
	 * @param {{ key?: string, table?: string, note?: number, takeaway?: string, label: string, payload: Object, cart: Object, kitchenHas?: Object }} validated - `payload`: what is saved,
	 *   with the name of its send (`send_id`); `cart`: what gives the order back to the waiter; `kitchenHas`: what the kitchen had of it when he opened it (utils/atTheKitchen.js); `key`:
	 *   the one of the order that waited here, when he had opened it from there
	 * @returns {Promise<{ answer: Object }|{ kept: Object }>} The server's answer, or the order as it stays on the device. A refusal is thrown and this one is not kept
	 */
	function send(validated) {
		const key = validated.key || keyOf(validated)
		const seen = waiting(key)
		return inTurn(async () => {
			const before = waiting(key)
			// The one before it may just have left, for the kitchen to have
			const known = before || (seen ? { kitchenHas: atTheKitchen(seen.cart.lines) } : paidAs(key))
			// It may have reached the server until the answer comes, or the page is loaded again
			const order = { ...made(validated, known), tried: true }
			const isWritten = await write(order, sendOf(before))
			try {
				const answer = await post(order.payload)
				await goes(key, sendOf(order))
				return { answer }
			} catch (error) {
				if (isWritten && isNoAnswer(error)) {
					// In this form or in the one it had before: any of them may have arrived
					const kept = { ...order, tried: Boolean(before?.tried) || !error.notSent }
					await stays(kept)
					return { kept }
				}
				// The cart is still in front of the waiter; what waited before it still does
				await (before ? stays(before, sendOf(order)) : goes(key, sendOf(order)))
				throw error
			}
		})
	}

	async function leave(order) {
		// Said on the device before it leaves: the page may be closed on the answer
		if (!order.tried) await write({ ...order, tried: true }, sendOf(order))
		try {
			const answer = await post(order.payload)
			await goes(order.key, sendOf(order))
			return { answer }
		} catch (error) {
			if (isRefusal(error)) {
				// This send was not written. Whether an earlier one of the same order was stays to be asked (`tried`)
				const refused = { ...order, refused: reasonOf(error), ...(isOrderClosedError(error) && { closed: true }) }
				await stays(refused)
				return { refused }
			}
			const kept = { ...order, tried: order.tried || !error.notSent, why: isNoAnswer(error) ? null : reasonOf(error) }
			await stays(kept)
			return { kept }
		}
	}

	/** Sends what waits, one after the other, as long as somebody answers. Left alone: what was refused, what is too old, and what `skip` says. */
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
			// One that stays for a reason of its own does not hold the others back
			if (outcome.kept && !outcome.kept.why) break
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
		const before = waiting(validated.key || keyOf(validated)) || paidAs(keyOf(validated))
		const order = { ...made(validated, before), tried: Boolean(before?.tried) }
		return before && !asksForMore(order.payload, before) ? { ...order, at: before.at } : order
	}

	const forget = async (gone) => {
		for (const order of gone) await within(shelf.take(order.key, sendOf(order)))
		if (gone.length) paid.value = paid.value.filter((order) => !gone.some(({ key }) => key === order.key))
	}

	/** The sale of an order is on the device: the order leaves with it, and no longer by itself. */
	function isPaid(order, sale) {
		return inTurn(async () => {
			const remembered = { ...order, key: `paid:${sale}`, sale }
			await write(remembered)
			const before = paid.value.filter((one) => keyOf(one) === keyOf(order))
			paid.value = [...paid.value, remembered]
			await forget(before)
			await goes(order.key)
		})
	}

	/** The orders whose sale has left are forgotten, and answered. @param {() => Promise<Array<string>>} salesThatWait - The sales that are still on the device */
	async function forgetThePaid(salesThatWait) {
		const known = paid.value
		if (!known.length) return []
		const there = new Set(await salesThatWait())
		const gone = known.filter(({ sale }) => !there.has(sale))
		await forget(gone)
		return gone
	}

	/** The sale of an order is taken back: the order waits to be sent again. Answers it, or null when that sale paid no order. */
	function isNotPaid(sale) {
		return inTurn(async () => {
			const remembered = paid.value.find((order) => order.sale === sale)
			if (!remembered) return null
			const key = keyOf(remembered)
			// Validated again since: that one is the order as the waiter wants it
			if (!waiting(key)) await stays({ ...withoutItsSale(remembered), key })
			await forget([remembered])
			return waiting(key)
		})
	}

	let firstRead = null
	/** Reads what the device holds, when the page opens and from time to time: another page of this till may have kept an order, sent one, or given it up. */
	function load() {
		const read = inTurn(async () => {
			const kept = (await within(shelf.all()))?.value
			if (!kept) return
			const there = new Set(kept.map(sendOf))
			// One the device could not write is known here alone
			const onlyHere = [...list.value, ...paid.value].filter((order) => !onTheDevice.has(sendOf(order)) && !there.has(sendOf(order)))
			for (const send of there) onTheDevice.add(send)
			const all = [...kept, ...onlyHere].sort((a, b) => a.at - b.at)
			const [now, paidNow] = [all.filter((order) => !order.sale), all.filter((order) => order.sale)]
			if (!sameOnScreen(now, list.value)) show(now)
			if (!sameOnScreen(paidNow, paid.value)) paid.value = paidNow
		})
		firstRead ||= read
		return read
	}

	/** Once the device has said what it holds, or was too long to say it. */
	const ready = () => Promise.resolve(firstRead)

	/** Takes an order off the device, one that is on its way once it is answered. */
	const drop = (key) => inTurn(() => goes(key))

	/**
	 * Gives up an order the waiter does not want any more. One that was sent and never answered may be at the server, who says so, and never writes it otherwise.
	 *
	 * @returns {Promise<{ given: Object }|{ written: Object, name?: string }|{ kept: Object, why: string|null }|{}>} `given`: it is nowhere; `written`: the server has it (`name`) and it waits
	 *   here no more; `kept`: nobody could say, it stays (`why`: the server's words, when it spoke); nothing when it has just left
	 */
	function giveUp(key) {
		return inTurn(async () => {
			const order = waiting(key)
			if (!order) return {}
			let answer = null
			try {
				if (order.tried) answer = await takeBack(order.payload)
			} catch (error) {
				return { kept: order, why: isNoAnswer(error) ? null : reasonOf(error) }
			}
			await goes(key)
			return answer?.written ? { written: order, name: answer.name } : { given: order }
		})
	}

	return { list, paid, find, send, sendWhatWaits, sendOne, drop, giveUp, toPay, isPaid, isNotPaid, forgetThePaid, load, ready }
}
