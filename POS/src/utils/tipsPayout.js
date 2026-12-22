//// Neoffice — added file (no upstream equivalent). The tips handed out at the closing, before the Z (22.12.2026): which of them each drawer
//// can pay. The server decides again with the same rule (pos_next/tips_payout.py, ways_covered): this is what the screen says meanwhile.

/** The ways a tip came in, in the order a drawer pays them: `cash` is in it already, `other` (card, Twint) reached the bank. */
export const TIP_WAYS = ["cash", "other"];

const cents = (value) => Math.round((Number(value) || 0) * 100) / 100;

/**
 * @param {{key: string, name: string, cash: number, tips?: {cash: number, other: number, problem?: string|null}}[]} drawers one per session:
 *   the cash it holds (counted, or expected until it is) and the tips nobody was paid yet
 * @param {string[]} asked the ways that are ticked
 * @returns {{offered: {cash: number, other: number}, problem: string, total: number, ways: Record<string, string[]>, kept: {name: string, amount: number}[]}}
 *   `ways` is what each drawer pays; `kept` the people whose drawer does not hold what was ticked: theirs stays to hand out
 */
export function tipsPayout(drawers, asked) {
	const offered = { cash: 0, other: 0 };
	const ways = {};
	const kept = [];
	let problem = "";
	let total = 0;
	for (const { key, name, cash, tips } of drawers) {
		if (!tips) continue;
		problem ||= tips.problem || "";
		ways[key] = [];
		let left = cents(cash);
		let missing = 0;
		for (const way of TIP_WAYS) {
			const amount = cents(tips[way]);
			offered[way] = cents(offered[way] + amount);
			if (!amount || !asked.includes(way)) continue;
			if (amount > left) {
				missing = cents(missing + amount);
				continue;
			}
			ways[key].push(way);
			left = cents(left - amount);
			total = cents(total + amount);
		}
		if (missing) kept.push({ name, amount: missing });
	}
	return {
		offered,
		problem,
		total: problem ? 0 : total,
		ways: problem ? {} : ways,
		kept: problem ? [] : kept,
	};
}
