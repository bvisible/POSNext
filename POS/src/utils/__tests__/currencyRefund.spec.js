//// Neoffice — added file (no upstream equivalent). The rows of a refund in the currency its sale was paid in (asked on 2026-12-24): the same
//// figures as the board that was approved and as the server's tests (pos_next/tests/test_a_refund_goes_back_in_the_currency_it_was_paid_in.py).
import { describe, expect, it } from "vitest";
import {
	inTheCompanysMoney,
	inTheCurrency,
	mayTakeTheCurrency,
	notesOfARefund,
	sayTheRefund,
	withMode,
	withNotes,
} from "../currencyRefund";
import { notesFields } from "../currencyTender";

globalThis.__ = (text, replace = []) => text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "");

const EUROS = {
	mode_of_payment: "Cash in euros",
	currency: "EUR",
	symbol: "€",
	rate: 0.93,
	left: 20,
	paid: 12.5,
	home_mode: "Cash",
	by_default: 1,
	with_coins: 1,
};
const NOTES_ONLY = { ...EUROS, with_coins: 0 };
const cash = (amount) => ({ mode_of_payment: "Cash", amount });
const card = (amount) => ({ mode_of_payment: "Card", amount });
/** « Cash in euros 13.45 = 12.50 », « Cash 3.20 »: a row as it is read, and its worth. */
const read = (rows) =>
	rows.map((row) =>
		row.drawer_currency
			? `${row.mode_of_payment} ${row.drawer_amount.toFixed(2)} = ${row.amount.toFixed(2)}`
			: `${row.mode_of_payment} ${row.amount.toFixed(2)}`
	);

describe("a refund in euros", () => {
	it("gives back what was paid, at the rate of the ticket", () => {
		const rows = inTheCurrency([cash(12.5)], EUROS);
		expect(read(rows)).toEqual(["Cash in euros 13.45 = 12.50"]);
		expect(notesFields(rows[0])).toEqual({
			drawer_currency: "EUR",
			drawer_amount: 13.45,
			drawer_rate: 0.93,
		});
	});

	it("gives notes only at a till without coins, and the rest in francs", () => {
		expect(read(inTheCurrency([cash(12.5)], NOTES_ONLY))).toEqual([
			"Cash in euros 10.00 = 9.30",
			"Cash 3.20",
		]);
	});

	it("gives nothing in euros under the smallest note", () => {
		expect(read(inTheCurrency([cash(4)], NOTES_ONLY))).toEqual(["Cash 4.00"]);
	});

	it("never gives more than the sale left in the drawer, nor more than was paid in euros", () => {
		const partly = { ...EUROS, left: 10, paid: 9.3 };
		expect(read(inTheCurrency([cash(12.5)], partly))).toEqual([
			"Cash in euros 10.00 = 9.30",
			"Cash 3.20",
		]);
		// 20 € were handed over for 12.50, and 6.10 CHF went back
		expect(notesOfARefund(1860, EUROS)).toEqual({ notes: 1345, worth: 1250 });
		// The second of two halves: 6.75 went back for the first one, 6.70 is left
		expect(notesOfARefund(625, { ...EUROS, left: 6.7, paid: 6.25 })).toEqual({
			notes: 670,
			worth: 625,
		});
	});

	it("leaves the card alone", () => {
		const rows = inTheCurrency([cash(4.65), card(7.85)], { ...EUROS, left: 5, paid: 4.65 });
		expect(read(rows)).toEqual(["Cash in euros 5.00 = 4.65", "Card 7.85"]);
		expect(read(inTheCompanysMoney(rows, EUROS))).toEqual(["Cash 4.65", "Card 7.85"]);
	});

	it("is worth the refund to the centime at every amount and rate", () => {
		for (const rate of [0.93, 0.9312, 1, 1.07]) {
			for (let due = 5; due < 9000; due += 45) {
				const { notes, worth } = notesOfARefund(due, {
					...EUROS,
					rate,
					left: 1000,
					paid: 1000,
				});
				expect(worth).toBe(due);
				// The server's own check of what the notes are worth
				expect(Math.abs(due - notes * rate)).toBeLessThan(5 * Math.max(1, rate));
			}
		}
	});
});

