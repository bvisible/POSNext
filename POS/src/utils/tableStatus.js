//// Neoffice — added file (no upstream equivalent). What the status of a table says about tapping it (NeoResto lot 1, Daniel, 01.11). Tapping a table opens its order (composables/useOpenTable); a table that has been
//// paid or is being cleaned has no order to load, and the cashier decides what happens to it instead (the payment summary, the cleaning). The floor's list and the notice of a guest's order share this rule.

/** Whether tapping a table does not open its order but brings up what the cashier decides for it (it has been paid, or it is being cleaned). */
export const tableNeedsCleaning = (table) => table?.status === "Paid" || table?.status === "Cleaning"

//// Neoffice — a table whose bill is settled while dishes or drinks are still to serve is Occupied with no open order, and the floor tells it is paid (order_summary.paid; the product owner, 08.11.2026: paying must not empty a table that
//// has not been served). Tapping it shows what was paid and what is left, where the waiter orders again on the table or frees it, instead of opening a new order under the plates.
/** Whether a table is paid but still holds dishes to serve. */
export const tableIsPaidAtService = (table) => table?.status === "Occupied" && table?.order_summary?.paid === true

//// Neoffice — the bills of the table were paid on this device while the network was cut, and their sales have not left: the floor was read before (24.12.2026). The next guests can sit down and order.
/**
 * Whether every group the floor knows at a table was paid here.
 *
 * @param {{ name: string, status?: string, order_summary?: { notes_count?: number }|null }} table
 * @param {Array<{ table: string, cart: { currentDraftId: string|null } }>} paid - The orders paid on this device whose sale is still on it (utils/offline/ordersToSend.js)
 */
export function tableIsPaidHere(table, paid) {
	const here = paid.filter((order) => order.table === table.name)
	const groups = (table.status === "Occupied" && table.order_summary?.notes_count) || 0
	return here.length > 0 && here.filter((order) => order.cart.currentDraftId).length >= groups
}
