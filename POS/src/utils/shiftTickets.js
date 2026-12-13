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

// Everything a person may look a ticket up by, in one lower-case text per kind, so a word is looked up in the words and a number in the numbers
function haystacks(ticket) {
	return {
		words: [
			ticket.name,
			ticket.customer,
			ticket.table,
			ticket.cashier,
			ticket.date,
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

// filters: { term, mode (a payment mode or ""), user (a cashier's user or "") }
export function filterTickets(tickets, filters = {}) {
	const { term = "", mode = "", user = "" } = filters;
	return (tickets || []).filter(
		(ticket) =>
			(!user || ticket.user === user) &&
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
