//// Neoffice — added file (no upstream equivalent). A cash drawer counted in notes and coins at the closing (asked on 2026-12-23). A piece is
//// told by its value in the CENTS of the drawer's currency, as everywhere in the till (utils/cashTender.js); a count is `{value: how many}`, the
//// form the server keeps and checks (pos_next/cash_gap.py: the pieces add up to the amount counted).
import { CASH_COINS, CASH_NOTES, cashPieceLabel } from "@/utils/cashTender";
import { coinsOf, hasKnownNotes, isInNotes, notesOf } from "@/utils/currencyTender";

const EURO_COINS = [200, 100, 50, 20, 10, 5, 2, 1];

/**
 * The pieces a drawer is counted in: `{notes, coins}`, each from the tray's order (the notes from the smallest, the coins from the largest).
 * null for a money whose pieces the till does not know: it is counted as a total.
 * A drawer in another currency holds notes only, unless the till gives its change in that currency: it refuses its coins else
 * (utils/currencyTender.js).
 * @param {string} currency - the currency of the drawer, when it is not the company's
 * @param {string} home - the company's currency
 * @param {boolean} [holdsCoins] - a drawer in another currency that has coins (holdsCoins)
 */
export function piecesOf(currency, home, holdsCoins = false) {
	if (currency && currency !== home) {
		return hasKnownNotes(currency)
			? { notes: notesOf(currency), coins: holdsCoins ? coinsOf(currency) : [] }
			: null;
	}
	if (home === "CHF") return { notes: CASH_NOTES, coins: CASH_COINS };
	return home === "EUR" ? { notes: notesOf("EUR"), coins: EURO_COINS } : null;
}

/**
 * Whether a drawer in another currency has coins to count (2026-12-24): the till gives its change from it, or gave some earlier in the day and
 * what it should hold is not made of notes.
 * @param {object} payment - its line of the closing
 * @param {string[]} givingChange - the drawers the till gives change from, as the server says them
 */
export function holdsCoins(payment, givingChange) {
	if ((givingChange || []).includes(payment.mode_of_payment)) return true;
	const expected = Math.round((Number(payment.expected_in_currency) || 0) * 100);
	return expected > 0 && !isInNotes(expected, payment.currency);
}

/** What the pieces are worth, in units (« 47.10 »); "" while none is counted: an empty field is not a counted zero. */
export function worthOfPieces(pieces) {
	const counted = Object.entries(pieces || {});
	if (!counted.length) return "";
	return counted.reduce((sum, [value, count]) => sum + Number(value) * count, 0) / 100;
}

/** The count with `count` of this piece; an emptied field takes the piece out, a zero is a count. */
export function withPiece(pieces, value, count) {
	const { [value]: _, ...others } = pieces || {};
	const read = Number.parseInt(count, 10);
	return Number.isNaN(read) || read < 0 ? others : { ...others, [value]: read };
}

/** How a piece is written on its button: « 50 », « 0.20 » as on the coin's own row of the tray. */
export const pieceFace = (value) =>
	value >= 100 ? cashPieceLabel(value) : (value / 100).toFixed(2);

/** The pieces to send with an amount: none when they do not make it (the amount was typed again as a total). */
export function piecesFor(pieces, amount) {
	const worth = worthOfPieces(pieces);
	return worth !== "" && Math.abs(worth - Number(amount)) < 0.005 ? pieces : {};
}
