//// Neoffice — added file (no upstream equivalent). Leaving a table after a dish that had left for the kitchen was taken off the order (NeoResto lot 1, product owner, 03.11.2026: « Back » without « Send » dropped the
//// removal without a word, so the kitchen cooked the dish and the guest was billed for it). « Back » asks first, when it must, and says what each answer does:
//// - send the cancellation: the order is saved without the dish, which tells the kitchen (a ticket « cancelled » on paper, the dish off its screen); the till then leaves the table as it does after a send;
//// when the dish was the LAST one the order is cancelled as a whole instead (`emptied`: there is no line left to save);
//// - put the order back as it was: the table is read again, the dish is on it, and the waiter stays;
//// - stay: nothing changes.
//// The same way back drops the lines not sent yet without a word, on a tablet (Daniel, 03.11: the phone asked, the tablet did not): it asks too, « leave » or « stay », and names them in the question about a dish taken off.
//// The phone asks about them itself before it goes back, and says so (`unsentAsked`): the question is asked once.
//// The page hands over what only it knows how to do (`send`, `putBack`, `leave`): this file is the question and its answers.
import { computed, ref } from "vue"
import { linesNotSentYet, linesOfTheSavedOrder } from "@/utils/removedSentLines"

/**
 * @param {Object} options
 * @param {Object} options.cartStore - The till's cart (`removedSentLines`, `restaurantTable`, `isTakeaway`)
 * @param {() => Promise<boolean>} options.send - Saves the order without the dishes taken off and leaves the table; true when the kitchen has it
 * @param {() => Promise<void>} options.putBack - Reads the table's order again, as the kitchen has it
 * @param {() => void} options.leave - What « Back » did before: clears the cart, back to the floor
 */
export function useLeaveTable({ cartStore, send, putBack, leave }) {
	const asking = ref(false)
	const busy = ref(false)
	const removed = computed(() => cartStore.removedSentLines || [])
	// The dish taken off was the last one the saved order had: an order with no line cannot be saved, so the whole order is cancelled (Daniel, 03.11)
	const emptied = computed(() => linesOfTheSavedOrder(cartStore.invoiceItems).length === 0)
	// The lines the question names as lost: counted when the way back is pressed, 0 where the phone has just asked about them
	const unsentCount = ref(0)
	// The lines changed since they were sent (an option given afterwards, 24.12.2026): the way back loses the change, a cancellation saves it
	const changedCount = ref(0)
	// A takeaway has no table to read again: its order is put back only by leaving it as the kitchen has it, which the till cannot show
	const canPutBack = computed(() => Boolean(cartStore.restaurantTable) && !cartStore.isTakeaway)

	function requestLeave({ unsentAsked = false } = {}) {
		const unsent = unsentAsked ? 0 : linesNotSentYet(cartStore.invoiceItems).length
		const changed = unsentAsked ? 0 : (cartStore.changedSentLines || []).length
		if (removed.value.length === 0 && unsent === 0 && changed === 0) return leave()
		unsentCount.value = unsent
		changedCount.value = changed
		asking.value = true
	}

	// « Leave », after the question about the lines not sent: the way back as it was before there was a question
	function leaveAnyway() {
		asking.value = false
		leave()
	}

	async function sendCancellation() {
		if (busy.value) return
		busy.value = true
		try {
			// A cancellation that did not go keeps the question open: nothing is dropped
			if (await send()) asking.value = false
		} finally {
			busy.value = false
		}
	}

	async function putTheOrderBack() {
		if (busy.value) return
		busy.value = true
		try {
			await putBack()
			asking.value = false
		} finally {
			busy.value = false
		}
	}

	function stay() {
		if (busy.value) return
		asking.value = false
	}

	return { asking, busy, removed, emptied, unsentCount, changedCount, canPutBack, requestLeave, leaveAnyway, sendCancellation, putTheOrderBack, stay }
}
