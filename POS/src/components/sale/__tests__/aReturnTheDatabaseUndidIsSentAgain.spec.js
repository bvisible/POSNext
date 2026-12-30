// @vitest-environment jsdom
//// Neoffice — added file (no upstream equivalent). « Deadlock found when trying to get lock » on a return: the till sends it again by itself, as it does a sale, under the key of the first press
//// (31.12.2026). The cashier read those words and had to press again.
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ answers: {}, sent: [], refusals: [] }));

vi.mock("frappe-ui", () => ({
	Dialog: { props: ["modelValue", "options"], template: `<div v-if="modelValue"><slot name="body-content" /><slot name="actions" /></div>` },
	Button: { template: "<button><slot /></button>" },
	FeatherIcon: { props: ["name"], template: "<i />" },
	call: vi.fn(async () => null),
	createResource: (options) => {
		const ask = async (params) => {
			const name = options.url.split(".").pop();
			const args = options.makeParams ? options.makeParams(params) : params;
			server.sent.push([name, args]);
			// As frappe-ui does: the resource's own handler first, then the call fails
			const refusal = name === "submit_invoice" && server.refusals.shift();
			if (refusal) {
				options.onError?.(refusal);
				throw refusal;
			}
			const answer = structuredClone(server.answers[name] ?? null);
			options.onSuccess?.(answer);
			return answer;
		};
		return { data: null, loading: false, fetch: ask, reload: ask, submit: ask };
	},
}));
vi.mock("@/components/NeoDrawer.vue", () => ({
	default: {
		name: "NeoDrawer",
		props: ["modelValue", "title", "eyebrow", "cardStays", "canGoBack", "backLabel", "still", "quietFocus"],
		emits: ["update:modelValue", "back"],
		template: `<section v-if="modelValue"><slot /><slot name="card" /><footer><slot name="foot" /></footer></section>`,
	},
}));
vi.mock("@/composables/useAuthorization", () => ({
	useAuthorization: () => ({ requireAuthorization: async () => ({ token: null }) }),
}));

const said = (text, values) => (Array.isArray(values) ? text.replace(/\{(\d)\}/g, (_, i) => values[i]) : text);
const refused = (type, message) => Object.assign(new Error(message), { exc_type: type, exc: message, messages: [message] });
const blocked = () => refused("QueryDeadlockError", "(1213, 'Deadlock found when trying to get lock; try restarting transaction')");

let wrapper;
let ReturnInvoiceDialog;
beforeAll(async () => {
	globalThis.__ = window.__ = said;
	window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
	ReturnInvoiceDialog = (await import("../ReturnInvoiceDialog.vue")).default;
}, 60000);
afterAll(() => {
	delete globalThis.__;
});
beforeEach(async () => {
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
	setActivePinia(createPinia());
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	server.sent = [];
	server.refusals = [];
	const item = { item_code: "Cream", item_name: "Cream", sales_invoice_item: "row-1", qty: -1, remaining_qty: 1, original_qty: 1, already_returned: 0, rate: 10, rate_with_tax: 10 };
	server.answers = {
		get_returnable_invoices: [],
		get_payment_methods: [{ mode_of_payment: "Cash", type: "Cash" }],
		check_invoice_return_validity: { valid: true },
		prepare_return_invoice: {
			return_against: "SINV-1",
			customer: "Marie",
			company: "Company",
			items: [item],
			_original_invoice: { grand_total: 10, paid_amount: 10, outstanding_amount: 0, payments: [{ mode_of_payment: "Cash", amount: 10 }] },
		},
		submit_invoice: { name: "SINV-2", grand_total: -10 },
	};
	wrapper = mount(ReturnInvoiceDialog, {
		props: { modelValue: false, posProfile: "Till", posOpeningShift: "POS-1", currency: "CHF", preselectedInvoice: { name: "SINV-1" } },
		global: { mocks: { __: said } },
		attachTo: document.body,
	});
	await vi.runAllTimersAsync();
	await wrapper.setProps({ modelValue: true });
	await vi.runAllTimersAsync();
	wrapper.vm.toggleItemSelection(wrapper.vm.returnItems[0]);
	await vi.runAllTimersAsync();
});
afterEach(() => {
	wrapper?.unmount();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

const sentReturns = () => server.sent.filter(([name]) => name === "submit_invoice").map(([, args]) => args);
const keys = () => sentReturns().map(({ data }) => JSON.parse(data).client_request_id);
async function press() {
	const done = wrapper.vm.handleCreateReturn();
	await vi.runAllTimersAsync();
	await done;
	await flushPromises();
}

describe("a return the database undid", () => {
	it("is sent again with the same key and the same lines, and is said done once", async () => {
		server.refusals = [blocked(), blocked()];

		await press();

		expect(sentReturns()).toHaveLength(3);
		expect(keys()[0]).toBeTruthy();
		expect(new Set(keys()).size).toBe(1);
		expect(new Set(sentReturns().map(({ invoice }) => invoice)).size).toBe(1);
		expect(wrapper.emitted("return-created")).toHaveLength(1);
		expect(wrapper.vm.submitError).toBe("");
	});

	it("stays busy between two tries: a second press adds none", async () => {
		server.refusals = [blocked()];

		const first = wrapper.vm.handleCreateReturn();
		await vi.advanceTimersByTimeAsync(10);
		expect([sentReturns().length, wrapper.vm.isSubmitting, wrapper.vm.submitError]).toEqual([1, true, ""]);
		await wrapper.vm.handleCreateReturn();
		await vi.runAllTimersAsync();
		await first;

		expect(sentReturns()).toHaveLength(2);
		expect(wrapper.emitted("return-created")).toHaveLength(1);
	});

	it("says so after three tries, and the next press has the same key", async () => {
		server.refusals = [blocked(), blocked(), blocked()];

		await press();
		expect(sentReturns()).toHaveLength(3);
		expect(wrapper.emitted("return-created")).toBeUndefined();
		expect([wrapper.vm.submitError !== "", wrapper.vm.isSubmitting]).toEqual([true, false]);

		await press();
		expect(new Set(keys()).size).toBe(1);
		expect(wrapper.emitted("return-created")).toHaveLength(1);
	});

	it("is not sent again when the site refuses it in its own words: its card was already asked for", async () => {
		server.refusals = [refused("ValidationError", "The return was not saved, and Payrexx may already have given the money back.")];

		await press();

		expect(sentReturns()).toHaveLength(1);
		expect(wrapper.emitted("return-created")).toBeUndefined();
		expect(wrapper.vm.submitError).toContain("may already have given the money back");
	});
});
