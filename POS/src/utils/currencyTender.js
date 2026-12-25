//// Neoffice — added file (no upstream equivalent). A sale paid with the notes of another currency (asked on 2026-12-21): what is asked in that
//// currency, what the notes handed over are worth, and what goes back in the company's money. The server checks the same
//// (pos_next/currency_payments.py): the rate is one the session had, the worth is notes × rate to the 5 centimes. Every amount is in CENTS of its
//// own currency; a rate is what one unit of the other currency is worth in the company's.
//// A till may give the change in that currency (`givesChange`, asked on 2026-12-22): its coins are then taken too (2026-12-24), and what stays in
//// the drawer pays the sale.
import { sayMoney } from "@/utils/cashDrawers";
import { CASH_GRID, cashChange, cashTip } from "@/utils/cashTender";

// Notes only while the change is given in the company's money: a bank takes the notes of another currency back, not its coins (asked on 2026-12-22)
const NOTES = {
	EUR: [500, 1000, 2000, 5000, 10000, 20000],
	USD: [100, 500, 1000, 2000, 5000, 10000],
	GBP: [500, 1000, 2000, 5000],
};
// Its coins, down to the 5 cents an amount is asked to
const COINS = {
	EUR: [200, 100, 50, 20, 10, 5],
	USD: [100, 50, 25, 10, 5],
	GBP: [200, 100, 50, 20, 10, 5],
};
const ROUND_STEPS = [500, 1000, 5000, 10000];
const MAX_ROUND = 3;

const cents = (value) => Math.round(Number((Number(value) * 100).toFixed(4)));

/** The notes of a currency; another one than those above is taken in round tens and up. */
export function notesOf(currency) {
	return NOTES[currency] || [1000, 2000, 5000, 10000];
}

/** The coins of a currency, the largest first as on the tray; none for a currency the till does not know by name. */
export function coinsOf(currency) {
	return COINS[currency] || [];
}

/** Whether the notes of this currency are known by name: only then a drawer is counted note by note (2026-12-23). */
export const hasKnownNotes = (currency) => currency in NOTES;

/** Whether an amount can be handed over with these notes: 22 € cannot, 25 € can. */
export function isInNotes(handed, currency) {
	return handed > 0 && handed % notesOf(currency)[0] === 0;
}

