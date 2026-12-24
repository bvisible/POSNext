//// Neoffice — added file (no upstream equivalent). A cash drawer counted in notes and coins at the closing (asked on 2026-12-23). A piece is
//// told by its value in the CENTS of the drawer's currency, as everywhere in the till (utils/cashTender.js); a count is `{value: how many}`, the
//// form the server keeps and checks (pos_next/cash_gap.py: the pieces add up to the amount counted).
import { CASH_COINS, CASH_NOTES, cashPieceLabel } from "@/utils/cashTender";
import { hasKnownNotes, notesOf } from "@/utils/currencyTender";

const EURO_COINS = [200, 100, 50, 20, 10, 5, 2, 1];

/**
 * The pieces a drawer is counted in: `{notes, coins}`, each from the tray's order (the notes from the smallest, the coins from the largest).
 * null for a money whose pieces the till does not know: it is counted as a total.
 * A drawer in another currency holds notes only: the till refuses its coins when it is paid (utils/currencyTender.js).
 * @param {string} currency - the currency of the drawer, when it is not the company's
 * @param {string} home - the company's currency
 */
export function piecesOf(currency, home) {
	if (currency && currency !== home) {
		return hasKnownNotes(currency) ? { notes: notesOf(currency), coins: [] } : null;
	}
	if (home === "CHF") return { notes: CASH_NOTES, coins: CASH_COINS };
	return home === "EUR" ? { notes: notesOf("EUR"), coins: EURO_COINS } : null;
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
