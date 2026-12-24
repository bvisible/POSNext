/**
 * //// Neoffice — added file (no upstream equivalent). At a till without the network, an offer leaves the cart with what it asked for (24.12.2026): upstream only ever added offers there, so
 * //// « 20 % from two pieces » stayed on the one piece that was left, and « 10.00 off from 100.00 » on a sale of 85.00.
 * @vitest-environment jsdom
 */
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
const offer = (name, extra = {}) => ({
	name,
	title: name,
	auto: 1,
	offer: "Item Price",
	apply_on: "Item Code",
	eligible_items: ["CUT", "COMB"],
	discount_type: "Discount Percentage",
	discount_percentage: 20,
	...extra,
});
const offTheSale = (name, extra = {}) =>
	offer(name, { apply_on: "Transaction", eligible_items: [], ...extra });
const tenOff = { discount_type: "Discount Amount", discount_percentage: 0, discount_amount: 10 };
const gift = (name, extra = {}) =>
	offer(name, {
		offer: "Give Product",
		discount_type: null,
		discount_percentage: 0,
		same_item: 1,
		free_qty: 1,
		min_qty: 2,
		is_recursive: 1,
		recurse_for: 2,
		...extra,
	});

describe("an offer leaves with what it asked for, without the network", () => {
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
	const add = async (...lines) => {
		for (const [code, price, quantity = 1, extra = {}] of lines)
			cart.addItem(line(code, price, extra), quantity);
		await settle();
	};
	const make = async (code, quantity) => {
		cart.updateItemQuantity(code, quantity);
		await settle();
	};
	const applied = () => cart.appliedOffers.map((row) => row.code);
	const paid = () => [cart.grandTotal, applied()];
	const gifts = () =>
		cart.invoiceItems
			.filter((item) => item.is_free_item)
			.map((item) => [item.item_code, item.quantity]);
	const givenByTheServer = (given, header = 0) => {
		cart.appliedOffers.push({ code: given.name, name: given.name, offer: given, source: "auto" });
		cart.applyHeaderDiscountFromServer({ discountAmount: header });
	};

	it.each([
		["a percentage", offer("TWO", { min_qty: 2 }), 136],
		["an amount off", offer("TWO", { min_qty: 2, ...tenOff }), 150],
		["a fixed price", offer("TWO", { min_qty: 2, discount_type: "Rate", rate: 60 }), 120],
		["from an amount", offer("TWO", { min_amt: 100 }), 136],
		["on a group", offer("TWO", { min_qty: 2, apply_on: "Item Group", eligible_item_groups: ["Services"] }), 136],
		["off the whole sale", offTheSale("TWO", { min_qty: 2 }), 136],
		["an amount off the whole sale", offTheSale("TWO", { min_amt: 100, ...tenOff }), 160],
	])("from two pieces, is not kept on the one that is left, and comes back with the second: %s", async (_what, two, price) => {
		offers(two);
		await add(["CUT", 85, 2]);
		expect(paid()).toEqual([price, ["TWO"]]);
		for (const [quantity, asked] of [
			[1, [85, []]],
			[2, [price, ["TWO"]]],
			[1, [85, []]],
		]) {
			await make("CUT", quantity);
			expect(paid()).toEqual(asked);
		}
		expect(cart.formatItemsForSubmission(cart.invoiceItems).map((row) => [row.rate, row.discount_percentage, row.pricing_rules || ""])).toEqual([[85, 0, ""]]);
	});

	it("leaves the other article too, when the one that made the number is taken out", async () => {
		offers(offer("TWO", { min_qty: 2 }));
		await add(["CUT", 85], ["COMB", 10]);
		expect(paid()).toEqual([76, ["TWO"]]);
		cart.removeItem("COMB");
		await settle();
		expect(paid()).toEqual([85, []]);
	});

	it("leaves above the quantity it is made for", async () => {
		offers(offer("UP TO TWO", { max_qty: 2 }));
		await add(["CUT", 85, 2]);
		expect(paid()).toEqual([136, ["UP TO TWO"]]);
		await make("CUT", 3);
		expect(paid()).toEqual([255, []]);
	});

	it("gives its place back to the customer's own discount", async () => {
		offers(offer("HERS", { customer: "CUST-1", discount_percentage: 10 }), offer("TWO", { min_qty: 2 }));
		await cart.setCustomer({ name: "CUST-1", customer_name: "Mme Essai" });
		await add(["CUT", 100, 2]);
		expect(paid()).toEqual([160, ["TWO"]]);
		await make("CUT", 1);
		expect(paid()).toEqual([90, ["HERS"]]);
	});

	it("leaves the price a cashier typed and the discount they gave", async () => {
		offers(offer("TWO", { min_qty: 2 }));
		await add(["CUT", 85, 2, { rate: 75, is_rate_manually_edited: 1, original_rate: 85 }]);
		// ERPNext takes the percentage of an offer off the list price, whatever was typed
		expect(paid()).toEqual([136, ["TWO"]]);
		await make("CUT", 1);
		expect(paid()).toEqual([75, []]);

		await cart.clearCart();
		await add(["CUT", 85, 2]);
		const [item] = cart.invoiceItems;
		Object.assign(item, { discount_percentage: 50, discount_source: "manual_discount" });
		cart.recalculateItem(item);
		await make("CUT", 1);
		expect(paid()).toEqual([42.5, []]);
	});

	it("takes its gift back, and gives as many as the pieces there are", async () => {
		offers(gift("2+1"));
		await add(["CUT", 85, 4]);
		expect([gifts(), paid()]).toEqual([[["CUT", 2]], [340, ["2+1"]]]);
		for (const [quantity, given] of [
			[2, [["CUT", 1]]],
			[7, [["CUT", 3]]],
			[1, []],
		]) {
			await make("CUT", quantity);
			expect([gifts(), paid()]).toEqual([given, [85 * quantity, given.length ? ["2+1"] : []]]);
		}
	});

	it("follows the gift the server gave while the network was there", async () => {
		const comb = gift("COMB OFFERED", { same_item: 0, free_item: "COMB" });
		offers(comb);
		givenByTheServer(comb);
		cart.invoiceItems.push(line("COMB", 0, { is_free_item: 1, quantity: 2, free_qty: 2, amount: 0, pricing_rules: "COMB OFFERED" }));
		await add(["CUT", 85, 4]);
		expect(gifts()).toEqual([["COMB", 2]]);
		await make("CUT", 2);
		expect([gifts(), paid()]).toEqual([[["COMB", 1]], [170, ["COMB OFFERED"]]]);
		await make("CUT", 1);
		expect([gifts(), paid()]).toEqual([[], [85, []]]);
	});

	it("does not make a sale too small for its own offer", async () => {
		offers(offTheSale("SALE", { min_amt: 100 }));
		await add(["CUT", 110]);
		expect(paid()).toEqual([88, ["SALE"]]);
		// 88.00 is what is left of 110.00: the sale still earns it, and the article added since has it as well
		await add(["CARE", 5]);
		expect(paid()).toEqual([92, ["SALE"]]);
		cart.removeItem("CUT");
		await settle();
		expect(paid()).toEqual([5, []]);
	});

	it("is earned by what the lines cost with their own offers, as the server counts it", async () => {
		offers(offer("LINE"), offTheSale("SALE", { min_amt: 100, ...tenOff }));
		await add(["CUT", 110]);
		expect(paid()).toEqual([88, ["LINE"]]);
		await add(["CARE", 20]);
		expect(paid()).toEqual([98, ["LINE", "SALE"]]);
	});

	it("does not take a percentage off twice when the network goes after the server gave it", async () => {
		const sale = offTheSale("SALE", { discount_percentage: 10, min_amt: 100 });
		offers(sale);
		givenByTheServer(sale, 20);
		await add(["CUT", 100, 2]);
		expect(paid()).toEqual([180, ["SALE"]]);
		await make("CUT", 3);
		await add(["CARE", 50]);
		expect(paid()).toEqual([315, ["SALE"]]);
		cart.removeItem("CUT");
		await settle();
		expect(paid()).toEqual([50, []]);
	});

	it("is still earned by a sale of exactly the amount it asks for, and worked out on the price its lines are sold at", async () => {
		const sale = offTheSale("SALE", { discount_percentage: 10, min_amt: 60 });
		offers(offer("AUTUMN", { eligible_items: ["CUT"], discount_type: "Rate", rate: 60 }), sale);
		givenByTheServer(sale, 6);
		// 60.00 instead of 85.00 is 29.4117647… %, which gives back 59.99999999999999
		await add(["CUT", 85]);
		expect(paid()).toEqual([54, ["SALE", "AUTUMN"]]);
		await add(["CARE", 40, 2]);
		expect(cart.grandTotal).toBe(126);
	});

	it.each([
		["a percentage, on the lines there are", { discount_percentage: 10 }, 126],
		["an amount, once", tenOff, 130],
	])("the server's discount on the sale stays when an offer it only named, for another group, leaves: %s", async (_what, how, price) => {
		// Seen on the till: with the network, the server names every offer it was asked about, though one alone is off the sale
		const sale = offTheSale("SALE", { min_amt: 100, ...how });
		const reserved = offTheSale("RESELLERS", { discount_percentage: 10, customer_groups: ["Resellers"] });
		offers(offer("AUTUMN", { eligible_items: ["CUT"], discount_type: "Rate", rate: 60 }), reserved, sale);
		await cart.setCustomer(null);
		await add(["CUT", 85]);
		givenByTheServer(reserved);
		givenByTheServer(sale, 10);
		await add(["CARE", 40, 2]);
		expect(cart.grandTotal).toBe(price);
		expect(applied()).toEqual(["AUTUMN", "SALE"]);
	});

	it("leaves an empty cart, and stays the server's to judge for a customer the till does not know", async () => {
		offers(offer("TWO", { min_qty: 2 }));
		await add(["CUT", 85, 2]);
		cart.removeItem("CUT");
		await settle();
		expect(paid()).toEqual([0, []]);

		const reserved = offer("RESELLERS", { min_qty: 2, customer_groups: ["Resellers"] });
		offers(reserved);
		await cart.setCustomer({ name: "NOBODY-KNOWS", customer_name: "Nobody knows" });
		await add(["CUT", 100, 3]);
		Object.assign(cart.invoiceItems[0], { discount_percentage: 20, pricing_rules: ["RESELLERS"] });
		cart.recalculateItem(cart.invoiceItems[0]);
		givenByTheServer(reserved);
		await make("CUT", 2);
		expect(paid()).toEqual([160, ["RESELLERS"]]);
		await make("CUT", 1);
		expect(paid()).toEqual([100, []]);
	});
});
