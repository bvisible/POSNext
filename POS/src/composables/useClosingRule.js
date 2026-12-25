//// Neoffice — added file (no upstream equivalent). What keeps a session open, in one place for every way to close one (25.12.2026): « Close Shift », « Sign out & close », and « Close & Open New » of the
//// opening window, which opened the closing without looking. An expense or a cash movement made without the network can no longer be booked once the session is closed, and the closing would count
//// neither. A new way to close a session asks here first.
import { useToast } from "@/composables/useToast";
import { usePOSSyncStore } from "@/stores/posSync";
import {
	canCloseShiftWithPendingCashMovements,
	countCashMovementsKeepingTheShiftOpen,
} from "@/utils/offline/cashMovements";
import { canCloseShiftWithPendingExpenses } from "@/utils/shiftGuards";

// The closing does not wait for the sales for ever
const LONG_ENOUGH_MS = 5000;

export function useClosingRule() {
	const { showError } = useToast();

	/**
	 * Whether the closing of this session may open. When it may not, says why. Before it opens, the sales made without the network are sent: one booked afterwards is in none of its figures
	 * (24.12.2026). They keep nothing from closing: the window names those that stay (components/pos/ClosingStillOpen.vue).
	 * @param {string} openingShift - the session about to be closed: not always the one on screen, the opening window finds one left open the day before
	 * @returns {Promise<boolean>}
	 */
	async function readyToClose(openingShift) {
		const offlineStore = usePOSSyncStore();
		// Read from the queues: right after a sign-in, the store has not counted them yet
		await offlineStore.updatePendingCount();
		if (!canCloseShiftWithPendingExpenses(offlineStore.pendingExpensesCount)) {
			showError(
				__(
					"Sync or delete pending offline expenses before closing this shift. Unsynced cash expenses cannot be booked after the shift is closed."
				)
			);
			return false;
		}
		// The movements of that session, and of the person signed in: those the closing would not count (NeoResto lot 1, task 15)
		if (
			!canCloseShiftWithPendingCashMovements(
				await countCashMovementsKeepingTheShiftOpen(openingShift)
			)
		) {
			showError(
				__(
					"Sync or delete the cash movements waiting to be sent before closing this shift: the closing would not count them."
				)
			);
			return false;
		}
		if (!offlineStore.isOffline && offlineStore.hasPendingInvoices) {
			const longEnough = new Promise((resolve) => setTimeout(resolve, LONG_ENOUGH_MS));
			await Promise.race([offlineStore.syncAllPending().catch(() => {}), longEnough]);
		}
		return true;
	}

	return { readyToClose };
}
