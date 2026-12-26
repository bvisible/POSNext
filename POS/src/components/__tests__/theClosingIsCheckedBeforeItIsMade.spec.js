/**
 * //// Neoffice — added file (no upstream equivalent). The closing is checked before it is made (asked on 26.12.2026: « display the amount
 * //// being closed and the amount taken out, so that we are sure we filled everything right, then validate »). The button of the count only
 * //// opens the check: what will be closed, what is taken out and what stays; « Confirm the closing » closes. A drawer nothing is taken out
 * //// of says so, for the one who forgot.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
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
vi.mock("../../stores/restaurant", () => ({ useRestaurantStore: () => ({ can: {} }) }));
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
vi.mock("../AllShiftsClosingBody.vue", () => nothing);
vi.mock("../AllShiftsClosingActions.vue", () => nothing);
vi.mock("../pos/OtherOpenSessionsNotice.vue", () => nothing);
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
	Button: nothing.default,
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

const primary = (wrapper) => wrapper.find("[data-primary]");
const check = (wrapper) => wrapper.find("[data-closing-check]");
async function counted(blind = false) {
	const wrapper = await open(blind);
	await count(wrapper, 0, "659.90");
	await count(wrapper, 1, "582.60");
	return wrapper;
}
async function press(wrapper, button) {
	await button.trigger("click");
	await flushPromises();
}
/** A press `after` milliseconds from now, by the clock of the page: jsdom stamps its events with the date, a browser does not. */
async function pressIn(after, button) {
	const click = new MouseEvent("click", { bubbles: true, cancelable: true });
	Object.defineProperty(click, "timeStamp", { value: performance.now() + after });
	button.element.dispatchEvent(click);
	await flushPromises();
}

describe("the closing is checked before it is made", () => {
	it("opens the check instead of closing, with what is counted and what stays in the drawer", async () => {
		const wrapper = await counted();
		expect(primary(wrapper).text()).toBe("Check the closing");

		await press(wrapper, primary(wrapper));

		expect(submit).not.toHaveBeenCalled();
		expect(check(wrapper).exists()).toBe(true);
		expect(check(wrapper).findAll("[data-check-row]").map((row) => row.text())).toEqual([
			expect.stringContaining("Cash"),
			expect.stringContaining("Card"),
		]);
		expect(check(wrapper).text()).toContain("659.90");
		expect(check(wrapper).text()).toContain("582.60");
		expect(primary(wrapper).text()).toContain("Confirm the closing");
	});

	it("says that nothing is taken out of the drawer, and what the next opening will start with", async () => {
		const wrapper = await counted();
		await press(wrapper, primary(wrapper));

		const warning = check(wrapper).find("[data-nothing-taken-out]");
		expect(warning.exists()).toBe(true);
		expect(warning.text()).toContain("659.90");
	});

	it("does not say it when money is taken out, and shows what stays", async () => {
		const wrapper = await counted();
		const taken = wrapper.find("[data-withdrawal-input]");
		taken.element.value = "159.90";
		await taken.trigger("input");
		await press(wrapper, primary(wrapper));

		expect(check(wrapper).find("[data-nothing-taken-out]").exists()).toBe(false);
		expect(check(wrapper).text()).toContain("159.90");
		expect(check(wrapper).find("[data-check-left]").text()).toContain("500.00");
	});

	it("closes once, only when the check is confirmed", async () => {
		submit.mockResolvedValue({ name: "CS-1" });
		const wrapper = await counted();
		await press(wrapper, primary(wrapper));
		await press(wrapper, primary(wrapper));

		expect(submit).toHaveBeenCalledTimes(1);
		const sent = submit.mock.calls[0][0].closing_shift;
		expect(sent.payment_reconciliation.map((row) => Number(row.closing_amount))).toEqual([659.9, 582.6, 0]);
	});

	it("is not closed by the second press of a double click: the check stays, to be read", async () => {
		submit.mockResolvedValue({ name: "CS-1" });
		const wrapper = await counted();
		await pressIn(0, primary(wrapper));
		await pressIn(120, primary(wrapper));

		expect(submit).not.toHaveBeenCalled();
		expect(check(wrapper).exists()).toBe(true);

		await pressIn(2_000, primary(wrapper));
		expect(submit).toHaveBeenCalledTimes(1);
	});

	it("is not closed by Enter held down either, however long", async () => {
		submit.mockResolvedValue({ name: "CS-1" });
		const wrapper = await counted();
		await pressIn(0, primary(wrapper));
		for (let held = 500; held < 2_500; held += 40) await pressIn(held, primary(wrapper));

		expect(submit).not.toHaveBeenCalled();
		expect(check(wrapper).exists()).toBe(true);
	});

	it("starts over each time the check is opened", async () => {
		submit.mockResolvedValue({ name: "CS-1" });
		const wrapper = await counted();
		await pressIn(0, primary(wrapper));
		await press(wrapper, wrapper.find("[data-way-out]"));
		await pressIn(0, primary(wrapper));
		await pressIn(200, primary(wrapper));

		expect(submit).not.toHaveBeenCalled();
		expect(check(wrapper).exists()).toBe(true);
	});

	it("goes back to the count with what was typed, and sends nothing", async () => {
		const wrapper = await counted();
		await press(wrapper, primary(wrapper));
		await press(wrapper, wrapper.find("[data-way-out]"));

		expect(check(wrapper).exists()).toBe(false);
		expect(submit).not.toHaveBeenCalled();
		expect(rows(wrapper)[0].find("input").element.value).toBe("659.90");
		expect(primary(wrapper).text()).toBe("Check the closing");
	});

	it("shows neither what was expected nor a difference on a till that counts blind", async () => {
		const wrapper = await counted(true);
		await press(wrapper, primary(wrapper));

		expect(check(wrapper).exists()).toBe(true);
		expect(check(wrapper).text()).not.toContain("Expected");
		expect(check(wrapper).text()).not.toContain("Difference");
	});

	it("is back on the count, with the reason, when the server refuses the closing", async () => {
		submit.mockRejectedValue(new Error("refused"));
		const wrapper = await counted();
		await press(wrapper, primary(wrapper));
		await press(wrapper, primary(wrapper));

		expect(check(wrapper).exists()).toBe(false);
		expect(wrapper.text()).toContain("Failed to close shift.");
	});
});
