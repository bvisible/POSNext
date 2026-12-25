//// Neoffice — added file (no upstream equivalent). The ticket this device writes by itself (a sale made with no network) says what the server's
//// says of a sale paid in euros (asked on 2026-12-24): the notes, the change in its own currency, the rate. It read « Cash in euros: 12.50 » for a
//// note of 20 € and 6.55 € given back. At a till that takes euros every ticket says its total in them, whatever it was paid with (2026-12-25).
/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn() }));
vi.mock("@/utils/offline/offlineReceiptCache", () => ({ getOfflineReceiptPayload: () => null }));
vi.mock("@/utils/offline/sync", () => ({ getOfflineInvoiceByOfflineId: vi.fn() }));
vi.mock("@/utils/offline/workerClient", () => ({ offlineWorker: {} }));
vi.mock("@/utils/qzTray", () => ({ printHTML: vi.fn() }));
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ settings: {} }) }));
vi.stubGlobal("__", (text, values = []) => text.replace(/\{(\d)\}/g, (_, at) => values[at]));

const { onTheTicket, totalsInCurrency } = await import("../currencyTender");
const { buildReceiptHTML } = await import("../printInvoice");

const written = (amount) => amount.toFixed(2);
const euros = (amount, stays, back, rate = 0.93) => ({
	mode_of_payment: "Cash in euros",
	amount,
	drawer_currency: "EUR",
	drawer_amount: stays,
	...(back ? { drawer_change: back } : {}),
	drawer_rate: rate,
});
const EUROS = [{ currency: "EUR", symbol: "€", rate: 0.93 }];
const said = (payments, total = 12.5, sale = {}) => {
	const lines = onTheTicket({ payments, grand_total: total, ...sale }, "CHF", written);
	return (
		lines && {
			...lines,
			underTheTotal: lines.underTheTotal.map((line) => `${line.label}: ${line.value}`),
			rows: lines.rows.map(
				(row) => row?.map((line) => `${line.label}: ${line.value}`) ?? null
			),
		}
	);
};

describe("what the ticket says of a payment in another currency", () => {
	it("says what was asked, the notes and the change in euros", () => {
		expect(said([euros(12.5, 13.45, 6.55)])).toEqual({
			underTheTotal: ["That is in euros: 13.45 EUR"],
			rows: [["Cash in euros: 20.00 EUR", "Change given back: 6.55 EUR"]],
			change: null,
			rates: ["1 EUR = 0.93 CHF"],
		});
	});

	it("says what the notes are worth when the change is in francs", () => {
		expect(said([euros(18.6, 20)]).rows).toEqual([
			["Cash in euros: 20.00 EUR", "That is in francs: 18.60 CHF"],
		]);
	});

	it("says no more than the notes when they are the exact amount", () => {
		expect(said([euros(12.5, 13.45)]).rows).toEqual([["Cash in euros: 13.45 EUR"]]);
	});

	it("leaves the other payments of the sale alone, and says each part's worth", () => {
		expect(
			said([{ mode_of_payment: "Card", amount: 6.25 }, euros(6.25, 6.75, 3.25)]).rows
		).toEqual([
			null,
			[
				"Cash in euros: 10.00 EUR",
				"Change given back: 3.25 EUR",
				"That is in francs: 6.25 CHF",
			],
		]);
	});

	it("says each rate once, as it is read", () => {
		const parts = [
			euros(5, 5.4, 0, 0.9312),
			euros(5, 5.4, 0, 0.9312),
			euros(2.5, 2.8, 0, 0.9),
		];
		expect(said(parts).rates).toEqual(["1 EUR = 0.9312 CHF", "1 EUR = 0.90 CHF"]);
	});

	it("takes the total rounded to 5 centimes, or not, for the whole sale", () => {
		expect(said([euros(12.5, 13.45, 6.55)], 12.51).underTheTotal).toEqual([
			"That is in euros: 13.45 EUR",
		]);
		expect(said([euros(12.5, 13.45, 6.55)], 12.6).rows[0].at(-1)).toBe(
			"That is in francs: 12.50 CHF"
		);
	});

	it("says nothing of a sale paid in the company's money", () => {
		expect(said([{ mode_of_payment: "Cash", amount: 20 }])).toBeNull();
		expect(said([{ mode_of_payment: "Cash", amount: 12.5 }, { ...euros(0, 0) }])).toBeNull();
		expect(onTheTicket({}, "CHF", written)).toBeNull();
	});
});

