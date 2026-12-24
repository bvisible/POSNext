//// Neoffice — added file (no upstream equivalent). A sale paid with the notes of another currency (asked on 2026-12-21): what is asked in that
//// currency, what the notes handed over are worth, and what goes back in the company's money. The server checks the same
//// (pos_next/currency_payments.py): the rate is one the session had, the worth is notes × rate to the 5 centimes. Every amount is in CENTS of its
//// own currency; a rate is what one unit of the other currency is worth in the company's.
import { CASH_GRID, cashChange } from "@/utils/cashTender";

// Notes only, never a coin: a bank takes the notes of another currency back, not its coins (asked on 2026-12-22)
const NOTES = {
	EUR: [500, 1000, 2000, 5000, 10000, 20000],
	USD: [100, 500, 1000, 2000, 5000, 10000],
	GBP: [500, 1000, 2000, 5000],
};
const ROUND_STEPS = [500, 1000, 5000, 10000];
const MAX_ROUND = 3;

const cents = (value) => Math.round(Number((Number(value) * 100).toFixed(4)));

/** The notes of a currency; another one than those above is taken in round tens and up. */
export function notesOf(currency) {
	return NOTES[currency] || [1000, 2000, 5000, 10000];
}

/** Whether the notes of this currency are known by name: only then a drawer is counted note by note (2026-12-23). */
export const hasKnownNotes = (currency) => currency in NOTES;

/** Whether an amount can be handed over with these notes: 22 € cannot, 25 € can. */
export function isInNotes(handed, currency) {
	return handed > 0 && handed % notesOf(currency)[0] === 0;
}

/** What is asked in the other currency: rounded UP to 5 cents, so that it always covers what is owed. */
export function dueInCurrency(due, rate) {
	if (!(rate > 0) || !(due > 0)) return 0;
	return Math.ceil(Number((due / rate / CASH_GRID).toFixed(6))) * CASH_GRID;
}

/**
 * What the notes are worth in the company's money, to the 5 centimes it is given back in. Notes that cover what is owed are never worth less
 * than it: an owed amount off the 5-centime grid (12.51) would leave a centime unpaid.
 */
export function worthOf(handed, rate, due = 0) {
	if (!(rate > 0) || !(handed > 0)) return 0;
	const exact = Number((handed * rate).toFixed(4));
	const worth = Math.round(exact / CASH_GRID) * CASH_GRID;
	return exact >= due ? Math.max(worth, due) : Math.min(worth, due);
}

/** The amounts above what is asked that two notes or more make (15, 65): one that is a single note stands on the tray already. */
export function roundsInNotes(asked, currency, { withNotes = false } = {}) {
	const notes = notesOf(currency);
	const steps = ROUND_STEPS.filter((step) => step >= notes[0]);
	return [...new Set(steps.map((step) => Math.ceil(asked / step) * step))]
		.filter((amount) => amount > 0 && (withNotes || !notes.includes(amount)))
		.slice(0, MAX_ROUND);
}

/**
 * The payment the notes make, in the units the payment window counts in; null when there is nothing to take.
 * - `amount` is the worth of ALL the notes: they are in their drawer, whatever goes back;
 * - `change` is what goes back at once for a part of the ticket (the rest is still to pay): it leaves the francs now, so the window counts it
 *   off what was paid. For the whole ticket the window's own change says it, as for any cash.
 * Each taking of notes is a payment of its own, never added to the one before: the server checks each against its rate.
 * @param {object} p
 * @param {number} p.handed the notes, in cents of their currency
 * @param {number} p.due what is collected now, in cents of the company's money
 * @param {number} p.remaining what is left of the ticket
 * @param {{currency: string, symbol: string, rate: number}} p.foreign
 * @param {boolean} [p.keepsNoSurplus] the window books no surplus (exact amounts beside a card): the change is said on the payment
 */
export function notesPayment({ handed, due, remaining, foreign, keepsNoSurplus = false }) {
	if (!isInNotes(handed, foreign.currency) || !(foreign.rate > 0) || !(due > 0)) return null;
	const worth = worthOf(handed, foreign.rate, due);
	const change = cashChange(worth, due);
	const apart = due < remaining || keepsNoSurplus;
	return {
		amount: worth / 100,
		change: apart ? change / 100 : 0,
		drawer_currency: foreign.currency,
		drawer_amount: handed / 100,
		drawer_rate: foreign.rate,
		symbol: foreign.symbol,
	};
}

/** What already went back to the customer for the parts of a ticket, in the company's money. */
export function changeOfTheParts(entries) {
	return (entries || []).reduce((sum, entry) => sum + cents(entry.change || 0), 0) / 100;
}

/** The fields a payment carries to the server, nothing for the company's own money. */
export function notesFields(payment) {
	if (!payment?.drawer_currency) return {};
	const { drawer_currency, drawer_amount, drawer_rate } = payment;
	return { drawer_currency, drawer_amount, drawer_rate };
}

/** « Cash in euros · 20.00 € »: how a payment made with these notes is named in a list. */
export function sayNotes(entry) {
	if (!entry?.drawer_currency) return entry?.mode_of_payment || "";
	return `${entry.mode_of_payment} · ${Number(entry.drawer_amount).toFixed(2)}\u00a0${
		entry.symbol || entry.drawer_currency
	}`;
}
