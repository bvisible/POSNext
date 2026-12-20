//// Neoffice — added file (no upstream equivalent). The correction of a ticket's payments, worked out in the till (14.12.2026).
//// A cashier changes how a ticket of their own session was paid, and a till manager any session's (a card terminal that is not wired to the till, a mode chosen by mistake): the ticket is
//// cancelled and sold again with the modes typed here (pos_next.api.ticket_correction.correct_ticket). The server checks everything again;
//// this only tells the person, as they type, whether what they typed can be sent, and what is missing.

import { parseError } from "./errorHandler";

// What a refused call says: the server's own sentence when it gave one (it says what is refused and why), else the caller's words.
// frappe-ui's error carries the method and the exception's name as its `message`: that is no sentence for a person.
export function failureSentence(failure, fallback) {
	const said =
		(Array.isArray(failure?.messages) && failure.messages.some(Boolean)) ||
		Boolean(failure?._server_messages);
	return said ? parseError(failure).message : fallback;
}

const cents = (value) => Math.round((Number(value) || 0) * 100);
const money = (centsValue) => centsValue / 100;

// What each mode took, merged by mode (a ticket paid twice in the same mode is one line), in the order the modes first appear
function merged(rows) {
	const byMode = new Map();
	for (const row of rows || []) {
		if (!row?.mode_of_payment) continue;
		byMode.set(
			row.mode_of_payment,
			(byMode.get(row.mode_of_payment) || 0) + cents(row.amount)
		);
	}
	return byMode;
}

// The lines to start from: what the ticket took, one line per mode
export function startingRows(ticket) {
	return [...merged(ticket?.payments)].map(([mode_of_payment, amount]) => ({
		mode_of_payment,
		amount: money(amount),
	}));
}

// The modes a line may be set to: the till's ordinary modes, plus the ones the ticket already holds, so that its own line always shows
export function modesFor(ticket, modes) {
	const names = new Set(modes || []);
	for (const payment of ticket?.payments || []) names.add(payment.mode_of_payment);
	return [...names];
}

// Where the typed lines stand against the ticket
export function correctionState(ticket, rows) {
	const paid = [...merged(ticket?.payments).values()].reduce((sum, amount) => sum + amount, 0);
	const typed = (rows || []).filter((row) => row.mode_of_payment || Number(row.amount));
	const complete = typed.every((row) => row.mode_of_payment && cents(row.amount) > 0);
	const entered = typed.reduce((sum, row) => sum + cents(row.amount), 0);
	const before = merged(ticket?.payments);
	const after = merged(typed);
	const changed =
		before.size !== after.size ||
		[...after].some(([mode, amount]) => before.get(mode) !== amount);
	const difference = entered - paid;
	return {
		paid: money(paid),
		entered: money(entered),
		// below zero: money still to place; above zero: too much was typed
		difference: money(difference),
		complete: typed.length > 0 && complete,
		changed,
		valid: typed.length > 0 && complete && difference === 0 && changed,
	};
}

// What is sent: one line per mode, the amounts to the cent
export function payloadOf(rows) {
	return [...merged((rows || []).filter((row) => cents(row.amount) > 0))].map(
		([mode_of_payment, amount]) => ({ mode_of_payment, amount: money(amount) })
	);
}

// The line to add: the first mode not yet in use, with what is left to place (nothing when nothing is left)
export function nextRow(ticket, rows, modes) {
	const used = new Set((rows || []).map((row) => row.mode_of_payment));
	const mode = modesFor(ticket, modes).find((name) => !used.has(name)) || "";
	const left = correctionState(ticket, rows).difference;
	return { mode_of_payment: mode, amount: left < 0 ? Math.abs(left) : 0 };
}
