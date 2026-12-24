//// Neoffice — added file (no upstream equivalent). The money taken out of the drawers of a till at its closing, each drawer in its own
//// currency (asked on 21.12.2026, design validated on 23.12.2026). Before, francs only could leave: the euros counted stayed in the till.
//// The closing of one session and of every session read the same rows (CashWithdrawalCard.vue); the server checks them again
//// (pos_next/cash_withdrawal.py).
import { roundCents } from "./cashDrawers";

// Why a drawer cannot give what was typed. Before its count there is nothing to compare an amount with, but less than nothing never leaves
export const EXCEEDS = "exceeds";
export const NEGATIVE = "negative";

/**
 * One row per drawer, the company's money first.
 * @param {{mode: string, symbol?: string, counted: number|null, tips?: number, givesChange?: boolean}[]} held what was counted in each drawer
 *   (null until it is), the tips handed out of it first, and whether the till gives change from it: some of it is needed the next day
 * @param {Record<string, string|number>} typed the amount to take out of each drawer, as it was typed
 */
export function withdrawalRows(held, typed) {
	return held.map(({ mode, symbol = "", counted, tips = 0, givesChange = !symbol }) => {
		const amount = roundCents(typed[mode]);
		const available = roundCents((counted || 0) - tips);
		return {
			mode,
			symbol,
			counted,
			tips,
			givesChange,
			typed: typed[mode] ?? "",
			amount,
			available,
			// Less than nothing leaves the drawer as it was counted
			left: Math.max(0, roundCents(available - Math.max(0, amount))),
			refused: amount < 0 ? NEGATIVE : counted !== null && amount > available ? EXCEEDS : "",
		};
	});
}

/** Why the till cannot be closed with what was typed, under its button; "" when it can (24.12.2026). */
export function withdrawalRefused(rows) {
	const reasons = rows.map((row) => row.refused);
	if (reasons.includes(NEGATIVE)) return __("The amount taken out cannot be less than zero.");
	return reasons.includes(EXCEEDS) ? __("The withdrawal is larger than the cash counted") : "";
}

/** What left each drawer and what stays in it, once the till is closed (CashWithdrawnCard.vue). */
export function withdrawnRows(rows) {
	return rows.map(({ symbol, amount, left }) => ({ symbol, withdrawn: amount, left }));
}
