//// Neoffice — added file (no upstream equivalent). The correction of how a ticket was paid, offered from the invoice history (asked on
//// 2026-12-27): the person who sees the mistake right after the sale does not wait for the closing. The two windows that list the history
//// (InvoiceHistoryDialog.vue and the history tab of InvoiceManagement.vue) share this state, CorrectPaymentButton.vue and HistoryCorrection.vue;
//// the correction itself is the closing's (TicketCorrectionDialog.vue, pos_next.api.ticket_correction). `getProfile()` names the till.
import { ref } from "vue";
import { call } from "@/utils/apiWrapper";
import { logger } from "@/utils/logger";
import { isOffline } from "@/utils/offline/offlineState";

const log = logger.create("HistoryCorrections");
const NOTHING = { can_correct: false, modes: [], tickets: {} };
// What the server reads in one call (ticket_correction.HISTORY_PAGE)
const PAGE = 100;

// `onRefused`: the server refused a ticket the list still offered (another manager corrected it a moment ago): the window reads its list again.
export function useHistoryCorrections(getProfile, { onCorrected = () => {}, onRefused = () => {} } = {}) {
	// { can_correct, modes, tickets: { number: { name, time, correctable, why_not, payments } } }
	const answer = ref(NOTHING);
	const picked = ref(null);
	const showCorrection = ref(false);
	// What the last correction did, or why the ticket tapped is not corrected
	const done = ref("");
	const whyNot = ref("");

	// Asks for the rows of the history just read. A return and a draft have nothing to correct: they are not asked about.
	async function ask(invoices) {
		const names = invoices
			.filter((invoice) => invoice.docstatus === 1 && !invoice.is_return)
			.map((invoice) => invoice.name)
			.slice(0, PAGE);
		if (!names.length || !getProfile() || isOffline()) return;
		try {
			const response = await call("pos_next.api.ticket_correction.corrections_of_the_history", {
				pos_profile: getProfile(),
				invoices: JSON.stringify(names),
			});
			const said = response?.message ?? response;
			if (!said?.tickets) return;
			answer.value = { ...said, tickets: { ...answer.value.tickets, ...said.tickets } };
		} catch (error) {
			// The history stays what it always was: read, printed, returned
			log.warn("The history does not say which tickets can be corrected:", error);
		}
	}

	const ticketOf = (invoice) =>
		(answer.value.can_correct && invoice.docstatus === 1 && answer.value.tickets[invoice.name]) || null;

	function correct(ticket) {
		done.value = "";
		whyNot.value = "";
		if (!ticket.correctable) {
			whyNot.value = ticket.why_not;
			return;
		}
		picked.value = ticket;
		showCorrection.value = true;
	}

	function sold(result) {
		done.value = __("Ticket {0} was cancelled and sold again as {1}.", [result.cancelled, result.corrected]);
		const { [result.cancelled]: _gone, ...tickets } = answer.value.tickets;
		answer.value = { ...answer.value, tickets };
		onCorrected(result);
	}

	// The window closes: what it said belongs to the ticket of a moment ago
	function forget() {
		answer.value = NOTHING;
		picked.value = null;
		showCorrection.value = false;
		done.value = "";
		whyNot.value = "";
	}

	return { answer, picked, showCorrection, done, whyNot, ask, ticketOf, correct, sold, refused: () => onRefused(), forget };
}
