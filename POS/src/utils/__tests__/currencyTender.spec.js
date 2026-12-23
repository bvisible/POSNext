//// Neoffice — added file (no upstream equivalent). The rules of a sale paid with the notes of another currency (asked on 2026-12-21): the same
//// figures as the server's tests (pos_next/tests/test_a_sale_is_paid_in_another_currency.py).
import { describe, expect, it } from "vitest";
import {
	changeOfTheParts,
	dueInCurrency,
	isInNotes,
	notesFields,
	notesPayment,
	roundsInNotes,
	sayNotes,
	worthOf,
} from "../currencyTender";
import { entryRows } from "../paymentEntries";

const EUROS = { currency: "EUR", symbol: "€", rate: 0.93, home: "CHF" };

describe("what is asked in euros", () => {
	it("is rounded up to 5 cents, so that it covers what is owed", () => {
		expect(dueInCurrency(1250, 0.93)).toBe(1345);
		expect(dueInCurrency(9300, 0.93)).toBe(10000);
		expect(dueInCurrency(0, 0.93)).toBe(0);
		expect(dueInCurrency(1250, 0)).toBe(0);
		for (let due = 5; due < 20000; due += 35) expect(worthOf(dueInCurrency(due, 0.9312), 0.9312, due)).toBeGreaterThanOrEqual(due);
	});

	it("proposes the round amounts no single note makes", () => {
		expect(roundsInNotes(1345, "EUR")).toEqual([1500]);
		expect(roundsInNotes(6230, "EUR")).toEqual([6500, 7000]);
		expect(roundsInNotes(1345, "EUR", { withNotes: true })).toEqual([1500, 2000, 5000]);
	});
});

describe("notes only", () => {
	it("takes what notes can make, and nothing else", () => {
		expect([500, 2500, 3000].map((handed) => isInNotes(handed, "EUR"))).toEqual([true, true, true]);
		expect([0, 200, 2200, 1345].map((handed) => isInNotes(handed, "EUR"))).toEqual([false, false, false, false]);
	});
});

describe("what the notes are worth", () => {
	it("is said to the 5 centimes the francs are given back in", () => {
		expect(worthOf(2000, 0.93, 1250)).toBe(1860);
		expect(worthOf(2000, 0.9312, 1250)).toBe(1860);
		expect(worthOf(1000, 0.93, 1250)).toBe(930);
	});

	it("is never less than what is owed when the notes cover it", () => {
		expect(worthOf(1000, 0.9312, 931)).toBe(931);
		expect(worthOf(1000, 0.9312, 932)).toBe(930);
	});
});

describe("the payment the notes make", () => {
	it("is worth all of them for the whole ticket, the window says the change", () => {
		expect(notesPayment({ handed: 2000, due: 1250, remaining: 1250, foreign: EUROS })).toEqual({
			amount: 18.6,
			change: 0,
			drawer_currency: "EUR",
			drawer_amount: 20,
			drawer_rate: 0.93,
			symbol: "€",
		});
	});

	it("says the change on the payment for a part, and beside a card in exact amounts", () => {
		const part = notesPayment({ handed: 3000, due: 2500, remaining: 5000, foreign: EUROS });
		expect([part.amount, part.change]).toEqual([27.9, 2.9]);
		const exact = notesPayment({ handed: 3000, due: 2500, remaining: 2500, foreign: EUROS, keepsNoSurplus: true });
		expect([exact.amount, exact.change]).toEqual([27.9, 2.9]);
	});

	it("covers a part of what is owed when the notes are not enough", () => {
		const few = notesPayment({ handed: 1000, due: 1250, remaining: 1250, foreign: EUROS });
		expect([few.amount, few.change]).toEqual([9.3, 0]);
	});

	it("is none without a rate, or for what no note makes", () => {
		expect(notesPayment({ handed: 2000, due: 1250, remaining: 1250, foreign: { ...EUROS, rate: 0 } })).toBeNull();
		expect(notesPayment({ handed: 2200, due: 1250, remaining: 1250, foreign: EUROS })).toBeNull();
	});
});

describe("the payments entered", () => {
	const part = { mode_of_payment: "Cash in euros", ...notesPayment({ handed: 3000, due: 2500, remaining: 5000, foreign: EUROS }) };
	const francs = { mode_of_payment: "Cash", amount: 5, type: "Cash" };

	it("count off what already went back", () => {
		expect(changeOfTheParts([part, francs])).toBe(2.9);
		expect(changeOfTheParts([francs])).toBe(0);
	});

	it("are named with their notes, for what they pay", () => {
		expect(entryRows([part, francs]).map(({ mode, amount }) => [mode, amount])).toEqual([
			["Cash in euros · 30.00\u00a0€", 25],
			["Cash", 5],
		]);
		expect(sayNotes(francs)).toBe("Cash");
	});

	it("carry their notes to the server, and francs carry nothing", () => {
		expect(notesFields(part)).toEqual({ drawer_currency: "EUR", drawer_amount: 30, drawer_rate: 0.93 });
		expect(notesFields(francs)).toEqual({});
	});
});
