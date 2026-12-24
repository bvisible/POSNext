//// Neoffice — added file (no upstream equivalent). The rules of the cash-received block of the payment window (design system
//// readme §6.27, 20.12.2026): what goes back is the surplus rounded to 5 centimes, as a figure (it is no longer said in round pieces, asked
//// on 2026-12-21), the pills are the exact amount then the next round amounts. Every number is the design system's `cash-tender.contract.json`, the same as the
//// desk's (neoffice_theme `cash_tender.js`); the spec of this file fails when they differ. All amounts here are in CENTIMES.

export const CASH_NOTES = [1000, 2000, 5000, 10000, 20000, 100000];
export const CASH_COINS = [500, 200, 100, 50, 20, 10, 5];
export const CASH_ROUND_STEPS = [1000, 5000, 10000, 20000];
export const CASH_MAX_ROUND = 3;
export const CASH_GRID = 5;

/** What goes back: the surplus rounded to 5 centimes, never negative (nothing smaller than 5 centimes is given back). */
export function cashChange(received, due) {
	const surplus = Math.round(received) - Math.round(due);
	return surplus <= 0 ? 0 : Math.round(surplus / CASH_GRID) * CASH_GRID;
}

/**
 * The pills under the field: the exact amount, then the next round amounts above it that no single note of the tray makes (three at most,
 * no duplicate). A round amount that IS a note would be the same tap twice, once as a pill and once on the tray (asked on 2026-12-21: « 20 »,
 * « 50 » and « 100 » stood twice, and a tap on the 20 note lit the 20 pill). The tray stays the way to hand over a note; the pills keep what it
 * cannot say in one tap (« 40 » is two 20 notes).
 */
export function cashQuickAmounts(due, { withNotes = false } = {}) {
	// With the keypad there is no tray: the round amounts that are a note come back as pills, so 20, 50 and 100 stay one tap away (asked on 2026-12-21)
	const rounds = [...new Set(CASH_ROUND_STEPS.map((step) => Math.ceil(due / step) * step))].filter((v) => v > due && (withNotes || !CASH_NOTES.includes(v)));
	return [due, ...rounds.slice(0, CASH_MAX_ROUND)];
}

/** A piece said short: « 50 » for a 50 note, « 20 ct » for a 20-centime coin. */
export const cashPieceLabel = (cents) => (cents >= 100 ? String(cents / 100) : `${cents} ct`);

/** What a person types: « 1'000.50 », « 50,10 », « 50.1 » → centimes. Nothing readable is 0. */
export function parseCashAmount(text) {
	return Math.round(parseFloat(String(text || "").replace(/['\u2019\s\u2212-]/g, "").replace(",", ".")) * 100) || 0;
}

/**
 * The figure of a cash field as it is typed. An amount of money has no sign: the minus does not stay in the field (« -3 » to give back
 * was a tip larger than the change, 2026-12-24).
 */
export function typedFigure(field) {
	const figure = field.value.replace(/[\u2212-]/g, "");
	if (figure !== field.value) field.value = figure;
	return figure;
}

/** The pieces tapped, said short and without a word to translate: « 50 + 2 × 20 + 10 ct ». */
export function cashMadeOf(taps) {
	return Object.keys(taps)
		.map(Number)
		.sort((a, b) => b - a)
		.map((kind) => (taps[kind] > 1 ? `${taps[kind]} × ` : "") + cashPieceLabel(kind))
		.join(" + ");
}

/**
 * What the cashier keeps as a tip when less than the whole change goes back (centimes): the surplus less what goes back. Under one step
 * of the change's 5-centime grid it is the rounding of the change, not a tip. Asked on 2026-12-21: the change the block says to give back
 * is never taken for a tip by itself, a tip is what the cashier says stays.
 */
export function cashTip(received, due, givenBack) {
	const kept = Math.round(received) - Math.round(due) - Math.round(givenBack);
	return kept >= CASH_GRID ? kept : 0;
}

/**
 * What a key of the cash block's keypad does to the figure being typed (a text): a digit adds up, one point (« . » alone reads « 0. »), two
 * decimals at most, « back » deletes the last character. The block's « Received » field and the « Part » field of « To collect » obey the
 * same keys (asked on 2026-12-21: on a tablet with the keypad on, the part is typed there too, not on the tablet's own keyboard).
 */
export function applyPadKey(text, key) {
	if (key === "back") return text.slice(0, -1);
	if (key === ".") return text.includes(".") ? text : `${text || "0"}.`;
	return text.includes(".") && text.split(".")[1].length >= 2 ? text : text + key;
}

/**
 * What the cash block adds to the payment entries, from the part collected now and what was handed over (centimes).
 * - the part is the whole of what is left: the entry is what was received, as the till always did with an overpayment, and the
 *   window's own change figure follows;
 * - a smaller part: the entry is the part, the rest stays owed, and what was received and given back is kept on the entry.
 * Below the part there is nothing to add.
 */
export function cashEntryOf(received, part, remaining) {
	if (!(part > 0) || received < part) return null;
	const change = cashChange(received, part);
	if (part >= remaining) return { amount: received, received: null, change: null };
	return { amount: part, received, change };
}
