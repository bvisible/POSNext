/**
 * //// Neoffice — added file (no upstream equivalent). A cart whose offers the server did not answer for has its price without anybody touching it (24.12.2026). Upstream gives up at the first
 * //// failure, whatever its comment says of three tries, and does nothing when the network is back: a cut of a few seconds, or a server that restarts, and the sale was taken at the full price.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (text, args = []) =>
		(args || []).reduce((out, arg, at) => out.replace(`{${at}}`, arg), text);
});
const server = vi.hoisted(() => ({ asked: 0, refuses: null, takes: 0, names: ["AUTUMN"], offTheSale: 0 }));
const network = vi.hoisted(() => {
	const listeners = new Set();
	const state = { isOffline: false, subscribe: (told) => (listeners.add(told), () => listeners.delete(told)) };
	// Said a moment after, as the till's own state does, and without a transition when the cut was shorter than that moment
	const say = (isOffline, transition = isOffline ? "went-offline" : "went-online") => {
		state.isOffline = isOffline;
		for (const told of listeners) told({ isOffline, transition });
	};
	return { state, say, listeners };
});
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: (options) => ({
		submit: vi.fn(async ({ invoice_data: cart }) => {
			if (!String(options.url).includes("apply_offers")) return {};
			server.asked += 1;
			if (server.refuses) throw server.refuses;
			await new Promise((done) => setTimeout(done, server.takes));
			return {
				items: cart.items.map((item) => ({ ...item, discount_percentage: 40, discount_amount: 0, pricing_rules: "AUTUMN" })),
				applied_pricing_rules: server.names,
				free_items: [],
				discount_amount: server.offTheSale,
			};
		}),
		reload: vi.fn(),
		fetch: vi.fn(),
	}),
}));
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(async () => []) }));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn() }),
}));
vi.mock("@/utils/offline", () => ({ isOffline: () => network.state.isOffline, getCachedItem: vi.fn(async () => null) }));
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: network.state }));
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: { getCachedOffers: vi.fn(async () => []), cacheOffers: vi.fn(async () => undefined) },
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
const { usePOSUIStore } = await import("../posUI");

const nobody = () => Object.assign(new Error("Bad Gateway"), { status: 502 });
const refusal = () => Object.assign(new Error("apply_offers"), { status: 417, exc_type: "ValidationError" });
const offTheSale = (name, percentage, how) => ({ name, title: name, auto: 1, offer: "Item Price", apply_on: "Transaction", discount_type: "Discount Percentage", discount_percentage: percentage, ...how });
/** What the till makes of 85.00 with the offers it keeps: 30 % off. What the server makes of it: 40 %. */
const [FULL, ALONE, ASKED] = [85, 59.5, 51];

