//// Neoffice — added file (no upstream equivalent). What keeps a session open, in one place for every way to close one (25.12.2026): « Close Shift », « Sign out & close », and « Close & Open New » of the
//// opening window, which opened the closing without looking. An expense or a cash movement made without the network can no longer be booked once the session is closed, and the closing would count
//// neither. A new way to close a session asks here first.
import { useFormatters } from "@/composables/useFormatters";
import { useToast } from "@/composables/useToast";
import { usePOSSyncStore } from "@/stores/posSync";
import { useRestaurantStore } from "@/stores/restaurant";
import {
	canCloseShiftWithPendingCashMovements,
	countCashMovementsKeepingTheShiftOpen,
} from "@/utils/offline/cashMovements";
import { expensesOfColleagues, whoseExpensesWait } from "@/utils/offline/waitingForColleagues";
import { canCloseShiftWithPendingExpenses } from "@/utils/shiftGuards";

// The closing does not wait for the sales for ever
const LONG_ENOUGH_MS = 5000;

export function useClosingRule() {
	const { showError } = useToast();
	const { formatCurrency } = useFormatters();

	/**
	 * What keeps the closing shut, for the person in front of the till. A till manager can send or delete them all, and alone reads a name. Another cashier can deal with her own only: of a colleague's
	 * she reads who can, not that she has to delete it (26.12.2026). So she does of one that says nobody's name: a till manager's to delete (whoseExpense.js).
	 */
	async function whyTheExpensesKeepItShut() {
		const why = __(
			"Sync or delete pending offline expenses before closing this shift. Unsynced cash expenses cannot be booked after the shift is closed."
		);
		try {
			if (!useRestaurantStore().can?.manage_till_settings) {
				const { hers, theirs, nobodys } = await whoseExpensesWait();
				const whoCan = [];
				if (hers) whoCan.push(why);
				if (theirs)
					whoCan.push(
						__(
							"An expense of another cashier waits on this device: this shift cannot be closed yet. That cashier or a till manager can send it or delete it from « {0} ».",
							[__("POS Expense")]
						)
					);
				if (nobodys)
					whoCan.push(
						__(
							"This shift cannot be closed yet: an expense that waits on this device does not say who wrote it down. Sync it, or ask a till manager to delete it from « {0} ».",
							[__("POS Expense")]
						)
					);
				return whoCan.join(" ") || why;
			}
			const who = (await expensesOfColleagues()).map((one) => `${one.full_name} ${formatCurrency(one.amount)}`);
			if (!who.length) return why;
			return `${why} ${__("Waiting: {0}. A till manager can send them from « {1} ».", [who.join(", "), __("POS Expense")])}`;
		} catch {
			// Whose they are is a help, never a reason to refuse without a word
			return why;
		}
	}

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
			showError(await whyTheExpensesKeepItShut());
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
