// @vitest-environment jsdom
//// Neoffice — added file (no upstream equivalent). The refund window, a return put « on account »: what it announces is what the customer gets. A sale of 100.00
//// with 70.00 still owed on it, taken back whole, credits 30.00: the window said « Amount to Credit: 100.00 » and, below, « Cash Refund: 30.00 » (seen on
//// 2026-12-25). What the server answers is given; nothing of the window itself is replaced.
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ answers: {} }));

vi.mock("frappe-ui", () => ({
	Dialog: {
		props: ["modelValue", "options"],
		template: `<div v-if="modelValue"><slot name="body-content" /><slot name="actions" /></div>`,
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
beforeEach(() => setActivePinia(createPinia()));
afterEach(() => wrapper?.unmount());

/** The window on a sale of two articles at 50.00, `quantity` of them taken back, « on account » or not. */
async function open({ paid, outstanding, quantity = 2, onAccount = true }) {
	server.answers = {
		get_returnable_invoices: [],
		get_payment_methods: [{ mode_of_payment: "Cash", type: "Cash" }],
		check_invoice_return_validity: { valid: true },
		prepare_return_invoice: {
			return_against: "SINV-1",
			customer: "Guest",
			company: "Company",
			items: [
				{
					item_code: "Plate",
					item_name: "Plate",
					sales_invoice_item: "row-1",
					qty: -2,
					remaining_qty: 2,
					original_qty: 2,
					already_returned: 0,
					rate: 50,
					rate_with_tax: 50,
				},
			],
			_original_invoice: {
				grand_total: 100,
				paid_amount: paid,
				outstanding_amount: outstanding,
				payments: [{ mode_of_payment: "Cash", amount: paid }],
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
		},
		global: { mocks: { __: said } },
		attachTo: document.body,
	});
	await flushPromises();
	await wrapper.setProps({ modelValue: true });
	await flushPromises();
	const [row] = wrapper.vm.returnItems;
	wrapper.vm.toggleItemSelection(row);
	row.return_qty = quantity;
	await flushPromises();
	if (onAccount) await wrapper.get('[data-test="refund-way-credit"]').trigger("click");
	await flushPromises();
}
/** What the card says: its caption, its amount in large, and what comes off the debt. */
const card = () => {
	const read = (what) => wrapper.find(`[data-test="${what}"]`);
	const amount = (what) => (read(what).exists() ? Number(read(what).text().match(/(\d+\.\d\d)/)[1]) : null);
	return [read("refund-caption").text(), amount("refund-amount"), amount("refund-owed")];
};

//// Neoffice — the card says each amount once, in sight beside the lines (28.12.2026); the window said it in a notice and again in a summary
describe("a return on account says what the customer is credited", () => {
	it("a sale paid in full: all of it", async () => {
		await open({ paid: 100, outstanding: 0 });
		expect(card()).toEqual(["Kept for the customer", 100, null]);
		expect(wrapper.get('[data-test="refund-create"]').text()).toBe("Keep 100.00 for the customer");
	});

	it("a sale with 70.00 still owed: 30.00, and the 70.00 come off what is owed", async () => {
		await open({ paid: 30, outstanding: 70 });
		expect(card()).toEqual(["Kept for the customer", 30, 70]);
	});

	it("half of it taken back: nothing is credited, it is less than what is owed", async () => {
		await open({ paid: 30, outstanding: 70, quantity: 1 });
		expect(card()).toEqual(["Kept for the customer", 0, 50]);
	});

	it("a sale with a credit already open on it: the whole of what is taken back now", async () => {
		await open({ paid: 100, outstanding: -50, quantity: 1 });
		expect(card()).toEqual(["Kept for the customer", 50, null]);
	});

	it("given back in cash, a sale paid in part is said as before: in proportion to what was paid", async () => {
		await open({ paid: 30, outstanding: 70, quantity: 1, onAccount: false });
		expect(card()).toEqual(["To give back to the customer", 15, 35]);
	});
});
