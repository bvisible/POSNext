/**
 * //// Neoffice — added file (no upstream equivalent). The cart of a customer's phone put on hold at the till is still that cart when its ticket is opened again (28.12.2026). Held, the ticket
 * //// forgot it: what she had paid on her phone was asked of her once more, a second invoice was made, and her own cart, paid, stayed in the list to be sold again.
 * //// The page is too large to mount: its two functions are taken from its source and played on the real stores, the site and the device's storage standing in.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import pageSource from "../POSSale.vue?raw";

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? args.reduce((out, arg, at) => out.replace(`{${at}}`, arg), s) : s);
});
const toast = vi.hoisted(() => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn() }));
const call = vi.hoisted(() => vi.fn());
const network = vi.hoisted(() => ({ isOffline: false }));
const device = vi.hoisted(() => ({ tickets: [] }));
const settings = vi.hoisted(() => ({ settings: { enable_shop_scan: 1 }, shouldEnforceStockValidation: () => false }));

vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }));
vi.mock("@/utils/offline", () => ({ isOffline: () => network.isOffline, getCachedItem: vi.fn(async () => null) }));
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: network }));
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => settings }));
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Shop till", profileCurrency: "CHF" }) }));
vi.mock("@/utils/apiWrapper", () => ({ call }));
vi.mock("@/composables/useOpenTable", () => ({
	customerOfTheOrder: (order) => ({ name: order.customer, customer_name: order.customer_name }),
}));
vi.mock("@/utils/draftManager", () => {
	const kept = (data) => JSON.parse(JSON.stringify(data));
	return {
		saveDraft: vi.fn(async (data) => {
			const ticket = { ...kept(data), draft_id: `DRAFT-${device.tickets.length + 1}` };
			device.tickets.push(ticket);
			return ticket;
		}),
		updateDraft: vi.fn(async (id, data) => Object.assign(device.tickets.find((one) => one.draft_id === id), kept(data))),
		deleteDraft: vi.fn(async (id) => {
			device.tickets = device.tickets.filter((one) => one.draft_id !== id);
		}),
		getAllDrafts: vi.fn(async () => kept(device.tickets)),
	};
});

const { usePOSCartStore } = await import("@/stores/posCart");
const { usePOSDraftsStore } = await import("@/stores/posDrafts");
const shopCart = await import("@/composables/useShopCart");
const { heldLineTerms } = await import("@/utils/linePriceTerms");

const line = (code, rate) => ({ item_code: code, item_name: code, qty: 1, rate, price_list_rate: rate, amount: rate, uom: "Nos", stock_uom: "Nos", conversion_factor: 1, is_stock_item: 0 });
const LACQUER = line("LACQUER", 10);
let onThePhone;
let whatBecame;

/** The functions of the page that hold a ticket and open it, on the stores of the test. */
function thePage() {
	const at = pageSource.indexOf("async function handleSaveDraft() {");
	const code = pageSource.slice(at, pageSource.indexOf("function handleReturnCreated(", at));
	const gestures = shopCart.useShopCart();
	const needs = {
		cartStore: usePOSCartStore(),
		draftsStore: usePOSDraftsStore(),
		appointmentGestures: { takeBack: vi.fn() },
		appointmentToHold: () => null,
		shopCartGestures: gestures,
		phoneCartToHold: shopCart.phoneCartToHold,
		uiStore: { showDraftDialog: true },
		computeCartHash: () => "",
		log: { error: (...said) => { throw said.at(-1); } },
		showError: toast.showError,
		heldLineTerms,
		payAsChosenOnline: vi.fn(),
	};
	return new Function(
		...Object.keys(needs),
		`let previousCartHash = ""\n${code}\nreturn { handleSaveDraft, handleLoadDraft }`,
	)(...Object.values(needs));
}

const lines = (cart) => cart.invoiceItems.filter((item) => !item.is_free_item).map((item) => [item.item_code, item.quantity, item.rate]);
const asked = (method) => call.mock.calls.filter(([name]) => name.endsWith(method)).map(([, args]) => args);

