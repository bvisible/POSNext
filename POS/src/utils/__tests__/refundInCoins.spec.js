//// Neoffice — added file (no upstream equivalent), see utils/refundInCoins.js
import { describe, expect, it } from "vitest";

import { refundInCoins } from "@/utils/refundInCoins";
import { refundWeight, splitRefund } from "@/utils/returnRefund";

const SWISS = 0.05;
const share = (total, weights, inCash, step = SWISS) =>
	refundInCoins(splitRefund(total, weights), weights, inCash, step);

describe("a refund shared out leaves the drawer in coins that exist", () => {
	it("half cash, half card: 54.05 is 27.00 in cash and 27.05 by card, not 27.02 and 27.03", () => {
		expect(splitRefund(54.05, [108.1, 108.1]).sort()).toEqual([27.02, 27.03]);
		expect(share(54.05, [108.1, 108.1], [true, false])).toEqual([27, 27.05]);
		expect(share(54.05, [108.1, 108.1], [false, true])).toEqual([27, 27.05]);
	});

	it("one return after the other, each mode ends on exactly what was paid with it", () => {
		const paid = [
			{ amount: 108.1, refunded: 0 },
			{ amount: 108.1, refunded: 0 },
		];
		for (let part = 0; part < 4; part++) {
			const given = share(54.05, paid.map(refundWeight), [true, false]);
			expect(given[0] + given[1]).toBeCloseTo(54.05, 6);
			// The drawer gives coins, the last time too: what is left of a sum paid in coins
			expect(Math.abs(given[0] / SWISS - Math.round(given[0] / SWISS))).toBeLessThan(1e-6);
			given.forEach((amount, index) => {
				paid[index].refunded = Math.round((paid[index].refunded + amount) * 100) / 100;
			});
		}
		expect(paid.map((row) => row.refunded)).toEqual([108.1, 108.1]);
	});

	it("the last return gives back what is left, to the centime", () => {
		// A till that rounds nothing: 10.03 in cash and 5 by card
		expect(share(15.03, [10.03, 5], [true, false])).toEqual([10.03, 5]);
	});

	it("no mode gives back more than the sale left on it", () => {
		// The nearest coin (0.05) would take the card under nothing, the one under it (0.00) leaves it its centimes
		for (const [total, weights] of [
			[10.02, [10, 0.03]],
			[0.06, [100, 0.02]],
			[33.33, [20.02, 20]],
		]) {
			const given = share(total, weights, [true, false]);
			expect(given[0] + given[1]).toBeCloseTo(total, 6);
			given.forEach((amount, index) => {
				expect(amount).toBeGreaterThanOrEqual(0);
				expect(amount).toBeLessThanOrEqual(weights[index]);
			});
		}
	});

	it("is left alone in cash only, by card only, and in a money whose smallest coin is not said", () => {
		expect(share(12.37, [50], [true])).toEqual([12.37]);
		expect(share(17.33, [20, 20], [false, false])).toEqual(splitRefund(17.33, [20, 20]));
		expect(share(54.05, [108.1, 108.1], [true, false], 0)).toEqual(
			splitRefund(54.05, [108.1, 108.1])
		);
		expect(share(20, [0, 0], [true, false])).toEqual([20, 0]);
	});
});
