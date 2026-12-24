//// Neoffice — added file (no upstream equivalent). The refund of a sale paid in another currency (asked on 2026-12-24): the rows of the refund
//// window, in the company's money or in that currency. The server says what the sale left of it (`_original_invoice.in_currency`,
//// pos_next/currency_payments.py `of_the_refund`) and checks what is sent. A row is worth its `amount`, in the company's money, whatever leaves the
//// drawer: the total of the refund is read as before. The row of the currency carries beside it what the customer gets: `drawer_amount`.
import { dueInCurrency, notesOf, rateSentence, worthOf } from "@/utils/currencyTender";

const cents = (value) => Math.round(Number((Number(value || 0) * 100).toFixed(4)));
const isNotes = (row) => Boolean(row.drawer_currency);

/**
 * What of a refund goes back in the currency, in its cents, and what that is worth; the rest goes back in the company's money.
 * At the rate of the ticket what is asked is what was paid (13.45 for 12.50), never more than the sale left in the drawer; a till without coins of
 * that currency gives whole notes only.
 * @param {number} due the refund, in cents of the company's money
 */
export function notesOfARefund(due, foreign) {
	const most = Math.min(due, cents(foreign.paid));
	const asked = Math.min(dueInCurrency(most, foreign.rate), cents(foreign.left));
	const smallest = notesOf(foreign.currency)[0];
	const notes = foreign.with_coins ? asked : Math.floor(asked / smallest) * smallest;
	return { notes, worth: notes > 0 ? Math.min(worthOf(notes, foreign.rate, most), most) : 0 };
}

const notesRow = (foreign, notes, worth) => ({
	mode_of_payment: foreign.mode_of_payment,
	amount: worth / 100,
	drawer_currency: foreign.currency,
	drawer_amount: notes / 100,
	drawer_rate: foreign.rate,
	symbol: foreign.symbol,
});

/** The rows with nothing in the currency: what was in it goes back to the till's cash, one row for both. */
export function inTheCompanysMoney(rows, foreign) {
	const at = rows.findIndex(isNotes);
	if (at < 0) return rows;
	const worth = cents(rows[at].amount);
	const home = rows.find((row) => row.mode_of_payment === foreign.home_mode);
	return rows
		.filter((row, index) => index !== at || !home)
		.map((row) => {
			if (row === home) return { ...row, amount: (cents(row.amount) + worth) / 100 };
			return isNotes(row)
				? { mode_of_payment: foreign.home_mode, amount: worth / 100 }
				: row;
		});
}

/** The rows with what the till's cash gives back turned into the currency, as much of it as may be. */
export function inTheCurrency(rows, foreign) {
	const home = inTheCompanysMoney(rows, foreign);
	const at = home.findIndex((row) => row.mode_of_payment === foreign.home_mode);
	if (at < 0) return home;
	const due = cents(home[at].amount);
	const { notes, worth } = notesOfARefund(due, foreign);
	if (!notes) return home;
	const rest = due > worth ? [{ ...home[at], amount: (due - worth) / 100 }] : [];
	return [...home.slice(0, at), notesRow(foreign, notes, worth), ...rest, ...home.slice(at + 1)];
}

/** Another amount typed in the row of the currency: it is worth what it is worth, and the till's cash gives the rest of the `total`. */
export function withNotes(rows, foreign, typed, total) {
	const at = rows.findIndex(isNotes);
	const notes = Math.max(0, cents(typed));
	const isHome = (row) => row.mode_of_payment === foreign.home_mode;
	const others = rows.reduce(
		(sum, row, index) => (index === at || isHome(row) ? sum : sum + cents(row.amount)),
		0
	);
	const due = Math.max(0, cents(total) - others);
	const exact = worthOf(notes, foreign.rate, due);
	// What was asked is rounded up to 5 cents: it is worth the refund, not a centime more
	const worth = notes <= dueInCurrency(due, foreign.rate) ? Math.min(exact, due) : exact;
	const row = notesRow(foreign, notes, worth);
	const rest = Math.max(0, due - worth) / 100;
	const next = rows.map((one, index) => {
		if (index === at) return row;
		return isHome(one) ? { ...one, amount: rest } : one;
	});
	if (rest && !next.some(isHome))
		next.splice(at + 1, 0, { mode_of_payment: foreign.home_mode, amount: rest });
	return next.filter((one) => !isHome(one) || one.amount > 0);
}

