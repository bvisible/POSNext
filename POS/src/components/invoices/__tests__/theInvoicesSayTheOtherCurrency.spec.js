//// Neoffice — added file (no upstream equivalent). The invoices read again at a till that takes euros (asked on 2026-12-25): their total in
//// euros under the one in francs, and a payment in euros by the notes, what went back and the rate. A till that takes francs only reads them
//// as before: the server sends no total in another currency, and nothing is drawn for it.
/**
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { reactive } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
	globalThis.__ = (text, args) => (args ? text.replace(/\{(\d+)\}/g, (_, i) => String(args[i])) : text);
	return { tickets: [], invoice: null, unpaid: [] };
});

const answer = vi.hoisted(() => async (method) => {
	if (method.endsWith("get_invoice")) return JSON.parse(JSON.stringify(state.invoice));
	//// Neoffice — the history of the till reads its tickets on the server (28.12.2026)
	if (method.endsWith("ticket_history.get_tickets")) return { tickets: JSON.parse(JSON.stringify(state.tickets)), found: state.tickets.length, modes: [] };
	if (method.endsWith("get_unpaid_invoices")) return JSON.parse(JSON.stringify(state.unpaid));
	return {};
});
vi.mock("frappe-ui", () => ({
	Button: { template: "<button v-bind='$attrs'><slot /></button>" },
	Dialog: { template: "<div><slot name='body-content' /><slot name='actions' /></div>" },
	Input: { template: "<input />" },
	FeatherIcon: { template: "<i />" },
	LoadingIndicator: { template: "<i />" },
	call: answer,
	createResource: () => ({ loading: false, reload: vi.fn(), fetch: vi.fn() }),
}));
vi.mock("@/utils/apiWrapper", () => ({ call: answer }));
vi.mock("@/utils/printInvoice", () => ({ hydrateLocalOnlyInvoice: vi.fn(), isLocalOnlyInvoiceName: () => false }));
vi.mock("@/utils/offline/offlineState", () => ({ isOffline: () => false }));
vi.mock("@/composables/useOfflineStatus", async () => {
	const { ref } = await import("vue");
	return { useOfflineStatus: () => ({ isOffline: ref(false) }) };
});
vi.mock("@/components/NeoDrawer.vue", () => ({
	default: { props: ["modelValue"], template: `<section v-if="modelValue"><slot name="tools" /><slot /><slot name="card" /><slot name="foot" /></section>` },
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
vi.mock("@/components/sale/EmailInvoiceDialog.vue", () => nothing);
vi.mock("@/components/sale/PaymentDialog.vue", () => nothing);
vi.mock("@/components/sale/ReturnInvoiceDialog.vue", () => nothing);
vi.mock("@/components/sale/RoomChargeDialog.vue", () => nothing);
vi.mock("@/components/invoices/InvoiceFilters.vue", () => nothing);
vi.mock("@/components/TicketCorrectionDialog.vue", () => nothing);

const { default: InvoiceDetailDialog } = await import("../InvoiceDetailDialog.vue");
const { default: InvoiceManagement } = await import("../InvoiceManagement.vue");
const { default: InvoiceHistoryDialog } = await import("@/components/sale/InvoiceHistoryDialog.vue");
const { default: ShiftTicketsList } = await import("@/components/ShiftTicketsList.vue");

const NOTES = { mode_of_payment: "Cash in euros", amount: 12.5, drawer_currency: "EUR", drawer_amount: 13.45, drawer_change: 6.55, drawer_rate: 0.93, symbol: "€" };
const EUROS = [{ currency: "EUR", symbol: "€", amount: 13.45, rate: 0.93 }];
const sale = (extra = {}) => ({
	name: "FA-1",
	customer: "Passage",
	customer_name: "Passage",
	posting_date: "2026-12-25",
	posting_time: "11:42:00",
	grand_total: 12.5,
	net_total: 12.5,
	paid_amount: 12.5,
	outstanding_amount: 0,
	status: "Paid",
	docstatus: 1,
	is_return: 0,
	items: [],
	payments: [NOTES],
	in_currencies: EUROS,
	...extra,
});
const FRANCS = { payments: [{ mode_of_payment: "Cash", amount: 12.5 }], in_currencies: [] };

let wrapper;
const place = (component, props) => {
	wrapper = mount(component, { props: { modelValue: true, posProfile: "Till", currency: "CHF", ...props }, global: { mocks: { __: globalThis.__ } } });
	return wrapper;
};
const flat = (one) => one.text().replace(/[\s\u00a0]+/g, " ");
const totals = () => wrapper.findAll('[data-test="total-in-currency"]').map(flat);

const WINDOWS = {
	"the invoice alone": async (extra) => {
		state.invoice = sale(extra);
		place(InvoiceDetailDialog, { modelValue: false, invoiceName: "FA-1" });
		await wrapper.setProps({ modelValue: true });
		await flushPromises();
	},
	"the history": async (extra) => {
		state.tickets = [sale(extra)];
		place(InvoiceHistoryDialog, { modelValue: false, posOpeningShift: "S-1" });
		await wrapper.setProps({ modelValue: true });
		await flushPromises();
	},
	"the invoices of the till": async (extra) => {
		place(InvoiceManagement, { modelValue: false, historyInvoices: [sale(extra)] });
		await wrapper.setProps({ modelValue: true });
		await flushPromises();
		await wrapper.findAll("button").find((one) => flat(one).includes("History")).trigger("click");
	},
	"the tickets of the session": async (extra) => {
		const ticket = { ...sale(extra), total: 12.5, date: "2026-12-25", time: "11:42", tips: 0, customer: "Passage" };
		const model = reactive({
			loading: false, loadError: "", data: { tickets: [ticket], cashiers: [], can_correct: false }, mode: "", done: "", whyNot: "", shown: [ticket],
			sort: { key: "date", dir: "desc" }, showCorrection: false, picked: null, allShownChecked: false, sortBy() {}, ariaSort() {}, sortClass: () => "",
			correct() {}, onCorrected() {}, isChecked: () => false, check() {}, checkShown() {},
		});
		wrapper = mount(ShiftTicketsList, { props: { model }, global: { mocks: { __: globalThis.__ } } });
		await flushPromises();
	},
};

beforeEach(() => {
	window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
});
afterEach(() => wrapper?.unmount());

describe.each(Object.entries(WINDOWS))("%s", (_name, open) => {
	it("says the total in euros, and the payment by its notes", async () => {
		await open();
		expect(totals().length).toBeGreaterThan(0);
		for (const said of totals()) expect(said).toContain("13.45 €");
		expect(flat(wrapper)).toContain("Cash in euros · 20.00 €");
	});

	it("says it for a sale paid in francs too", async () => {
		await open({ payments: FRANCS.payments });
		for (const said of totals()) expect(said).toContain("13.45 €");
		expect(totals().length).toBeGreaterThan(0);
	});

	it("says nothing of euros at a till that takes none", async () => {
		await open(FRANCS);
		expect(totals()).toEqual([]);
		expect(flat(wrapper)).not.toMatch(/€|EUR|euros/);
		expect(flat(wrapper)).toContain("Cash");
	});
});

describe("the invoice alone", () => {
	it("says under the payment what went back and the rate", async () => {
		await WINDOWS["the invoice alone"]();
		expect(flat(wrapper)).toContain("Change given back 6.55 € · 1 € = 0.93 CHF");
		// Once under the big figure, once on a line of the summary with its words
		expect(totals()).toHaveLength(2);
		expect(totals()[0]).toBe("13.45 €");
		expect(totals()[1]).toMatch(/^That is in euros ?13\.45 €$/);
	});

	it("keeps the amount of a payment on one line beside a long name", async () => {
		// On a phone the name, what went back and the rate took the width: « CHF » and « 12.50 » were read one under the other
		await WINDOWS["the invoice alone"]();
		const amount = wrapper.get('[data-test="payment-amount"]');
		expect(flat(amount)).toMatch(/12\.50/);
		expect(amount.classes()).toEqual(expect.arrayContaining(["shrink-0", "whitespace-nowrap"]));
	});
});

describe("an invoice still to pay", () => {
	it("says its total in euros and the notes already given", async () => {
		state.unpaid = [sale({ paid_amount: 9.3, outstanding_amount: 3.2, status: "Partly Paid", payments: [{ ...NOTES, amount: 9.3, drawer_amount: 10, drawer_change: 0 }] })];
		place(InvoiceManagement, { modelValue: false });
		await wrapper.setProps({ modelValue: true });
		await flushPromises();
		expect(totals()).toEqual(["13.45 €"]);
		expect(flat(wrapper)).toContain("Cash in euros · 10.00 €");
	});

	it("says a refund below zero", async () => {
		place(InvoiceManagement, { modelValue: false, historyInvoices: [sale({ name: "RET-1", is_return: 1, grand_total: -12.5, in_currencies: [{ ...EUROS[0], amount: -13.45 }] })] });
		await wrapper.setProps({ modelValue: true });
		await flushPromises();
		await wrapper.findAll("button").find((one) => /Return/.test(flat(one))).trigger("click");
		expect(totals()).toEqual(["-13.45 €"]);
	});
});
