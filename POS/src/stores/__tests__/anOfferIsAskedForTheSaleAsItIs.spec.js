/**
 * //// Neoffice — added file (no upstream equivalent). With the network, the offers of a sale are asked again when the sale changed while the server was answering (24.12.2026). A pass noted the
 * //// sale as it stood when the answer came, not as it was asked: a customer chosen, or a piece added, in the tenth of a second before the next pass was taken for already priced. A reseller paid
 * //// 12.50 instead of 10.00, once, on a till played by a machine; « 20 % from two pieces » was missed the same way.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (text, args = []) =>
		(args || []).reduce((out, arg, at) => out.replace(`{${at}}`, arg), text);
});
const server = vi.hoisted(() => ({ takes: 0, asked: [], earns: () => false }));
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: (options) => ({
		submit: vi.fn(async ({ invoice_data: cart }) => {
			if (!String(options.url).includes("apply_offers")) return {};
			// The answer is about the sale as it was when it was asked
			const sale = {
				customer: cart.customer,
				pieces: cart.items[0]?.qty,
				items: cart.items.map((item) => ({ ...item })),
			};
			server.asked.push([sale.customer, sale.pieces]);
			const given = server.earns(sale);
			await new Promise((done) => setTimeout(done, server.takes));
			return {
				items: sale.items.map((item) => ({
					...item,
					discount_percentage: given ? 20 : 0,
					discount_amount: given ? item.price_list_rate * 0.2 : 0,
					pricing_rules: given ? "RULE" : "",
				})),
				applied_pricing_rules: given ? ["RULE"] : [],
				free_items: [],
			};
		}),
		reload: vi.fn(),
		fetch: vi.fn(),
	}),
}));
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(async () => []) }));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({
		showSuccess: vi.fn(),
		showError: vi.fn(),
		showWarning: vi.fn(),
		showInfo: vi.fn(),
	}),
}));
vi.mock("@/utils/offline", () => ({
	isOffline: () => false,
	getCachedItem: vi.fn(async () => null),
}));
vi.mock("@/utils/offline/offlineState", () => ({
	offlineState: { isOffline: false, subscribe: () => () => {} },
}));
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: {
		getCachedOffers: vi.fn(async () => []),
		cacheOffers: vi.fn(async () => undefined),
	},
}));
vi.mock("@/utils/offline/db", () => ({
	getOneTimeRedemptions: vi.fn(async () => []),
	setOneTimeRedemptions: vi.fn(async () => undefined),
	addOneTimeRedemptions: vi.fn(async () => undefined),
}));
vi.mock("@/stores/posShift", () => ({
	usePOSShiftStore: () => ({ currentProfile: { customer: "WALK-IN" }, profileName: "Till A" }),
}));
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }),
}));

const { usePOSCartStore } = await import("../posCart");
const { usePOSOffersStore } = await import("../posOffers");

const RESELLER = { name: "RESELLER", customer_name: "Reseller", customer_group: "Resellers" };
const PASSER_BY = { name: "PASSER-BY", customer_name: "Passer-by", customer_group: "Everybody" };

describe("the offers of a sale that changes while the server answers", () => {
	let cart;
	const settle = () => vi.advanceTimersByTimeAsync(4000);
	beforeEach(async () => {
		vi.useFakeTimers();
		setActivePinia(createPinia());
		Object.assign(server, {
			takes: 0,
			asked: [],
			earns: ({ customer }) => customer === "RESELLER",
		});
		cart = usePOSCartStore();
		cart.setPosProfile("Till A");
		usePOSOffersStore().setAvailableOffers([
			{
				name: "RULE",
				title: "RULE",
				auto: 1,
				offer: "Item Price",
				apply_on: "Item Code",
				eligible_items: ["CUT"],
				discount_type: "Discount Percentage",
				discount_percentage: 20,
			},
		]);
		cart.addItem(
			{
				item_code: "CUT",
				item_name: "CUT",
				item_group: "Services",
				rate: 12.5,
				price_list_rate: 12.5,
				uom: "Nos",
				stock_uom: "Nos",
				conversion_factor: 1,
			},
			1
		);
		await settle();
	});

	// The pass starts 100 ms after the change, and the server takes 300: its answer comes at 400
	it.each([[50], [250], [305], [350], [395], [405], [900]])(
		"a customer chosen %i ms after the field was opened has their price",
		async (after) => {
			cart.setCustomer(PASSER_BY);
			await settle();
			expect(cart.grandTotal).toBe(12.5);
			server.takes = 300;
			cart.setCustomer(null);
			await vi.advanceTimersByTimeAsync(after);
			cart.setCustomer(RESELLER);
			await settle();

			expect(cart.grandTotal).toBe(10);
			expect(cart.appliedOffers.map((row) => row.code)).toEqual(["RULE"]);
			expect(server.asked.at(-1)).toEqual(["RESELLER", 1]);
		}
	);

	it.each([[305], [350], [395]])(
		"the reseller replaced %i ms after leaves no discount to the passer-by",
		async (after) => {
			server.takes = 300;
			cart.setCustomer(RESELLER);
			await vi.advanceTimersByTimeAsync(after);
			cart.setCustomer(PASSER_BY);
			await settle();

			expect(cart.grandTotal).toBe(12.5);
			expect(cart.appliedOffers).toEqual([]);
		}
	);

	it.each([[305], [350], [395]])(
		"a second piece added %i ms after earns « from two pieces »",
		async (after) => {
			server.earns = ({ pieces }) => pieces >= 2;
			server.takes = 300;
			cart.setCustomer(PASSER_BY);
			await vi.advanceTimersByTimeAsync(after);
			cart.updateItemQuantity("CUT", 2);
			await settle();

			expect(cart.grandTotal).toBe(20);
		}
	);

	// The till asks the server only for the offers it believes earned: one it judged on the two articles added up was never asked for, and the sale paid the full price with the network too
	it("« up to two pieces » is asked for two of one article and one of another, each judged for itself", async () => {
		server.earns = () => true;
		usePOSOffersStore().setAvailableOffers([
			{
				name: "RULE",
				title: "RULE",
				auto: 1,
				offer: "Item Price",
				apply_on: "Item Code",
				eligible_items: ["CUT", "COLOUR"],
				discount_type: "Discount Percentage",
				discount_percentage: 20,
				max_qty: 2,
			},
		]);
		cart.updateItemQuantity("CUT", 2);
		cart.addItem(
			{
				item_code: "COLOUR",
				item_name: "COLOUR",
				item_group: "Services",
				rate: 10,
				price_list_rate: 10,
				uom: "Nos",
				stock_uom: "Nos",
				conversion_factor: 1,
			},
			1
		);
		await settle();

		expect(cart.grandTotal).toBe(28);
		expect(cart.appliedOffers.map((row) => row.code)).toEqual(["RULE"]);
	});

	it("a sale that does not change is asked once", async () => {
		server.takes = 300;
		server.asked = [];
		cart.setCustomer(RESELLER);
		await settle();
		await settle();

		expect(server.asked).toEqual([["RESELLER", 1]]);
	});
});
