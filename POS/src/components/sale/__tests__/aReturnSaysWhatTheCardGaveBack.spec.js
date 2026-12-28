// @vitest-environment jsdom
//// Neoffice — added file (no upstream equivalent). The refund window, a ticket paid by card or TWINT: what the site says of that money (`card_refunds`) is told to the
//// cashier, and what is left to give back by hand stays on screen until it is read. The site said it in a message this window never showed (26.12.2026).
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ answers: {} }));
const toasts = vi.hoisted(() => []);

vi.mock("frappe-ui", () => ({
	Dialog: {
		props: ["modelValue", "options"],
		template: `<div v-if="modelValue" class="window"><h2>{{ options.title }}</h2><slot name="body-content" /><slot name="actions" /></div>`,
	},
	Button: { template: "<button><slot /></button>" },
	FeatherIcon: { props: ["name"], template: "<i />" },
	call: vi.fn(async () => null),
	createResource: (options) => {
		const ask = async () => {
			const answer = structuredClone(server.answers[options.url.split(".").pop()] ?? null);
			options.onSuccess?.(answer);
			return answer;
		};
		return { data: null, loading: false, fetch: ask, reload: ask, submit: ask };
	},
}));
//// Neoffice — the refund is the till's drawer since 28.12.2026: its slots alone are read here
vi.mock("@/components/NeoDrawer.vue", () => ({
	default: {
		name: "NeoDrawer",
		props: ["modelValue", "title", "eyebrow", "cardStays", "canGoBack", "backLabel", "still", "quietFocus"],
		emits: ["update:modelValue", "back"],
		template: `<section v-if="modelValue"><h2>{{ title }}</h2><slot name="tools" /><div class="overflow-y-auto"><slot /></div><aside><slot name="card-head" /><slot name="card" /></aside><footer><slot name="foot" /></footer></section>`,
	},
}));
vi.mock("@/composables/useAuthorization", () => ({
	useAuthorization: () => ({ requireAuthorization: async () => ({ token: null }) }),
}));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: (text) => toasts.push(text), showError: vi.fn(), showWarning: vi.fn() }),
}));

const said = (text, values) =>
	Array.isArray(values) ? text.replace(/\{(\d)\}/g, (_, i) => values[i]) : text;

let wrapper;
let ReturnInvoiceDialog;
beforeAll(async () => {
	globalThis.__ = window.__ = said;
	window.matchMedia =
		window.matchMedia ||
		(() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
	ReturnInvoiceDialog = (await import("../ReturnInvoiceDialog.vue")).default;
}, 60000);
afterAll(() => {
	delete globalThis.__;
});
beforeEach(() => {
	setActivePinia(createPinia());
	toasts.length = 0;
});
afterEach(() => wrapper?.unmount());

const BACK = { mode_of_payment: "Card", amount: 6.25, said: "refunded", text: "Terminal gave back CHF 6.25." };
const BY_HAND = { mode_of_payment: "Card", amount: 6.25, said: "by_hand", text: "Terminal did not accept the refund." };
const UNKNOWN = { mode_of_payment: "Card", amount: 6.25, said: "unknown", text: "Terminal has not confirmed the refund." };

/** One article of a sale paid by card taken back; `card_refunds` is what the site answers of the money. */
async function takenBack(card_refunds) {
	server.answers = {
		get_returnable_invoices: [],
		get_payment_methods: [{ mode_of_payment: "Card", type: "Bank" }],
		check_invoice_return_validity: { valid: true },
		submit_invoice: { name: "RET-1", grand_total: -6.25, card_refunds },
		prepare_return_invoice: {
			return_against: "SINV-1",
			customer: "Guest",
			company: "Company",
			items: [
				{
					item_code: "Plate",
					item_name: "Plate",
					sales_invoice_item: "row-1",
					qty: -3,
					remaining_qty: 3,
					original_qty: 3,
					already_returned: 0,
					rate: 6.25,
					rate_with_tax: 6.25,
				},
			],
			_original_invoice: {
				grand_total: 18.75,
				paid_amount: 18.75,
				outstanding_amount: 0,
				payments: [{ mode_of_payment: "Card", amount: 18.75 }],
			},
		},
	};
	wrapper = mount(ReturnInvoiceDialog, {
		props: {
			modelValue: false,
			posProfile: "Till",
			posOpeningShift: "POS-1",
			currency: "CHF",
			preselectedInvoice: { name: "SINV-1" },
			"onUpdate:modelValue": (open) => wrapper.setProps({ modelValue: open }),
		},
		global: { mocks: { __: said } },
		attachTo: document.body,
	});
	await flushPromises();
	await wrapper.setProps({ modelValue: true });
	await flushPromises();
	const [row] = wrapper.vm.returnItems;
	wrapper.vm.toggleItemSelection(row);
	row.return_qty = 1;
	await flushPromises();
	await wrapper.vm.createReturnResource.submit();
	await flushPromises();
}
const windows = () => wrapper.findAll(".window").map((row) => row.text());

describe("a return tells the cashier what the card gave back", () => {
	it("given back: the window closes and says so", async () => {
		await takenBack([BACK]);
		expect(windows()).toEqual([]);
		expect(toasts).toEqual([`Return invoice RET-1 created successfully ${BACK.text}`]);
	});

	it.each([
		["refused", BY_HAND],
		["not confirmed", UNKNOWN],
	])("%s: it stays on screen until it is read", async (_, outcome) => {
		await takenBack([outcome]);
		const [only, ...others] = windows();
		expect(others).toEqual([]);
		expect(only).toContain("Return invoice RET-1 created successfully");
		expect(only).toContain(outcome.text);
		expect(toasts).toEqual([]);
		await wrapper.find(".window button").trigger("click");
		expect(windows()).toEqual([]);
	});

	it("given back in part: what is left to do comes first, and what went back is said too", async () => {
		await takenBack([BACK, { ...BY_HAND, amount: 12.5 }]);
		const [only] = windows();
		expect(only.indexOf(BY_HAND.text)).toBeGreaterThan(-1);
		expect(only.indexOf(BACK.text)).toBeGreaterThan(only.indexOf(BY_HAND.text));
	});

	it("in cash there is nothing to say of a card", async () => {
		await takenBack(undefined);
		expect(windows()).toEqual([]);
		expect(toasts).toEqual(["Return invoice RET-1 created successfully"]);
	});
});
