// @vitest-environment jsdom
//// Neoffice — added file (no upstream equivalent). The whole payment window, opened, with « Cash in euros » (asked on 2026-12-21): the notes in, the
//// change in francs, a ticket paid in two moneys, a part of a ticket, and what the window hands to the sale. What the server and the offline copy
//// answer is given; nothing of the window itself is replaced.
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import invoiceManagementSource from "@/components/invoices/InvoiceManagement.vue?raw";
import { usePOSSettingsStore } from "@/stores/posSettings";
import partialPaymentsSource from "@/components/partials/PartialPayments.vue?raw";

const server = vi.hoisted(() => ({ methods: [], reads: 0 }));

vi.mock("frappe-ui", () => ({
	Dialog: { props: ["modelValue", "options"], template: `<div v-if="modelValue"><slot name="body-content" /><slot name="actions" /></div>` },
	Button: { template: "<button><slot /></button>" },
	FeatherIcon: { props: ["name"], template: "<i />" },
	call: vi.fn(async () => null),
	createResource: (options) => {
		const resource = {
			data: null,
			loading: false,
			async fetch() {
				if (!options.url?.endsWith("get_payment_methods")) return null;
				options.onSuccess?.(structuredClone(server.methods));
				return server.methods;
			},
			submit: async () => null,
		};
		resource.reload = resource.fetch;
		return resource;
	},
}));
vi.mock("@/utils/offline/workerClient", () => ({ offlineWorker: { getCachedPaymentMethods: async () => structuredClone(server.methods) } }));
vi.mock("@/utils/offline/cache", async (original) => ({
	...(await original().catch(() => ({}))),
	cachePaymentMethodsFromServer: async () => {
		server.reads += 1;
		return { payment_methods: structuredClone(server.methods) };
	},
}));

const said = (text, values) => (Array.isArray(values) ? text.replace(/\{(\d)\}/g, (_, i) => values[i]) : text);
const CASH = { mode_of_payment: "Cash", type: "Cash", account_type: "Cash", default: 1 };
const EUROS = { mode_of_payment: "Cash in euros", type: "Cash", account_type: "Cash", currency: "EUR", symbol: "€", rate: 0.93 };
const CARD = { mode_of_payment: "Card", type: "Bank", account_type: "Bank" };

let wrapper;
let PaymentDialog;
beforeAll(async () => {
	globalThis.__ = window.__ = said;
	window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
	window.ResizeObserver = window.ResizeObserver || class { observe() {} unobserve() {} disconnect() {} };
	Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1366 });
	Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: 768 });
	PaymentDialog = (await import("../PaymentDialog.vue")).default;
}, 60000);
afterAll(() => {
	delete globalThis.__;
});
beforeEach(() => {
	setActivePinia(createPinia());
	localStorage.clear();
	server.methods = [CASH, EUROS, CARD];
	server.reads = 0;
	window.innerWidth = 1366;
});
afterEach(() => wrapper?.unmount());

async function open(props = {}) {
	wrapper = mount(PaymentDialog, {
		props: { modelValue: false, grandTotal: 12.5, subtotal: 12.5, currency: "CHF", posProfile: "Till", company: "Company", ...props },
		global: { mocks: { __: said }, stubs: { CardPresentDialog: true, QRPaymentDialog: true, RoomChargeDialog: true } },
		attachTo: document.body,
	});
	await flushPromises();
	await wrapper.setProps({ modelValue: true });
	await flushPromises();
}
const at = (name) => wrapper.find(`[data-test="${name}"]`);
const flat = (one) => one.text().replace(/\s+/g, " ");
async function pick(mode) {
	wrapper.vm.selectPaymentMethod(wrapper.vm.paymentMethods.find((method) => method.mode_of_payment === mode));
	await flushPromises();
}
async function hand(...notes) {
	for (const note of notes) await wrapper.find(`[data-piece="${note * 100}"]`).trigger("click");
	await nextTick();
}
async function collect() {
	await at("cash-collect").trigger("click");
	await flushPromises();
}
const paid = () => wrapper.emitted("payment-completed")?.at(-1)[0];
const entered = () => wrapper.findAll('[data-test="payment-entry"]').map(flat);

