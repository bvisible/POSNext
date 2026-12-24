//// Neoffice — added file (no upstream equivalent). The bill of a table is read again when Pay is pressed (24.12.2026). A table may stay open on a pad for ten minutes while another waiter
//// adds a coffee: the payment is refused then (pos_next/restaurant/shared_orders.py), but a card terminal charges from the payment window, before the payment is saved. So the order is
//// asked for first, and the guest is shown the right bill before any money moves.
import { noteToReadAgain } from "@/composables/useOpenTable"
import { call } from "@/utils/apiWrapper"
import { putUnsentLinesBack, takeUnsentLines } from "@/utils/keepUnsentLines"
import { othersChanged, rowsRead, whatOthersChanged } from "@/utils/sharedOrder"

// How long Pay waits for the server: past it the window opens, and the payment is checked when it is saved
const WAIT_AT_MOST_MS = 2500
const NO_ANSWER = Symbol("no answer")

/**
 * @param {Object} deps
 * @param {Object} deps.cartStore - The till's cart
 * @param {(table: Object, note: Object) => Promise<boolean>} deps.openTable - Reads a table into the cart (composables/useOpenTable)
 * @param {() => Promise<boolean>} deps.saveChanges - Saves what this waiter changed of the lines already sent, joined to what the others did; it says itself what failed. The sale he
 *   corrects stays on the cart it empties
 * @param {() => Promise} deps.orderGone - The order of the table was paid, cancelled or moved at another device
 * @param {(text: string) => void} deps.say - Tells the waiter
 * @param {number} [deps.waitAtMost]
 */
export function useBillCheck({ cartStore, openTable, saveChanges, orderGone, say, waitAtMost = WAIT_AT_MOST_MS }) {
	/** The table read again with everything of this waiter: his dishes not sent stay in the cart, his changes on a dish already sent are saved first (the reading would drop them). */
	async function readAgain() {
		const table = cartStore.restaurantTable
		const note = noteToReadAgain(cartStore)
		const kept = takeUnsentLines(cartStore.invoiceItems)
		// An order that waits on this device is a change of his from its first line on (utils/offline/ordersToSend.js)
		if ((cartStore.keptOrder || cartStore.changedSentLines.length || cartStore.removedSentLines.length) && !(await saveChanges())) return false
		if (!(await openTable(table, { ...note, stillCorrects: true }))) {
			// Saved, his order has left the cart: he corrects nothing any more
			if (!cartStore.restaurantTable) cartStore.corrects(null)
			return false
		}
		putUnsentLinesBack(cartStore, kept)
		return true
	}

	/** @returns {Promise<"same"|"changed"|"gone">} `changed`: the cart holds the right bill now; `gone`: there is no bill to pay here for now */
	async function checkTheBill() {
		const read = cartStore.orderRead
		const table = cartStore.restaurantTable
		if (!read || !table?.name || !cartStore.currentDraftId) return "same"
		const order = await Promise.race([
			call("pos_next.api.restaurant.get_table_order", { table_name: table.name, ...noteToReadAgain(cartStore) }).catch(() => NO_ANSWER),
			new Promise((resolve) => setTimeout(resolve, waitAtMost, NO_ANSWER)),
		])
		if (order === NO_ANSWER) return "same"
		if (!(order?.notes || []).some((note) => note.name === cartStore.currentDraftId) || order.name !== cartStore.currentDraftId) {
			await orderGone()
			return "gone"
		}
		if (!rowsRead(order)) return "same"
		const changed = whatOthersChanged(read.rows, order.items, cartStore.invoiceItems)
		const said = othersChanged({ changed_elsewhere: changed }, __)
		const paidByAGuest = Math.abs((order.paid_amount || 0) - (cartStore.guestPaidAmount || 0)) >= 0.005
		if (!said && !paidByAGuest) return "same"
		const right = await readAgain()
		say(said || __("A guest has paid a part of this bill meanwhile."))
		return right ? "changed" : "gone"
	}

	return { checkTheBill }
}
