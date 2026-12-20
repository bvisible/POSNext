//// Neoffice — added file (no upstream equivalent). The list of the tickets of a session, searched and filtered in the till (14.12.2026).
//// The server gives every ticket of the sessions asked for (pos_next.api.shift_tickets.get_shift_tickets); a session holds a few hundred
//// at most, so what a person types in the search box or picks in a filter is answered here, at once, with no call.

// « 45 », « 45,50 », « 45.5 »: what a person types to find an amount
const NUMBER = /^\d+([.,]\d*)?$/;

function amountTexts(ticket) {
	const amounts = [ticket.total, ticket.tips, ...(ticket.payments || []).map((p) => p.amount)];
	return amounts
		.filter((amount) => amount !== undefined && amount !== null)
		.map((amount) => Number(amount).toFixed(2));
}

//// Neoffice — the date a closing window shows (20.12.2026): day, month, year as the Swiss write it, whatever the language of the till, so that
//// what a person types to find a day (« 20.12 ») is what they read in the column.
export function formatTicketDate(iso) {
	const parts = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
	return parts ? `${parts[3]}.${parts[2]}.${parts[1]}` : "";
}

// Everything a person may look a ticket up by, in one lower-case text per kind, so a word is looked up in the words and a number in the numbers
function haystacks(ticket) {
	return {
		words: [
			ticket.name,
			ticket.customer,
			ticket.table,
			ticket.cashier,
			ticket.date,
			formatTicketDate(ticket.date),
			ticket.return_against,
			...(ticket.payments || []).map((p) => p.mode_of_payment),
		]
			.filter(Boolean)
			.join(" ")
			.toLowerCase(),
		time: String(ticket.time || ""),
		amounts: amountTexts(ticket),
	};
}

// A search is several words, each of which a ticket must hold (time « 14:3 », amount « 45 », number, customer, table, cashier, mode…)
function matchesToken(stack, token) {
	if (stack.words.includes(token) || stack.time.includes(token)) return true;
	if (NUMBER.test(token)) {
		const amount = token.replace(",", ".");
		return stack.amounts.some((text) => text.includes(amount));
	}
	return false;
}

export function matchesSearch(ticket, term) {
	const tokens = String(term || "")
		.toLowerCase()
		.split(/\s+/)
		.filter(Boolean);
	if (!tokens.length) return true;
	const stack = haystacks(ticket);
	return tokens.every((token) => matchesToken(stack, token));
}

// A ticket is of a payment mode when one of its payments is
export function hasMode(ticket, mode) {
	return (ticket.payments || []).some((payment) => payment.mode_of_payment === mode);
}

// filters: { term, mode (a payment mode or ""), user (a cashier's user or ""), date (a day, « 2026-12-20 », or "") }
export function filterTickets(tickets, filters = {}) {
	const { term = "", mode = "", user = "", date = "" } = filters;
	return (tickets || []).filter(
		(ticket) =>
			(!user || ticket.user === user) &&
			(!date || ticket.date === date) &&
			(!mode || hasMode(ticket, mode)) &&
			matchesSearch(ticket, term)
	);
}

// What the list in front of the person adds up to: the tickets, their total, and what each payment mode took in them
export function summarize(tickets) {
	const byMode = {};
	let total = 0;
	let tips = 0;
	for (const ticket of tickets || []) {
		total += Number(ticket.total) || 0;
		tips += Number(ticket.tips) || 0;
		for (const payment of ticket.payments || []) {
			byMode[payment.mode_of_payment] =
				(byMode[payment.mode_of_payment] || 0) + (Number(payment.amount) || 0);
		}
	}
	const round = (value) => Math.round(value * 100) / 100;
	return {
		count: (tickets || []).length,
		total: round(total),
		tips: round(tips),
		byMode: Object.fromEntries(
			Object.entries(byMode).map(([mode, amount]) => [mode, round(amount)])
		),
	};
}

// The days the tickets were sold on, each once, the newest first: what the day filter offers
export function daysOf(tickets) {
	return [...new Set((tickets || []).map((ticket) => ticket.date).filter(Boolean))].sort().reverse();
}

// The first and the last day of a list, « from » and « to » being the same day for one day
export function dateRange(tickets) {
	const days = daysOf(tickets);
	return { from: days.at(-1) || "", to: days[0] || "" };
}

// Oldest to newest: the day, the time, then the number (two tickets of the same minute come out in the order they were sold)
function chrono(a, b) {
	return (
		String(a.date || "").localeCompare(String(b.date || "")) ||
		String(a.time || "").localeCompare(String(b.time || "")) ||
		String(a.name || "").localeCompare(String(b.name || ""), undefined, { numeric: true })
	);
}

const PRIMARY = {
	date: chrono,
	number: (a, b) => String(a.name || "").localeCompare(String(b.name || ""), undefined, { numeric: true }),
	cashier: (a, b) => String(a.cashier || "").localeCompare(String(b.cashier || "")),
	total: (a, b) => (Number(a.total) || 0) - (Number(b.total) || 0),
};

// { key: "date" | "number" | "cashier" | "total", dir: "desc" | "asc" }: newest first by default; inside a column the newest ticket comes first
export function sortTickets(tickets, { key = "date", dir = "desc" } = {}) {
	const primary = PRIMARY[key] || chrono;
	const sign = dir === "asc" ? 1 : -1;
	return [...(tickets || [])].sort((a, b) => sign * primary(a, b) || -chrono(a, b));
}
