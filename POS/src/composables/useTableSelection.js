//// Neoffice — added file (no upstream equivalent). Paying a PART of a restaurant table's ticket (asked on 2026-12-20, after the board of that day): the lines ticked at the
//// till move to a group of their own (« .1 »), which is then paid like any group of the table; what is not ticked stays on the group it was on. The move is the server's
//// (`move_lines_to_note`): it holds the lines already sent to the kitchen, which a save of the till never moves, and it takes their kitchen state along (nothing is sent
//// again, nothing is cancelled). Closing the payment window without paying sends the lines back to the group they came from, and deletes the group made for them; a reload
//// with the window open does the same at the next start (the cut is written to the device).
import { call } from "@/utils/apiWrapper"
import { linesNotSaved } from "@/utils/changedSentLines"
import { isNoAnswer } from "@/utils/noAnswer"
import { offlineState } from "@/utils/offline/offlineState"
import { tableCutLeftOnTheDevice } from "@/stores/posSelection"
import { picksForTheServer } from "@/utils/selectionPayment"

/** The words the server gave for a refusal, else the error's own. */
function wordsOf(error) {
	try {
		const messages = JSON.parse(error?._server_messages || "[]")
		const first = messages.length ? JSON.parse(messages[0]).message : ""
		if (first) return String(first).replace(/<[^>]*>/g, "")
	} catch {
		// Not the shape of a Frappe refusal: the error's own words below
	}
	return error?.message || ""
}

/**
 * @param {Object} deps
 * @param {Object} deps.cartStore - The cart store
 * @param {Object} deps.selectionStore - The selection store
 * @param {(table: Object, options: {note: number}) => Promise<boolean>} deps.openTable - Reads a group of the table into the cart
 * @param {(text: string) => void} deps.showError
 * @param {(text: string) => void} deps.showWarning
 */
export function useTableSelection({ cartStore, selectionStore, openTable, showError, showWarning }) {
	let busy = false
	// The ticks stay: the part is paid as it was chosen once the server is back (24.12.2026)
	const sayItNeedsTheNetwork = () => showWarning(__("Paying a part of the table needs the network. Take the whole bill, or wait until it is back."))

	/**
	 * The payment of a table's selection is about to open: the ticked lines move to a group of their own and that group is put in front of the waiter.
	 *
	 * @returns {Promise<boolean>} True when the payment window may open (the group is in the cart, or nothing was ticked and the whole group is paid);
	 *   false when the move failed (the cart is as it was, the waiter was told why)
	 */
	async function cutTheTicket() {
		if (busy) return false
		const table = cartStore.restaurantTable
		const invoice = cartStore.currentDraftId
		const { picks, everything } = picksForTheServer(cartStore.invoiceItems, (row) => selectionStore.pickedOf(row))
		// Nothing ticked, or every line ticked: the whole group is paid, as it always was
		if (!picks.length || everything || !table) {
			selectionStore.exit()
			return true
		}
		if (offlineState.isOffline) {
			sayItNeedsTheNetwork()
			return false
		}
		// A line added (or a sent dish taken off) since the circles were turned on is not on the server's order: the cut would leave it behind and the ticket read again would not have it
		if (!invoice || linesNotSaved(cartStore).length > 0 || (cartStore.removedSentLines || []).length > 0) {
			showWarning(__("Send the new lines to the kitchen first, then choose what to pay", null, "Cart"))
			return false
		}
		busy = true
		try {
			const answer = await call("pos_next.api.restaurant.move_lines_to_note", { invoice, picks })
			const moved = answer?.message ?? answer
			const opened = await openTable(table, { note: moved.note })
			if (!opened) {
				showError(__("Failed to open the group"))
				return false
			}
			selectionStore.startTableSplit({ invoice: moved.invoice, note: moved.note, fromNote: moved.from_note, table })
			selectionStore.exit()
			return true
		} catch (error) {
			if (isNoAnswer(error)) {
				sayItNeedsTheNetwork()
				return false
			}
			const words = wordsOf(error)
			showError(words || __("The lines could not be moved to a group of their own"))
			// The ticket may have changed under the circles (another till): read it again so that the next choice is made on what is there
			await openTable(table, { note: cartStore.restaurantNote }).catch(() => false)
			selectionStore.exit()
			return false
		} finally {
			busy = false
		}
	}

	/**
	 * The payment window closed with no payment: the lines go back to the group they came from, and the group made for them goes.
	 *
	 * @returns {Promise<void>}
	 */
	async function giveTheLinesBack() {
		const split = selectionStore.tableSplit
		selectionStore.finishTableSplit()
		if (!split) return
		try {
			await call("pos_next.api.restaurant.move_lines_to_note", { invoice: split.invoice, picks: "all", to_note: split.fromNote })
			await openTable(split.table, { note: split.fromNote })
		} catch (error) {
			showWarning(
				__("The lines stay on group .{0}: put them back by hand if you wish", [Math.max(Number(split.note) - 1, 0)]) +
					(wordsOf(error) ? ` (${wordsOf(error)})` : "")
			)
			await openTable(split.table, { note: split.note }).catch(() => false)
		}
	}

	/**
	 * The till starts again with the cut of a table written on the device: the page was reloaded with the payment window open. The ticked lines are on a group of
	 * their own that nobody is paying, so they go back to the group they came from, as if the window had been closed. When the payment had been sent they are left
	 * alone (the group may be booked, the server would refuse it), and the waiter is only told.
	 *
	 * @returns {Promise<{paying: boolean, note: number}|null>} What happened, for the waiter to be told, or null when there was nothing to do
	 */
	async function recoverTheCut() {
		const saved = tableCutLeftOnTheDevice()
		// A cut being paid on this very page is no reload
		if (!saved || selectionStore.tableSplit) return null
		if (saved.paying) {
			selectionStore.forgetTheTableCut()
			return { paying: true, note: saved.note }
		}
		try {
			await call("pos_next.api.restaurant.move_lines_to_note", { invoice: saved.invoice, picks: "all", to_note: saved.fromNote })
		} catch (error) {
			// Refused (the group is booked or gone): nothing is left to give back. No answer at all (offline): kept for the next start
			if (error?._server_messages || error?.exc_type) selectionStore.forgetTheTableCut()
			return null
		}
		selectionStore.forgetTheTableCut()
		return { paying: false, note: saved.fromNote }
	}

	return { cutTheTicket, giveTheLinesBack, recoverTheCut }
}
