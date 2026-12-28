// @vitest-environment jsdom
//// Neoffice — added file (no upstream equivalent). The whole refund window, opened on a sale paid by several modes: before the merge of upstream's develop
//// 74d22c81 the cashier had to share a part of it out by hand, and the change given back was not taken off what the cash had kept.
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { initPrecision } from "@/utils/currency";

const server = vi.hoisted(() => ({ answers: {}, sent: [] }));

vi.mock("frappe-ui", () => ({
	Dialog: {
		props: ["modelValue", "options"],
		template: `<div v-if="modelValue"><slot name="body-content" /><slot name="actions" /></div>`,
	},
	Button: { template: "<button><slot /></button>" },
	FeatherIcon: { props: ["name"], template: "<i />" },
	call: vi.fn(async () => null),
	createResource: (options) => {
		const ask = async (params) => {
			const name = options.url.split(".").pop();
			const args = options.makeParams ? options.makeParams(params) : params;
			server.sent.push([name, args]);
			const given = server.answers[name];
			const answer =
				typeof given === "function" ? await given(args) : structuredClone(given ?? null);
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
	server.sent = [];
	vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
	wrapper?.unmount();
	vi.restoreAllMocks();
});

/** A sale of six pieces at 10.00, paid as `payments` say; the till takes `modes`. */
async function open(payments, modes = ["Cash", "Card"]) {
	server.answers = {
		get_returnable_invoices: [],
		get_payment_methods: modes.map((mode) => ({
			mode_of_payment: mode,
			type: mode === "Cash" ? "Cash" : "Bank",
		})),
		check_invoice_return_validity: { valid: true },
		prepare_return_invoice: {
			return_against: "SINV-1",
			customer: "Marie",
			company: "Company",
			items: [
				{
					item_code: "Cream",
					item_name: "Cream",
					sales_invoice_item: "row-1",
					qty: -6,
					remaining_qty: 6,
					original_qty: 6,
					already_returned: 0,
					rate: 10,
					rate_with_tax: 10,
				},
			],
			_original_invoice: {
				grand_total: 60,
				paid_amount: 60,
				outstanding_amount: 0,
				payments,
			},
		},
		get_what_goes_back_as_points: null,
		submit_invoice: { name: "SINV-2", grand_total: -10 },
	};
	wrapper = mount(ReturnInvoiceDialog, {
		props: {
			modelValue: false,
			posProfile: "Till",
			posOpeningShift: "POS-1",
			currency: "CHF",
			preselectedInvoice: { name: "SINV-1" },
		},
		global: { mocks: { __: said } },
		attachTo: document.body,
	});
	await flushPromises();
	await wrapper.setProps({ modelValue: true });
	await flushPromises();
	wrapper.vm.toggleItemSelection(wrapper.vm.returnItems[0]);
}
async function giveBack(qty) {
	wrapper.vm.returnItems[0].return_qty = qty;
	await flushPromises();
}
const money = () => wrapper.vm.refundPayments.map((row) => [row.mode_of_payment, row.amount]);

describe("a part of a sale paid by several modes", () => {
	it("goes back by each of them, as the customer paid", async () => {
		await open([
			{ mode_of_payment: "Card", amount: 45 },
			{ mode_of_payment: "Cash", amount: 15 },
		]);
		await giveBack(2);
		expect(money()).toEqual([
			["Card", 15],
			["Cash", 5],
		]);
		await giveBack(6);
		expect(money()).toEqual([
			["Card", 45],
			["Cash", 15],
		]);
	});

	it("does not give back by a mode what an earlier return already gave", async () => {
		await open([
			{ mode_of_payment: "Card", amount: 45, refunded: 0 },
			{ mode_of_payment: "Cash", amount: 15, refunded: 15 },
		]);
		await giveBack(2);
		expect(money()).toEqual([
			["Card", 20],
			["Cash", 0],
		]);
	});

	it("shares out to the cent, and the sum is what is given back", async () => {
		await open([
			{ mode_of_payment: "Card", amount: 40 },
			{ mode_of_payment: "Cash", amount: 20 },
		]);
		await giveBack(1);
		expect(money()).toEqual([
			["Card", 6.67],
			["Cash", 3.33],
		]);
	});

	it("leaves the drawer in coins that exist, the centimes going back by card (francs)", async () => {
		initPrecision({ smallest_currency_fraction: 0.05 });
		try {
			await open([
				{ mode_of_payment: "Card", amount: 40 },
				{ mode_of_payment: "Cash", amount: 20 },
			]);
			await giveBack(1);
			expect(money()).toEqual([
				["Card", 6.65],
				["Cash", 3.35],
			]);
			await giveBack(6);
			expect(money()).toEqual([
				["Card", 40],
				["Cash", 20],
			]);
		} finally {
			initPrecision({});
		}
	});

	it("goes to the till's own mode when it does not take the one of the sale", async () => {
		await open([{ mode_of_payment: "Voucher of the other shop", amount: 60 }]);
		await giveBack(3);
		expect(money()).toEqual([["Cash", 30]]);
	});
});
