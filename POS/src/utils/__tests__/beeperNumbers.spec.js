/**
 * //// Neoffice — added file (no upstream equivalent). The beepers of an order (NeoResto, beepers layer 1): which number the order carries, and which numbers the window offers. The rule is pure: numbers in,
 * //// choices out; the cart, the dialog and the headers all go through it, so none of them can read a beeper differently.
 */
import { describe, expect, it } from "vitest";
import {
	BEEPER_DEFAULT_COUNT,
	BEEPER_MODE_BUTTON,
	BEEPER_MODE_NONE,
	BEEPER_MODE_ON_OPEN,
	BEEPER_FREE,
	BEEPER_MAX,
	BEEPER_MINE,
	BEEPER_TAKEN,
	beeperChoices,
	beeperCountOf,
	beeperModeOf,
	beeperPayload,
	normalizeBeeper,
} from "../beeperNumbers";

describe("the beeper number", () => {
	it("is a whole number from 1 to 99, given as a number or as the text of one", () => {
		expect(normalizeBeeper(1)).toBe(1);
		expect(normalizeBeeper(99)).toBe(99);
		expect(normalizeBeeper("12")).toBe(12);
		expect(normalizeBeeper(" 7 ")).toBe(7);
	});

	it("is nothing for anything else", () => {
		for (const value of [null, undefined, "", 0, "0", -1, 100, 2.5, "abc", true, [3], {}]) {
			expect(normalizeBeeper(value), String(value)).toBeNull();
		}
	});

	it("stops at the number the server refuses above", () => {
		expect(BEEPER_MAX).toBe(99);
		expect(normalizeBeeper(BEEPER_MAX + 1)).toBeNull();
	});
});

describe("how many beepers the restaurant owns", () => {
	it("is the setting when it is a number from 1 to 99", () => {
		expect(beeperCountOf(12)).toBe(12);
		expect(beeperCountOf("30")).toBe(30);
	});

	it("is 20 when the setting is missing or no number", () => {
		for (const value of [undefined, null, "", 0, -3, 2.5, "abc"]) {
			expect(beeperCountOf(value), String(value)).toBe(BEEPER_DEFAULT_COUNT);
		}
		expect(BEEPER_DEFAULT_COUNT).toBe(20);
	});

	it("is never above 99", () => {
		expect(beeperCountOf(500)).toBe(99);
	});
});

describe("what an order payload carries", () => {
	it("is the key alone when a number is set", () => {
		expect(beeperPayload(4)).toEqual({ restaurant_beeper: 4 });
		expect(beeperPayload("4")).toEqual({ restaurant_beeper: 4 });
	});

	it("is nothing at all when none is set, never an invalid value", () => {
		for (const value of [null, undefined, "", 0, 100, "abc", 2.5]) {
			expect(beeperPayload(value), String(value)).toEqual({});
		}
	});
});

describe("the numbers the window offers", () => {
	it("lists every number of the restaurant, all free when none is held", () => {
		const choices = beeperChoices({ count: 4 });

		expect(choices.map((choice) => choice.number)).toEqual([1, 2, 3, 4]);
		expect(choices.every((choice) => choice.state === BEEPER_FREE)).toBe(true);
	});

	it("marks the numbers another order holds", () => {
		const choices = beeperChoices({ count: 4, taken: { 2: "FA-1", 4: "FA-2" } });

		expect(choices.map((choice) => choice.state)).toEqual([
			BEEPER_FREE,
			BEEPER_TAKEN,
			BEEPER_FREE,
			BEEPER_TAKEN,
		]);
	});

	it("keeps the order's own number offered, whatever the server says of it", () => {
		const choices = beeperChoices({ count: 4, taken: { 3: "FA-1" }, current: 3 });

		expect(choices[2]).toEqual({ number: 3, state: BEEPER_MINE });
	});

	it("offers the default twenty when the count is unknown", () => {
		expect(beeperChoices({}).length).toBe(20);
	});
});

describe("the choice a restaurant made for its beepers", () => {
	it("is a button or an opening only when the server says so exactly", () => {
		expect(beeperModeOf("On a button")).toBe(BEEPER_MODE_BUTTON);
		expect(beeperModeOf("When a table is opened")).toBe(BEEPER_MODE_ON_OPEN);
	});

	it("is none for anything else", () => {
		for (const value of [
			undefined,
			null,
			"",
			"No beepers",
			"on a button",
			"Always",
			1,
			true,
			{},
		]) {
			expect(beeperModeOf(value), String(value)).toBe(BEEPER_MODE_NONE);
		}
	});
});
