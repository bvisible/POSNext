//// Neoffice — added file (no upstream equivalent). A ticket that leaves in one tap gives its place to the next one in the same instant (24.12.2026, the bar in one tap). Whoever taps twice out of
//// habit, as two steps asked until then, would hand over that next ticket too, and nobody would pour its drinks: for a moment, the tickets take no tap.

/** Longer than a double tap, shorter than the time it takes to read the ticket that has come up. */
export const STILL_FOR_MS = 600

let last = { at: Number.NEGATIVE_INFINITY, ticket: null }

/** A ticket has just left under the finger: none takes a tap for a moment. */
export function aTicketLeft() {
	last = { at: performance.now(), ticket: null }
}

/**
 * The button of a ticket has just changed its word under the finger (25.12.2026, the steps of a station): the second tap of the same habit would skip the step it says now. That ticket alone takes
 * none, the cook goes on with the others.
 */
export function aButtonChanged(ticket) {
	last = { at: performance.now(), ticket }
}

/** Whether a tap is too soon to be meant for the ticket it falls on: by the moment the finger came down, which a busy tablet hears of late (25.12.2026). */
export function fallsOnTheNextTicket(tap, ticket) {
	return (last.ticket === null || last.ticket === ticket) && (tap?.timeStamp || performance.now()) - last.at < STILL_FOR_MS
}
