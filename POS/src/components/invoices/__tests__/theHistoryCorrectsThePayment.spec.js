//// Neoffice — added file (no upstream equivalent). The payment of a ticket is corrected from the invoice history (asked on 2026-12-27): the
//// person who sees the mistake right after the sale does not wait for the closing. The two windows that list the history offer it, each ticket
//// with its « Correct » beside its payment: the correction window of the closing, or the reason why this ticket is not corrected.
/**
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { h, nextTick } from "vue";

const state = vi.hoisted(() => {
	globalThis.__ = (text, args) => (args ? text.replace(/\{(\d+)\}/g, (_, i) => String(args[i])) : text);
	return { history: null, answer: null, asked: [], offline: false };
});

const callMock = vi.hoisted(() => async (method, args) => {
	if (method === "pos_next.api.ticket_correction.corrections_of_the_history") {
		state.asked.push({ ...args, invoices: JSON.parse(args.invoices) });
		if (state.answer instanceof Error) throw state.answer;
		const answer = JSON.parse(JSON.stringify(state.answer));
		// The server answers for the names it was asked about, and no other
		answer.tickets = Object.fromEntries(
			Object.entries(answer.tickets).filter(([name]) => args.invoices.includes(`"${name}"`))
		);
		return { message: answer };
	}
	if (method.endsWith("get_unpaid_invoices")) return [];
	return {};
});
vi.mock("frappe-ui", () => ({
	Button: { template: "<button v-bind='$attrs'><slot /></button>" },
	Dialog: { template: "<div><slot name='body-content' /><slot name='actions' /></div>" },
	Input: { template: "<input />" },
	FeatherIcon: { template: "<i />" },
	LoadingIndicator: { template: "<i />" },
	call: callMock,
	createResource: (options) => {
		state.history = options;
		return { loading: false, reload: vi.fn(), fetch: vi.fn() };
	},
}));
vi.mock("@/utils/apiWrapper", () => ({ call: callMock }));
vi.mock("@/utils/offline/offlineState", () => ({ isOffline: () => state.offline }));
vi.mock("@/utils/offline/sync", () => ({
	cacheUnpaidInvoices: vi.fn(),
	cacheUnpaidSummary: vi.fn(),
	getCachedUnpaidInvoices: async () => [],
	getCachedUnpaidSummary: async () => null,
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }) }));
vi.mock("@/composables/useShift", () => ({ useShift: () => ({ currentShift: { value: null } }) }));
vi.mock("@/composables/useInvoiceFilters", async () => {
	const { computed } = await import("vue");
	const empty = computed(() => []);
	return { useInvoiceFilters: (rows) => ({ filteredInvoices: computed(() => rows.value), uniqueCustomers: empty, uniqueProducts: empty, filterStats: computed(() => ({})) }) };
});
vi.mock("@/stores/invoiceFilters", () => ({ useInvoiceFiltersStore: () => ({ clearAllFilters: vi.fn(), loadSavedFiltersFromStorage: vi.fn() }) }));
const nothing = { default: { template: "<div />" } };
vi.mock("@/components/sale/PaymentDialog.vue", () => nothing);
vi.mock("@/components/sale/ReturnInvoiceDialog.vue", () => nothing);
vi.mock("@/components/sale/RoomChargeDialog.vue", () => nothing);
vi.mock("@/components/invoices/InvoiceFilters.vue", () => nothing);
// The correction window: what it was handed, and a button that says the server made the correction
vi.mock("@/components/TicketCorrectionDialog.vue", () => ({
	default: {
		props: ["modelValue", "ticket", "modes"],
		emits: ["update:modelValue", "corrected"],
		setup: (props, { emit }) => () =>
			props.modelValue
				? h("div", { "data-test": "correction" }, [
						h("p", { "data-test": "handed" }, JSON.stringify({ ticket: props.ticket, modes: props.modes })),
						h("button", {
							"data-test": "finish",
							onClick: () => {
								emit("corrected", { cancelled: "FA-1", corrected: "FA-1-1", payments: [{ mode_of_payment: "Cash", amount: 30 }] });
								emit("update:modelValue", false);
							},
						}),
				  ])
				: null,
	},
}));

const { default: InvoiceManagement } = await import("../InvoiceManagement.vue");
const { default: InvoiceHistoryDialog } = await import("@/components/sale/InvoiceHistoryDialog.vue");

const sale = (name, extra = {}) => ({
	name,
	customer: "Passage",
	customer_name: "Passage",
	posting_date: "2026-12-27",
	posting_time: "11:42:00",
	grand_total: 30,
	paid_amount: 30,
	outstanding_amount: 0,
	status: "Paid",
	docstatus: 1,
	is_return: 0,
	items: [],
	payments: [{ mode_of_payment: "Card", amount: 30 }],
	...extra,
});
const DRAFT = sale("FA-3", { status: "Draft", docstatus: 0, payments: [] });
const ROWS = [DRAFT, sale("FA-2"), sale("FA-1")];
const WHY = "The session of this ticket is closed.";
const ticket = (name, extra = {}) => ({ name, time: "11:42", correctable: true, why_not: "", payments: [{ mode_of_payment: "Card", amount: 30 }], ...extra });
const ANSWER = {
	can_correct: true,
	modes: ["Cash", "Card"],
	tickets: { "FA-1": ticket("FA-1"), "FA-2": ticket("FA-2", { correctable: false, why_not: WHY, payments: [] }), "FA-1-1": ticket("FA-1-1") },
};

let wrapper;
const place = (component, props) => {
	wrapper = mount(component, { props: { posProfile: "Till", currency: "CHF", ...props }, global: { mocks: { __: globalThis.__ } } });
	return wrapper;
};
const WINDOWS = {
	"the history of the till": async (rows = ROWS) => {
		place(InvoiceHistoryDialog, { modelValue: true, posOpeningShift: "S-1" });
		state.history.onSuccess(rows);
		await flushPromises();
	},
	"the history tab of the invoices": async (rows = ROWS) => {
		place(InvoiceManagement, { modelValue: false, historyInvoices: rows });
		await wrapper.setProps({ modelValue: true });
		await flushPromises();
		await wrapper.findAll("button").find((one) => one.text().includes("History")).trigger("click");
		await flushPromises();
	},
};
const button = (name) => wrapper.find(`[data-test="correct-${name}"]`);
const notice = () => wrapper.find('[data-test="correction-notice"]');

beforeEach(() => {
	window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
	state.answer = ANSWER;
	state.asked = [];
	state.offline = false;
});
afterEach(() => wrapper?.unmount());

describe.each(Object.entries(WINDOWS))("%s", (_name, open) => {
	it("asks once for the submitted sales of the page, and offers « Correct » on those the server answers for", async () => {
		await open();
		expect(state.asked).toEqual([{ pos_profile: "Till", invoices: ["FA-2", "FA-1"] }]);
		expect(button("FA-1").text()).toBe("Correct");
		expect(button("FA-1").attributes("aria-disabled")).toBe("false");
		expect(button("FA-2").exists()).toBe(true);
		// Nothing was paid on a draft
		expect(button("FA-3").exists()).toBe(false);
	});

	it("opens the correction window of the closing on the ticket, with the modes it may move to", async () => {
		await open();
		await button("FA-1").trigger("click");
		expect(JSON.parse(wrapper.find('[data-test="handed"]').text())).toEqual({ ticket: ANSWER.tickets["FA-1"], modes: ["Cash", "Card"] });
	});

	it("says why a ticket is not corrected instead of opening the window", async () => {
		await open();
		await button("FA-2").trigger("click");
		expect(wrapper.find('[data-test="correction"]').exists()).toBe(false);
		expect(notice().text()).toBe(WHY);
	});

	it("says what was done once the ticket is sold again", async () => {
		await open();
		await button("FA-2").trigger("click");
		await button("FA-1").trigger("click");
		await wrapper.find('[data-test="finish"]').trigger("click");
		await flushPromises();
		expect(notice().text()).toBe("Ticket FA-1 was cancelled and sold again as FA-1-1.");
		expect(wrapper.find('[data-test="correction"]').exists()).toBe(false);
	});

	it("offers nothing where the till keeps it for its manager, nor when the server could not answer", async () => {
		state.answer = { can_correct: false, modes: [], tickets: {} };
		await open();
		expect(wrapper.findAll('[data-test^="correct-"]')).toHaveLength(0);
		wrapper.unmount();

		vi.spyOn(console, "warn").mockImplementation(() => {});
		state.answer = new Error("down");
		await open();
		expect(wrapper.text()).toContain("FA-1");
		expect(wrapper.findAll('[data-test^="correct-"]')).toHaveLength(0);
	});

	it("asks nothing for a page of drafts, nor without the network", async () => {
		await open([DRAFT]);
		expect(state.asked).toEqual([]);
		wrapper.unmount();

		state.offline = true;
		await open();
		expect(state.asked).toEqual([]);
	});
});

describe("the ticket sold again takes its place in the list", () => {
	it("in the history: at the same row, under its new number and its new payment, and can be corrected again", async () => {
		await WINDOWS["the history of the till"]();
		await button("FA-1").trigger("click");
		await wrapper.find('[data-test="finish"]').trigger("click");
		await flushPromises();
		await nextTick();
		expect(wrapper.findAll("h4").map((one) => one.text())).toEqual(["FA-3", "FA-2", "FA-1-1"]);
		expect(wrapper.text()).toContain("Cash");
		expect(button("FA-1").exists()).toBe(false);
		expect(button("FA-1-1").attributes("aria-disabled")).toBe("false");
	});

	it("in the invoices: the page reads its history again, and the new ticket is asked about", async () => {
		await WINDOWS["the history tab of the invoices"]();
		const before = wrapper.emitted("refresh-history")?.length || 0;
		await button("FA-1").trigger("click");
		await wrapper.find('[data-test="finish"]').trigger("click");
		await flushPromises();
		expect(wrapper.emitted("refresh-history").length).toBe(before + 1);

		await wrapper.setProps({ historyInvoices: [DRAFT, sale("FA-2"), sale("FA-1-1")] });
		await flushPromises();
		expect(button("FA-1-1").exists()).toBe(true);
		// What was done stays said while the list is read again
		expect(notice().text()).toContain("FA-1-1");
	});

	it("in the invoices: a sale made while the window is closed asks nothing", async () => {
		await WINDOWS["the history tab of the invoices"]();
		await wrapper.setProps({ modelValue: false });
		state.asked = [];
		await wrapper.setProps({ historyInvoices: [sale("FA-9"), ...ROWS] });
		await flushPromises();
		expect(state.asked).toEqual([]);
	});
});
