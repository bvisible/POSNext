//// Neoffice — added file (no upstream equivalent). The orders validated without the network (utils/offline/ordersToSend.js), for the pages of the till (asked on 24.12.2026): « Validate »
//// goes through here, a table opens with the order of its own that waits here, and once the server is back they leave by themselves.
import { computed, onUnmounted, watch } from "vue"
import { usePOSCartStore } from "@/stores/posCart"
import { useToast } from "@/composables/useToast"
import { usePOSShiftStore } from "@/stores/posShift"
import { usePortionsStore } from "@/stores/portions"
import { useRestaurantStore } from "@/stores/restaurant"
import { call } from "@/utils/apiWrapper"
import { isForTheCook, toTellTheCook } from "@/utils/atTheKitchen"
import { readWhatIsToGiveBack, saidToGiveBack } from "@/utils/offline/moneyToGiveBack"
import { offlineState } from "@/utils/offline/offlineState"
import { isTooOld, ordersToSend } from "@/utils/offline/ordersToSend"
import { NO_NUMBER_YET } from "@/utils/offline/saleOfAnOrder"
import { keepWhatWasSaved, orderIsClosed } from "@/utils/offline/tableOrders"
import { linesNotSentYet } from "@/utils/removedSentLines"
import { sessionEnded } from "@/utils/sessionEnded"
import { newSend, othersChanged, othersChangedAfterThePayment } from "@/utils/sharedOrder"
import { orderPlace } from "@/utils/stationRouting"
import { randomUuid } from "@/utils/submitRequestId"
import { tableLabel } from "@/utils/tableNotes"

/** What still waits while the server is there (a session to open, a login that expired) is tried again at this pace. */
const AGAIN_AFTER_MS = 15000
/** A table is not kept closed for longer than this while the sales of the device leave. */
const SALES_WITHIN_MS = 4000

async function numberOfATakeaway() {
	try {
		return await call("pos_next.api.restaurant.get_next_takeaway_number")
	} catch (error) {
		// The order itself has not left
		throw Object.assign(error, { notSent: true })
	}
}

const ofThisSession = (payload) => ({ ...payload, posa_pos_opening_shift: usePOSShiftStore().currentShift?.name })

async function post(payload) {
	const order = ofThisSession(payload)
	if (order.takeaway_number === NO_NUMBER_YET) order.takeaway_number = await numberOfATakeaway()
	const answer = await call("pos_next.api.invoices.update_invoice", { data: JSON.stringify(order) }, { giveUpWhenCut: true })
	keepWhatWasSaved(order, answer)
	return answer
}

/** In the session of whoever gives it up: the one it was validated in may be a colleague's. */
const takeBack = (payload) => call("pos_next.api.invoices.give_up_order", { data: JSON.stringify(ofThisSession(payload)) }, { giveUpWhenCut: true })

// One list for the whole till: the page, the floor and the opening of a table
const orders = ordersToSend({ post, takeBack })

/** The sales kept on this device, given by the page that has them (`useSendingByItself`). */
let sales = null

/** The bills paid without the network leave as sales, and first: the orders they pay are closed then. One the server went on refusing waits for the waiter, in the window of the sales. */
async function theSalesLeave() {
	const paid = orders.paid.value
	if (!paid.length || !sales || offlineState.isOffline) return
	const leaves = ({ sale, failed }) => !failed && paid.some((order) => order.sale === sale)
	if ((await sales.waiting()).some(leaves)) await sales.send()
	const settled = await orders.forgetThePaid(async () => (await sales.waiting()).map(({ sale }) => sale))
	for (const { cart } of settled) if (cart.currentDraftId) orderIsClosed(cart.currentDraftId)
}

/** What an order that waits is called: its table and its group, or its number. */
export const nameOf = ({ label }) => (label && label !== NO_NUMBER_YET ? label : __("Takeaway"))