describe("at a till that takes euros", () => {
	const atTheTill = (payments, sale) =>
		said(payments, 12.5, { in_currencies: totalsInCurrency(12.5, EUROS), ...sale });

	it("says the total in euros as the till asks it, rounded up to 5 cents", () => {
		expect(totalsInCurrency(12.5, EUROS)).toEqual([{ ...EUROS[0], amount: 13.45 }]);
		expect(totalsInCurrency(9.3, EUROS)[0].amount).toBe(10);
		expect(totalsInCurrency(12.5, undefined)).toEqual([]);
		expect(totalsInCurrency(12.5, [{ ...EUROS[0], rate: 0 }])).toEqual([]);
	});

	it("says it on a ticket paid in francs, with the rate, and leaves its payment alone", () => {
		expect(
			atTheTill([{ mode_of_payment: "Cash", amount: 20 }], { change_amount: 7.5 })
		).toEqual({
			underTheTotal: ["That is in euros: 13.45 EUR"],
			rows: [null],
			change: "7.50 CHF",
			rates: ["1 EUR = 0.93 CHF"],
		});
	});

	it("says it once on a ticket paid in euros, and once on one paid in two ways", () => {
		const whole = atTheTill([euros(12.5, 13.45, 6.55)]);
		expect(whole.underTheTotal).toEqual(["That is in euros: 13.45 EUR"]);
		expect(whole.rates).toEqual(["1 EUR = 0.93 CHF"]);
		const mixed = atTheTill([
			{ mode_of_payment: "Card", amount: 6.25 },
			euros(6.25, 6.75, 3.25),
		]);
		expect(mixed.underTheTotal).toEqual(["That is in euros: 13.45 EUR"]);
	});

	it("says none on a refund", () => {
		expect(
			atTheTill([{ mode_of_payment: "Cash", amount: -12.5 }], { is_return: 1 })
		).toBeNull();
	});
});

describe("the ticket itself", () => {
	const paper = (payments, change = 0, sale = {}, where = ".payments .payment-row") => {
		const page = document.createElement("div");
		page.innerHTML = buildReceiptHTML({
			name: "pos_offline_1",
			items: [],
			grand_total: 12.5,
			payments,
			change_amount: change,
			...sale,
		});
		return [...page.querySelectorAll(where)].map((row) => row.textContent.trim());
	};

	it("prints them in place of the amount in francs, the rate last", () => {
		expect(paper([euros(12.5, 13.45, 6.55)])).toEqual([
			"Cash in euros:20.00 EUR",
			"Change given back:6.55 EUR",
			"Total Paid:12.50",
			"1 EUR = 0.93 CHF",
		]);
	});

	it("says in which money the change was given", () => {
		expect(paper([euros(18.6, 20)], 6.1).slice(-2)).toEqual([
			"Change:6.10 CHF",
			"1 EUR = 0.93 CHF",
		]);
	});

	it("is what it was for a sale in francs", () => {
		expect(paper([{ mode_of_payment: "Cash", amount: 20 }], 7.5)).toEqual([
			"Cash:20.00",
			"Total Paid:20.00",
			"Change:7.50",
		]);
	});

	it("names the company's own money when it is not the franc", () => {
		const html = buildReceiptHTML({
			name: "pos_offline_1",
			items: [],
			grand_total: 9,
			currency: "GBP",
			payments: [euros(18.6, 20)],
		});
		expect(html).toContain("That is in GBP:");
		expect(html).toContain("1 EUR = 0.93 GBP");
	});

	it("says its discounts in the language of the shop", () => {
		vi.stubGlobal("__", (text) => `<${text}>`);
		const html = buildReceiptHTML({
			name: "pos_offline_1",
			items: [
				{
					item_name: "Dish",
					qty: 1,
					rate: 9,
					discount_percentage: 10,
					discount_amount: 1,
				},
			],
			grand_total: 8,
			discount_amount: 1,
			payments: [{ mode_of_payment: "Cash", amount: 8 }],
		});
		vi.stubGlobal("__", (text, values = []) =>
			text.replace(/\{(\d)\}/g, (_, at) => values[at])
		);
		expect(html).toContain("<Discount> (10.00%)");
		expect(html).toContain("<Additional Discount>");
	});

	it("writes a mode of payment as text", () => {
		const row = { ...euros(12.5, 13.45), mode_of_payment: "<img src=x>" };
		expect(paper([row])[0]).toBe("<img src=x>:13.45 EUR");
	});

	it("prints the total in euros just under the one in francs, which stays the big one", () => {
		const sale = { in_currencies: totalsInCurrency(12.5, EUROS) };
		const cash = [{ mode_of_payment: "Cash", amount: 20 }];
		expect(paper(cash, 7.5, sale, ".totals .total-row").slice(-2)).toEqual([
			"TOTAL:12.50",
			"That is in euros:13.45 EUR",
		]);
		expect(paper(cash, 7.5, sale, ".totals .grand-total")).toEqual(["TOTAL:12.50"]);
		expect(paper(cash, 7.5, sale)).toEqual([
			"Cash:20.00",
			"Total Paid:20.00",
			"Change:7.50",
			"1 EUR = 0.93 CHF",
		]);
	});

	it("prints no euros at a till that takes none", () => {
		const cash = [{ mode_of_payment: "Cash", amount: 20 }];
		const all = [
			...paper(cash, 7.5),
			...paper(cash, 7.5, { in_currencies: [] }, ".totals .total-row"),
		];
		expect(all.join(" ")).not.toMatch(/EUR|euros/);
	});
});