describe("a sale paid with euros", () => {
	it("takes 20 € for 12.50 and gives 6.10 back in francs", async () => {
		await open();
		await pick("Cash in euros");
		expect(at("cash-part-figure").text()).toBe("13.45");
		expect(at("cash-collect").attributes("disabled")).toBeDefined();
		await hand(20);
		expect(flat(at("cash-collect"))).toContain("Collect 20.00 €");
		await collect();

		expect(paid()).toMatchObject({ change_amount: 6.1, paid_amount: 18.6, is_partial_payment: false, tip_amount: 0 });
		expect(paid().payments).toHaveLength(1);
		expect(paid().payments[0]).toMatchObject({
			mode_of_payment: "Cash in euros",
			amount: 18.6,
			type: "Cash",
			drawer_currency: "EUR",
			drawer_amount: 20,
			drawer_rate: 0.93,
		});
	});

	it("takes 10 € for what they are worth, and the rest in francs", async () => {
		await open();
		await pick("Cash in euros");
		await hand(10);
		await collect();
		expect(paid()).toBeUndefined();
		expect(entered()[0]).toContain("Cash in euros · 10.00 €");
		await pick("Cash");
		expect(at("cash-part-figure").text()).toBe("3.20");
		await collect();

		expect(paid()).toMatchObject({ change_amount: 0, paid_amount: 12.5 });
		expect(paid().payments.map((one) => [one.mode_of_payment, one.amount, one.drawer_amount])).toEqual([
			["Cash in euros", 9.3, 10],
			["Cash", 3.2, undefined],
		]);
	});

	it("gives the change of a part at once, and counts it with the ticket's", async () => {
		await open({ grandTotal: 50, subtotal: 50, allowPartialPayment: true });
		await pick("Cash in euros");
		await wrapper.findAll('[data-test="cash-part-share"]')[0].trigger("click");
		expect(at("cash-part-figure").text()).toBe("26.90");
		await hand(20, 10);
		expect(flat(at("cash-well"))).toContain("To give back in francs2.90");
		await collect();
		expect(paid()).toBeUndefined();
		expect(entered()[0]).toContain("25.00");
		// The button of the mode says what it paid, like that line: not the worth of the notes, part of which went back (23.12.2026)
		const mode = wrapper.findAll("button").find((one) => flat(one).startsWith("Cash in euros"));
		expect(flat(mode)).toContain("25.00");
		expect(flat(mode)).not.toContain("27.90");
		// The rest cannot stay owed: what went back would be nowhere
		await pick("Cash");
		expect(at("cash-partial-payment").attributes("disabled")).toBeDefined();
		await pick("Card");
		await wrapper.vm.addCustomPayment(wrapper.vm.lastSelectedMethod, 25);
		await flushPromises();
		wrapper.vm.completePayment();
		await flushPromises();

		expect(paid()).toMatchObject({ change_amount: 2.9, paid_amount: 52.9, is_partial_payment: false });
		expect(paid().payments.map((one) => one.amount)).toEqual([27.9, 25]);
	});

	it("waits for new notes after a half: the other half is the same amount, and nobody handed it over yet", async () => {
		await open();
		await pick("Cash in euros");
		await wrapper.findAll('[data-test="cash-part-share"]')[0].trigger("click");
		await hand(10);
		await collect();
		expect(entered()).toHaveLength(1);
		expect(at("cash-part-figure").text()).toBe("6.75");
		expect(at("cash-received").element.value).toBe("");
		expect(at("cash-collect").attributes("disabled")).toBeDefined();
		await collect();
		expect(entered()).toHaveLength(1);
		expect(paid()).toBeUndefined();
	});
	it("never takes « the rest » in euros without counting the notes", async () => {
		await open();
		await pick("Cash in euros");
		expect(wrapper.vm.exactCashMethod).toBeNull();
		wrapper.vm.quickAddPayment(wrapper.vm.lastSelectedMethod);
		await wrapper.vm.addCustomPayment(wrapper.vm.lastSelectedMethod, 12.5);
		await flushPromises();
		expect(entered()).toEqual([]);
	});

	it("reads the rate again each time it opens", async () => {
		await open();
		await wrapper.setProps({ modelValue: false });
		server.methods = [CASH, { ...EUROS, rate: 0.95 }, CARD];
		await wrapper.setProps({ modelValue: true });
		await flushPromises();
		await pick("Cash in euros");
		await hand(20);
		await collect();
		expect(server.reads).toBeGreaterThan(1);
		expect(paid().payments[0]).toMatchObject({ amount: 19, drawer_rate: 0.95 });
	});

	it("counts the notes on a phone too", async () => {
		window.innerWidth = 390;
		await open();
		await pick("Cash in euros");
		expect(at("cash-notes-on-a-phone").exists()).toBe(true);
		expect(flat(at("cash-notes-on-a-phone"))).toContain("12.50 CHF · 1 € = 0.93 CHF");
		await hand(20);
		wrapper.vm.payTheRestOnAPhone();
		await flushPromises();
		expect(paid()).toMatchObject({ change_amount: 6.1, paid_amount: 18.6 });
	});
});

