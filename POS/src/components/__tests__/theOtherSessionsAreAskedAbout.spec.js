/**
 * //// Neoffice — added file (no upstream equivalent). A till manager who closes while other sessions are open on the till is asked whether to
 * //// close them all at once (asked on 26.12.2026: « we are sure we do not forget; the pads take orders only, there is nothing to count »).
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";

vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s;
});
const hide = vi.hoisted(() => ({ ref: null }));
const read = vi.hoisted(() => vi.fn());
const submit = vi.hoisted(() => vi.fn());

vi.mock("../../composables/useShift", async () => {
	const { ref: r } = await import("vue");
	return {
		shiftState: r({}),
		useShift: () => ({
			getClosingShiftData: { submit: read, loading: false, error: null },
			submitClosingShift: { submit, loading: false, error: null },
		}),
	};
});
vi.mock("../../composables/useFormatters", () => ({
	useFormatters: () => ({
		formatCurrency: (value) => Number(value).toFixed(2),
		formatQuantity: String,
		formatDateTime: String,
		formatTime: String,
	}),
}));
vi.mock("../../composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showWarning: vi.fn(), showError: vi.fn() }),
}));
// What waits on the device is told in composables/__tests__/useClosingRule.spec.js
const everySessionMayClose = vi.hoisted(() => vi.fn());
vi.mock("../../composables/useClosingRule", () => ({ useClosingRule: () => ({ everySessionMayClose }) }));
vi.mock("../../composables/useShiftRecapTable", () => ({
	useShiftRecapTable: () => ({ table: ref(null), load: vi.fn() }),
}));
vi.mock("pinia", async (original) => ({ ...(await original()), storeToRefs: (store) => store }));
vi.mock("../../stores/posSettings", async () => {
	const { ref: r } = await import("vue");
	hide.ref = r(false);
	return {
		usePOSSettingsStore: () => ({ hideExpectedAmount: hide.ref, reloadSettings: vi.fn() }),
	};
});
const who = vi.hoisted(() => ({ manager: true }));
const call = vi.hoisted(() => vi.fn());
vi.mock("../../utils/apiWrapper", () => ({ call }));
vi.mock("@/utils/apiWrapper", () => ({ call }));
vi.mock("../../stores/restaurant", () => ({ useRestaurantStore: () => ({ can: { manage_till_settings: who.manager } }) }));
vi.mock("../../stores/posShift", () => ({
	usePOSShiftStore: () => ({ shiftTimerPaused: false }),
}));
vi.mock("../../utils/offline/cashMovements", () => ({
	getRefusedCashMovements: vi.fn(async () => []),
	sessionUserId: () => "",
}));
const nothing = { default: defineComponent({ render: () => null }) };
vi.mock("../EodPrintDialog.vue", () => ({
	default: defineComponent({
		props: ["openingShift", "counted"],
		setup: (props) => () =>
			props.openingShift ? h("div", { "data-x": JSON.stringify(props.counted) }) : null,
	}),
}));
vi.mock("../AllShiftsClosingBody.vue", () => ({ default: defineComponent({ render: () => h("div", { "data-all-sessions": "" }) }) }));
vi.mock("../AllShiftsClosingActions.vue", () => nothing);
vi.mock("../pos/CashDrawerSummary.vue", () => nothing);
vi.mock("../pos/ClosingStillOpen.vue", () => nothing);
vi.mock("../ShiftTicketsCard.vue", () => nothing);
vi.mock("../ShiftTicketsList.vue", () => nothing);
vi.mock("../ShiftTicketsTools.vue", () => nothing);
vi.mock("../NeoDrawer.vue", () => ({
	default: defineComponent({
		setup:
			(_, { slots }) =>
			() =>
				h("div", [slots.default?.(), slots.card?.(), slots.foot?.()]),
	}),
}));
vi.mock("frappe-ui", () => ({
	Button: defineComponent({ setup: (_, { slots }) => () => h("button", slots.default?.()) }),
	Dialog: defineComponent({
		props: ["modelValue", "options"],
		setup: (props, { slots }) => () =>
			props.modelValue ? h("div", { "data-dialog": "" }, [h("h3", props.options?.title), slots["body-content"]?.(), slots.actions?.()]) : null,
	}),
	FeatherIcon: nothing.default,
	Input: defineComponent({
		props: ["modelValue"],
		setup: (props) => () => h("input", { "data-withdraw": "", value: props.modelValue }),
	}),
}));

const { default: ShiftClosingDialog } = await import("../ShiftClosingDialog.vue");

const payments = () => [
	{ mode_of_payment: "Cash", opening_amount: 500, expected_amount: 659.9 },
	{ mode_of_payment: "Card", opening_amount: 0, expected_amount: 582.6 },
	{ mode_of_payment: "Twint", opening_amount: 0, expected_amount: 0 },
];
const mounted = [];
async function open(blind = false, more = {}) {
	hide.ref.value = blind;
	read.mockImplementation(async () => ({
		pos_profile: "Till",
		cash_mode_of_payment: "Cash",
		closing_withdrawal_template: "Takings to the safe",
		payment_reconciliation: payments(),
		pos_transactions: [],
		taxes: [],
		...more,
	}));
	const wrapper = mount(ShiftClosingDialog, {
		props: { modelValue: false, openingShift: "OS-1" },
		global: { mocks: { __: globalThis.__ } },
		attachTo: document.body,
	});
	mounted.push(wrapper);
	await wrapper.setProps({ modelValue: true });
	await flushPromises();
	return wrapper;
}
const rows = (wrapper) => wrapper.findAll("[data-mode-row]");
// The button of the count opens the check of the closing, where it is confirmed (theClosingIsCheckedBeforeItIsMade)
async function confirmed(wrapper) {
	for (let press = 0; press < 2; press += 1) {
		await wrapper.findComponent({ name: "ClosingFoot" }).vm.$emit("primary");
		await flushPromises();
	}
}
const states = (wrapper) => rows(wrapper).map((row) => row.attributes("data-state"));
async function count(wrapper, index, value) {
	const field = rows(wrapper)[index].find("input");
	field.element.value = value;
	await field.trigger("input");
}

afterEach(() => {
	// One left mounted would go on listening to the page
	for (const wrapper of mounted.splice(0)) wrapper.unmount();
	document.body.replaceChildren();
	vi.clearAllMocks();
});

const PEOPLE = [
	{ opening_shift: "OS-1", user: "till@example.test", full_name: "Till" },
	{ opening_shift: "OS-2", user: "one@example.test", full_name: "Waiter One" },
	{ opening_shift: "OS-3", user: "two@example.test", full_name: "Waiter Two" },
];
const nothingToCount = [{ mode_of_payment: "Cash", opening_amount: 0, expected_amount: 0 }];
const aDrawer = [{ mode_of_payment: "Cash", opening_amount: 200, expected_amount: 260 }];
function site({ roster = PEOPLE, second = nothingToCount } = {}) {
	call.mockImplementation(async (method) => {
		if (method.endsWith("get_open_shifts_roster")) return roster;
		if (method.endsWith("get_open_shifts_recap"))
			return {
				pos_profile: "Till",
				shifts: [
					{ opening_shift: "OS-2", user: "one@example.test", full_name: "Waiter One", payments: nothingToCount },
					{ opening_shift: "OS-3", user: "two@example.test", full_name: "Waiter Two", payments: second },
				],
				totals: { sessions: 2, invoices: 0, grand_total: 0 },
			};
		return {};
	});
}
const question = (wrapper) => wrapper.find("[data-close-all-question]");
async function press(wrapper, selector) {
	await wrapper.find(selector).trigger("click");
	await flushPromises();
}
beforeEach(() => {
	who.manager = true;
	everySessionMayClose.mockResolvedValue(true);
	site();
});

describe("the other sessions of the till, at the closing", () => {
	it("asks a till manager whether to close them all, naming them and what each asks to count", async () => {
		site({ second: aDrawer });
		const wrapper = await open();

		expect(question(wrapper).exists()).toBe(true);
		const lines = question(wrapper).findAll("[data-other-session]").map((line) => line.text());
		expect(lines).toEqual([
			expect.stringMatching(/Waiter One.*nothing to count/),
			expect.stringMatching(/Waiter Two.*a drawer to count/),
		]);
	});

	it("closes them all: the window becomes the closing of every session", async () => {
		const wrapper = await open();
		expect(wrapper.find("[data-close-all]").text()).toContain("Close all (3)");

		await press(wrapper, "[data-close-all]");

		expect(question(wrapper).exists()).toBe(false);
		expect(wrapper.find("[data-all-sessions]").exists()).toBe(true);
	});

	it("closes none of the others while an expense waits on the device: one of theirs could not be booked any more", async () => {
		everySessionMayClose.mockResolvedValue(false);
		const wrapper = await open();

		for (const way of ["[data-close-all]", "[data-other-sessions] [data-close-all-sessions]"]) {
			await press(wrapper, way);
			expect(wrapper.find("[data-all-sessions]").exists()).toBe(false);
		}
		expect(everySessionMayClose).toHaveBeenCalledTimes(2);
	});

	it("keeps only this till when asked to, with the way to all of them still at the top", async () => {
		const wrapper = await open();

		await press(wrapper, "[data-close-own]");

		expect(question(wrapper).exists()).toBe(false);
		expect(wrapper.find("[data-all-sessions]").exists()).toBe(false);
		expect(wrapper.find("[data-other-sessions] [data-close-all-sessions]").exists()).toBe(true);
	});

	it("does not ask again after the check of the closing and back", async () => {
		const wrapper = await open();
		await press(wrapper, "[data-close-own]");
		await count(wrapper, 0, "659.90");
		await count(wrapper, 1, "582.60");
		await press(wrapper, "[data-primary]");
		await press(wrapper, "[data-way-out]");

		expect(question(wrapper).exists()).toBe(false);
	});

	it("asks nothing when nobody else is open", async () => {
		site({ roster: PEOPLE.slice(0, 1) });
		const wrapper = await open();

		expect(question(wrapper).exists()).toBe(false);
	});

	it("asks nothing of a cashier who is no till manager", async () => {
		who.manager = false;
		const wrapper = await open();

		expect(question(wrapper).exists()).toBe(false);
		expect(call).not.toHaveBeenCalledWith("pos_next.api.open_shifts.get_open_shifts_roster", expect.anything());
	});
});