/** What the waiter is told of the order he has just validated and that stays here. Sent and unanswered, the kitchen may have it: told that it has nothing, he would have the dishes cooked twice. Of drinks served at the counter the kitchen is to know nothing (25.12.2026). */
export function itStaysHere(order) {
	if (!isForTheCook(order)) return __("{0} stays on this device and leaves by itself once the network is back.", [nameOf(order)])
	return order.tried
		? __("{0}: nobody answered. The order stays on this device and leaves again by itself. Ask the kitchen whether it has it.", [nameOf(order)])
		: __("{0} stays on this device and leaves by itself once the network is back. The kitchen has received nothing.", [nameOf(order)])
}

/** Why an order cannot be given up now: what the server says, or that nobody can tell whether the kitchen has it. */
export const whyItCannotGo = (why = null) => why || __("The kitchen may have received this order: nobody answered when it was sent. It can be removed once the network is back.")

export function useOrdersToSend() {
	const cart = usePOSCartStore()
	const restaurant = useRestaurantStore()
	const tables = computed(() => new Set(orders.list.value.map((order) => order.table).filter(Boolean)))

	/** What the waiter calls the order in front of him: its table and its group, or its number. */
	function placeInFront() {
		const table = cart.restaurantTable
		const group = { rank: cart.restaurantNote, name: cart.restaurantNoteName, count: cart.restaurantNotes?.length }
		return table ? tableLabel(table.table_name || table.name, group) : cart.takeawayNumber
	}

	/** The cart of an order, its lines served at the counter marked so: in a cut nobody but this till can tell the cook what is his (utils/atTheKitchen.js, 25.12.2026). */
	function copyForTheDevice(only) {
		const copy = cart.copyOfTheOrder(only)
		const place = orderPlace(cart)
		const lines = copy.lines.map(({ served_there: _before, ...line }) => (restaurant.isServedOnTheSpot?.(line, place) ? { ...line, served_there: true } : line))
		return { ...copy, lines }
	}

	/** The order in front of the waiter, for the device to keep. The cart remembers this save, which nobody may ever answer: the next one says it (utils/sharedOrder.js). */
	function asValidated(payload, only) {
		const table = cart.restaurantTable
		const takeaway = table ? null : cart.keptOrder?.takeaway || cart.currentDraftId || randomUuid()
		// A table finds its order again by itself; a takeaway validated twice before the server gave it a name is one order by this key
		const named = { ...payload, send_id: newSend(), ...(takeaway && !payload.name ? { draft_key: `${takeaway}:d1` } : {}) }
		cart.rememberTheSend(named)
		return {
			key: cart.keptOrder?.key,
			table: table?.name,
			note: cart.restaurantNote,
			takeaway,
			label: placeInFront(),
			payload: named,
			cart: copyForTheDevice(only),
			kitchenHas: cart.kitchenHas,
		}
	}

	/**
	 * Sends the order in front of the waiter, or keeps it here when nobody answers.
	 *
	 * @param {Object} payload - What update_invoice saves
	 * @param {{ only?: (lines: Array<Object>) => Array<Object> }} [options] - The lines of the cart the payload holds, when it does not hold them all
	 * @returns {Promise<{ answer: Object }|{ kept: Object }>}
	 */
	const send = (payload, { only } = {}) => orders.send(asValidated(payload, only))

	/** The order in front of the waiter as its sale pays it without the network (utils/offline/saleOfAnOrder.js). Once that sale is on the device: `isPaid`. */
	const toPay = (payload) => orders.toPay(asValidated(payload))

	/** The order of a table that waits here and cannot leave now, for the table to open with it. One that can leaves first. */
	async function stillWaiting(table, note) {
		await orders.ready()
		const order = orders.find(table, note)
		if (!order || order.refused || offlineState.isOffline || isTooOld(order)) return order
		await orders.sendOne(order.key)
		return orders.find(table, note)
	}

	/** The orders of a table whose bill was paid here and whose sale is still here, for the table not to open on them. One that can leave does first. `except`: a sale that is being corrected. */
	async function paidAt(table, { except = null } = {}) {
		const here = () => orders.paid.value.filter((order) => order.table === table && order.sale !== except)
		if (here().length) await Promise.race([theSalesLeave().catch(() => {}), new Promise((resolve) => setTimeout(resolve, SALES_WITHIN_MS))])
		return here()
	}

	const { list, paid, sendOne, drop, giveUp, isPaid, isNotPaid } = orders
	return { list, tables, send, stillWaiting, sendOne, drop, giveUp, paid, paidAt, placeInFront, toPay, isPaid, isNotPaid }
}

