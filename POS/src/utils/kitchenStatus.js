//// Neoffice — added file (no upstream equivalent). The label of a kitchen status (NeoResto lot 1, task 9).
//// An order and each dish on it go Pending, Preparing, Ready, Delivered (`kds_status` of the Sales Invoice and of its
//// items). The values are stored in English and never translated: the server, the kitchen display and the runner
//// compare them. Only what is DISPLAYED is translated, here, under a context of its own. "Pending", "Ready" and
//// "Delivered" are common words that every other app of the site translates for its own sense (an expense waiting to
//// sync, a printer that is ready), and the app loaded last wins Frappe's merged dictionary: the context keeps the
//// kitchen's sense apart without touching anyone else's word.
////
//// Neoffice — a BADGE says the state, a BUTTON says the action (task 38a-1, ruling 113). The two shared their words
//// ("Start" on the button, "Ready" on both) and « En attente » was the French of two different states, so a cook read
//// « Prêt » on a dish that was still to be carried to the table. The states keep the context « Kitchen order status » and
//// say what the dish IS: Retenu (held back by the waiter), En attente (to start), En préparation, À livrer (ready at
//// the pass), Livré. The actions have their own words under « Kitchen action » and say what the cook DOES: Commencer,
//// C'est prêt, Livrer (Remettre for a takeaway). A word is never used for both, in any context.

/**
 * The label of a kitchen STATE, in the user's language: what a badge or a filter says.
 *
 * One literal `__()` per word: the catalogue extraction reads the msgid and its context from the source, it cannot
 * follow a variable. Another status (Cleaning, say) keeps the plain word the till already translates.
 *
 * @param {string} status - A `kds_status` value
 * @param {{ takeaway?: boolean, board?: boolean }} [options] - A takeaway order that is ready is « to hand over », not « to deliver »
 * @returns {string} The label to show ("" for no status). `board`: the kitchen board's word for a dish not started, « To do »
 */
export function kitchenStatusLabel(status, { takeaway = false, board = false } = {}) {
	// A takeaway is handed over across a counter, it is not carried to a table
	if (takeaway && status === "Ready")
		return __("To hand over", null, "Kitchen order status")
	//// Neoffice — on the kitchen's board the first band and the badge of its tickets say « To do » (Daniel, 01.11: « À faire »): « Pending » stays what the till and the takeaway list call a dish not started, and
	//// « waiting » is what the waiter holds back (« en attente » on the table list), a word the kitchen must not share
	if (board && status === "Pending")
		return __("To do", null, "Kitchen order status")
	switch (status) {
		case "Waiting":
			return __("Waiting", null, "Kitchen order status")
		case "Pending":
			return __("Pending", null, "Kitchen order status")
		case "Preparing":
			return __("Preparing", null, "Kitchen order status")
		case "Ready":
			return __("Ready", null, "Kitchen order status")
		case "Delivered":
			return __("Delivered", null, "Kitchen order status")
		default:
			return status ? __(status) : ""
	}
}

/**
 * The label of a kitchen ACTION, in the user's language: what a button says.
 *
 * - `start`: begin cooking (a ticket whose dishes are all Pending)
 * - `ready`: the dish is done and goes to the pass (the last action of a kitchen with a runner)
 * - `deliver`: the plate leaves for the table (the last action of a kitchen with no runner; « Remettre » for a takeaway)
 * - `recall`: a dish that waits at the pass goes back to preparation (the list of what waits for the runner)
 * - `to-do`: a ticket that blinks is seen and left to do
 * - `hand-on`: the dish is done here and goes on to the next station (`station`: its name; 25.12.2026)
 * - `step-back`: a dish in progress goes back to the step before (`step`: its name)
 *
 * @param {"start"|"ready"|"deliver"|"recall"|"to-do"|"undo-start"|"hand-on"|"step-back"} action
 * @param {{ takeaway?: boolean, station?: string, step?: string }} [options]
 * @returns {string} The label to show ("" for an action this file does not know)
 */
export function kitchenActionLabel(action, { takeaway = false, station = "", step = "" } = {}) {
	switch (action) {
		case "start":
			return __("Start cooking", null, "Kitchen action")
		case "ready":
			return __("Mark ready", null, "Kitchen action")
		case "deliver":
			return takeaway
				? __("Hand over", null, "Kitchen action")
				: __("Deliver", null, "Kitchen action")
		case "recall":
			return __("Recall to preparation", null, "Kitchen action")
		//// Neoffice — the cook has seen the ticket of a table that ordered its next course and leaves it to do (Daniel, 01.11: « quand il clignote on a les 2 choix directement »): it stops blinking and stays in the band « To do »
		case "to-do":
			return __("To do", null, "Kitchen action")
		//// Neoffice — a dish being prepared put back to « to start » (the way back of its menu, Daniel 01.11)
		case "undo-start":
			return __("Undo start", null, "Kitchen action")
		case "hand-on":
			return __("To {0}", [station], "Kitchen action")
		case "step-back":
			return __("Back to {0}", [step], "Kitchen action")
		default:
			return ""
	}
}

/** The name of a step of a station: the kitchen's own word for the usual one, which has no name to give, in the language of each; the others as the restaurant named them. */
export const kitchenStepLabel = (step) => (!step || step === "Preparing" ? kitchenStatusLabel("Preparing") : step)
