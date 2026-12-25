//// Neoffice — added file (no upstream equivalent). The table in front of the waiter follows what others do of its order. A guest orders from his phone (the QR code of the table) and the
//// cashier's cart has to follow a cart it does not own: the order is read again and the cart rebuilt on it, the lines not sent yet kept. Was written in POSSale.vue.
////
//// The site says it once. A till whose connection is down at that moment never hears of it, and a dead connection is noticed after 45 seconds: the guest's dish was missing from the till until
//// the table was opened again (seen on a trial, 25.12.2026). So the table is also read when the connection comes back, when the page is looked at again, and every 30 seconds, as the floor is
//// (utils/followLiveReading.js). Nothing moves in the cart then unless the order did, nor while the waiter has something begun on it: « Validate » joins his dishes to what the others did, and
//// Pay reads the bill again (utils/sharedOrder.js, composables/useBillCheck.js).
import { onUnmounted, watch } from "vue"
import { customerOfTheOrder, keepTheNotesOfTheOrder, noteToReadAgain } from "@/composables/useOpenTable"
import { call } from "@/utils/apiWrapper"
import { followLiveReading } from "@/utils/followLiveReading"
import { putUnsentLinesBack, takeUnsentLines } from "@/utils/keepUnsentLines"
import { changedSinceRead } from "@/utils/sharedOrder"
import { isTheLowestNote } from "@/utils/tableNotes"

// One order of a guest may be told several times
const SOON_MS = 500
const EVERY_MS = 30_000

/**
 * @param {Object} deps
 * @param {Object} deps.cartStore - The till's cart
 * @param {() => boolean} deps.saving - Whether the order is on its way to the site, « Validate » or a payment: read meanwhile, it would hold the same dishes twice
 * @param {() => boolean} deps.leaveAlone - Whether the waiter has something begun on the bill that a new reading would take away: a window open over it, a part of it being chosen…
 * @param {(text: string) => void} deps.say - Tells the waiter
 */
