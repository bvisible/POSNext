/**
 * //// Neoffice — added file (no upstream equivalent). An offer at a fixed price (« 60.00 instead of 85.00 ») at the till, with and without the network (24.12.2026): the line is sold at that price, never
 * //// above its list price, and the invoice is sent at that price. Upstream listed the offer as applied and kept the full price.
 * @vitest-environment jsdom
 */
import { mergeServerLine } from "@/utils/friendsAndFamily";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (text, args = []) =>
		(args || []).reduce((out, arg, at) => out.replace(`{${at}}`, arg), text);
});
const site = vi.hoisted(() => ({ offers: [] }));
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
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
	isOffline: () => true,
	getCachedItem: vi.fn(async () => null),
}));
vi.mock("@/utils/offline/offlineState", () => ({
	offlineState: { isOffline: true, subscribe: () => () => {} },
}));
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: {
		getCachedOffers: vi.fn(async () => site.offers),
		cacheOffers: vi.fn(async () => undefined),
	},
}));
vi.mock("@/utils/offline/db", () => ({
	getOneTimeRedemptions: vi.fn(async () => []),
	setOneTimeRedemptions: vi.fn(async () => undefined),
	addOneTimeRedemptions: vi.fn(async () => undefined),
}));
vi.mock("@/stores/posShift", () => ({
	usePOSShiftStore: () => ({ currentProfile: {}, profileName: "Till A" }),
}));
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }),
}));

const { usePOSCartStore } = await import("../posCart");
const { usePOSOffersStore } = await import("../posOffers");

const line = (code, price, extra = {}) => ({
	item_code: code,
	item_name: code,
	item_group: "Services",
	rate: price,
	price_list_rate: price,
	uom: "Nos",
	stock_uom: "Nos",
	conversion_factor: 1,
	...extra,
});
const fixed = (name, code, rate, extra = {}) => ({
	name,
	title: name,
	auto: 1,
	offer: "Item Price",
	apply_on: "Item Code",
	eligible_items: [code],
	discount_type: "Rate",
	rate,
	...extra,
});

describe("an offer at a fixed price, without the network", () => {
	let cart;
	beforeEach(() => {
		vi.useFakeTimers();
		setActivePinia(createPinia());
		cart = usePOSCartStore();
		cart.setPosProfile("Till A");
	});
	const settle = () => vi.advanceTimersByTimeAsync(3000);
	const offers = (...list) => {
		site.offers = list;
		usePOSOffersStore().setAvailableOffers(list);
	};
	const applied = () => cart.appliedOffers.map((row) => row.code);
	const sent = () =>
		cart
			.formatItemsForSubmission(cart.invoiceItems)
			.map((row) => [
				row.qty,
				row.price_list_rate,
				row.rate,
				row.discount_percentage,
				row.discount_amount,
				row.pricing_rules,
			]);

	it("sells the line at that price, whatever the quantity, and sends the invoice that rate", async () => {
		offers(fixed("AUTUMN", "CUT", 60));
		cart.addItem(line("CUT", 85));
		await settle();
		expect([cart.invoiceItems[0].amount, cart.grandTotal, applied()]).toEqual([
			60,
			60,
			["AUTUMN"],
		]);
		// the list price stays on the line, which shows what the offer takes off
		expect([cart.invoiceItems[0].rate, cart.invoiceItems[0].discount_amount]).toEqual([
			85, 25,
		]);
		expect(sent()).toEqual([[1, 85, 60, 0, 25, "AUTUMN"]]);

		cart.addItem(line("CUT", 85), 2);
		await settle();
		expect([cart.invoiceItems.length, cart.invoiceItems[0].amount, cart.grandTotal]).toEqual([
			1, 180, 180,
		]);
		expect(sent()).toEqual([[3, 85, 60, 0, 75, "AUTUMN"]]);
	});

	it("is that price to the cent when it makes no round percentage of the list price", async () => {
		offers(fixed("AUTUMN", "COLOUR", 60));
		cart.addItem(line("COLOUR", 999), 2);
		await settle();
		expect([cart.invoiceItems[0].amount, cart.grandTotal]).toEqual([120, 120]);
		expect(sent()).toEqual([[2, 999, 60, 0, 1878, "AUTUMN"]]);
	});

	it("never makes anybody pay more than the list price, and leaves the price a cashier typed", async () => {
		offers(fixed("DEARER", "CARE", 50), fixed("AUTUMN", "CUT", 60));
		cart.addItem(line("CARE", 40));
		for (const rate of [55, 75, 100])
			cart.addItem(line("CUT", 85, { rate, is_rate_manually_edited: 1, original_rate: 85 }));
		await settle();
		expect([cart.invoiceItems.map((item) => item.amount), applied()]).toEqual([
			[40, 55, 75, 100],
			[],
		]);
	});

	it("is the price of the stock unit: a box of ten costs ten times, or its own price when it is lower", async () => {
		offers(fixed("AUTUMN", "SOAP", 6));
		cart.addItem(line("SOAP", 70, { uom: "Box", conversion_factor: 10 }));
		await settle();
		expect(cart.invoiceItems[0].amount).toBe(60);

		await cart.clearCart();
		cart.addItem(line("SOAP", 55, { uom: "Box", conversion_factor: 10 }));
		await settle();
		expect([cart.invoiceItems[0].amount, applied()]).toEqual([55, []]);
	});

	it("follows the line whose price changes, and leaves it with the offer or for another discount", async () => {
		offers(fixed("AUTUMN", "CUT", 60));
		cart.addItem(line("CUT", 85));
		await settle();
		const [item] = cart.invoiceItems;
		item.price_list_rate = 95;
		cart.recalculateItem(item);
		expect(item.amount).toBe(60);

		// the edit window gives the discount back at two decimals: the line is still at the price of its offer
		item.discount_percentage = Math.round(item.discount_percentage * 100) / 100;
		cart.recalculateItem(item);
		expect([item.amount, sent()[0][2]]).toEqual([60, 60]);

		item.discount_percentage = 50;
		cart.recalculateItem(item);
		expect(item.amount).toBe(47.5);

		Object.assign(item, { discount_percentage: 0, discount_amount: 0, pricing_rules: [] });
		cart.recalculateItem(item);
		expect(item.amount).toBe(95);
	});

	it("is given to a line added once the offer is on the cart, and leaves a discount given by hand", async () => {
		const range = { eligible_items: ["CUT", "COLOUR", "CARE"] };
		for (const [offer, asked] of [
			[fixed("RANGE", "", 30, range), [30, 30, 38]],
			[fixed("RANGE", "", 0, { ...range, discount_type: "Discount Percentage", discount_percentage: 50 }), [42.5, 499.5, 38]],
		]) {
			cart.clearCart();
			offers(offer);
			cart.addItem(line("CUT", 85));
			await settle();
			cart.addItem(line("CARE", 40));
			const care = cart.invoiceItems.find((item) => item.item_code === "CARE");
			Object.assign(care, { discount_percentage: 5, discount_source: "manual_discount" });
			cart.recalculateItem(care);
			await settle();
			cart.addItem(line("COLOUR", 999));
			await settle();
			const amount = (code) => cart.invoiceItems.find((item) => item.item_code === code).amount;
			expect([["CUT", "COLOUR", "CARE"].map(amount), applied()]).toEqual([asked, ["RANGE"]]);
		}
	});
});

