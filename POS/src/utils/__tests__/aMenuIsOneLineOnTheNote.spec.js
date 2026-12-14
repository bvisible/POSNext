/**
 * //// Neoffice — added file (no upstream equivalent). A guest's menu is ONE line on the note (gastro menus, layer 1, 13.12.2026):
 * //// the receipt the till prints itself and the table's provisional bill carry the menu's name and its price, the dishes beneath without a price.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.frappe = { boot: { lang: "fr" } };
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s;
});
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn() }));
vi.mock("@/utils/logger", () => ({
	logger: { create: () => new Proxy({}, { get: () => vi.fn() }) },
}));
vi.mock("@/utils/offline/offlineReceiptCache", () => ({ getOfflineReceiptPayload: vi.fn() }));
vi.mock("@/utils/offline/sync", () => ({ getOfflineInvoiceByOfflineId: vi.fn() }));
vi.mock("@/utils/offline/workerClient", () => ({ offlineWorker: {} }));
vi.mock("@/utils/qzTray", () => ({ printHTML: vi.fn() }));
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ settings: {} }) }));

const { initPrecision } = await import("../currency");
const { buildReceiptHTML, printProvisionalTicket } = await import("../printInvoice");

const MENU = (group, dishes) =>
	dishes.map(([code, name, rate], index) => ({
		item_code: code,
		item_name: name,
		qty: 1,
		rate,
		price_list_rate: rate,
		discount_percentage: 0,
		discount_amount: 0,
		posa_special_instructions: "[Menu Chasse] Plat",
		menu_group: group,
		index,
	}));
const COFFEE = { item_code: "CAFE", item_name: "Café", qty: 2, rate: 4, price_list_rate: 4 };
const TWO_GUESTS = [
	...MENU("G1", [
		["TERRINE", "Terrine de gibier", 98],
		["SELLE", "Selle de chevreuil", 0],
	]),
	...MENU("G2", [
		["TERRINE", "Terrine de gibier", 98],
		["CIVET", "Civet de cerf", 0],
	]),
	COFFEE,
];
const rows = (html) => html.split('<div class="item-row">').slice(1);

describe("the receipt the till prints", () => {
	it("has one line per guest's menu with its price, and the dishes beneath", () => {
		initPrecision({ currency: 2, number_format: "#'###.##" });
		const html = buildReceiptHTML({
			name: "ACC-SINV-2026-00042",
			posting_date: "2026-12-13",
			posting_time: "20:30:00",
			currency: "CHF",
			items: TWO_GUESTS,
			grand_total: 204,
			payments: [{ mode_of_payment: "Cash", amount: 204 }],
			paid_amount: 204,
		});
		const [one, two, coffee] = rows(html);
		expect(rows(html)).toHaveLength(3);
		expect(one).toContain("Menu Chasse");
		expect(one).toContain("1 × 98.00");
		expect(one).toContain("Terrine de gibier");
		expect(one).toContain("Selle de chevreuil");
		expect(one).not.toContain("0.00");
		expect(two).toContain("Civet de cerf");
		expect(two).not.toContain("Selle de chevreuil");
		expect(coffee).toContain("2 × 4.00");
		expect(coffee).not.toContain("item-dishes");
	});
});

describe("a dish that costs more than the menu", () => {
	it("is named with what it costs more on the receipt, inside the price of the menu's line", () => {
		initPrecision({ currency: 2, number_format: "#'###.##" });
		const lines = MENU("G1", [
			["TERRINE", "Terrine de gibier", 110],
			["SELLE", "Selle de chevreuil", 0],
		]);
		lines[0].menu_supplement = 12;
		const html = buildReceiptHTML({
			name: "ACC-SINV-2026-00043",
			posting_date: "2026-12-13",
			posting_time: "20:30:00",
			currency: "CHF",
			items: lines,
			grand_total: 110,
			payments: [{ mode_of_payment: "Cash", amount: 110 }],
			paid_amount: 110,
		});
		const [menu] = rows(html);
		expect(rows(html)).toHaveLength(1);
		expect(menu).toContain("1 × 110.00");
		expect(menu).toContain("Terrine de gibier (+12.00)");
		expect(menu).toContain("Selle de chevreuil");
		expect(menu).not.toContain("Selle de chevreuil (+");
	});
});

describe("the table's provisional bill", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("has one line per guest's menu too", () => {
		const written = [];
		vi.stubGlobal("window", {
			open: () => ({ document: { write: (html) => written.push(html), close: vi.fn() } }),
		});
		printProvisionalTicket({
			tableName: "Table 2",
			company: "Bistro",
			items: TWO_GUESTS.map((line) => ({ ...line, quantity: line.qty })),
			grand_total: 204,
		});
		const html = written.join("");
		expect(rows(html)).toHaveLength(3);
		expect(rows(html)[0]).toContain("Menu Chasse");
		expect(rows(html)[0]).toContain("Selle de chevreuil");
		expect(rows(html)[1]).toContain("Civet de cerf");
	});
});