/** A row given back by another mode of payment. Taking the mode of the currency, or leaving it, turns the amounts. */
export function withMode(rows, foreign, index, mode) {
	const row = rows[index];
	if (!foreign || (mode !== foreign.mode_of_payment && !isNotes(row))) {
		return rows.map((one, at) => (at === index ? { ...one, mode_of_payment: mode } : one));
	}
	if (isNotes(row)) {
		if (mode === foreign.home_mode) return inTheCompanysMoney(rows, foreign);
		return rows.map((one, at) =>
			at === index ? { mode_of_payment: mode, amount: one.amount } : one
		);
	}
	return inTheCurrency(
		rows.map((one, at) =>
			at === index ? { ...one, mode_of_payment: foreign.home_mode } : one
		),
		foreign
	);
}

/** Whether this row may take the mode of the currency: no other row has it, and its amount makes at least a note. */
export function mayTakeTheCurrency(rows, foreign, index) {
	if (!foreign) return false;
	if (isNotes(rows[index])) return true;
	return !rows.some(isNotes) && notesOfARefund(cents(rows[index].amount), foreign).notes > 0;
}

const names = (code) => (code === "EUR" ? "euros" : code === "CHF" ? "francs" : "");

/** « in euros », « in francs », « in USD »: a sentence of its own for each, as a translator needs it. */
const refundIn = (code) =>
	({ euros: __("Refund in euros"), francs: __("Refund in francs") }[names(code)] ||
	__("Refund in {0}", [code]));
const paidIn = (code) =>
	({ euros: __("Paid in euros."), francs: __("Paid in francs.") }[names(code)] ||
	__("Paid in {0}.", [code]));
const restIn = (code) =>
	({
		euros: __("Notes only: the rest is given back in euros."),
		francs: __("Notes only: the rest is given back in francs."),
	}[names(code)] || __("Notes only: the rest is given back in {0}.", [code]));
const tooLittle = (note, code) =>
	({
		euros: __("Notes only: less than {0} is given back in euros.", [note]),
		francs: __("Notes only: less than {0} is given back in francs.", [note]),
	}[names(code)] || __("Notes only: less than {0} is given back in {1}.", [note, code]));

/**
 * The lines under the rows, and the other money the cashier may take instead.
 * @param {string} home the company's currency
 * @returns {{lines: string[], action: string, wanted: boolean}|null} `action` is "" when there is no choice
 */
export function sayTheRefund(rows, foreign, home) {
	if (!foreign) return null;
	const row = rows.find(isNotes);
	const cash = rows.find((one) => one.mode_of_payment === foreign.home_mode);
	const rate = rateSentence(foreign, home);
	if (row) {
		const due = cents(row.amount) + cents(cash?.amount);
		const withCoins = notesOfARefund(due, { ...foreign, with_coins: 1 }).notes;
		const notesOnly = !foreign.with_coins && cash && withCoins > cents(row.drawer_amount);
		return {
			lines: notesOnly
				? [restIn(home), __("Rate of the ticket: {0}", [rate])]
				: [
						__("{0} at the rate of the ticket: {1}", [
							`${Number(row.amount).toFixed(2)}\u00a0${home}`,
							rate,
						]),
				  ],
			action: refundIn(home),
			wanted: false,
		};
	}
	const lines = [paidIn(foreign.currency)];
	if (cash && cents(cash.amount) > 0) {
		if (notesOfARefund(cents(cash.amount), foreign).notes) {
			return { lines, action: refundIn(foreign.currency), wanted: true };
		}
		const note = `${(notesOf(foreign.currency)[0] / 100).toFixed(2)}\u00a0${foreign.symbol}`;
		lines.push(tooLittle(note, home));
	}
	return { lines, action: "", wanted: false };
}
