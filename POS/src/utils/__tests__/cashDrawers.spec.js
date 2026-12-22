//// Neoffice — added file (no upstream equivalent). A till with a drawer in francs and one in euros (asked on 21.12.2026): what is read,
//// typed, missing and added up is always said in the drawer's own currency, and two currencies are never added.
import { beforeAll, describe, expect, it } from "vitest";
import {
	amountField,
	drawerGap,
	gapsOf,
	hasAmount,
	isFarFrom,
	rateOf,
	reckonWorth,
	sayExchange,
	sayGap,
	sayGaps,
	sayMoney,
	sayRate,
	saySessionRates,
	totalsByCurrency,
} from "../cashDrawers";

const format = (value) => Number(value).toFixed(2);
const francs = (extra = {}) => ({
	mode_of_payment: "Espèces",
	opening_amount: 200,
	expected_amount: 440,
	closing_amount: 440,
	...extra,
});
const euros = (extra = {}) => ({
	mode_of_payment: "Espèces en euros",
	currency: "EUR",
	symbol: "€",
	exchange_rate: 0.93,
	opening_amount: 46.5,
	opening_in_currency: 50,
	expected_amount: 65.1,
	expected_in_currency: 70,
	closing_in_currency: 65,
	...extra,
});

beforeAll(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s);
});

describe("a drawer is read and typed in its own currency", () => {
	it("names the field of each amount", () => {
		expect(amountField(francs(), "counted")).toBe("closing_amount");
		expect(amountField(euros(), "counted")).toBe("closing_in_currency");
		expect(amountField(euros(), "expected")).toBe("expected_in_currency");
	});

	it("finds what is missing in that currency, without a float residue", () => {
		expect(drawerGap(euros(), "65")).toBe(-5);
		expect(drawerGap(francs({ expected_amount: 86.05 }), "86.05")).toBe(0);
		expect(Object.is(drawerGap(francs(), "440"), 0)).toBe(true);
	});

	it("tells an empty field from a counted zero", () => {
		expect(["", null, undefined].map(hasAmount)).toEqual([false, false, false]);
		expect([0, "0", "12.5"].map(hasAmount)).toEqual([true, true, true]);
	});
});

describe("the company's money follows what was counted", () => {
	const counted = (closing_in_currency) => {
		const row = euros({ closing_in_currency });
		row.difference_in_currency = drawerGap(row, closing_in_currency);
		reckonWorth(row);
		return [row.closing_amount, row.difference];
	};

	it("is what was expected, to the centime, when the drawer is right", () => {
		expect(counted(70)).toEqual([65.1, 0]);
	});
	it("takes the gap at the rate of the session", () => {
		expect(counted(65)).toEqual([60.45, -4.65]);
		expect(counted(72)).toEqual([66.96, 1.86]);
	});
	it("is worth nothing when the drawer is empty", () => {
		expect(counted(0)).toEqual([0, -65.1]);
	});
	it("leaves a line in francs as it is", () => {
		const row = francs({ closing_amount: 430, difference: -10 });
		reckonWorth(row);
		expect([row.closing_amount, row.difference]).toEqual([430, -10]);
	});
});

describe("two currencies are never added", () => {
	it("gives one total per currency, the company's first", () => {
		const totals = totalsByCurrency([euros(), francs({ closing_amount: 442 }), francs()]);
		expect(totals).toEqual([
			{ currency: "", symbol: "", expected: 880, actual: 882, difference: 2 },
			{ currency: "EUR", symbol: "€", expected: 70, actual: 65, difference: -5 },
		]);
	});
	it("says the company's money alone for a till without another currency, and zero for a till without a line", () => {
		expect(totalsByCurrency([francs()])).toHaveLength(1);
		expect(totalsByCurrency(undefined)).toEqual([
			{ currency: "", symbol: "", expected: 0, actual: 0, difference: 0 },
		]);
	});
	it("does not call balanced a count that is 5 over in francs and 5 short in euros", () => {
		const totals = totalsByCurrency([euros(), francs({ closing_amount: 445 })]);
		expect(gapsOf(totals)).toHaveLength(2);
		expect(sayGaps(totals, format)).toBe("+5.00 · -5.00\u00a0€");
	});
});

describe("how an amount and a rate are written", () => {
	it("writes the currency of a drawer that is not the company's", () => {
		expect(sayMoney(50, "€", format)).toBe("50.00\u00a0€");
		expect(sayMoney(50, "", format)).toBe("50.00");
		expect([-5, 0, 2].map((gap) => sayGap(gap, "", format))).toEqual(["-5.00", "0.00", "+2.00"]);
	});
	it("writes a rate with two decimals at least, and all it has", () => {
		expect([0.9, 0.93, 0.9312, 1, 0.931234].map(sayRate)).toEqual([
			"0.90",
			"0.93",
			"0.9312",
			"1.00",
			"0.931234",
		]);
		expect(sayExchange({ symbol: "€", rate: 0.93, home: "CHF" })).toBe("1\u00a0€ = 0.93\u00a0CHF");
	});
	it("says each rate of a day the manager changed it in", () => {
		const hour = (since) => since.slice(11, 16);
		const rates = [
			{ rate: 0.93, since: "2026-12-22 08:00:00" },
			{ rate: 0.92, since: "2026-12-22 14:30:00" },
		];
		expect(saySessionRates({ symbol: "€", rates: rates.slice(0, 1) }, "CHF", hour)).toBe(
			"Rate of the session: 1\u00a0€ = 0.93\u00a0CHF"
		);
		expect(saySessionRates({ symbol: "€", rates }, "CHF", hour)).toBe(
			"Rates of the session: 1\u00a0€ = 0.93\u00a0CHF, 1\u00a0€ = 0.92\u00a0CHF from 14:30"
		);
	});
	it("reads a rate typed with a comma, and refuses what is none", () => {
		expect(rateOf("0,93")).toBe(0.93);
		expect(["", "abc", "0", "-1"].map((text) => Number.isNaN(rateOf(text)))).toEqual([
			true,
			true,
			true,
			true,
		]);
	});
	it("tells a slip from the rate of the day, and nothing without one", () => {
		expect([0.93, 0.95, 93, 1.08].map((rate) => isFarFrom(rate, 0.93))).toEqual([
			false,
			false,
			true,
			true,
		]);
		expect(isFarFrom(93, null)).toBe(false);
	});
});