describe("the cart of a phone put on hold at the till", () => {
	let cart;
	let page;
	beforeEach(() => {
		setActivePinia(createPinia());
		device.tickets = [];
		network.isOffline = false;
		for (const said of Object.values(toast)) said.mockReset();
		onThePhone = {
			invoice: "ACC-SINV-1", code: "K7Q-24M", status: "Paid", customer: "PASSAGE", customer_name: "Passage",
			grand_total: 40, paid_amount: 40, items: [{ ...line("COMB", 40), line: "ROW-1" }],
		};
		whatBecame = { state: "open", paid_amount: 40 };
		call.mockReset();
		call.mockImplementation(async (method) => {
			if (method.endsWith("open_shop_cart")) return onThePhone && JSON.parse(JSON.stringify(onThePhone));
			if (method.endsWith("sale_to_collect")) return whatBecame;
			return {};
		});
		cart = usePOSCartStore();
		cart.setPosProfile("Shop till");
		page = thePage();
	});
	const held = async () => {
		await shopCart.useShopCart().takeOver("K7Q-24M");
		cart.$patch({ shopCartCheckOpen: false });
		cart.addItem(LACQUER, 1);
		await page.handleSaveDraft();
		expect(cart.invoiceItems).toHaveLength(0);
		expect([cart.shopCart ?? null, cart.shopCartInvoice, cart.guestPaidAmount]).toEqual([null, null, 0]);
		return device.tickets[0];
	};

	it("is the same cart when its ticket is opened again: the phone's sale, what was paid, and the article that was added", async () => {
		const ticket = await held();

		expect(await page.handleLoadDraft(ticket)).toBe(true);

		expect([cart.shopCartInvoice, cart.guestPaidAmount]).toEqual(["ACC-SINV-1", 40]);
		expect(lines(cart)).toEqual([["COMB", 1, 40], ["LACQUER", 1, 10]]);
		// Its check can still be made from the cart; it was opened once already
		expect(cart.shopCartCheck).toMatchObject({ code: "K7Q-24M", paid_amount: 40 });
		expect(cart.shopCartCheckOpen).toBe(false);
	});

	it("held again, it is still that cart", async () => {
		await page.handleLoadDraft(await held());
		await page.handleSaveDraft();
		expect(device.tickets).toHaveLength(1);
		await page.handleLoadDraft(device.tickets[0]);
		expect([cart.shopCartInvoice, cart.guestPaidAmount]).toEqual(["ACC-SINV-1", 40]);
	});

	it("paid on the phone while its ticket waited, nothing is asked of her again, and the cart is checked", async () => {
		onThePhone.status = "At the counter";
		onThePhone.paid_amount = 0;
		const ticket = await held();
		onThePhone.status = "Paid";
		onThePhone.paid_amount = 40;

		await page.handleLoadDraft(ticket);

		expect(cart.guestPaidAmount).toBe(40);
		expect(cart.shopCartCheckOpen).toBe(true);
	});

	it("without the network it goes on as it was held", async () => {
		const ticket = await held();
		network.isOffline = true;
		call.mockClear();

		expect(await page.handleLoadDraft(ticket)).toBe(true);

		expect([cart.shopCartInvoice, cart.guestPaidAmount, cart.shopCart.code]).toEqual(["ACC-SINV-1", 40, "K7Q-24M"]);
		expect(call).not.toHaveBeenCalled();
	});

	it("sold at another till meanwhile, its ticket stays on hold, the reason is said and the cart stays as it was", async () => {
		const ticket = await held();
		cart.addItem(line("SOAP", 5), 1);
		onThePhone = null;
		whatBecame = { state: "collected", why: "This sale was already collected by Lea (14:32): invoice ACC-SINV-1." };

		expect(await page.handleLoadDraft(ticket)).toBe(false);

		expect(toast.showError.mock.calls.at(-1)[0]).toMatch(/K7Q-24M.*already collected by Lea/);
		expect(lines(cart)).toEqual([["SOAP", 1, 5]]);
		expect(device.tickets).toHaveLength(1);
	});

	it("a cart nobody paid that the phone no longer has is an ordinary sale: its articles are in front of the cashier", async () => {
		onThePhone.status = "At the counter";
		onThePhone.paid_amount = 0;
		const ticket = await held();
		onThePhone = null;
		whatBecame = { state: "gone" };

		expect(await page.handleLoadDraft(ticket)).toBe(true);

		expect(lines(cart)).toEqual([["COMB", 1, 40], ["LACQUER", 1, 10]]);
		expect([cart.shopCart, cart.shopCartInvoice, cart.guestPaidAmount]).toEqual([null, null, 0]);
	});

	it("the site does not answer: the ticket stays on hold, never a second sale of a cart already paid", async () => {
		const ticket = await held();
		call.mockRejectedValue(new Error("Failed to fetch"));

		expect(await page.handleLoadDraft(ticket)).toBe(false);
		expect(toast.showError).toHaveBeenCalled();
		expect(cart.invoiceItems).toHaveLength(0);
	});

	it("taken over again, by its code or from the list, its held ticket is opened with what was added", async () => {
		await held();
		const opens = vi.fn((ticket) => page.handleLoadDraft(ticket));

		expect(await shopCart.useShopCart({ openHeldTicket: opens }).takeOver("k7q24m")).toBe(true);

		expect(opens).toHaveBeenCalledTimes(1);
		expect(lines(cart)).toEqual([["COMB", 1, 40], ["LACQUER", 1, 10]]);
		expect(cart.currentDraftId).toBe("DRAFT-1");
	});

	it("an ordinary ticket keeps no phone's cart and asks the site nothing", async () => {
		cart.addItem(LACQUER, 1);
		await page.handleSaveDraft();
		expect(device.tickets[0].phone_cart).toBeNull();
		await page.handleLoadDraft(device.tickets[0]);
		expect(asked("open_shop_cart")).toEqual([]);
	});

	it("a sale made without the network says which cart of a phone it pays: the site books that one, with what she paid", () => {
		const from = pageSource.indexOf("const invoiceData = {", pageSource.indexOf("if (offlineStore.isOffline) {", pageSource.indexOf("async function processPayment")));
		const payload = pageSource.slice(from, pageSource.indexOf("const saveResult = await offlineStore.saveInvoiceOffline", from));
		expect(payload).toContain("...(cartStore.shopCart ? { pays_order: cartStore.shopCartInvoice } : {})");
	});
});
