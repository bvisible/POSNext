//// Neoffice — added file (no upstream equivalent). The money taken out of the drawers of a till at its closing, each drawer in its own
//// currency (asked on 21.12.2026, design validated on 23.12.2026). Before, francs only could leave: the euros counted stayed in the till.
//// The closing of one session and of every session read the same rows (CashWithdrawalCard.vue); the server checks them again
//// (pos_next/cash_withdrawal.py).
import { roundCents } from "./cashDrawers";

/**
 * One row per drawer, the company's money first.
 * @param {{mode: string, symbol?: string, counted: number|null, tips?: number}[]} held what was counted in each drawer (null until it is) and
 *   the tips handed out of it first
 * @param {Record<string, string|number>} typed the amount to take out of each drawer, as it was typed
 */
export function withdrawalRows(held, typed) {
	return held.map(({ mode, symbol = "", counted, tips = 0 }) => {
		const amount = roundCents(typed[mode]);
		const available = roundCents((counted || 0) - tips);
		return {
			mode,
			symbol,
			counted,
			tips,
			typed: typed[mode] ?? "",
			amount,
			available,
			left: Math.max(0, roundCents(available - amount)),
			// Before the count there is nothing to compare with
			exceeds: counted !== null && amount > available,
		};
	});
}

/** What left each drawer and what stays in it, once the till is closed (CashWithdrawnCard.vue). */
export function withdrawnRows(rows) {
	return rows.map(({ symbol, amount, left }) => ({ symbol, withdrawn: amount, left }));
}