describe("a cart the server did not price", () => {
	let cart;
	const seconds = (n) => vi.advanceTimersByTimeAsync(n * 1000);
	const add = () =>
		cart.addItem(
			{ item_code: "CUT", item_name: "CUT", item_group: "Services", rate: 85, price_list_rate: 85, uom: "Nos", stock_uom: "Nos", conversion_factor: 1 },
			1
		);
	beforeEach(() => {
		vi.useFakeTimers();
		vi.spyOn(console, "error").mockImplementation(() => {});
		setActivePinia(createPinia());
		network.listeners.clear();
		network.state.isOffline = false;
		Object.assign(server, { asked: 0, refuses: null, takes: 0, names: ["AUTUMN"], offTheSale: 0 });
		usePOSUIStore().showPaymentDialog = false;
		cart = usePOSCartStore();
		cart.setPosProfile("Till A");
		usePOSOffersStore().setAvailableOffers([
			{ name: "AUTUMN", title: "AUTUMN", auto: 1, offer: "Item Price", apply_on: "Item Code", eligible_items: ["CUT"], discount_type: "Discount Percentage", discount_percentage: 30 },
		]);
	});

	it("is asked about again after one lost question", async () => {
		server.refuses = new TypeError("Failed to fetch");
		add();
		await seconds(0.3);
		expect([cart.grandTotal, server.asked]).toEqual([FULL, 1]);
		server.refuses = null;
		await seconds(2);
		expect(cart.grandTotal).toBe(ASKED);
	});

	it.each([[5], [40], [900]])("has its price within ten seconds of a server that was away for %i s, and never stays at the full price meanwhile", async (away) => {
		server.refuses = nobody();
		add();
		await seconds(2);
		expect(cart.grandTotal).toBe(ALONE);
		await seconds(away - 2);
		expect(cart.grandTotal).toBe(ALONE);
		server.refuses = null;
		await seconds(10.5);
		expect(cart.grandTotal).toBe(ASKED);
		// And it leaves the server alone afterwards
		const { asked } = server;
		await seconds(120);
		expect(server.asked).toBe(asked);
	});

	it("does not press a server that is away: once every ten seconds at most", async () => {
		server.refuses = nobody();
		add();
		await seconds(60);
		const { asked } = server;
		await seconds(100);
		expect(server.asked - asked).toBe(10);
	});

	it("does not ask for ever about a cart the server refuses for itself", async () => {
		server.refuses = refusal();
		add();
		await seconds(600);
		expect(server.asked).toBeLessThan(12);
		expect(cart.grandTotal).toBe(ALONE);
		// A change of the cart is asked about, as always
		server.refuses = null;
		add();
		await seconds(2);
		expect(cart.grandTotal).toBe(2 * ASKED);
	});

	it.each([["said", "went-online"], ["shorter than the till can tell", null]])("made during a cut, is asked about once the network is back: a cut %s", async (_what, transition) => {
		network.say(true);
		add();
		await seconds(3);
		expect([cart.grandTotal, server.asked]).toEqual([ALONE, 0]);
		network.say(false, transition);
		await seconds(2);
		expect(cart.grandTotal).toBe(ASKED);
	});

	it("priced by the server, is not asked about again after a cut nobody sold in", async () => {
		add();
		await seconds(2);
		const { asked } = server;
		network.say(true);
		await seconds(5);
		network.say(false);
		await seconds(5);
		expect([cart.grandTotal, server.asked]).toEqual([ASKED, asked]);
	});

	it("goes on without the server when the network goes while it was asked", async () => {
		server.refuses = new TypeError("Failed to fetch");
		add();
		await seconds(0.3);
		network.say(true);
		await seconds(2);
		expect(cart.grandTotal).toBe(ALONE);
		const { asked } = server;
		await seconds(120);
		expect(server.asked).toBe(asked);
	});

	it("priced without the network, keeps its price while it is being paid, and is asked about if the window is closed without a payment", async () => {
		network.say(true);
		add();
		await seconds(3);
		usePOSUIStore().showPaymentDialog = true;
		network.say(false);
		await seconds(20);
		expect([cart.grandTotal, server.asked]).toEqual([ALONE, 0]);
		usePOSUIStore().showPaymentDialog = false;
		await seconds(2);
		expect(cart.grandTotal).toBe(ASKED);
	});

	it("whose question was lost, takes the price the till knows before the payment window opens on it", async () => {
		server.refuses = new TypeError("Failed to fetch");
		add();
		await seconds(0.3);
		expect(cart.grandTotal).toBe(FULL);
		cart.settleThePrice();
		expect(cart.grandTotal).toBe(ALONE);
	});

	it("priced alone as the payment window opens, does not change when the server answers again", async () => {
		server.refuses = new TypeError("Failed to fetch");
		add();
		await seconds(0.3);
		server.refuses = null;
		cart.settleThePrice();
		usePOSUIStore().showPaymentDialog = true;
		await seconds(30);
		expect(cart.grandTotal).toBe(ALONE);
		usePOSUIStore().showPaymentDialog = false;
		await seconds(2);
		expect(cart.grandTotal).toBe(ASKED);
	});

	it("priced by the server, is left alone when the payment window opens on it", async () => {
		add();
		await seconds(2);
		cart.settleThePrice();
		expect(cart.grandTotal).toBe(ASKED);
	});

	it("does not change under the cashier's hand when the answer comes while the customer pays", async () => {
		server.refuses = nobody();
		add();
		await seconds(20);
		Object.assign(server, { refuses: null, takes: 3000 });
		const { asked } = server;
		while (server.asked === asked) await seconds(0.1);
		usePOSUIStore().showPaymentDialog = true;
		await seconds(30);
		expect(cart.grandTotal).toBe(ALONE);
		usePOSUIStore().showPaymentDialog = false;
		await seconds(5);
		expect(cart.grandTotal).toBe(ASKED);
	});

	it("whose question is lost while the customer already pays, has the price the till knows at once", async () => {
		server.refuses = nobody();
		add();
		usePOSUIStore().showPaymentDialog = true;
		await seconds(0.3);
		expect([cart.grandTotal, server.asked]).toEqual([ALONE, 1]);
		await seconds(60);
		expect([cart.grandTotal, server.asked]).toEqual([ALONE, 1]);
	});

	it("loses an offer the cashier takes off among several, and does not have it back by itself", async () => {
		server.names = ["AUTUMN", "SALE"];
		usePOSOffersStore().setAvailableOffers([...usePOSOffersStore().availableOffers, offTheSale("SALE", 10)]);
		add();
		await seconds(2);
		expect(cart.appliedOffers.map((entry) => entry.code)).toEqual(["AUTUMN", "SALE"]);
		const gone = cart.removeOffer("SALE");
		await seconds(5);
		await gone;
		expect(cart.appliedOffers.map((entry) => entry.code)).toEqual(["AUTUMN"]);
	});

	it("goes on, when the network goes, with the offer the server took off the sale, not with one it only named", async () => {
		// « VIP » is one only the server can judge: it was asked about, it is named in the answer, and nothing was taken off for it
		usePOSOffersStore().setAvailableOffers([...usePOSOffersStore().availableOffers, offTheSale("SALE", 10), offTheSale("VIP", 30, { only_online: 1 })]);
		Object.assign(server, { names: ["AUTUMN", "SALE", "VIP"], offTheSale: 5.1 });
		add();
		await seconds(2);
		expect(cart.grandTotal).toBe(45.9);
		network.say(true);
		add();
		await seconds(2);
		expect(cart.grandTotal).toBe(91.8);
	});

	// A server that restarts must not make the till generous (27.12.2026): « 10 % off the sale, for resellers » went to every passer-by, because the till only asks whom an offer is for once it is cut off
	it.each([
		["for the customers of one group", { customer_groups: ["Resellers"] }],
		["for one territory", { territories: ["Geneva"] }],
		["that only the server can judge", { only_online: 1 }],
	])("gives nobody an offer %s while the server is away, on the sale or on a line", async (_what, reserved) => {
		const everybodys = usePOSOffersStore().availableOffers;
		const ofTheLine = { ...everybodys[0], name: "THEIRS", title: "THEIRS", discount_percentage: 50, ...reserved };
		usePOSOffersStore().setAvailableOffers([...everybodys, offTheSale("SALE", 10, reserved), ofTheLine]);
		server.refuses = nobody();
		add();
		await seconds(3);
		expect([cart.grandTotal, cart.appliedOffers.map((entry) => entry.code)]).toEqual([ALONE, ["AUTUMN"]]);
		// It is asked about them all the same once it is back: it is the one that knows
		Object.assign(server, { refuses: null, names: ["AUTUMN", "SALE", "THEIRS"] });
		await seconds(10.5);
		expect([cart.grandTotal, cart.appliedOffers.map((entry) => entry.code).sort()]).toEqual([ASKED, ["AUTUMN", "SALE", "THEIRS"]]);
	});

	it("gives a reseller the offer of the resellers while the server is away", async () => {
		usePOSOffersStore().setAvailableOffers([...usePOSOffersStore().availableOffers, offTheSale("SALE", 10, { customer_groups: ["Resellers"] })]);
		server.refuses = nobody();
		await cart.setCustomer({ name: "CUST-1", customer_name: "A shop", customer_group: "Resellers", territory: "Geneva" });
		add();
		await seconds(3);
		expect([cart.grandTotal, cart.appliedOffers.map((entry) => entry.code)]).toEqual([53.55, ["AUTUMN", "SALE"]]);
		server.refuses = null;
		await seconds(10.5);
	});

	it("emptied meanwhile, is not asked about", async () => {
		server.refuses = nobody();
		add();
		await seconds(2);
		await cart.clearCart();
		await seconds(1);
		const { asked } = server;
		await seconds(60);
		expect([cart.grandTotal, server.asked]).toEqual([0, asked]);
	});
});