/**
 * Has the orders leave by themselves, and the waiter told which. Started once, by the page of the till, which also gets what its window does with one of them.
 *
 * @param {Object} page
 * @param {() => boolean} page.paying - Whether the waiter takes a payment: the order in front of him is then the payment's
 * @param {(table: Object, options: { note: number, unless?: () => boolean }) => Promise<boolean>} page.openTable
 * @param {{ waiting: () => Promise<Array<{ sale: string, failed: boolean }>>, send: () => Promise<unknown> }} page.sales - The sales kept on this device: which are still there (`failed`:
 *   the server went on refusing it), and what sends them
 */
export function useSendingByItself({ paying, openTable, sales: ofThePage }) {
	sales = ofThePage
	const cart = usePOSCartStore()
	const shift = usePOSShiftStore()
	const restaurant = useRestaurantStore()
	const portions = usePortionsStore()
	const { showError, showSuccess, showWarning } = useToast()
	let sending = false

	function say({ sent, refused }) {
		const said = [
			sent.length ? __("Sent to the kitchen: {0}.", [sent.map(({ order }) => nameOf(order)).join(", ")]) : "",
			...sent.map(({ order, answer }) => (othersChanged(answer, __) ? `${nameOf(order)}: ${othersChanged(answer, __)}` : "")),
			...refused.map((order) => __("{0}: the server refused the order. {1}", [nameOf(order), order.refused])),
		]
		;(refused.length ? showError : showSuccess)(said.filter(Boolean).join(" "))
		restaurant.fetchFromNetwork()
	}

	/** The dishes whose portions the kitchen counts and that ran out while the orders waited here: the site takes an order beyond the count, and the till could not grey the dish out in the cut. */
	async function tellWhatRanOut(sent) {
		const dishes = sent.flatMap(({ order }) =>
			toTellTheCook(order)
				.filter((dish) => !dish.off)
				.map(({ row, name }) => ({ order, name, code: order.cart.lines.find((line) => line.order_rows[0] === row).item_code })),
		)
		await portions.refresh(dishes.map(({ code }) => code))
		const said = sent.map(({ order }) => {
			const out = dishes.filter((dish) => dish.order === order && portions.entryOf(dish.code)?.left < 0).map(({ name }) => name)
			return out.length ? __("{0}: not enough portions left ({1}). Change the dish, or ask the kitchen.", [nameOf(order), out.join(", ")]) : ""
		})
		if (said.some(Boolean)) showWarning(said.filter(Boolean).join(" "))
	}

	/** A sale made without the network that left while others had gone on ordering on its table, or that the server will not have (utils/offline/sync.js): its window is not open, the waiter is told. */
	function tellOfTheSales({ detail }) {
		const nameOfTheSale = ({ sale, customer }) => {
			const order = orders.paid.value.find((paid) => paid.sale === sale)
			return order ? nameOf(order) : customer
		}
		const refused = detail.filter((sale) => sale.refused).map((sale) => __("{0}: the server refused the sale. {1}", [nameOfTheSale(sale), sale.refused]))
		const changed = detail.filter((sale) => sale.changed_elsewhere).map((sale) => `${nameOfTheSale(sale)}: ${othersChangedAfterThePayment(sale, __)}`)
		const paidTwice = detail.filter((sale) => sale.to_give_back).map((sale) => saidToGiveBack(nameOfTheSale(sale), sale.to_give_back, sale.sale))
		// Its coupon had a life of its own meanwhile: the words are the site's (pos_next/coupon_uses.py, 29.12.2026)
		const coupons = detail.filter((sale) => sale.about_its_coupon).map((sale) => `${nameOfTheSale(sale)}: ${sale.about_its_coupon}`)
		;(refused.length ? showError : showWarning)([...refused, ...paidTwice, ...coupons, ...changed].join(" "), coupons.length ? 10000 : undefined)
	}

	const inFront = (order) => cart.keptOrder?.key === order.key
	const hasSomethingToValidate = () => linesNotSentYet(cart.invoiceItems).length > 0 || cart.changedSentLines.length > 0 || cart.removedSentLines.length > 0
	const inUse = () => paying() || hasSomethingToValidate()

	/** What became of the orders that were sent: the one in front of the waiter is read again, or goes on as an order the server has while he types. */
	async function settle({ sent, refused }) {
		const isLeftToHim = (order) => !inFront(order) || inUse()
		for (const { order, answer } of sent) {
			const isReadAgain = order.table && !isLeftToHim(order) && (await openTable(cart.restaurantTable, { note: order.note, unless: () => isLeftToHim(order) }))
			if (!isReadAgain && inFront(order)) cart.theKeptOrderHasLeft(order.payload, answer)
		}
		// Its table was paid or cancelled meanwhile: opened again, it shows what is left of it (the page's `keepTheDishesOfAClosedOrder`)
		for (const order of refused) if (order.closed && !isLeftToHim(order)) await openTable(cart.restaurantTable, { note: order.note, unless: () => isLeftToHim(order) })
		if (sent.length || refused.length) say({ sent, refused })
		if (sent.length) await tellWhatRanOut(sent)
	}

	async function sendWhatWaits() {
		if (sending) return
		sending = true
		try {
			// Another page of this till may have kept one since, or was closed on it
			await Promise.all([orders.load(), readWhatIsToGiveBack()])
			const paid = orders.paid.value.length
			if (offlineState.isOffline || sessionEnded.value || !shift.currentShift?.name || !(orders.list.value.length || paid)) return
			await theSalesLeave()
			if (orders.paid.value.length < paid) restaurant.fetchFromNetwork()
			await settle(await orders.sendWhatWaits({ skip: (order) => inFront(order) && inUse() }))
		} finally {
			sending = false
		}
	}

	/** The waiter sends one himself: refused before, or too old to leave by itself. */
	async function sendNow(order) {
		const { answer, refused, kept } = await orders.sendOne(order.key)
		if (kept) showWarning(kept.why || __("Nobody answers: the order stays on this device."))
		else await settle({ sent: answer ? [{ order, answer }] : [], refused: refused ? [refused] : [] })
	}

	/** The waiter gives one up. Answers whether it waits here no more. One the server had after all is still to be cooked: he is told to open it. */
	async function giveUp(order) {
		const { written, kept, why } = await orders.giveUp(order.key)
		if (kept) showWarning(whyItCannotGo(why))
		if (written) {
			showWarning(__("{0}: the kitchen had received this order after all. Open it to take dishes off.", [nameOf(order)]))
			restaurant.fetchFromNetwork()
		}
		return !kept
	}

	/** Puts one in front of the waiter. What he has not validated is never thrown away for it. */
	async function openOrder(order) {
		if (inFront(order)) return true
		if (hasSomethingToValidate()) {
			showWarning(__("Send or finish the order in progress before opening another table"))
			return false
		}
		if (order.table) return openTable(restaurant.tables.find((table) => table.name === order.table) || { name: order.table, table_name: order.label }, { note: order.note })
		await cart.giveTheOrderBack(order, null)
		return true
	}

	sendWhatWaits()
	const stop = offlineState.subscribe(sendWhatWaits)
	watch(sessionEnded, sendWhatWaits)
	const timer = setInterval(sendWhatWaits, AGAIN_AFTER_MS)
	window.addEventListener("offlineSalesToTell", tellOfTheSales)
	onUnmounted(() => {
		stop()
		window.removeEventListener("offlineSalesToTell", tellOfTheSales)
		clearInterval(timer)
	})
	return { sendNow, openOrder, giveUp }
}
