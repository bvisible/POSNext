/**
 * //// Neoffice — added file (no upstream equivalent). The cash-received block of the payment window: the change goes back rounded to
 * //// 5 centimes, said in notes then coins; a part collected now keeps the rest owed. The numbers are the design system's
 * //// `cash-tender.contract.json` (compared here when the design-system folder is on the machine), the same as the desk's block.
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	CASH_COINS,
	CASH_GRID,
	CASH_MAX_ROUND,
	CASH_NOTES,
	CASH_ROUND_STEPS,
	cashChange,
	cashEntryOf,
	cashMadeOf,
	cashQuickAmounts,
	cashTip,
	parseCashAmount,
} from "../cashTender";

describe("the change a customer is given back", () => {
	it("is the surplus: 50.10 handed over for 20.10 gives back 30.00", () => {
		expect(cashChange(5010, 2010)).toBe(3000);
	});

	it("is rounded to 5 centimes, never negative", () => {
		expect(cashChange(5000, 2288)).toBe(2710);
		expect(cashChange(5000, 2292)).toBe(2710);
		expect(cashChange(1000, 2010)).toBe(0);
	});

	// asked on 2026-12-21: the change is a figure, never said in round pieces (they looked like buttons); no helper says it any more
	it("is a figure only: nothing in the rules says it in pieces", async () => {
		const rules = await import("../cashTender");
		expect(rules.cashPieces).toBeUndefined();
	});
});

describe("the pills under the field", () => {
	it("are the exact amount then the next round amounts above it that no single note makes, three at most", () => {
		expect(cashQuickAmounts(2010)).toEqual([2010, 3000]);
		expect(cashQuickAmounts(3300)).toEqual([3300, 4000]);
		expect(cashQuickAmounts(51075)).toEqual([51075, 52000, 55000, 60000]);
	});

	it("leave out a round amount that is already a note of the tray, so no tap stands twice", () => {
		// 15.60 would offer 20, 50 and 100: all three are notes of the tray, only « Exact » is left
		expect(cashQuickAmounts(1560)).toEqual([1560]);
		expect(cashQuickAmounts(10000)).toEqual([10000]);
		for (const due of [150, 1560, 2010, 3300, 4790, 6750, 9990, 15500, 51075]) {
			expect(cashQuickAmounts(due).slice(1).filter((v) => CASH_NOTES.includes(v))).toEqual([]);
		}
	});
});

describe("what is typed and tapped", () => {
	it("reads an amount the way a person writes it", () => {
		expect(parseCashAmount("1'000.50")).toBe(100050);
		expect(parseCashAmount("50,10")).toBe(5010);
		expect(parseCashAmount("50.1")).toBe(5010);
		expect(parseCashAmount("-20")).toBe(2000);
		expect(parseCashAmount("")).toBe(0);
	});

	it("says the pieces tapped, largest first", () => {
		expect(cashMadeOf({ 2000: 2, 5000: 1, 10: 1 })).toBe("50 + 2 × 20 + 10 ct");
	});
});

describe("what the block adds to the payment entries", () => {
	it("is what was received when the part is all that is left (the till's overpayment, its change follows)", () => {
		expect(cashEntryOf(5010, 2010, 2010)).toEqual({ amount: 5010, received: null, change: null });
	});

	it("is the part when the part is smaller than what is left: 22 of 102 with a 50 note, 28 back, 80 stay owed", () => {
		expect(cashEntryOf(5000, 2200, 10200)).toEqual({ amount: 2200, received: 5000, change: 2800 });
	});

	it("is nothing below the part", () => {
		expect(cashEntryOf(1000, 2200, 10200)).toBeNull();
		expect(cashEntryOf(1000, 0, 10200)).toBeNull();
	});
});

// The design system's numbers, when its folder is on this machine (the CI has none: the desk's spec does the same comparison there).
describe("what the cashier keeps as a tip when less than the whole change goes back (asked on 2026-12-21)", () => {
	it("is nothing when the whole change goes back", () => {
		expect(cashTip(5000, 2010, 2990)).toBe(0);
	});

	it("is the part of the change that stays: 100.00 for 67.50, 30.50 goes back, 2.00 stays", () => {
		expect(cashTip(10000, 6750, 3050)).toBe(200);
	});

	it("is the whole surplus when nothing goes back", () => {
		expect(cashTip(10000, 6750, 0)).toBe(3250);
	});

	it("is nothing under one step of the 5-centime grid: that is the rounding of the change, not a tip", () => {
		expect(cashTip(10000, 6752, 3250)).toBe(0);
		expect(cashTip(10000, 6753, 3245)).toBe(0);
		expect(cashTip(10000, 6750, 3245)).toBe(5);
	});

	it("is never negative: more than the change cannot go back", () => {
		expect(cashTip(10000, 6750, 4000)).toBe(0);
	});
});

const contractPath = join(homedir(), "GitHub/neoffice-design-system/components/forms/cash-tender.contract.json");
describe.skipIf(!existsSync(contractPath))("the design system's contract", () => {
	const contract = existsSync(contractPath) ? JSON.parse(readFileSync(contractPath, "utf8")) : {};

	it("gives the same notes, coins, rounding and pills as the till", () => {
		expect(contract.notes.tray).toEqual(CASH_NOTES);
		expect(contract.coins.tray).toEqual(CASH_COINS);
		expect(contract.change.rounding_centimes).toBe(CASH_GRID);
		expect(contract.quick.round_steps).toEqual(CASH_ROUND_STEPS);
		expect(contract.quick.max_round).toBe(CASH_MAX_ROUND);
	});
});
