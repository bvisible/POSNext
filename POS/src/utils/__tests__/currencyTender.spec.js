//// Neoffice — added file (no upstream equivalent). The rules of a sale paid with the notes of another currency (asked on 2026-12-21): the same
//// figures as the server's tests (pos_next/tests/test_a_sale_is_paid_in_another_currency.py).
import { describe, expect, it, vi } from "vitest";
import {
	changeInCurrency,
	changeOfTheParts,
	coinsOf,
	dueInCurrency,
	isInNotes,
	isTaken,
	notesFields,
	notesPayment,
	roundsInNotes,
	sayChangeGiven,
	sayChangeInCurrency,
	sayNotes,
	sayPayment,
	sayPaymentAndWorth,
	sayTheRest,
	sayTotalsInCurrency,
	tipInCurrency,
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

describe("the change in euros", () => {
	const GIVING = { ...EUROS, givesChange: true };
	const pay = (handed, back, more = {}) => notesPayment({ handed, due: 1250, remaining: 1250, foreign: GIVING, back, ...more });

	it("takes the coins too, which a till that gives francs refuses", () => {
		expect([isTaken(1345, GIVING), isTaken(1345, EUROS), isTaken(0, GIVING)]).toEqual([true, false, false]);
		expect(coinsOf("EUR")).toEqual([200, 100, 50, 20, 10, 5]);
		expect(coinsOf("SEK")).toEqual([]);
	});

	it("is what was handed over beyond what is asked", () => {
		expect(changeInCurrency(2000, 1250, 0.93)).toBe(655);
		expect(changeInCurrency(1000, 1250, 0.93)).toBe(0);
	});

	it("leaves in the drawer what pays the sale, nothing in francs", () => {
		expect(pay(2000, 655)).toEqual({
			amount: 12.5,
			change: 0,
			drawer_currency: "EUR",
			drawer_amount: 13.45,
			drawer_change: 6.55,
			drawer_rate: 0.93,
			symbol: "€",
		});
		expect(pay(1345, 0)).toMatchObject({ amount: 12.5, drawer_amount: 13.45, drawer_change: 0 });
		// A part of the ticket, or beside a card: the same, no change to say on the payment
		expect(pay(2000, 655, { remaining: 5000 })).toMatchObject({ amount: 12.5, change: 0, drawer_amount: 13.45 });
		expect(pay(2000, 655, { keepsNoSurplus: true })).toMatchObject({ amount: 12.5, change: 0 });
	});

	it("never gives back more than the change", () => {
		expect(pay(2000, 1500)).toMatchObject({ drawer_amount: 13.45, drawer_change: 6.55 });
	});

	it("is the francs of before when the cashier says so, coins included", () => {
		expect(pay(2000, null)).toMatchObject({ amount: 18.6, drawer_amount: 20 });
		expect(pay(2000, null)).not.toHaveProperty("drawer_change");
		expect(pay(1450, null)).toMatchObject({ amount: 13.5, drawer_amount: 14.5 });
	});

	it("covers a part of what is owed when it is not enough", () => {
		expect(pay(1000, 0)).toMatchObject({ amount: 9.3, change: 0, drawer_amount: 10 });
	});

	it("leaves a tip when less goes back, and none for the rounding of what was asked", () => {
		expect(tipInCurrency(2000, 1250, 0.93, 500)).toBe(145);
		expect(pay(2000, 500)).toMatchObject({ amount: 13.95, drawer_amount: 15, drawer_change: 5 });
		// 11.05 £ asked for 12.43 are worth 12.50: the 7 centimes are nobody's tip
		expect(tipInCurrency(2000, 1243, 1.13, changeInCurrency(2000, 1243, 1.13))).toBe(0);
	});

	it("is worth what the server finds, whatever is owed, handed over and kept", () => {
		for (const rate of [0.51, 0.93, 0.9312, 1.13]) {
			for (let due = 5; due < 12000; due += 35) {
				const asked = dueInCurrency(due, rate);
				for (const [handed, back] of [[asked, 0], [asked + 655, 655], [asked + 655, 300]]) {
					const one = notesPayment({ handed, due, remaining: due, foreign: { ...GIVING, rate }, back });
					expect(Math.abs(one.amount - one.drawer_amount * rate)).toBeLessThan(0.05 * Math.max(1, rate));
					// The whole change went back: what is owed is paid, and the rounding of what was asked is nobody's tip
					if (handed - back === asked) expect(one.amount).toBe(due / 100);
				}
			}
		}
	});

	it("travels with the payment and is named by what was handed over", () => {
		const entry = { mode_of_payment: "Cash in euros", ...pay(2000, 655) };
		expect(notesFields(entry)).toEqual({ drawer_currency: "EUR", drawer_amount: 13.45, drawer_change: 6.55, drawer_rate: 0.93 });
		expect(entryRows([entry])[0]).toMatchObject({ mode: "Cash in euros · 20.00\u00a0€", amount: 12.5 });
	});

	it("is said once for the whole sale", () => {
		expect(sayChangeInCurrency([pay(2000, 655), { amount: 5 }, pay(1400, 55)])).toBe("7.10\u00a0€");
		expect(sayChangeInCurrency([pay(1345, 0), { amount: 5 }])).toBe("");
		const written = (amount) => amount.toFixed(2);
		expect(sayChangeGiven(3.05, "3.25\u00a0€", "CHF", written)).toBe("3.05\u00a0CHF · 3.25\u00a0€");
		expect(sayChangeGiven(0, "6.55\u00a0€", "CHF", written)).toBe("6.55\u00a0€");
		expect(sayChangeGiven(6.1, "", "CHF", written)).toBe("6.10");
		expect(sayChangeGiven(0, "", "CHF", written)).toBe("");
	});
});

//// Neoffice — an invoice read again at the till (asked on 2026-12-25)
describe("an invoice read again", () => {
	const euros = { mode_of_payment: "Cash in euros", amount: 12.5, drawer_currency: "EUR", drawer_amount: 13.45, drawer_change: 6.55, drawer_rate: 0.93, symbol: "€" };
	vi.stubGlobal("__", (text) => ({ "Change given back": "Monnaie rendue", Cash: "Espèces" })[text] || text);

	it("says its total in each other currency the till takes, and nothing when it takes none", () => {
		const total = { currency: "EUR", symbol: "€", amount: 13.45, rate: 0.93 };
		expect(sayTotalsInCurrency({ in_currencies: [total] })).toBe("13.45\u00a0€");
		expect(sayTotalsInCurrency({ in_currencies: [{ ...total, amount: -13.45 }] })).toBe("-13.45\u00a0€");
		expect(sayTotalsInCurrency({ in_currencies: [total, { currency: "USD", symbol: "$", amount: 15, rate: 0.84 }] })).toBe("13.45\u00a0€ · 15.00\u00a0$");
		for (const none of [{ in_currencies: [] }, {}, null]) expect(sayTotalsInCurrency(none)).toBe("");
	});

	it("names a payment by the notes, in the language of the till", () => {
		expect(sayPayment(euros)).toBe("Cash in euros · 20.00\u00a0€");
		expect(sayPayment({ mode_of_payment: "Cash", amount: 5 })).toBe("Espèces");
	});

	it("says beside another payment what each is worth, the notes and the francs apart", () => {
		const format = (amount) => `CHF ${amount.toFixed(2)}`;
		expect(sayPaymentAndWorth(euros, format)).toBe("Cash in euros · 20.00\u00a0€ (CHF 12.50)");
		expect(sayPaymentAndWorth({ mode_of_payment: "Cash", amount: 5 }, format)).toBe("Espèces CHF 5.00");
	});

	it("says what went back and the rate under it", () => {
		expect(sayTheRest(euros, "CHF")).toBe("Monnaie rendue 6.55\u00a0€ · 1\u00a0€ = 0.93\u00a0CHF");
		expect(sayTheRest({ ...euros, drawer_change: 0 }, "CHF")).toBe("1\u00a0€ = 0.93\u00a0CHF");
		// A sale kept on the device has no sign for its currency
		expect(sayTheRest({ ...euros, symbol: undefined, drawer_change: 0 }, "CHF")).toBe("1\u00a0EUR = 0.93\u00a0CHF");
		expect(sayTheRest({ mode_of_payment: "Cash", amount: 5 }, "CHF")).toBe("");
	});
});
