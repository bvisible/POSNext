/**
 * //// Neoffice — added file (no upstream equivalent). The closing of ONE session counts with the same rows as the closing of every session
 * //// (22.12.2026): the amounts that expect something are asked for in orange, one that expects nothing is only named, the grey button goes to
 * //// what is missing, and a till that counts blind says nothing of what it hides.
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
		name: "EodPrintDialog",
		props: ["openingShift", "counted"],
		emits: ["done", "later"],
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
// A press `after` milliseconds from now: right after the check opens, it is the second one of a double click and confirms nothing
const pressPrimary = (wrapper, after = 0) =>
	wrapper.findComponent({ name: "ClosingFoot" }).vm.$emit("primary", { timeStamp: performance.now() + after });
// The button of the count opens the check of the closing, where it is confirmed (theClosingIsCheckedBeforeItIsMade)
async function confirmed(wrapper) {
	for (let press = 0; press < 2; press += 1) {
		await pressPrimary(wrapper, press * 1_000);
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

describe("the closing of one session", () => {
	it("asks for the amounts that hold money, and only names a mode that expects nothing", async () => {
		const wrapper = await open();

		expect(rows(wrapper).map((row) => row.find("p").text())).toEqual(["Cash", "Card"]);
		expect(states(wrapper)).toEqual(["next", "todo"]);
		expect(wrapper.find("[data-quiet-modes]").text()).toContain("Nothing to count for: Twint");
		expect(wrapper.find("[data-hint]").text()).toBe("2 amounts left to enter");
	});

	it("says one sale in the singular, and names a tax by its account's name (maintenance#1354)", async () => {
		const taxes = [
			{ account_head: "22007 - VAT 8.1% - X", account_name: "VAT 8.1%", rate: 0, amount: 1 },
		];
		const pos_transactions = [{ sales_invoice: "SI-1", grand_total: 10 }];
		const one = await open(false, { sales_count: 1, taxes, pos_transactions });
		expect(one.find("[data-sales-count]").text()).toBe("1 invoice");
		expect(one.find("[data-tax-name]").text()).toBe("VAT 8.1%");

		const two = await open(false, { sales_count: 2, pos_transactions });
		expect(two.find("[data-sales-count]").text()).toBe("2 invoices");
	});

	it("opens a mode that expected nothing when money was found for it, and counts it", async () => {
		const wrapper = await open();
		await wrapper.find("[data-quiet-modes] button").trigger("click");

		expect(states(wrapper)).toEqual(["next", "todo", "balanced"]);
		await count(wrapper, 2, "20");
		expect(states(wrapper)[2]).toBe("over");
	});

	it("starts again from nothing when it was left by Esc: no row opened at zero beside an empty count (22.12.2026)", async () => {
		const wrapper = await open(false, {
			tips_to_pay: { cash: 12.5, other: 22, problem: null },
		});
		await wrapper.find("[data-quiet-modes] button").trigger("click");
		await wrapper.find('[data-tip-way="cash"] input').trigger("change");
		expect(rows(wrapper)).toHaveLength(3);

		await wrapper.setProps({ modelValue: false });
		await wrapper.setProps({ modelValue: true });
		await flushPromises();

		expect(states(wrapper)).toEqual(["next", "todo"]);
		expect(wrapper.find('[data-tip-way="cash"] input').element.checked).toBe(false);
	});

	it("closes with every mode counted, the quiet one at zero", async () => {
		const wrapper = await open();
		submit.mockResolvedValue({ name: "CLO-1" });
		await count(wrapper, 0, "659.90");
		await count(wrapper, 1, "582.60");
		expect(states(wrapper)).toEqual(["balanced", "balanced"]);

		await confirmed(wrapper);

		const sent = submit.mock.calls[0][0].closing_shift;
		expect(
			sent.payment_reconciliation.map((row) => [
				row.mode_of_payment,
				Number(row.closing_amount),
			])
		).toEqual([
			["Cash", 659.9],
			["Card", 582.6],
			["Twint", 0],
		]);
		expect(sent.cash_withdrawal_amount).toBe(0);
		expect(sent.cash_remaining_balance).toBeCloseTo(659.9);
	});

	it("hands out the tips ticked: they leave the cash that stays, and the ways go with the closing (22.12.2026)", async () => {
		const wrapper = await open(false, {
			tips_to_pay: { cash: 12.5, other: 22, problem: null },
		});
		submit.mockResolvedValue({ name: "CLO-1" });
		await count(wrapper, 0, "659.90");
		await count(wrapper, 1, "582.60");
		await wrapper.find('[data-tip-way="cash"] input').trigger("change");
		await confirmed(wrapper);

		const sent = submit.mock.calls[0][0].closing_shift;
		expect(sent.tips_out).toEqual(["cash"]);
		expect(sent.cash_remaining_balance).toBeCloseTo(647.4);
	});

	it("does not show the tips on a till that counts blind (22.12.2026)", async () => {
		const wrapper = await open(true, {
			tips_to_pay: { cash: 12.5, other: 22, problem: null },
		});

		expect(wrapper.find("[data-tips-payout]").exists()).toBe(false);
	});

	it("tells a count of the takings alone that the float is missing", async () => {
		const wrapper = await open();
		await count(wrapper, 0, "159.90");
		expect(wrapper.find("[data-float-forgotten]").text()).toContain("500.00");
	});

	it("goes to the missing amount when the grey button is pressed", async () => {
		const wrapper = await open();
		await count(wrapper, 0, "659.90");
		await wrapper.find("[data-primary-box]").trigger("click");
		expect(document.activeElement).toBe(rows(wrapper)[1].find("input").element);
	});

	it("gives the X ticket the amounts typed so far, and not the zero nobody typed", async () => {
		const wrapper = await open();
		const onTheX = () => JSON.parse(wrapper.get("[data-x]").attributes("data-x"));
		expect(onTheX()).toEqual({});

		await count(wrapper, 0, "657");

		expect(onTheX()).toEqual({ Cash: 657 });
	});

	it("counts blind without a figure, a verdict nor a colour that gives them away", async () => {
		const wrapper = await open(true);
		expect(rows(wrapper)).toHaveLength(3);
		await count(wrapper, 0, "159.90");

		const list = wrapper.find('[data-count-list="session"]');
		expect(states(wrapper)[0]).toBe("typed");
		for (const said of ["659.90", "500.00", "582.60", "Short", "Right"])
			expect(list.text()).not.toContain(said);
		expect(wrapper.find("[data-quiet-modes]").exists()).toBe(false);
	});

	// Since 25.12.2026 the till sends again by itself what the server turned down in passing (stores/posSync.js): one can leave while its cashier counts
	it("reads its figures again when a sale kept on this device leaves meanwhile, and keeps what was counted", async () => {
		const wrapper = await open();
		await count(wrapper, 0, "709.9");
		expect(states(wrapper)).toEqual(["over", "next"]);

		read.mockImplementation(async () => ({ pos_profile: "Till", cash_mode_of_payment: "Cash", payment_reconciliation: [{ ...payments()[0], expected_amount: 709.9 }, ...payments().slice(1)], pos_transactions: [], taxes: [] }));
		window.dispatchEvent(new CustomEvent("offlineInvoicesSynced", { detail: { success: 1 } }));
		await flushPromises();

		expect(read).toHaveBeenCalledTimes(2);
		expect(states(wrapper)).toEqual(["balanced", "next"]);
	});

	// The money put in the drawer, or taken out, and the expenses paid from it leave by themselves like the sales
	it.each([
		["a cash movement", "offlineCashMovementsSynced"],
		["an expense", "offlineExpensesSynced"],
	])("reads them again when %s kept on this device leaves meanwhile, not when it is turned down once more", async (_what, event) => {
		const wrapper = await open();
		await count(wrapper, 0, "709.9");
		const theQueueWasSent = async (detail) => {
			window.dispatchEvent(new CustomEvent(event, { detail }));
			await flushPromises();
		};
		await theQueueWasSent({ success: 0, failed: 1 });
		expect(read).toHaveBeenCalledTimes(1);

		read.mockImplementation(async () => ({ pos_profile: "Till", cash_mode_of_payment: "Cash", payment_reconciliation: [{ ...payments()[0], expected_amount: 709.9 }, ...payments().slice(1)], pos_transactions: [], taxes: [] }));
		await theQueueWasSent({ success: 1, failed: 0 });

		expect(read).toHaveBeenCalledTimes(2);
		expect(states(wrapper)).toEqual(["balanced", "next"]);
	});

	it("reads nothing again while it closes, once it is closed, nor once it was left", async () => {
		const leaves = async () => {
			window.dispatchEvent(new CustomEvent("offlineInvoicesSynced", { detail: { success: 1 } }));
			await flushPromises();
		};
		const wrapper = await open();
		await count(wrapper, 0, "659.9");
		await count(wrapper, 1, "582.6");
		let answer;
		submit.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
		await pressPrimary(wrapper);
		await flushPromises();
		await pressPrimary(wrapper, 1_000);
		await leaves();
		answer({ name: "CS-1" });
		await flushPromises();
		await leaves();
		await wrapper.setProps({ modelValue: false });
		await leaves();

		expect(submit).toHaveBeenCalledTimes(1);
		expect(read).toHaveBeenCalledTimes(1);
	});

	// Seen on osiris on 28.12.2026: the till forgets its session as soon as the server has closed it, before the window ends; the page of the end was asked for nobody's session and never came.
	it("says which session it closed, though the till has forgotten it by then", async () => {
		const wrapper = await open();
		await wrapper.setProps({ staysOnTheEnd: true });
		submit.mockImplementation(async () => {
			await wrapper.setProps({ openingShift: undefined });
			return { name: "CS-1" };
		});
		await count(wrapper, 0, "659.9");
		await count(wrapper, 1, "582.6");
		await confirmed(wrapper);

		expect(wrapper.emitted("shift-closed")).toEqual([[{ opening_shift: "OS-1" }]]);
	});

	it.each([
		["left while the printer works: the paper that comes out later", ["later", "done"]],
		["printed, then left", ["done", "later"]],
	])("ends once, whatever its window of the Z says: %s", async (_, says) => {
		submit.mockResolvedValue({ name: "CS-1" });
		const wrapper = await open();
		await count(wrapper, 0, "659.9");
		await count(wrapper, 1, "582.6");
		await confirmed(wrapper);
		expect(wrapper.emitted("shift-closed")).toBeUndefined();

		for (const word of says) wrapper.findAllComponents({ name: "EodPrintDialog" })[0].vm.$emit(word);

		expect(wrapper.emitted("shift-closed")).toHaveLength(1);
		expect(wrapper.emitted("update:modelValue").at(-1)).toEqual([false]);
	});

	// Seen on osiris on 26.12.2026: an expense had left meanwhile, the server refused the closing and said why, under the withdrawal of cash, past the bottom of the screen. The cashier read « everything is counted »
	it("brings why it stopped under her eyes, and each time it stops", async () => {
		const shown = [];
		Element.prototype.scrollIntoView = function () {
			shown.push(this.textContent);
		};
		try {
			const wrapper = await open();
			await count(wrapper, 0, "659.9");
			await count(wrapper, 1, "582.6");
			const why = "An expense was recorded or cancelled while this shift was being closed.";
			submit.mockRejectedValue(Object.assign(new Error("refused"), { exc_type: "CashMovementsChanged", messages: [why] }));
			for (const times of [1, 2]) {
				await confirmed(wrapper);
				expect(shown).toHaveLength(times);
				expect(shown.at(-1)).toContain(why);
			}
			expect(wrapper.find('[role="alert"]').text()).toContain(why);
		} finally {
			delete Element.prototype.scrollIntoView;
		}
	});
});
