//// Neoffice — added file (no upstream equivalent). Whose what waits on the device is to delete, an expense, a sale or a cash movement, in one place for the queues, their windows and the closing (26.12.2026).
//// It is its cashier's, or a till manager's (product owner, 26.12.2026): the money is in the drawer or out of it, and nothing else says so. Which one leaves by itself is another question, and stays as
//// it was: see `isMine` (sync.js).
//// A row that names nobody was kept before its queue wrote who did it (25.12.2026 for an expense, 26.12.2026 for a sale): anybody could call it hers, so it is a till manager's. A sale or a movement of
//// the session its cashier still has open is hers all the same: a session has one cashier.
//// A sale is changed by the same people as it is deleted (product owner, 26.12.2026): another one takes its place then, and it is never sent nor shown again.
import { sessionUserId } from "./signedIn";

/** Whether the person signed in wrote this expense down, or made this sale or this movement, herself. */
export const isHerOwn = (row) => Boolean(row?.user) && row.user === sessionUserId();

/** Whether a row that names nobody was made on the session this person has open, as the device last heard of it (composables/useShift.js; without the network too). */
function madeOnHerOpenSession({ user, data }) {
	const session = data?.posa_pos_opening_shift || data?.pos_opening_shift;
	if (user || !session) return false;
	try {
		const open = JSON.parse(localStorage.getItem("pos_shift_data"))?.pos_opening_shift;
		return open?.name === session && Boolean(open.user) && open.user === sessionUserId();
	} catch {
		return false;
	}
}

/**
 * Why the person signed in may not delete it, in words that say who can. A till manager may: who asks for her knows it.
 * @param {{user?: string|null}} row - a row of the expense queue
 * @returns {string} empty when it is hers
 */
export function whyNotHersToDelete(row) {
	if (isHerOwn(row)) return "";
	return row.user
		? __("Only the cashier who wrote it down or a till manager can send it or delete it.")
		: __("This expense does not say who wrote it down: only a till manager can delete it.");
}

/** The same of a row of the queue of the sales, to change it and to delete it. */
export function whyNotHerSale(row) {
	if (isHerOwn(row) || madeOnHerOpenSession(row)) return "";
	return row.user
		? __("Only the cashier who made this sale or a till manager can change it or delete it.")
		: __("This sale does not say who made it: only a till manager can change it or delete it.");
}

/** The same of a row of the queue of the cash movements. */
export function whyNotHersToDeleteAMovement(row) {
	if (isHerOwn(row) || madeOnHerOpenSession(row)) return "";
	return row.user
		? __("Only the cashier who made this cash movement or a till manager can delete it.")
		: __("This cash movement does not say who made it: only a till manager can delete it.");
}