describe("the other money, for one refund", () => {
	it("goes to francs and back", () => {
		for (const foreign of [EUROS, NOTES_ONLY]) {
			const euros = inTheCurrency([cash(12.5)], foreign);
			expect(read(inTheCompanysMoney(euros, foreign))).toEqual(["Cash 12.50"]);
			expect(inTheCurrency(inTheCompanysMoney(euros, foreign), foreign)).toEqual(euros);
			expect(inTheCurrency(euros, foreign)).toEqual(euros);
		}
	});

	it("is taken by the mode of the row too, when it makes at least a note", () => {
		expect(read(withMode([cash(12.5)], EUROS, 0, "Cash in euros"))).toEqual([
			"Cash in euros 13.45 = 12.50",
		]);
		expect(read(withMode([card(12.5)], EUROS, 0, "Cash in euros"))).toEqual([
			"Cash in euros 13.45 = 12.50",
		]);
		const euros = inTheCurrency([cash(12.5)], NOTES_ONLY);
		expect(read(withMode(euros, NOTES_ONLY, 0, "Cash"))).toEqual(["Cash 12.50"]);
		expect(read(withMode(euros, NOTES_ONLY, 0, "Card"))).toEqual(["Card 9.30", "Cash 3.20"]);
		expect(withMode([cash(12.5)], null, 0, "Card")).toEqual([card(12.5)]);

		expect(mayTakeTheCurrency([cash(12.5)], EUROS, 0)).toBe(true);
		expect(mayTakeTheCurrency([cash(4)], NOTES_ONLY, 0)).toBe(false);
		expect(mayTakeTheCurrency([{ mode_of_payment: "", amount: 0 }], EUROS, 0)).toBe(false);
		expect([0, 1].map((at) => mayTakeTheCurrency(euros, NOTES_ONLY, at))).toEqual([
			true,
			false,
		]);
		expect(mayTakeTheCurrency([cash(12.5)], null, 0)).toBe(false);
	});
});

describe("an amount of euros typed by the cashier", () => {
	const euros = inTheCurrency([cash(12.5)], EUROS);

	it("leaves the rest to the till's cash, and takes it back", () => {
		const less = withNotes(euros, EUROS, 10, 12.5);
		expect(read(less)).toEqual(["Cash in euros 10.00 = 9.30", "Cash 3.20"]);
		expect(read(withNotes(less, EUROS, 13.45, 12.5))).toEqual(["Cash in euros 13.45 = 12.50"]);
	});

	it("keeps its row while nothing is typed yet", () => {
		expect(read(withNotes(euros, EUROS, "", 12.5))).toEqual([
			"Cash in euros 0.00 = 0.00",
			"Cash 12.50",
		]);
	});

	it("shows what is too much as worth more than the refund", () => {
		expect(read(withNotes(euros, EUROS, 20, 12.5))).toEqual(["Cash in euros 20.00 = 18.60"]);
	});

	it("counts what the card gives back", () => {
		const rows = inTheCurrency([cash(4.65), card(7.85)], { ...EUROS, left: 5, paid: 4.65 });
		expect(read(withNotes(rows, EUROS, 3, 12.5))).toEqual([
			"Cash in euros 3.00 = 2.80",
			"Cash 1.85",
			"Card 7.85",
		]);
	});
});

describe("what the window says under the rows", () => {
	const said = (rows, foreign) => {
		const { lines, action, wanted } = sayTheRefund(rows, foreign, "CHF");
		return [lines.join(" | ").replace(/\u00a0/g, " "), action, wanted];
	};

	it("the worth and the rate of the ticket, and the francs at hand", () => {
		expect(said(inTheCurrency([cash(12.5)], EUROS), EUROS)).toEqual([
			"12.50 CHF at the rate of the ticket: 1 € = 0.93 CHF",
			"Refund in francs",
			false,
		]);
	});

	it("why a part is in francs, at a till without coins", () => {
		expect(said(inTheCurrency([cash(12.5)], NOTES_ONLY), NOTES_ONLY)).toEqual([
			"Notes only: the rest is given back in francs. | Rate of the ticket: 1 € = 0.93 CHF",
			"Refund in francs",
			false,
		]);
		// The rest was paid in francs: no coin is missing
		const partly = { ...NOTES_ONLY, left: 10, paid: 9.3 };
		expect(said(inTheCurrency([cash(12.5)], partly), partly)[0]).toBe(
			"9.30 CHF at the rate of the ticket: 1 € = 0.93 CHF"
		);
	});

	it("that it was paid in euros, and the euros at hand", () => {
		expect(said([cash(12.5)], EUROS)).toEqual(["Paid in euros.", "Refund in euros", true]);
		expect(said([cash(4)], NOTES_ONLY)).toEqual([
			"Paid in euros. | Notes only: less than 5.00 € is given back in francs.",
			"",
			false,
		]);
		expect(said([cash(0)], EUROS)).toEqual(["Paid in euros.", "", false]);
	});

	it("another currency by its code, and nothing for a sale paid in francs", () => {
		const dollars = { ...EUROS, currency: "USD", symbol: "$" };
		expect(said([cash(12.5)], dollars)).toEqual(["Paid in USD.", "Refund in USD", true]);
		expect(sayTheRefund([cash(12.5)], null, "CHF")).toBeNull();
	});
});
