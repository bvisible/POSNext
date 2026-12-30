// @vitest-environment jsdom
//// Neoffice — added file (no upstream equivalent). What the customer adds up on the ticket the till prints itself is its total (31.12.2026, neoffice-maintenance#4340), as on the site's papers
//// (pos_next/tests/test_the_lines_of_a_ticket_add_up_to_its_total.py).
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.frappe = { boot: { lang: "fr" } };
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s);
});
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn() }));
vi.mock("@/utils/logger", () => ({ logger: { create: () => new Proxy({}, { get: () => vi.fn() }) } }));
vi.mock("@/utils/offline/offlineReceiptCache", () => ({ getOfflineReceiptPayload: vi.fn() }));
vi.mock("@/utils/offline/sync", () => ({ getOfflineInvoiceByOfflineId: vi.fn() }));
vi.mock("@/utils/offline/workerClient", () => ({ offlineWorker: {} }));
vi.mock("@/utils/qzTray", () => ({ printHTML: vi.fn() }));
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ settings: {} }) }));

const { initPrecision } = await import("../currency");
const { buildReceiptHTML } = await import("../printInvoice");
initPrecision({ currency: 2, number_format: "#'###.##" });

const CUT = { item_code: "CUT", item_name: "Cut", qty: 1, rate: 80, price_list_rate: 80 };
const CARE = { item_code: "CARE", item_name: "Care", qty: 1, rate: 50, price_list_rate: 50 };

/** The paper as she reads it: what its lines say, then each amount under them down to the total, then the tax they hold. */
function read(sale) {
	const page = document.createElement("div");
	page.innerHTML = buildReceiptHTML({ name: "SINV-1", posting_date: "2026-12-31", posting_time: "12:00:00", currency: "CHF", payments: [], ...sale });
	const amount = (row) => Number(row.lastElementChild.textContent.replace(/[^\d.-]/g, ""));
	const lines = [...page.querySelectorAll(".item-details, .item-discount")].filter((row) => row.lastElementChild.textContent).map(amount);
	const rows = [...page.querySelectorAll(".total-row")].map((row) => [row.firstElementChild.textContent.replace(/:$/, ""), amount(row)]);
	const at = rows.findIndex(([label]) => label === "TOTAL");
	return { lines, between: Object.fromEntries(rows.slice(0, at)), total: rows[at][1], below: Object.fromEntries(rows.slice(at + 1)) };
}
const sum = (amounts) => Math.round(amounts.reduce((all, one) => all + one, 0) * 100) / 100;
function addsUp(sale) {
	const said = read(sale);
	const { Subtotal = said.total, ...between } = said.between;
	expect(sum(said.lines)).toBe(Subtotal);
	expect(sum([Subtotal, ...Object.values(between)])).toBe(said.total);
	return said;
}

describe("the ticket the till prints itself", () => {
	it("an offer and a gift card, the tax held by the prices", () => {
		const said = addsUp({ items: [CUT, CARE], discount_amount: 50, paid_by_gift_card: 40, total_taxes_and_charges: 5.99, grand_total: 80 });
		expect(said.between).toEqual({ Subtotal: 130, "Additional Discount": -10, "Gift Card": -40 });
		expect(said.below).toEqual({ "Tax included": 5.99 });
	});

	it("nothing taken off: its lines, its total, and the tax within", () => {
		const said = addsUp({ items: [CUT, CARE], total_taxes_and_charges: 9.74, grand_total: 130 });
		expect([said.between, said.below]).toEqual([{}, { "Tax included": 9.74 }]);
	});

	it("two pieces with a discount on each, whether the rate is before or after it", () => {
		for (const line of [
			{ ...CUT, qty: 2, rate: 72, discount_amount: 8, discount_percentage: 10 },
			{ ...CUT, quantity: 2, discount_amount: 16, discount_percentage: 10 },
		]) {
			expect(addsUp({ items: [line], grand_total: 144 }).lines).toEqual([160, -16]);
		}
	});

	it("a tax the prices do not hold is added", () => {
		const said = addsUp({ items: [CUT, CARE], total_taxes_and_charges: 10.53, grand_total: 140.53 });
		expect([said.between, said.below]).toEqual([{ Subtotal: 130, Tax: 10.53 }, {}]);
	});

	it("an offered line and a free one add nothing", () => {
		const gift = { ...CARE, rate: 0, is_free_item: 1 };
		const offered = { ...CARE, rate: 0, posa_is_offered: 1, discount_percentage: 100, discount_amount: 50 };
		expect(addsUp({ items: [CUT, offered, gift], grand_total: 80 }).lines).toEqual([80, 0, 0]);
	});

	it("the centimes of a coin are no tax", () => {
		expect(addsUp({ items: [{ ...CUT, rate: 79.98, price_list_rate: 79.98 }], grand_total: 79.98, rounded_total: 80 }).between).toEqual({});
	});
});
