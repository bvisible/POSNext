//// Neoffice — added file (no upstream equivalent). Whose an expense that waits on the device is to delete, in one place for the queue, its two windows and the closing (26.12.2026). It is its cashier's, or a
//// till manager's (product owner, 26.12.2026). One written down before the queue kept who did it (25.12.2026) names nobody: anybody could call it hers, so it is a till manager's alone. Which one leaves by
//// itself is another question, and stays as it was: see `isMine` (sync.js).
//// A sale that waits follows the same rule (product owner, 26.12.2026): its cash is in the drawer, and nothing else says so. The queue keeps who made it since that day.
import { sessionUserId } from "./cashMovements";

/** Whether the person signed in wrote this expense down, or made this sale, herself. */
export const isHerOwn = (row) => Boolean(row?.user) && row.user === sessionUserId();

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

/**
 * The same of a sale that waits on the device.
 * @param {{user?: string|null}} row - a row of the queue of the sales
 * @returns {string} empty when it is hers
 */
export function whyNotHersToDeleteASale(row) {
	if (isHerOwn(row)) return "";
	return row.user
		? __("Only the cashier who made this sale or a till manager can delete it.")
		: __("This sale does not say who made it: only a till manager can delete it.");
}
