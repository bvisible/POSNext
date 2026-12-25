//// Neoffice — added file (no upstream equivalent). Which cart lines have left for the kitchen (NeoResto lot 1, task
//// 22, fix round 1). A line is not sent yet while it has no kitchen status or is « Waiting » (held back by the waiter):
//// the kitchen dialog offers it, the Validate button counts it, the payment sends it. Every other status (Pending,
//// Preparing, Ready, Delivered) means the kitchen has it; the dialog and the cart already read it that way, this is the
//// same rule in one place for the code that adds a unit to a line.

/**
 * Whether a cart line has left for the kitchen: it has a kitchen status other than « Waiting ».
 *
 * @param {Object|null|undefined} line - A cart line
 * @returns {boolean}
 */
export function hasLeftForTheKitchen(line) {
	return Boolean(line?.kds_status) && line.kds_status !== "Waiting"
}

/**
 * Units taken out of a line the kitchen has (an option for one of three, a part offered, one paid by a loyalty card) are that dish, and no new send. Their line tells the site so, and which
 * row of the order they leave: the site took the first line of that dish, and the beer of the second round stood in the first at the bar, late by all the time between the two (25.12.2026).
 *
 * @param {Object} units - The line the units go on
 * @param {Object} line - The line they leave
 */
export function keepTheSendOf(units, line) {
	if (!hasLeftForTheKitchen(line)) return
	units._split_from_sent = true
	units._split_from_row = line._split_from_row || line.order_rows?.[0]
}

/**
 * Whether the table shows the kitchen's state on a line (« En préparation », « Prêt »…). A line of a station that works on paper alone shows none:
 * its cooks read a ticket and talk to the room, nobody marks anything on a screen, so a state would say « pending » for ever (Daniel, 02.11.2026:
 * « on n'a plus cette notion du tout affichée sur les tables »). « Waiting » is not the kitchen's: it is the waiter's own hold on a course, shown as ever.
 *
 * @param {Object|null|undefined} line - A cart line
 * @param {(station: string) => boolean} [isPaperOnly] - Whether a preparation station works on paper alone
 * @returns {boolean}
 */
export function showsKitchenState(line, isPaperOnly) {
	if (!line?.kds_status) return false
	if (line.kds_status === "Waiting") return true
	return !isPaperOnly?.(line.preparation_station)
}
