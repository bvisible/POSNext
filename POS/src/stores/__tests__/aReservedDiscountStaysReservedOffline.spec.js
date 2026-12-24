/**
 * //// Neoffice — added file (no upstream equivalent). A discount reserved for a group of customers, or for a territory, stays reserved at a till without the network, as the server keeps it
 * //// when the network is there (asked on 24.12.2026). Upstream sends every rule without saying whom it is for: offline, anybody paid 20 % less than the price.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (text, args = []) =>
		(args || []).reduce((out, arg, at) => out.replace(`{${at}}`, arg), text);
});
const site = vi.hoisted(() => ({
	offers: [],
	offline: true,
	cacheOffers: null,
	answer: [],
	live: null,
}));
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}));
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(async () => site.answer) }));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({
		showSuccess: vi.fn(),
		showError: vi.fn(),
		showWarning: vi.fn(),
		showInfo: vi.fn(),
	}),
}));
vi.mock("@/composables/useRealtimeCustomers", () => ({
	useRealtimeCustomers: () => ({
		onCustomerUpdate: (handler) => {
			site.live = handler;
		},
	}),
}));
vi.mock("@/utils/offline", () => ({
	isOffline: () => site.offline,
	getCachedItem: vi.fn(async () => null),
}));
vi.mock("@/utils/offline/offlineState", () => ({
	offlineState: { isOffline: true, subscribe: () => () => {} },
}));
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: {
		getCachedOffers: vi.fn(async () => site.offers),
		cacheOffers: vi.fn(async (...args) => site.cacheOffers?.(...args)),
		cacheCustomers: vi.fn(async () => undefined),
		searchCachedCustomers: vi.fn(async () => []),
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
const { useCustomerSearchStore } = await import("../customerSearch");

const line = (code, price) => ({
	item_code: code,
	item_name: code,
	item_group: "Services",
	rate: price,
	price_list_rate: price,
	uom: "Nos",
	stock_uom: "Nos",
	conversion_factor: 1,
});
const offer = (name, percent, extra = {}) => ({
	name,
	title: name,
	auto: 1,
	offer: "Item Price",
	apply_on: "Item Code",
	eligible_items: ["CUT"],
	discount_type: "Discount Percentage",
	discount_percentage: percent,
	customer: null,
	customer_groups: null,
	territories: null,
	...extra,
});
const RESELLERS = offer("RESELLERS", 20, { customer_groups: ["Resellers", "Swiss resellers"] });
const VALAIS = offer("VALAIS", 15, { territories: ["Valais", "Sion"] });
const EVERYBODY = offer("EVERYBODY", 5);
const customer = (name, group, territory = "Vaud") => ({
	name,
	customer_name: name,
	customer_group: group,
	territory,
});
const RESELLER = customer("RESELLER", "Resellers");
const SUB_RESELLER = customer("SUB-RESELLER", "Swiss resellers");
const PASSER_BY = customer("PASSER-BY", "Individual");
const FROM_SION = customer("FROM-SION", "Individual", "Sion");

describe("a discount reserved for some, without the network", () => {
	let cart;
	let offers;
	beforeEach(() => {
		vi.useFakeTimers();
		site.offline = true;
		site.cacheOffers = null;
		setActivePinia(createPinia());
		cart = usePOSCartStore();
		offers = usePOSOffersStore();
		cart.setPosProfile("Till A");
	});
	const settle = () => vi.advanceTimersByTimeAsync(3000);
	const has = (...list) => {
		site.offers = list;
		offers.setAvailableOffers(list);
	};
	const known = (...list) => {
		useCustomerSearchStore().allCustomers = list;
	};
	const paid = () => cart.invoiceItems.map((item) => item.amount);
	const applied = () => cart.appliedOffers.map((row) => row.code);
	const sell = async (who) => {
		await cart.clearCart();
		await cart.setCustomer(who);
		cart.addItem(line("CUT", 100));
		await settle();
		return [paid(), applied()];
	};

	it("goes to a customer of the group, or of a group under it, and to nobody else", async () => {
		has(RESELLERS);
		expect(await sell(RESELLER)).toEqual([[80], ["RESELLERS"]]);
		expect(await sell(SUB_RESELLER)).toEqual([[80], ["RESELLERS"]]);
		expect(await sell(PASSER_BY)).toEqual([[100], []]);
	});

	it("goes to a customer of the territory, and to nobody else", async () => {
		has(VALAIS);
		expect(await sell(FROM_SION)).toEqual([[85], ["VALAIS"]]);
		expect(await sell(PASSER_BY)).toEqual([[100], []]);
	});

	it("leaves the offer of the house to everybody", async () => {
		has(RESELLERS, EVERYBODY);
		expect(await sell(PASSER_BY)).toEqual([[95], ["EVERYBODY"]]);
		expect(await sell({ name: "NOBODY-KNOWS", customer_name: "Nobody knows" })).toEqual([
			[95],
			["EVERYBODY"],
		]);
	});

	it("knows the group of a customer the sale only names: the walk-in customer, a table opened again", async () => {
		known(customer("WALK-IN", "Individual"), RESELLER);
		has(RESELLERS);
		expect(await sell("WALK-IN")).toEqual([[100], []]);
		expect(await sell("RESELLER")).toEqual([[80], ["RESELLERS"]]);
		expect(await sell({ name: "RESELLER", customer_name: "Reseller" })).toEqual([
			[80],
			["RESELLERS"],
		]);
	});

	it.each([
		["reserved for a group", RESELLERS],
		[
			"at a fixed price",
			offer("RESELLERS", 0, {
				discount_type: "Rate",
				rate: 80,
				customer_groups: ["Resellers"],
			}),
		],
		["made to one customer", offer("RESELLERS", 20, { customer: "RESELLER" })],
	])("leaves the cart with the customer it was for: %s", async (_what, reserved) => {
		has(reserved, EVERYBODY);
		await cart.setCustomer(RESELLER);
		cart.addItem(line("CUT", 100));
		await settle();
		expect(applied()).toContain("RESELLERS");

		await cart.setCustomer(PASSER_BY);
		await settle();
		expect([paid(), applied()]).toEqual([[95], ["EVERYBODY"]]);

		has(reserved);
		await cart.setCustomer(RESELLER);
		await settle();
		await cart.setCustomer(PASSER_BY);
		await settle();
		expect(applied()).not.toContain("RESELLERS");
	});

	it("takes the free article of a reserved offer back too", async () => {
		has(
			offer("GIFT", 0, {
				offer: "Give Product",
				discount_type: null,
				same_item: 1,
				free_qty: 1,
				min_qty: 1,
				customer_groups: ["Resellers"],
			})
		);
		await cart.setCustomer(RESELLER);
		cart.addItem(line("CUT", 100));
		await settle();
		expect(cart.invoiceItems.filter((row) => row.is_free_item)).toHaveLength(1);

		await cart.setCustomer(PASSER_BY);
		await settle();
		expect([cart.invoiceItems.filter((row) => row.is_free_item).length, applied()]).toEqual([
			0,
			[],
		]);
	});

	it("says why it is not given, and lets the server decide when the network is there", async () => {
		has(RESELLERS);
		await sell(PASSER_BY);
		expect(offers.checkOfferEligibility(RESELLERS)).toEqual({
			eligible: false,
			reason: "Reserved for other customers",
		});

		site.offline = false;
		expect(offers.checkOfferEligibility(RESELLERS).eligible).toBe(true);
	});

	it("gives none that only the server can judge", async () => {
		const ofAnotherShop = offer("OTHER-SHOP", 20, { only_online: 1 });
		has(ofAnotherShop);
		expect(await sell(PASSER_BY)).toEqual([[100], []]);
		expect(offers.checkOfferEligibility(ofAnotherShop)).toEqual({
			eligible: false,
			reason: "This offer needs the network",
		});

		site.offline = false;
		expect(offers.checkOfferEligibility(ofAnotherShop).eligible).toBe(true);
	});

	it("still knows whose it is after a live change of the customer", async () => {
		known({ ...RESELLER, address_line1: "Rue 1" }, PASSER_BY);
		has(RESELLERS);

		await site.live({ name: "RESELLER", action: "update", customer_name: "Reseller SA" });
		expect(useCustomerSearchStore().allCustomers[0]).toMatchObject({
			customer_name: "Reseller SA",
			customer_group: "Resellers",
			territory: "Vaud",
			address_line1: "Rue 1",
		});
		expect(await sell("RESELLER")).toEqual([[80], ["RESELLERS"]]);

		await site.live({
			name: "RESELLER",
			action: "update",
			customer_name: "R",
			customer_group: "Individual",
			territory: "Sion",
		});
		expect(await sell("RESELLER")).toEqual([[100], []]);
	});

	it("forgets the discounts of a shop that has none left", async () => {
		site.offline = false;
		site.answer = [];
		const kept = vi.fn();
		site.cacheOffers = kept;

		await offers.ensureOffersFetched("Till A");

		expect(kept).toHaveBeenCalledWith([], "Till A");
	});
});
