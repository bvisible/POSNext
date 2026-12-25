/**
 * //// Neoffice — added file (no upstream equivalent). Which tip settings a payment dialog follows: a restaurant till its
 * restaurant's, a shop till its own.
 */
import { describe, expect, it } from "vitest";
import { tipOfTheChange, tipRules } from "@/utils/tillTips";

const off = {
	restaurantMode: false,
	restaurantTips: false,
	restaurantAutoDetect: true,
	tillTips: false,
	tillAutoDetect: false,
};

describe("tipRules", () => {
	it("offers no tip to a shop till that did not ask for them", () => {
		expect(tipRules(off)).toEqual({ available: false, autoDetect: false });
	});

	it("offers the change as a tip to a shop till that asked for them, by a button", () => {
		expect(tipRules({ ...off, tillTips: true })).toEqual({
			available: true,
			autoDetect: false,
		});
	});

	it("turns the change into the tip by itself when the shop till says so", () => {
		expect(tipRules({ ...off, tillTips: true, tillAutoDetect: true })).toEqual({
			available: true,
			autoDetect: true,
		});
	});

	it("never detects a tip on a shop till whose tips are off, whatever its detection says", () => {
		expect(tipRules({ ...off, tillTips: false, tillAutoDetect: true }).autoDetect).toBe(false);
	});

	it("follows the restaurant on a restaurant till, and ignores the till's own tip settings", () => {
		const restaurant = { ...off, restaurantMode: true, tillTips: true, tillAutoDetect: true };
		expect(tipRules(restaurant)).toEqual({ available: false, autoDetect: true });
		expect(tipRules({ ...restaurant, restaurantTips: true })).toEqual({
			available: true,
			autoDetect: true,
		});
		expect(
			tipRules({ ...restaurant, restaurantTips: true, restaurantAutoDetect: false })
		).toEqual({
			available: true,
			autoDetect: false,
		});
	});
});

describe("tipOfTheChange (asked on 2026-12-21: the change the cash block says to give back is not a tip)", () => {
	const takes = { available: true, autoDetect: true };

	it("keeps the till's detection for an overpayment nobody commented: the whole surplus is the tip", () => {
		expect(tipOfTheChange({ ...takes, change: 6.5 })).toBe(6.5);
		expect(tipOfTheChange({ ...takes, autoDetect: false, change: 6.5 })).toBe(0);
	});

	it("takes nothing from a till that takes no tips, whatever was said", () => {
		expect(tipOfTheChange({ available: false, autoDetect: true, change: 6.5 })).toBe(0);
		expect(tipOfTheChange({ available: false, autoDetect: true, change: 6.5, statedTip: 2 })).toBe(0);
	});

	it("takes no tip from the change the cash block gave back whole, detection on or not", () => {
		expect(tipOfTheChange({ ...takes, change: 6.5, statedTip: 0 })).toBe(0);
	});

	it("takes the tip the cashier kept when less than the whole change goes back", () => {
		expect(tipOfTheChange({ ...takes, change: 32.5, statedTip: 2 })).toBe(2);
		expect(tipOfTheChange({ available: true, autoDetect: false, change: 32.5, statedTip: 2 })).toBe(2);
	});

	it("takes no tip by itself from what the guests had paid from a phone before a dish was taken off: that is theirs (25.12.2026)", () => {
		expect(tipOfTheChange({ ...takes, change: 5, paidAhead: 5 })).toBe(0);
		expect(tipOfTheChange({ ...takes, change: 5.3, paidAhead: 3.1 })).toBe(2.2);
		expect(tipOfTheChange({ ...takes, change: 5, paidAhead: 5, statedTip: 5 })).toBe(5);
	});

	it("never takes more than the surplus there is, and nothing when there is none", () => {
		expect(tipOfTheChange({ ...takes, change: 1, statedTip: 2 })).toBe(1);
		expect(tipOfTheChange({ ...takes, change: 0 })).toBe(0);
	});
});