/** Whether the till takes this amount: any when it gives the change in that currency, else what its notes make. */
export function isTaken(handed, foreign) {
	return foreign.givesChange ? handed > 0 : isInNotes(handed, foreign.currency);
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

/** What goes back in the other currency: what was handed over beyond what is asked. */
export function changeInCurrency(handed, due, rate) {
	return Math.max(0, handed - dueInCurrency(due, rate));
}

/**
 * What stays as a tip, in the company's money, when less than the whole change goes back in the other currency: what the drawer keeps is worth
 * more than what is owed. The whole change given back is never a tip, whatever the rounding of what was asked.
 */
export function tipInCurrency(handed, due, rate, back) {
	if (back >= changeInCurrency(handed, due, rate)) return 0;
	return cashTip(worthOf(handed - back, rate, due), due, 0);
}

/**
 * The payment the notes make, in the units the payment window counts in; null when there is nothing to take.
 * - `amount` is the worth of ALL the notes: they are in their drawer, whatever goes back;
 * - `change` is what goes back at once for a part of the ticket (the rest is still to pay): it leaves the francs now, so the window counts it
 *   off what was paid. For the whole ticket the window's own change says it, as for any cash.
 * With the change in the other currency (`back`), `amount` is what is owed (and the tip that stays): what is left in the drawer pays it, and
 * nothing goes back in the company's money.
 * Each taking of notes is a payment of its own, never added to the one before: the server checks each against its rate.
 * @param {object} p
 * @param {number} p.handed the notes, in cents of their currency
 * @param {number} p.due what is collected now, in cents of the company's money
 * @param {number} p.remaining what is left of the ticket
 * @param {{currency: string, symbol: string, rate: number, givesChange?: boolean}} p.foreign
 * @param {boolean} [p.keepsNoSurplus] the window books no surplus (exact amounts beside a card): the change is said on the payment
 * @param {number|null} [p.back] what goes back in the other currency, in its cents; null when the change is in the company's money
 */
export function notesPayment({
	handed,
	due,
	remaining,
	foreign,
	keepsNoSurplus = false,
	back = null,
}) {
	if (!isTaken(handed, foreign) || !(foreign.rate > 0) || !(due > 0)) return null;
	const worth = worthOf(handed, foreign.rate, due);
	if (back !== null && worth >= due) {
		const given = Math.min(back, changeInCurrency(handed, due, foreign.rate));
		return {
			amount: (due + tipInCurrency(handed, due, foreign.rate, given)) / 100,
			change: 0,
			drawer_currency: foreign.currency,
			drawer_amount: (handed - given) / 100,
			drawer_change: given / 100,
			drawer_rate: foreign.rate,
			symbol: foreign.symbol,
		};
	}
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
	const { drawer_currency, drawer_amount, drawer_change, drawer_rate } = payment;
	return {
		drawer_currency,
		drawer_amount,
		...(drawer_change ? { drawer_change } : {}),
		drawer_rate,
	};
}

const inCurrency = (amount, entry) =>
	`${(Number(amount) || 0).toFixed(2)}\u00a0${entry.symbol || entry.drawer_currency}`;

/** What the payments of a sale gave back in another currency, as it is read: « 6.55 € »; "" when all of the change is in the company's money. */
export function sayChangeInCurrency(entries) {
	const back = new Map();
	for (const entry of entries || []) {
		if (!(entry.drawer_change > 0)) continue;
		const sum = back.get(entry.drawer_currency) || { ...entry, drawer_change: 0 };
		sum.drawer_change += entry.drawer_change;
		back.set(entry.drawer_currency, sum);
	}
	return [...back.values()].map((sum) => inCurrency(sum.drawer_change, sum)).join(" · ");
}

/**
 * The change of a whole sale, said once it is paid: « 6.10 », « 6.55 € », and « 3.05 CHF · 3.25 € » when both went back (the company's money
 * is named beside another one only). `format` writes an amount as the site does.
 */
export function sayChangeGiven(change, inTheOther, home, format) {
	const francs = change > 0 ? sayMoney(change, inTheOther ? home : "", format) : "";
	return [francs, inTheOther].filter(Boolean).join(" · ");
}

/** « Cash in euros · 20.00 € »: how a payment made with these notes is named in a list, by what was handed over. */
export function sayNotes(entry) {
	if (!entry?.drawer_currency) return entry?.mode_of_payment || "";
	return `${entry.mode_of_payment} · ${inCurrency(
		Number(entry.drawer_amount) + (Number(entry.drawer_change) || 0),
		entry
	)}`;
}

/** How a payment is named in an invoice read again: its mode in the language of the till, and the notes when there were any. */
export const sayPayment = (payment) =>
	sayNotes({ ...payment, mode_of_payment: __(payment.mode_of_payment) });

/** One of several payments with what it is worth: « Card CHF 20.00 », « Cash in euros · 20.00 € (CHF 18.60) ». */
export function sayPaymentAndWorth(payment, format) {
	const worth = format(payment.amount || 0);
	return `${sayPayment(payment)} ${payment.drawer_currency ? `(${worth})` : worth}`;
}

/** « That is in euros »: the label of an amount said again in another currency than the one it was written in. */
export const thatIsIn = (code) =>
	code === "EUR"
		? __("That is in euros")
		: code === "CHF"
		? __("That is in francs")
		: __("That is in {0}", [code]);

/** « 0.93 », « 0.9312 »: two decimals at least, and no zero for nothing after them. */
function rateAsRead(rate) {
	const [whole, decimals] = Number(rate || 0)
		.toFixed(6)
		.split(".");
	return `${whole}.${decimals.replace(/0+$/, "").padEnd(2, "0")}`;
}

/** « 1 € = 0.93 CHF » */
export const rateSentence = (foreign, home) =>
	`1\u00a0${foreign.symbol} = ${rateAsRead(foreign.rate)}\u00a0${home}`;

/** « Change given back 6.55 € · 1 € = 0.93 CHF »: what an invoice says under a payment made with these notes; "" for the company's money. */
export function sayTheRest(payment, home) {
	if (!payment?.drawer_currency) return "";
	const foreign = {
		symbol: payment.symbol || payment.drawer_currency,
		rate: payment.drawer_rate,
	};
	const back = sayChangeInCurrency([payment]);
	return [back && `${__("Change given back")} ${back}`, rateSentence(foreign, home)]
		.filter(Boolean)
		.join(" · ");
}

/**
 * The total of an invoice in the other currency its till takes (asked on 2026-12-25): « 13.45 € », "" at a till that takes none. The server
 * says it (pos_next/total_in_currency.py), at the rate of the sale.
 */
export const sayTotalsInCurrency = (sale) =>
	(sale?.in_currencies || [])
		.map((total) => inCurrency(total.amount, { ...total, drawer_currency: total.currency }))
		.join(" · ");

/**
 * The same total for a sale made with no network, which no server has said yet: each other currency the till takes at the rate it takes it now,
 * as the payment window asks it.
 * @param {number} total what the customer owes, in the company's money
 * @param {{currency: string, symbol: string, rate: number}[]} [currencies]
 */
export const totalsInCurrency = (total, currencies) =>
	(currencies || [])
		.filter(({ rate }) => rate > 0)
		.map(({ currency, symbol, rate }) => ({
			currency,
			symbol,
			rate,
			amount: dueInCurrency(cents(total), rate) / 100,
		}));

/**
 * What the customer's ticket says of the other currency of the till (2026-12-24 and 2026-12-25), for a ticket this device writes by itself (a
 * sale made with no network): the same lines as the server's (pos_next/currency_payments.py, on_the_ticket). null for a sale paid in the company's
 * money at a till that takes no other one.
 * @param {{payments: object[], grand_total: number, rounded_total?: number, change_amount?: number, in_currencies?: object[], is_return?: number}} invoice
 * @param {string} home the code of the company's money
 * @param {(amount: number) => string} written how the ticket writes an amount
 * @returns {{underTheTotal: {label: string, value: string}[], rows: (null|{label: string, value: string}[])[], change: string|null, rates: string[]}|null}
 *   `underTheTotal` is what the sale comes to in each other currency, whatever it was paid with; `rows` follows the payments one by one, null for one in
 *   the company's money; `change` is what went back in the company's money
 */
export function onTheTicket(invoice, home, written) {
	const payments = invoice?.payments || [];
	const asked = (!invoice?.is_return && invoice?.in_currencies) || [];
	const isAbroad = (row) => Boolean(row.drawer_currency && Number(row.amount));
	if (!asked.length && !payments.some(isAbroad)) return null;
	const total = Number(invoice.rounded_total) || Number(invoice.grand_total) || 0;
	const line = ([label, amount, of]) => ({ label, value: `${written(amount)} ${of}` });
	const rateLine = (code, rate) => `1 ${code} = ${rateAsRead(rate)} ${home}`;
	const under = new Map(asked.map((one) => [one.currency, one.amount]));
	const rates = new Set();
	const rows = payments.map((row) => {
		if (!isAbroad(row)) return null;
		const code = row.drawer_currency;
		const stays = Number(row.drawer_amount) || 0;
		const back = Number(row.drawer_change) || 0;
		const whole = Math.abs(cents(row.amount) - cents(total)) < CASH_GRID;
		// What the notes less the change add up to; said even by a till that stopped taking the currency since
		if (whole && back) under.set(code, stays);
		rates.add(rateLine(code, row.drawer_rate));
		return [
			[row.mode_of_payment, stays + back, code],
			...(back ? [[__("Change given back"), back, code]] : []),
			...(whole ? [] : [[thatIsIn(home), Number(row.amount), home]]),
		].map(line);
	});
	for (const one of asked) rates.add(rateLine(one.currency, one.rate));
	const change = Number(invoice.change_amount) || 0;
	return {
		underTheTotal: [...under].map(([code, amount]) => line([thatIsIn(code), amount, code])),
		rows,
		change: change ? `${written(change)} ${home}` : null,
		rates: [...rates],
	};
}
