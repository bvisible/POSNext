//// Neoffice — added file (no upstream equivalent). The drawers of a till, each in its currency (asked on 21.12.2026: a till that takes
//// euros has a drawer in francs and one in euros, never added together). The documents of a session keep every amount in the company's
//// currency; a drawer kept in another one carries, beside them, the same amounts in its own (pos_next/currency_drawers.py). What a person
//// reads and types is always the drawer's: these functions say which field that is, for the opening, the closing of one session and of all.

// The field of an amount: in the company's money, and in the drawer's own currency
const FIELDS = {
	opening: ["opening_amount", "opening_in_currency"],
	expected: ["expected_amount", "expected_in_currency"],
	counted: ["closing_amount", "closing_in_currency"],
	difference: ["difference", "difference_in_currency"],
};
// A float residue is not a variance: under half a cent it is a balance (as closingTone)
const BALANCE = 0.005;

const number = (value) => Number.parseFloat(value) || 0;

/** Snapped to the cent, without a negative zero: 86.05 - 86.05 is -1.4e-14 and read as a deficit. */
export function roundCents(value) {
	const rounded = Math.round(number(value) * 100) / 100;
	return rounded === 0 ? 0 : rounded;
}

/** The field that holds an amount of this line, in the currency its drawer is counted in. */
export function amountField(payment, what) {
	return FIELDS[what][payment?.currency ? 1 : 0];
}

/** An amount of this line in the currency of its drawer, as it is stored (a count not typed yet stays empty). */
export function drawerAmount(payment, what) {
	return payment[amountField(payment, what)];
}

/** Whether something was typed: a counted zero is an amount, an empty field is not. */
export function hasAmount(value) {
	return value !== null && value !== undefined && value !== "";
}

/**
 * Whether this line is a drawer of cash: what the till gives its change in (told by the server), a drawer kept in another currency, and any
 * second drawer: one opened with money holds money (23.12.2026: it is counted in notes and coins, and says where its gap comes from).
 */
export function holdsCash(payment, isCash) {
	return isCash || Boolean(payment.currency) || number(drawerAmount(payment, "opening")) > 0;
}

/** What is missing or too much in a drawer, in its currency. */
export function drawerGap(payment, counted) {
	return roundCents(number(counted) - number(drawerAmount(payment, "expected")));
}

/** What a gap in a drawer is worth in the company's money, at the rate of the session. */
export function worthOfGap(payment, gap) {
	return roundCents(gap * (payment.currency ? number(payment.exchange_rate) : 1));
}

/**
 * The company's money of a drawer counted in another currency: what was expected and what the gap is worth; an empty drawer is worth
 * nothing. The server writes the same (currency_drawers.reconcile). A line in the company's own money is left as it is.
 */
export function reckonWorth(payment) {
	if (!payment.currency) return;
	const expected = number(payment.expected_amount);
	const gap = drawerAmount(payment, "difference");
	payment.closing_amount = number(drawerAmount(payment, "counted"))
		? roundCents(expected + worthOfGap(payment, gap))
		: 0;
	payment.difference = roundCents(payment.closing_amount - expected);
}

/**
 * What the lines add up to, one total per currency, the company's own first: two currencies are never added.
 * @param {Array<object>} payments
 * @param {(payment: object) => any} countedOf what was counted for a line, in the currency of its drawer
 * @returns {Array<{currency: string, symbol: string, expected: number, actual: number, difference: number}>}
 */
export function totalsByCurrency(
	payments,
	countedOf = (payment) => drawerAmount(payment, "counted")
) {
	const totals = new Map([["", { currency: "", symbol: "", expected: 0, actual: 0 }]]);
	for (const payment of payments || []) {
		const currency = payment.currency || "";
		if (!totals.has(currency)) {
			totals.set(currency, {
				currency,
				symbol: payment.symbol || currency,
				expected: 0,
				actual: 0,
			});
		}
		const total = totals.get(currency);
		total.expected += number(drawerAmount(payment, "expected"));
		total.actual += number(countedOf(payment));
	}
	return [...totals.values()].map((total) => ({
		...total,
		expected: roundCents(total.expected),
		actual: roundCents(total.actual),
		difference: roundCents(total.actual - total.expected),
	}));
}

/** The totals that do not balance: what a sentence or a colour says of a count is about these. */
export function gapsOf(totals) {
	return totals.filter((total) => Math.abs(total.difference) >= BALANCE);
}

/** An amount and, when it is not the company's money, its currency: « 50.00 € ». */
export function sayMoney(value, symbol, format) {
	return symbol ? `${format(value)}\u00a0${symbol}` : format(value);
}

/** The same with its sign: « -5.00 € », « +2.00 ». */
export function sayGap(value, symbol, format) {
	const sign = value > 0 ? "+" : value < 0 ? "-" : "";
	return sign + sayMoney(Math.abs(value), symbol, format);
}

/** The gaps of a count in one sentence, each in its currency: « +2.00 · -5.00 € ». */
export function sayGaps(totals, format) {
	return gapsOf(totals)
		.map((total) => sayGap(total.difference, total.symbol, format))
		.join(" · ");
}

/** A rate with at least two decimals and as many as it has: 0.93, 0.9312 (as the settings of the till write it). */
export function sayRate(rate) {
	const text = Number(rate).toFixed(6).replace(/0+$/, "");
	return text.length - text.indexOf(".") - 1 < 2 ? Number(rate).toFixed(2) : text;
}

/** « 1 € = 0.93 CHF » */
export function sayExchange({ symbol, rate, home }) {
	return `1\u00a0${symbol} = ${sayRate(rate)}\u00a0${home}`;
}

/**
 * The rate a session took a currency at, to read only: « Rate of the session: 1 € = 0.93 CHF ». A rate the manager changed during the
 * day is said with the hour it began.
 * @param {{symbol: string, rates: Array<{rate: number, since: string}>}} drawer
 */
export function saySessionRates({ symbol, rates }, home, formatTime) {
	const said = rates.map((one, index) => {
		const exchange = sayExchange({ symbol, rate: one.rate, home });
		return index ? __("{0} from {1}", [exchange, formatTime(one.since)]) : exchange;
	});
	return said.length > 1
		? __("Rates of the session: {0}", [said.join(", ")])
		: __("Rate of the session: {0}", said);
}

// Past this gap with the rate of the day, a rate typed is likely a slip (93 for 0.93, or the inverse): said, never refused
const FAR = 0.1;

/** A rate typed, with a comma or a point; NaN when it is no number above zero. */
export function rateOf(value) {
	const rate = Number(
		String(value ?? "")
			.trim()
			.replace(",", ".")
	);
	return Number.isFinite(rate) && rate > 0 ? rate : Number.NaN;
}

export function isFarFrom(rate, day) {
	return Boolean(day) && Number.isFinite(rate) && Math.abs(rate / day - 1) > FAR;
}
