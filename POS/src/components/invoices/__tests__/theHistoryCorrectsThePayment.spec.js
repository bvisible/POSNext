//// Neoffice — added file (no upstream equivalent). The payment of a ticket is corrected from the invoice history (asked on 2026-12-27): the
//// person who sees the mistake right after the sale does not wait for the closing. The two windows that list the history offer it, each ticket
//// with its « Correct » beside its payment, which opens the correction window of the closing; no button on a ticket that cannot be corrected.
/**
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { h, nextTick } from "vue";

const state = vi.hoisted(() => {
	globalThis.__ = (text, args) => (args ? text.replace(/\{(\d+)\}/g, (_, i) => String(args[i])) : text);
	return { rows: [], reads: [], answer: null, asked: [], offline: false };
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
	//// Neoffice — the history of the till reads its tickets on the server (28.12.2026)
	if (method.endsWith("ticket_history.get_tickets")) {
		state.reads.push(args);
		return { message: { tickets: JSON.parse(JSON.stringify(state.rows)), found: state.rows.length, modes: [] } };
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
	createResource: () => ({ loading: false, reload: vi.fn(), fetch: vi.fn() }),
}));
vi.mock("@/utils/apiWrapper", () => ({ call: callMock }));
vi.mock("@/utils/offline/offlineState", () => ({ isOffline: () => state.offline }));
vi.mock("@/composables/useOfflineStatus", async () => {
	const { ref } = await import("vue");
	return { useOfflineStatus: () => ({ isOffline: ref(false) }) };
});
vi.mock("@/components/NeoDrawer.vue", () => ({
	default: {
		props: ["modelValue"],
		template: `<section v-if="modelValue"><slot name="tools" /><slot /><slot name="card-head" /><slot name="card" /><slot name="foot" /></section>`,
	},
}));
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
		emits: ["update:modelValue", "corrected", "refused"],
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
						h("button", { "data-test": "refuse", onClick: () => emit("refused") }),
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
		state.rows = rows;
		place(InvoiceHistoryDialog, { modelValue: false, posOpeningShift: "S-1" });
		await wrapper.setProps({ modelValue: true });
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
//// Neoffice — in the history, the actions of a ticket are in the card, once it is tapped (28.12.2026); in the invoices each row has its own
const reach = async (name) => {
	const row = wrapper.find(`[data-test="ticket-${name}"]`);
	if (row.exists()) await row.trigger("click");
	return button(name);
};
const notice = () => wrapper.find('[data-test="correction-notice"]');

beforeEach(() => {
	window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
	state.answer = ANSWER;
	state.asked = [];
	state.offline = false;
	state.reads = [];
});
afterEach(() => wrapper?.unmount());

describe.each(Object.entries(WINDOWS))("%s", (_name, open) => {
	it("asks once for the submitted sales of the page, and offers « Correct » on those the server answers for", async () => {
		await open();
		expect(state.asked).toEqual([{ pos_profile: "Till", invoices: ["FA-2", "FA-1"] }]);
		expect((await reach("FA-1")).text()).toMatch(/^Correct/);
		//// Neoffice — refused by the server: no button at all, not a muted one (asked on 2027-01-02)
		expect((await reach("FA-2")).exists()).toBe(false);
		// Nothing was paid on a draft
		expect((await reach("FA-3")).exists()).toBe(false);
	});

	it("opens the correction window of the closing on the ticket, with the modes it may move to", async () => {
		await open();
		await (await reach("FA-1")).trigger("click");
		expect(JSON.parse(wrapper.find('[data-test="handed"]').text())).toEqual({ ticket: ANSWER.tickets["FA-1"], modes: ["Cash", "Card"] });
	});

	it("says nothing about a ticket that cannot be corrected", async () => {
		await open();
		await reach("FA-2");
		expect(wrapper.text()).not.toContain(WHY);
		expect(notice().exists()).toBe(false);
	});

	it("says what was done once the ticket is sold again", async () => {
		await open();
		await (await reach("FA-1")).trigger("click");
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
		await (await reach("FA-1")).trigger("click");
		await wrapper.find('[data-test="finish"]').trigger("click");
		await flushPromises();
		await nextTick();
		expect(wrapper.findAll(".ticket-row").map((one) => one.attributes("data-test"))).toEqual(["ticket-FA-3", "ticket-FA-2", "ticket-FA-1-1"]);
		expect(wrapper.text()).toContain("Cash");
		expect(button("FA-1").exists()).toBe(false);
		expect(button("FA-1-1").exists()).toBe(true);
	});

	it("in the invoices: the page reads its history again, and the new ticket is asked about", async () => {
		await WINDOWS["the history tab of the invoices"]();
		const before = wrapper.emitted("refresh-history")?.length || 0;
		await (await reach("FA-1")).trigger("click");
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

// Another manager corrected the ticket a moment ago, at the till or in its back end: the server refuses, and the row in front of the person is gone
describe("a correction the server refused", () => {
	it("has the history of the till read again, under the window that says why", async () => {
		await WINDOWS["the history of the till"]();
		await (await reach("FA-1")).trigger("click");
		const before = state.reads.length;

		await wrapper.find('[data-test="refuse"]').trigger("click");

		expect(state.reads.length).toBe(before + 1);
		expect(state.reads.at(-1)).toMatchObject({ offset: 0 });
		expect(wrapper.find('[data-test="correction"]').exists()).toBe(true);
	});

	it("has the page read the history tab again", async () => {
		await WINDOWS["the history tab of the invoices"]();
		await (await reach("FA-1")).trigger("click");
		const asked = () => (wrapper.emitted("refresh-history") || []).length;
		const before = asked();

		await wrapper.find('[data-test="refuse"]').trigger("click");

		expect(asked()).toBe(before + 1);
	});
});

// The back end of the till reads the history of any till its manager runs; the till itself reads its own
describe("the till whose history is read", () => {
	const till = () => wrapper.find('[data-test="history-till"]');
	const open = async (props) => {
		state.rows = ROWS;
		place(InvoiceHistoryDialog, { modelValue: false, ...props });
		await wrapper.setProps({ modelValue: true });
		await flushPromises();
	};

	it("is chosen in the window when there are several", async () => {
		await open({ posProfile: "Bar", tills: ["Bar", "Terrace"] });
		expect(
			till()
				.findAll("option")
				.map((one) => one.text())
		).toEqual(["Bar", "Terrace"]);
		expect(till().element.value).toBe("Bar");

		await till().setValue("Terrace");
		expect(wrapper.emitted("update:posProfile")).toEqual([["Terrace"]]);
	});

	it("is not asked with one, nor at the till", async () => {
		await open({ posProfile: "Bar", tills: ["Bar"] });
		expect(till().exists()).toBe(false);
		wrapper.unmount();
		await open({});
		expect(till().exists()).toBe(false);
	});

	it("once changed, the window forgets the tickets of the other till and reads its own", async () => {
		await open({ posProfile: "Bar", tills: ["Bar", "Terrace"] });
		await (await reach("FA-1")).trigger("click");
		await wrapper.find('[data-test="finish"]').trigger("click");
		await flushPromises();
		expect(notice().text()).toContain("FA-1-1");
		const before = state.reads.length;

		await wrapper.setProps({ posProfile: "Terrace" });

		expect(notice().exists()).toBe(false);
		expect(wrapper.findAll('[data-test^="correct-"]')).toHaveLength(0);
		expect(state.reads.length).toBe(before + 1);
		expect(state.reads.at(-1)).toMatchObject({ pos_profile: "Terrace", offset: 0 });
	});
});