export function useOpenTableFollowsTheRoom({ cartStore, saving, leaveAlone, say }) {
	let timer = null
	let reading = false

	/** The site has said that the order of a table changed. */
	function heard(name) {
		clearTimeout(timer)
		timer = setTimeout(() => cartStore.restaurantTable?.name === name && readAgain(true), SOON_MS)
	}

	/** @param {boolean} told - The site has just said that the order changed; else it is only looked at */
	async function readAgain(told) {
		const table = cartStore.restaurantTable
		if (!table?.name) return
		if (reading || saving()) return told && heard(table.name)
		if (!told && leaveAlone()) return
		reading = true
		try {
			const { restaurantNote: note, orderRead: read } = cartStore
			// The group in front of the waiter is the one read back: without it the table would answer its lowest group and rebuild the cart on another one
			const order = await call("pos_next.api.restaurant.get_table_order", { table_name: table.name, ...noteToReadAgain(cartStore) })
			// The waiter went on to another table meanwhile, or to another group of this one: the order asked for is not what he has in front of him (24.12.2026)
			if (cartStore.restaurantTable?.name !== table.name || cartStore.restaurantNote !== note) return
			// Saved, or read, while the site was answering: this answer is older than what the cart holds
			if (saving() || cartStore.orderRead !== read) return told && heard(table.name)
			await (told ? takeTheGuests(order, table) : takeWhatChanged(order, table))
		} catch {
			// Asked again at the next turn
		} finally {
			reading = false
		}
	}

	async function takeTheGuests(order, table) {
		if (!order?.items) return
		// A guest's order attaches to the LOWEST open group of the table. With the waiter on another group, or on a new one the server does not have yet, nothing of his cart changed: only the
		// table's list of groups is refreshed, and the lines he has not sent are not rebuilt over.
		if (!isTheLowestNote(order.notes, cartStore.restaurantNote)) return cartStore.setRestaurantNotes(order.notes)
		if (!hisNextSaveSettlesIt()) await putInTheCart(order, table)
	}

	async function takeWhatChanged(order, table) {
		if (!isTheOrderInFrontOfHim(order, table)) return
		const changed = changedSinceRead(cartStore, order, __)
		// The order this device had kept is the site's: the header no longer says that it may be an old one
		if (!changed) return cartStore.readFromTheDevice && cartStore.$patch({ readFromTheDevice: null })
		if (leaveAlone() || hisNextSaveSettlesIt()) return
		await putInTheCart(order, table)
		say(changed)
	}

	/** A dish already sent that he changes or takes off, an order that waits on this device, a save nobody answered and that the site may have: his next one is joined to what the others did
	 * (24.12.2026). Read before it, his change was lost without a word, or the dishes of that save were there twice. */
	function hisNextSaveSettlesIt() {
		const { orderRead, keptOrder, changedSentLines, removedSentLines } = cartStore
		return Boolean(orderRead && (keptOrder || orderRead.tries?.length || changedSentLines.length || removedSentLines.length))
	}

	/** The order is open: the last one paid at the table is answered too when it has none. A table opened with no order takes the first one made there, but at a counter, where the next sale is somebody else's. */
	function isTheOrderInFrontOfHim(order, table) {
		if (!(order?.notes || []).some((group) => group.name === order.name)) return false
		if (cartStore.currentDraftId) return order.name === cartStore.currentDraftId
		return !table.direct_service && isTheLowestNote(order.notes, cartStore.restaurantNote)
	}

	async function putInTheCart(order, table) {
		// The people the waiter counted before the first « Valider » live in the cart only, and a guest who orders from the QR code creates the order without them: they are kept (and so is the
		// question about them, if it is open), as the beeper handed to the guest is, and the group the waiter is on when the server does not name one
		const kept = {
			covers: cartStore.restaurantCovers,
			coversAsk: cartStore.coversAsk,
			beeper: cartStore.restaurantBeeper,
			beeperAsk: cartStore.beeperAsk,
			note: cartStore.restaurantNote,
			// And the lines he has not sent yet: a guest who orders while the waiter types took them off the screen (24.12.2026)
			lines: takeUnsentLines(cartStore.invoiceItems),
		}
		await cartStore.clearCart()
		cartStore.setRestaurantTable(table)
		// replaceAllItems and not addItem, which merged distinct lines: two identical dishes with different options stay two lines
		cartStore.replaceAllItems(order.items)
		cartStore.setRestaurantCovers(order.covers ?? kept.covers)
		cartStore.coversAsk = kept.coversAsk
		cartStore.setRestaurantBeeper(order.beeper ?? kept.beeper)
		cartStore.beeperAsk = kept.beeperAsk
		// The order read back is what the kitchen has now: a removal is measured against it (03.11.2026)
		cartStore.rememberSentLines()
		keepTheNotesOfTheOrder(cartStore, order, kept.note)
		cartStore.$patch({
			currentDraftId: order.name,
			hasUnsentChanges: false,
			guestPaidAmount: order.paid_amount || 0,
			guestTipAmount: order.tip_total || 0,
			kdsStatus: order.kds_status || "Pending",
		})
		// The customer by his name, as a table opens (neoffice-maintenance#2163)
		if (order.customer) cartStore.setCustomer(customerOfTheOrder(order))
		// What the cart has read of the order now, for its next save (utils/sharedOrder.js), and the waiter's own lines after the guest's
		cartStore.rememberTheOrderRead(order)
		putUnsentLinesBack(cartStore, kept.lines)
	}

	const onGuestUpdate = (e) => {
		const table = cartStore.restaurantTable?.name
		if (table && e.detail?.table === table) heard(table)
	}
	window.addEventListener("pos:guest-order-update", onGuestUpdate)

	let stopFollowing = null
	watch(
		() => cartStore.restaurantTable?.name,
		(table) => {
			stopFollowing?.()
			stopFollowing = table ? followLiveReading({ socket: window.frappe?.realtime, events: [], read: () => readAgain(false), everyMs: EVERY_MS }) : null
		},
		{ immediate: true },
	)

	// The page is drawn again when the words of the till arrive: the one that leaves must not go on listening, or each order was read twice into the same cart (25.12.2026)
	onUnmounted(() => {
		clearTimeout(timer)
		stopFollowing?.()
		window.removeEventListener("pos:guest-order-update", onGuestUpdate)
	})
}
