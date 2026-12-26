//// Neoffice — added file (no upstream equivalent). What the window of a failed sync says and offers of what did not leave (26.12.2026). « Sync » sends all that waits on the device, what a colleague wrote
//// down too: the site refuses that one to another cashier, and the window then offered her « Delete Expense ». It is the colleague's to delete, or a till manager's (deleteOfflineExpense, utils/offline/sync.js).
import { useRestaurantStore } from "@/stores/restaurant";

/**
 * @param {{invoiceId?: number, expenseId?: number, aColleagues?: boolean}} failed - what did not leave, as the queues say it
 * @param {string} label - what names it for the person
 * @param {string} words - why, as the site says it
 * @returns {{message: string, data: {failedInvoiceId?: number, failedExpenseId?: number}}} `data` without an id: the window offers no deletion
 */
export function syncFailure(failed, label, words) {
	const keptForItsCashier = Boolean(failed.aColleagues) && !useRestaurantStore().can?.manage_till_settings;
	return {
		message: keptForItsCashier
			? `${words}\n\n${__("Only the cashier who wrote it down or a till manager can send it or delete it.")}`
			: __("Failed to sync {0}\n\n{1}\n\nYou can review or remove it from the offline queue if needed.", [label, words]),
		data: { failedInvoiceId: failed.invoiceId, failedExpenseId: keptForItsCashier ? undefined : failed.expenseId },
	};
}
