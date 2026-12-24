/**
 * //// Neoffice — added file (no upstream equivalent). A line paid by a session of a package of sessions (NeoSalon lots G11, voie 1): the cart gives the line its package at
 * //// 100 % off (the price stays, struck through, the line is worth 0.00), sends the package with the line, never merges a new unit into it, and gives the package back when
 * //// the quantity changes or the cashier gives the session back. The site counts the session when the invoice is submitted.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s;
	return { sent: [], promotion: 0 };
});
const auth = vi.hoisted(() => ({ required: false, grant: null, calls: [] }));
const net = vi.hoisted(() => ({ offline: false }));
const settings = vi.hoisted(() => ({ allowItemDiscount: true }));
const toast = vi.hoisted(() => ({ warnings: [], successes: [] }));

vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: (options = {}) => ({
		submit: vi.fn(async (params) => {
			const body = options.makeParams ? options.makeParams(params) : params;
			if (String(options.url || "").includes("apply_offers")) {
				// The server receives what makeParams sends, and answers its items in the same order
				const data = JSON.parse(body.invoice_data);
				server.sent.push(data);
				return {
					items: data.items.map((item) => ({
						...item,
						discount_percentage: server.promotion,
						pricing_rules: server.promotion ? "PROMO10" : "",
					})),
					free_items: [],
					applied_pricing_rules: server.promotion ? ["PROMO10"] : [],
				};
			}
			return {};
		}),
		reload: vi.fn(),
		fetch: vi.fn(),
	}),
}));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({
		showSuccess: (m) => toast.successes.push(m),
		showError: (m) => toast.warnings.push(m),
		showWarning: (m) => toast.warnings.push(m),
		showInfo: vi.fn(),
	}),
}));
vi.mock("@/utils/offline", () => ({
	isOffline: () => net.offline,
	getCachedItem: vi.fn(),
}));
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({
		shouldEnforceStockValidation: () => false,
		get allowItemDiscount() {
			return settings.allowItemDiscount;
		},
	}),
}));
vi.mock("@/composables/useAuthorization", () => ({
	useAuthorization: () => ({
		isAuthorizationRequired: () => auth.required,
		requireAuthorization: async (action, context, options) => {
			auth.calls.push({ action, context, options });
			return auth.grant;
		},
	}),
}));
vi.mock("@/data/session", () => ({ sessionUser: () => "cashier@example.com" }));
// The real cart pulls the offline layer in through the offers store and the network state. Left real, it starts a
// worker, a Dexie database that does not exist in jsdom, a restart timer (4 s) and a network ping, and every one of
// them logs after the file has finished: vitest then fails the whole run with "Closing rpc while onUserConsoleLog was
// pending" although all the tests passed (CI frontend-tests, 2026-11-05). Doubles keep this file to the cart.
vi.mock("@/utils/offline/offlineState", () => ({
	offlineState: { isOffline: false, getConnectionQuality: () => "good", subscribe: vi.fn() },
}));
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: new Proxy({}, { get: () => vi.fn(async () => null) }),
}));
vi.mock("@/utils/offline/db", () => ({
	db: {},
	getOneTimeRedemptions: vi.fn(async () => []),
	setOneTimeRedemptions: vi.fn(async () => {}),
	addOneTimeRedemptions: vi.fn(async () => {}),
}));
vi.mock("@/utils/logger", () => ({
	logger: { create: () => new Proxy({}, { get: () => vi.fn() }) },
}));

const { usePOSCartStore } = await import("../posCart");
const { useOfferedItemsStore } = await import("../offeredItems");
const { canOfferRow, isOfferedRow, nestOfferedRows } = await import("@/utils/offeredRows");
const { usePOSOffersStore } = await import("../posOffers");
const { nestFreeRows } = await import("@/utils/gwpSameItemFreeRows");
const { dropGrant } = await import("@/utils/offerApproval");

const tiramisu = {
	item_code: "TIRAMISU",
	item_name: "Tiramisu",
	rate: 9.5,
	price_list_rate: 9.5,
	uom: "Nos",
	stock_uom: "Nos",
	conversion_factor: 1,
};
const espresso = {
	item_code: "ESPRESSO",
	item_name: "Espresso",
	rate: 4.2,
	price_list_rate: 4.2,
	uom: "Nos",
	stock_uom: "Nos",
	conversion_factor: 1,
};
const GRANT = {
	authorized: true,
	grant_token: "TOKEN-1",
	expires_in: 900,
	approved_by: "manager@example.com",
};

function rowsOf(cart) {
	return cart.invoiceItems.map((r) => [
		r.item_code,
		r.quantity,
		isOfferedRow(r) ? "offered" : "paid",
	]);
}

const pack = { package: "CPK-1", label: "Settled by the package · 1 session", remaining_after: 6 };

describe("a line paid by a session of a package", () => {
	let cart;

	beforeEach(() => {
		setActivePinia(createPinia());
		Object.assign(settings, { allowItemDiscount: true });
		Object.assign(auth, { required: false, grant: null, calls: [] });
		Object.assign(net, { offline: false });
		toast.warnings.length = 0;
		toast.successes.length = 0;
		cart = usePOSCartStore();
		cart.setPosProfile("Till");
		cart.customer = "Mme Dupont";
		cart.addItem(tiramisu, 1);
	});

	const pay = (row = cart.invoiceItems[0]) =>
		cart.updateItemDetails(
			row.item_code,
			{
				customer_package: pack.package,
				package_label: pack.label,
				package_remaining: pack.remaining_after,
				discount_percentage: 100,
			},
			null,
			row
		);

	it("is worth 0.00, its price kept (struck through) and its words shown", async () => {
		await pay();

		expect(cart.invoiceItems[0]).toMatchObject({
			customer_package: "CPK-1",
			package_label: "Settled by the package · 1 session",
			discount_percentage: 100,
			price_list_rate: 9.5,
		});
		expect(cart.grandTotal).toBe(0);
		expect(cart.subtotal).toBe(9.5);
	});

	it("gives the session back: the line is a paid one again", async () => {
		await pay();
		await cart.updateItemDetails(
			"TIRAMISU",
			{ customer_package: null, discount_percentage: 0 },
			null,
			cart.invoiceItems[0]
		);

		expect(cart.invoiceItems[0].customer_package).toBeNull();
		expect(cart.grandTotal).toBe(9.5);
	});

	it("loses its package when its quantity changes (the site agreed to one quantity)", async () => {
		await pay();
		cart.updateItemQuantity("TIRAMISU", 2, null, cart.invoiceItems[0]);

		expect(cart.invoiceItems[0].customer_package).toBeNull();
		expect(cart.invoiceItems[0].discount_percentage).toBe(0);
		expect(cart.grandTotal).toBe(19);
	});

	//// Neoffice — the four defects a tester met at a real till (24.12.2026)
	const payWithTheLast = (row = cart.invoiceItems[0]) =>
		cart.updateItemDetails(
			row.item_code,
			{
				customer_package: "CPK-F",
				package_label: "Free with the loyalty programme",
				package_remaining: 0,
				discount_percentage: 100,
			},
			null,
			row
		);
	const linesOf = () =>
		cart.invoiceItems.map((row) => [row.quantity, row.customer_package || null, row.discount_percentage || 0]);

	it("keeps the last session when units are added: they are paid, on a line beside it", async () => {
		await payWithTheLast();
		cart.updateItemQuantity("TIRAMISU", 3, null, cart.invoiceItems[0]);

		expect(linesOf()).toEqual([
			[1, "CPK-F", 100],
			[2, null, 0],
		]);
		expect(cart.invoiceItems[1].package_label).toBeFalsy();
		expect(cart.grandTotal).toBe(19);

		cart.updateItemQuantity("TIRAMISU", 2, null, cart.invoiceItems.find((row) => row.customer_package));
		expect(linesOf()).toEqual([
			[1, "CPK-F", 100],
			[3, null, 0],
		]);
	});

	it("gives its package back when the ticket goes to another customer, or to nobody", async () => {
		for (const next of [{ name: "M. Rochat" }, null]) {
			cart.customer = "Mme Dupont";
			await payWithTheLast();
			expect(cart.grandTotal).toBe(0);
			await cart.setCustomer(next);

			expect(linesOf()).toEqual([[1, null, 0]]);
			expect(cart.invoiceItems[0].package_customer).toBeNull();
			expect(cart.grandTotal).toBe(9.5);
		}
	});

	it("keeps its package when a held cart comes back and names its customer after its lines", async () => {
		await payWithTheLast();
		const held = JSON.parse(JSON.stringify(cart.invoiceItems));
		setActivePinia(createPinia());
		cart = usePOSCartStore();
		cart.setPosProfile("Till");
		for (const row of held) cart.addItem(row, row.quantity);
		await cart.setCustomer({ name: "Mme Dupont" });

		expect(linesOf()).toEqual([[1, "CPK-F", 100]]);

		// A cart held before the lines said whose package it is: the site has the last word
		cart.invoiceItems[0].package_customer = null;
		await cart.setCustomer({ name: "M. Rochat" });
		expect(linesOf()).toEqual([[1, "CPK-F", 100]]);
	});

	it("sets some units of a line apart, the total unchanged, and answers the line itself when they are all of it", () => {
		cart.updateItemQuantity("TIRAMISU", 3, null, cart.invoiceItems[0]);
		const [row] = cart.invoiceItems;
		const apart = cart.setUnitsApart(row, 1);

		expect(cart.invoiceItems.map((line) => line.quantity)).toEqual([2, 1]);
		expect(apart).toBe(cart.invoiceItems[1]);
		expect(cart.grandTotal).toBe(28.5);
		expect(cart.setUnitsApart(apart, 1)).toBe(apart);
		expect(cart.setUnitsApart(row, 0)).toBe(row);
		expect(cart.invoiceItems).toHaveLength(2);
	});

	it("never takes a unit added to the cart: it is a paid line of its own", async () => {
		await pay();
		cart.addItem(tiramisu, 1);

		expect(
			cart.invoiceItems.map((row) => [
				row.item_code,
				row.quantity,
				row.customer_package || null,
			])
		).toEqual([
			["TIRAMISU", 1, "CPK-1"],
			["TIRAMISU", 1, null],
		]);
		expect(cart.grandTotal).toBe(9.5);
	});

	it("reaches the server with its package, and a paid line with none", async () => {
		await pay();
		cart.addItem(espresso, 1);

		const sent = cart.formatItemsForSubmission(cart.invoiceItems);

		expect(sent.map((row) => [row.item_code, row.customer_package])).toEqual([
			["TIRAMISU", "CPK-1"],
			["ESPRESSO", null],
		]);
		expect(sent[0].discount_percentage).toBe(100);
	});

	it("stays paid by its package when a held cart brings it back", () => {
		cart.addItem(
			{
				...espresso,
				customer_package: "CPK-2",
				package_label: "Settled by the package · 1 session",
			},
			1
		);

		const back = cart.invoiceItems.find((row) => row.item_code === "ESPRESSO");
		expect(back).toMatchObject({ customer_package: "CPK-2", discount_percentage: 100 });
	});
});

//// Neoffice — the audit of 18.11 (NeoSalon lots G11, voie 4): a line a package pays is the package's, at 100 % and its price, whatever else touches the cart. A rule's 10 % and a cashier's
//// 50 % had left it at CHF 63.00 under « Settled by the package », and the sale had left with both.
describe("a line paid by a package, and everything else that prices a cart", () => {
	let cart;

	beforeEach(() => {
		setActivePinia(createPinia());
		Object.assign(settings, { allowItemDiscount: true });
		Object.assign(auth, { required: false, grant: null, calls: [] });
		Object.assign(net, { offline: false });
		Object.assign(server, { sent: [], promotion: 10 });
		cart = usePOSCartStore();
		cart.setPosProfile("Till");
		cart.customer = "Mme Dupont";
		cart.addItem(tiramisu, 1);
		cart.addItem(espresso, 2);
	});

	const payTiramisu = () =>
		cart.updateItemDetails(
			"TIRAMISU",
			{
				customer_package: pack.package,
				package_label: pack.label,
				package_remaining: pack.remaining_after,
				discount_percentage: 100,
			},
			null,
			cart.invoiceItems[0]
		);

	it("is never sent to the offers engine, and a promotion the engine answers never changes its 100 %", async () => {
		await payTiramisu();
		await cart.applyOffer(
			{ name: "PROMO10", title: "Promo 10 %" },
			{ name: "Till", customer: "Mme Dupont" }
		);

		expect(server.sent.at(-1).items.map((row) => row.item_code)).toEqual(["ESPRESSO"]);
		expect(
			cart.invoiceItems.map((row) => [row.item_code, row.discount_percentage])
		).toEqual([
			["TIRAMISU", 100],
			["ESPRESSO", 10],
		]);
		expect(cart.invoiceItems[0].customer_package).toBe("CPK-1");
		expect(cart.grandTotal).toBe(7.56);
	});

	it("takes no discount nor price typed on it: only giving the session back changes it", async () => {
		await payTiramisu();
		await cart.updateItemDetails(
			"TIRAMISU",
			{ discount_percentage: 50, rate: 4 },
			null,
			cart.invoiceItems[0]
		);

		expect(cart.invoiceItems[0]).toMatchObject({
			customer_package: "CPK-1",
			discount_percentage: 100,
			rate: 9.5,
		});
		expect(cart.grandTotal).toBe(8.4);

		await cart.updateItemDetails(
			"TIRAMISU",
			{ customer_package: null, discount_percentage: 0 },
			null,
			cart.invoiceItems[0]
		);
		expect(cart.invoiceItems[0].customer_package).toBeNull();
		expect(cart.grandTotal).toBe(17.9);
	});

	it("takes no coupon line discount", async () => {
		await payTiramisu();
		cart.applyDiscountToCart({
			name: "WELCOME20",
			code: "WELCOME20",
			line_level: true,
			line_updates: [
				{ line_key: 0, item_code: "TIRAMISU", discount_percentage: 20 },
				{ line_key: 1, item_code: "ESPRESSO", discount_percentage: 20 },
			],
		});

		expect(
			cart.invoiceItems.map((row) => [row.item_code, row.discount_percentage])
		).toEqual([
			["TIRAMISU", 100],
			["ESPRESSO", 20],
		]);
	});

	it("is not offered: it is already worth nothing", async () => {
		await payTiramisu();

		expect(canOfferRow(cart.invoiceItems[0])).toBe(false);
		expect(canOfferRow(cart.invoiceItems[1])).toBe(true);
	});
});

//// Neoffice — the second passage of the audit (18.11): under a price rule that had priced the line, the package's 100 % was put back to the full price by the offers' own « reset every rate »
//// (a cart of package lines only leaves every applied offer with nothing to apply to), the line still saying « Settled by the package », and the sale was refused by the site.
describe("a line a package pays, under a rule of price that had priced it", () => {
	let cart;

	beforeEach(() => {
		setActivePinia(createPinia());
		vi.useFakeTimers();
		Object.assign(settings, { allowItemDiscount: true });
		Object.assign(auth, { required: false, grant: null, calls: [] });
		Object.assign(net, { offline: false });
		Object.assign(server, { sent: [], promotion: 10 });
		cart = usePOSCartStore();
		cart.setPosProfile("Till");
		cart.customer = "Mme Dupont";
		const offers = usePOSOffersStore();
		offers.hasFetched = true;
		// The rule of price the site applies on its own to that item (an automatic offer of the till)
		offers.availableOffers = [
			{
				name: "PROMO10",
				title: "Promo 10 %",
				auto: 1,
				apply_on: "Item Code",
				eligible_items: ["TIRAMISU"],
				discount_type: "Discount Percentage",
				discount_percentage: 10,
				promotion_type: "Auto Discount",
			},
		];
		cart.addItem(tiramisu, 1);
	});
	afterEach(() => vi.useRealTimers());

	const settle = () => vi.advanceTimersByTimeAsync(1500);
	const state = () => cart.invoiceItems.map((row) => [row.discount_percentage, row.amount, row.customer_package || null]);
	const payTiramisu = () =>
		cart.updateItemDetails(
			"TIRAMISU",
			{ customer_package: pack.package, package_label: pack.label, package_remaining: pack.remaining_after, discount_percentage: 100 },
			null,
			cart.invoiceItems[0]
		);

	it("stays at 0.00 and at 100 % once the offers have read the cart again, with no rule left on it", async () => {
		await settle();
		expect(state()).toEqual([[10, 8.55, null]]);

		await payTiramisu();
		await settle();

		expect(state()).toEqual([[100, 0, "CPK-1"]]);
		expect(cart.invoiceItems[0].pricing_rules || []).toEqual([]);
		expect(cart.grandTotal).toBe(0);
	});

	// Whatever left a rule on the line (a cart brought back, a stale row): the offers have nothing to apply to in a cart of package lines only, and reset every rate they hold a rule for
	it("is not reset when the applied offers are validated again, even with a rule still named on it", async () => {
		await settle();
		await payTiramisu();
		cart.invoiceItems[0].pricing_rules = ["PROMO10"];

		await cart.reapplyOffer({ customer: "Mme Dupont" });

		expect(state()).toEqual([[100, 0, "CPK-1"]]);
	});

	it("is not reset when the offers pass over the cart again, even with a rule still named on it", async () => {
		await settle();
		await payTiramisu();
		cart.invoiceItems[0].pricing_rules = ["PROMO10"];

		cart.forceRefreshOffers();
		await settle();

		expect(state()).toEqual([[100, 0, "CPK-1"]]);
		expect(cart.grandTotal).toBe(0);
	});

	it("gets the rule back with the session, without waiting for another change of the cart", async () => {
		await settle();
		await payTiramisu();
		await settle();

		await cart.updateItemDetails("TIRAMISU", { customer_package: null, discount_percentage: 0 }, null, cart.invoiceItems[0]);
		await settle();

		expect(state()).toEqual([[10, 8.55, null]]);
		expect(cart.grandTotal).toBe(8.55);
	});
});