describe("an offer at a fixed price, as the server answers it", () => {
	let cart;
	const answer = (extra = {}) => ({
		price_list_rate: 999,
		discount_percentage: 93.993994,
		discount_amount: 1878,
		pricing_rules: "AUTUMN",
		fixed_rate: 60,
		...extra,
	});
	const priced = (item, reply = answer()) => {
		mergeServerLine(item, reply);
		cart.recalculateItem(item);
		return item.amount;
	};
	beforeEach(() => {
		vi.useFakeTimers();
		setActivePinia(createPinia());
		cart = usePOSCartStore();
		cart.addItem(line("COLOUR", 999), 2);
	});

	it("is that price to the cent in the cart, on the invoice and on a table's draft", () => {
		const [item] = cart.invoiceItems;
		expect(priced(item)).toBe(120);
		const terms = (row) => [
			row.price_list_rate,
			row.rate,
			row.discount_percentage,
			row.pricing_rules,
		];
		expect(cart.formatItemsForSubmission(cart.invoiceItems).map(terms)).toEqual([
			[999, 60, 0, "AUTUMN"],
		]);
		expect(
			cart.buildOfferEvaluationPayload({}, { keepUndecided: true }).items.map(terms)
		).toEqual([[999, 60, 0, ["AUTUMN"]]]);
	});

	it("is said for the unit of the line", () => {
		const [item] = cart.invoiceItems;
		Object.assign(item, { uom: "Box", conversion_factor: 10 });
		expect(
			priced(
				item,
				answer({ fixed_rate: 600, discount_percentage: 39.93994, discount_amount: 798 })
			)
		).toBe(1200);
	});

	it("leaves the line with its offer, and a price the cashier types takes its place", () => {
		const [item] = cart.invoiceItems;
		priced(item);
		Object.assign(item, { rate: 750, is_rate_manually_edited: 1 });
		cart.recalculateItem(item);
		expect([item.amount, item.discount_percentage, item.pricing_rules]).toEqual([1500, 0, []]);
		expect(priced(item)).toBe(1500);

		Object.assign(item, { is_rate_manually_edited: 0 });
		expect(priced(item)).toBe(120);
		expect(
			priced(
				item,
				answer({ fixed_rate: 0, discount_percentage: 10, discount_amount: 199.8 })
			)
		).toBe(1798.2);
	});
});
