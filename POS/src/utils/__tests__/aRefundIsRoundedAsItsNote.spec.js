//// Neoffice — added file (no upstream equivalent). What a refund gives back is what its credit note says, to the coin (28.12.2026). Seen on osiris: half a dish at 54.05 was « Give back
//// 27.05 » on the button, 27.00 on the note, and the server refused the refund with words nobody understands. The amounts are those of `flt` and of the rounding to the coin on the server.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (text) => text;
});
const { getPrecision, initPrecision, roundCurrency, roundTotal } = await import("@/utils/currency");
const { roundGivenBack } = await import("@/utils/ticketRow");

let before;
beforeEach(() => {
	before = { ...getPrecision() };
	initPrecision({ ...before, currency: 2, rounding_method: "Banker's Rounding (legacy)", smallest_currency_fraction: 0.05 });
});
afterEach(() => initPrecision(before));

describe("an amount given back", () => {
	it.each([
		[81.075, 81.07, 81.05],
		[27.025, 27.02, 27.0],
		[0.325, 0.32, 0.3],
		[11.7, 11.7, 11.7],
		[54.05, 54.05, 54.05],
		[13.41, 13.41, 13.4],
	])("%s is %s on the note, %s in coins", (amount, onTheNote, inCoins) => {
		expect(roundGivenBack(amount)).toBeCloseTo(onTheNote, 6);
		expect(roundGivenBack(roundGivenBack(amount), (value) => roundCurrency(roundTotal(value)))).toBeCloseTo(inCoins, 6);
	});

	it("is a plain zero for nothing", () => {
		for (const nothing of [0, -0, null, undefined, ""]) expect(Object.is(roundGivenBack(nothing), 0)).toBe(true);
	});
});