describe("a sale paid with euros at a till that gives its change in euros", () => {
	const GIVING = { ...EUROS, change_in_currency: 1 };
	beforeEach(() => {
		server.methods = [CASH, GIVING, CARD];
	});

	it("takes 20 € for 12.50, gives 6.55 € back and nothing in francs", async () => {
		await open();
		await pick("Cash in euros");
		await hand(20);
		expect(flat(at("cash-collect"))).toContain("Collect 20.00 €");
		await collect();

		expect(paid()).toMatchObject({ change_amount: 0, paid_amount: 12.5, is_partial_payment: false, tip_amount: 0 });
		expect(paid().change_in_currency).toBe("6.55\u00a0€");
		expect(paid().payments).toHaveLength(1);
		expect(paid().payments[0]).toMatchObject({ amount: 12.5, drawer_amount: 13.45, drawer_change: 6.55, drawer_rate: 0.93 });
	});

	it("gives francs for this sale when the cashier says so, and euros again for the next one", async () => {
		await open();
		await pick("Cash in euros");
		await hand(20);
		await at("cash-turn-change").trigger("click");
		await collect();
		expect(paid()).toMatchObject({ change_amount: 6.1, paid_amount: 18.6, change_in_currency: "" });
		expect(paid().payments[0]).toMatchObject({ amount: 18.6, drawer_amount: 20 });

		await wrapper.setProps({ modelValue: false });
		await wrapper.setProps({ modelValue: true });
		await flushPromises();
		await pick("Cash in euros");
		await hand(20);
		expect(flat(at("cash-well"))).toContain("To give back in euros");
	});

	it("forgets the francs of a window that was closed without a payment", async () => {
		await open();
		await pick("Cash in euros");
		await hand(20);
		await at("cash-turn-change").trigger("click");
		await wrapper.setProps({ modelValue: false });
		await wrapper.setProps({ modelValue: true });
		await flushPromises();
		await pick("Cash in euros");
		await hand(20);
		expect(flat(at("cash-well"))).toContain("To give back in euros");
	});

	it("pays a part in euros and the rest by card, the change of the part in euros", async () => {
		await open({ grandTotal: 25, subtotal: 25, allowPartialPayment: true });
		await pick("Cash in euros");
		await wrapper.findAll('[data-test="cash-part-share"]')[0].trigger("click");
		await hand(20);
		await collect();
		expect(paid()).toBeUndefined();
		expect(entered()[0]).toContain("Cash in euros · 20.00 €");
		// Nothing went back in francs: the rest may stay owed, as for any part
		await pick("Cash");
		expect(at("cash-partial-payment").attributes("disabled")).toBeUndefined();
		await pick("Card");
		await wrapper.vm.addCustomPayment(wrapper.vm.lastSelectedMethod, 12.5);
		await flushPromises();
		if (!paid()) wrapper.vm.completePayment();
		await flushPromises();
		expect(paid()).toMatchObject({ change_amount: 0, paid_amount: 25, change_in_currency: "6.55\u00a0€" });
		expect(paid().payments.map((one) => one.amount)).toEqual([12.5, 12.5]);
	});

	it("asks before giving back more than the sale is worth", async () => {
		await open();
		await pick("Cash in euros");
		await hand(200);
		await collect();
		expect(paid()).toBeUndefined();
		expect(wrapper.vm.overpayConfirmMessage).toBe("Change due would be 186.55\u00a0€. Continue?");
		wrapper.vm.resolveOverpayConfirm(true);
		await flushPromises();
		expect(paid()).toMatchObject({ change_amount: 0, change_in_currency: "186.55\u00a0€" });
	});

	it("keeps in euros the tip the customer leaves, booked in francs", async () => {
		usePOSSettingsStore().settings.enable_till_tips = 1;
		await open();
		await pick("Cash in euros");
		await hand(20);
		await at("cash-give-back").setValue("5");
		await collect();
		expect(paid()).toMatchObject({ change_amount: 0, paid_amount: 13.95, tip_amount: 1.45, change_in_currency: "5.00\u00a0€" });
		expect(paid().payments[0]).toMatchObject({ amount: 13.95, drawer_amount: 15, drawer_change: 5 });
	});

	it("follows the till manager's choice each time it opens", async () => {
		await open();
		await wrapper.setProps({ modelValue: false });
		server.methods = [CASH, EUROS, CARD];
		await wrapper.setProps({ modelValue: true });
		await flushPromises();
		await pick("Cash in euros");
		await hand(20);
		expect(flat(at("cash-well"))).toContain("To give back in francs");
	});
});

describe("the rest of an older sale", () => {
	it("is not paid with the notes of another currency, which the server refuses there", async () => {
		await open({ paysAnOlderSale: true });
		expect(wrapper.vm.paymentMethods.map((method) => method.mode_of_payment)).toEqual(["Cash", "Card"]);
	});

	it("is what the two lists of older sales open the window for", () => {
		for (const source of [invoiceManagementSource, partialPaymentsSource]) {
			expect(source).toMatch(/<PaymentDialog\s+v-model="showPaymentDialog"\s+pays-an-older-sale/);
		}
	});
});

describe("a sale paid in francs", () => {
	it("is as it was: the exact amount in one press, no note of another currency", async () => {
		await open();
		expect(at("cash-part-worth").exists()).toBe(false);
		expect(wrapper.findAll(".till-cash__piece--coin").length).toBeGreaterThan(0);
		await collect();
		expect(paid()).toMatchObject({ change_amount: 0, paid_amount: 12.5 });
		expect(paid().payments[0]).toMatchObject({ mode_of_payment: "Cash", amount: 12.5 });
		expect(paid().payments[0].drawer_currency).toBeUndefined();
	});

	it("opens on the exact amount of the other half, not on the note of the first one", async () => {
		await open();
		await pick("Cash");
		await wrapper.findAll('[data-test="cash-part-share"]')[0].trigger("click");
		await hand(20);
		await collect();
		expect(entered()).toHaveLength(1);
		expect(at("cash-received").element.value).toBe("6.25");
		expect(wrapper.find(".till-cash__count").exists()).toBe(false);
	});
	it("starts again for each person of a bill split in equal shares", async () => {
		await open({ grandTotal: 30, subtotal: 30 });
		await pick("Cash");
		wrapper.vm.activateSplit(3);
		await flushPromises();
		await hand(20);
		await collect();
		expect(entered()).toHaveLength(1);
		expect(at("cash-received").element.value).toBe("10.00");
	});
});
