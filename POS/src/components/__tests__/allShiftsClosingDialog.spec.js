/**
 * //// Neoffice — added file (no upstream equivalent). The main till (14.12.2026): a till manager sees every session open on the till,
 * //// person by person, counts each person's drawer and closes them all in one go. Nothing is sent until every person who holds money
 * //// has been counted; each person's amounts go with their own session; what came back is shown person by person, and the till is told
 * //// of what was closed when the person is done. Since 20.12.2026 it is a mode of the closing dialog (a body and its buttons that read the same
 * //// state, `useAllShiftsClosing`), not a pop-up of its own: the spec mounts the two together, as the closing dialog does.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";

vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s;
});

const callMock = vi.hoisted(() => vi.fn());
const showError = vi.hoisted(() => vi.fn());

vi.mock("@/utils/apiWrapper", () => ({ call: callMock }));
vi.mock("../../composables/useToast", () => ({
	useToast: () => ({ showError, showSuccess: vi.fn() }),
}));
// The print dialog has its own spec: here it only shows what it was asked to print.
vi.mock("../EodPrintDialog.vue", () => ({
	default: defineComponent({
		props: ["modelValue", "recap"],
		setup: (props) => () =>
			props.modelValue
				? h("div", { "data-recap": JSON.stringify(props.recap) }, "recap sheet")
				: null,
	}),
}));
vi.mock("../../composables/useFormatters", () => ({
	useFormatters: () => ({
		formatCurrency: (value) => `CHF ${Number(value).toFixed(2)}`,
		formatQuantity: (value) => String(value),
	}),
}));
vi.mock("frappe-ui", () => ({
	Button: defineComponent({
		props: ["disabled", "loading"],
		emits: ["click"],
		setup:
			(props, { slots, emit }) =>
			() =>
				h(
					"button",
					{ disabled: props.disabled, onClick: () => emit("click") },
					slots.default?.()
				),
	}),
	Dialog: defineComponent({
		props: ["modelValue", "options"],
		setup:
			(_, { slots }) =>
			() =>
				h("div", [slots["body-content"]?.(), slots.actions?.()]),
	}),
}));

const { default: AllShiftsClosingBody } = await import("../AllShiftsClosingBody.vue");
const { default: AllShiftsClosingActions } = await import("../AllShiftsClosingActions.vue");
const { useAllShiftsClosing } = await import("../../composables/useAllShiftsClosing");

// What the closing dialog does with the two: the state is read once, « Close » tells the till what was closed, « ← Back » leaves the mode.
const AllShiftsClosingDialog = defineComponent({
	props: ["posProfile", "ownShift"],
	emits: ["done", "back", "tickets"],
	setup(props, { emit, expose }) {
		const model = useAllShiftsClosing(() => props.posProfile);
		model.load();
		expose({ model });
		return () =>
			h("div", [
				h(AllShiftsClosingBody, {
					model,
					posProfile: props.posProfile,
					ownShift: props.ownShift,
				}),
				h(AllShiftsClosingActions, {
					model,
					onFinish: () => emit("done", model.result.value),
					// the check before closing is the dialog's (theClosingIsCheckedBeforeItIsMade): here it is confirmed at once
					onCheck: () => model.closeAll(),
					onBack: () => emit("back"),
					onTickets: () => emit("tickets"),
				}),
			]);
	},
});

afterEach(() => vi.clearAllMocks());

const shift = (name, user, overrides = {}) => ({
	opening_shift: name,
	user: `${user}@example.test`,
	full_name: user,
	started: "2026-12-13 18:00:00",
	invoices: 3,
	grand_total: 120,
	net_total: 111,
	tips_total: 10,
	average_ticket: 36.67,
	waiting_bills: 0,
	open_drafts: 0,
	payments: [
		{ mode_of_payment: "Cash", opening_amount: 100, expected_amount: 160 },
		{ mode_of_payment: "Card", opening_amount: 0, expected_amount: 60 },
		{ mode_of_payment: "Twint", opening_amount: 0, expected_amount: 0 },
	],
	...overrides,
});

const recap = (...shifts) => ({
	pos_profile: "Till",
	shifts,
	totals: {
		sessions: shifts.length,
		invoices: shifts.length * 3,
		grand_total: shifts.length * 120,
		tips_total: shifts.length * 10,
		average_ticket: 36.67,
		expected_by_mode: {},
	},
});

async function open(data, props = {}) {
	callMock.mockImplementation(async (method) => {
		if (method === "pos_next.api.open_shifts.get_open_shifts_recap") return { message: data };
		return { message: { closed: [], failed: [] } };
	});
	const wrapper = mount(AllShiftsClosingDialog, {
		props: { posProfile: "Till", ownShift: "OS-1", ...props },
		global: { mocks: { __: globalThis.__ } },
	});
	await flushPromises();
	return wrapper;
}

const inputs = (wrapper) => wrapper.findAll("input[type=number]");
const button = (wrapper, text) => wrapper.findAll("button").find((b) => b.text().startsWith(text));

async function typeAll(wrapper, values) {
	const fields = inputs(wrapper);
	for (const [index, value] of values.entries()) {
		fields[index].element.value = value;
		await fields[index].trigger("input");
	}
}

// A cash gap closes with where it comes from (23.12.2026): the same answer for every session that has one
async function sayWhere(wrapper) {
	for (const reason of wrapper.findAll('[data-reason="Not known"]'))
		await reason.trigger("click");
}

describe("the main till's closing of every session", () => {
	it("lists every open session person by person, and counts only the modes that hold money", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana"), shift("OS-2", "Bob")));

		expect(callMock).toHaveBeenCalledWith("pos_next.api.open_shifts.get_open_shifts_recap", {
			pos_profile: "Till",
		});
		const text = wrapper.text();
		expect(text).toContain("Ana");
		expect(text).toContain("Bob");
		expect(text).toContain("(this device)");
		// Cash and card for each person; Twint holds nothing and is not asked
		expect(inputs(wrapper)).toHaveLength(4);
		expect(text).not.toContain("Twint");
	});

	it("closes nothing until every person is counted", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana"), shift("OS-2", "Bob")));
		const close = () => button(wrapper, "Check 2 sessions");

		expect(close().attributes("disabled")).toBeDefined();
		expect(wrapper.text()).toContain("4 amounts left to enter");

		await typeAll(wrapper, ["160", "60", "160"]);
		expect(close().attributes("disabled")).toBeDefined();

		await typeAll(wrapper, ["160", "60", "160", "60"]);
		expect(close().attributes("disabled")).toBeUndefined();
	});

	it("says the difference of each count as it is typed", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana")));

		await typeAll(wrapper, ["165"]);

		expect(wrapper.text()).toContain("CHF 5.00");
	});

	it("sends each person's amounts with their own session, then shows who was closed and who was not", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana"), shift("OS-2", "Bob")));
		await typeAll(wrapper, ["165", "60", "150", "55"]);
		await sayWhere(wrapper);
		callMock.mockResolvedValue({
			message: {
				closed: [
					{
						opening_shift: "OS-1",
						closing_shift: "CLO-1",
						full_name: "Ana",
						grand_total: 120,
						difference: 5,
					},
				],
				failed: [{ opening_shift: "OS-2", full_name: "Bob", error: "The drawer moved" }],
			},
		});

		await button(wrapper, "Check 2 sessions").trigger("click");
		await flushPromises();

		const [method, params] = callMock.mock.calls.at(-1);
		expect(method).toBe("pos_next.api.open_shifts.close_open_shifts");
		expect(params.pos_profile).toBe("Till");
		expect(JSON.parse(params.counted)).toEqual({
			"OS-1": { Cash: 165, Card: 60 },
			"OS-2": { Cash: 150, Card: 55 },
		});
		const text = wrapper.text();
		expect(text).toContain("CLO-1");
		expect(text).toContain("Bob: session not closed");
		expect(text).toContain("The drawer moved");
		expect(inputs(wrapper)).toHaveLength(0);
	});

	it("tells the till what was closed when the person is done", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana")));
		await typeAll(wrapper, ["160", "60"]);
		const outcome = {
			closed: [
				{
					opening_shift: "OS-1",
					closing_shift: "CLO-1",
					full_name: "Ana",
					grand_total: 120,
					difference: 0,
				},
			],
			failed: [],
		};
		callMock.mockResolvedValue({ message: outcome });
		await button(wrapper, "Check 1 session").trigger("click");
		await flushPromises();
		// Closed: no way back to the counting, the button of the window says « Close »
		expect(button(wrapper, "← Back")).toBeUndefined();

		await button(wrapper, "Close").trigger("click");

		expect(wrapper.emitted("done")).toEqual([[outcome]]);
	});

	it("goes back to one's own closing before anything is closed, and sends nothing", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana"), shift("OS-2", "Bob")));
		await typeAll(wrapper, ["160"]);

		await button(wrapper, "← Back").trigger("click");

		expect(wrapper.emitted("back")).toHaveLength(1);
		expect(wrapper.emitted("done")).toBeUndefined();
		expect(callMock).not.toHaveBeenCalledWith(
			"pos_next.api.open_shifts.close_open_shifts",
			expect.anything()
		);
	});

	it("says it when the sessions cannot be listed, and when none is open", async () => {
		callMock.mockRejectedValue(
			// The shape frappe-ui gives a refused call: the method and the exception's name as `message`, the server's sentence in `messages`
			Object.assign(
				new Error("pos_next.api.open_shifts.get_open_shifts_recap PermissionError"),
				{ messages: ["Only a till manager may see and close all the sessions of a till."] }
			)
		);
		const refused = mount(AllShiftsClosingDialog, {
			props: { posProfile: "Till" },
			global: { mocks: { __: globalThis.__ } },
		});
		await flushPromises();
		expect(refused.text()).toContain("Only a till manager");
		expect(refused.text()).not.toContain("PermissionError");

		const empty = await open(recap());
		expect(empty.text()).toContain("No session is open on this till.");
	});

	it("prints the X recap of the open sessions before anything is closed", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana")));

		await button(wrapper, "X recap").trigger("click");

		const sheet = wrapper.find("[data-recap]");
		expect(JSON.parse(sheet.attributes("data-recap"))).toEqual({
			posProfile: "Till",
			closingShifts: [],
			counted: {},
		});
		// Nothing was closed by asking for it
		expect(callMock).not.toHaveBeenCalledWith(
			"pos_next.api.open_shifts.close_open_shifts",
			expect.anything()
		);
	});

	it("gives the X the amounts typed so far, person by person, and leaves out those still to enter (22.12.2026)", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana"), shift("OS-2", "Bob")));
		await typeAll(wrapper, ["158.5", "", "0"]);

		await button(wrapper, "X recap").trigger("click");

		expect(JSON.parse(wrapper.find("[data-recap]").attributes("data-recap")).counted).toEqual({
			"OS-1": { Cash: 158.5 },
			"OS-2": { Cash: 0 },
		});
	});

	it("prints the recap of the closings made together, once they are made", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana"), shift("OS-2", "Bob")));
		await typeAll(wrapper, ["160", "60", "160", "60"]);
		callMock.mockResolvedValue({
			message: {
				closed: [
					{
						opening_shift: "OS-1",
						closing_shift: "CLO-1",
						full_name: "Ana",
						grand_total: 120,
						difference: 0,
					},
					{
						opening_shift: "OS-2",
						closing_shift: "CLO-2",
						full_name: "Bob",
						grand_total: 120,
						difference: 0,
					},
				],
				failed: [],
			},
		});
		await button(wrapper, "Check 2 sessions").trigger("click");
		await flushPromises();

		expect(button(wrapper, "X recap")).toBeUndefined();
		await button(wrapper, "Print the Z").trigger("click");

		const sheet = wrapper.find("[data-recap]");
		expect(JSON.parse(sheet.attributes("data-recap"))).toEqual({
			posProfile: "Till",
			closingShifts: ["CLO-1", "CLO-2"],
			// A Z says the amounts of its closings, never what the window still holds
			counted: {},
		});
	});

	it("opens the tickets step for every open session before anything is closed: the button says so and the drawer lists those sessions", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana"), shift("OS-2", "Bob")));

		await button(wrapper, "View and correct the tickets").trigger("click");

		expect(wrapper.emitted("tickets")).toHaveLength(1);
		expect(wrapper.vm.model.ticketShifts.value).toEqual(["OS-1", "OS-2"]);
		expect(callMock).not.toHaveBeenCalledWith(
			"pos_next.api.open_shifts.close_open_shifts",
			expect.anything()
		);
	});

	it("lists the sessions just closed once they are closed", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana"), shift("OS-2", "Bob")));
		await typeAll(wrapper, ["160", "60", "160", "60"]);
		callMock.mockResolvedValue({
			message: {
				closed: [
					{
						opening_shift: "OS-1",
						closing_shift: "CLO-1",
						full_name: "Ana",
						grand_total: 120,
						difference: 0,
					},
					{
						opening_shift: "OS-2",
						closing_shift: "CLO-2",
						full_name: "Bob",
						grand_total: 120,
						difference: 0,
					},
				],
				failed: [],
			},
		});
		await button(wrapper, "Check 2 sessions").trigger("click");
		await flushPromises();

		await button(wrapper, "View and correct the tickets").trigger("click");

		expect(wrapper.emitted("tickets")).toHaveLength(1);
		expect(wrapper.vm.model.ticketShifts.value).toEqual(["OS-1", "OS-2"]);
	});

	it("asks for each amount in orange, then colours its row: green right, red short or over, in words (22.12.2026)", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana")));
		const rows = () => wrapper.findAll("[data-mode-row]");
		const states = () => rows().map((row) => row.attributes("data-state"));

		// Cash and Card hold money; Twint holds none and is not counted
		expect(states()).toEqual(["next", "todo"]);
		expect(rows()[0].find("input").attributes("placeholder")).toBe("To enter");
		expect(rows()[0].find("[data-mode-status]").exists()).toBe(false);

		await typeAll(wrapper, ["160"]);
		expect(states()).toEqual(["balanced", "next"]);

		await typeAll(wrapper, ["160", "50"]);
		expect(states()).toEqual(["balanced", "short"]);
		expect(rows()[0].find("[data-mode-status]").text()).toBe("✓ Right");
		expect(rows()[1].find("[data-mode-status]").text()).toBe("Short by CHF 10.00");

		await typeAll(wrapper, ["160", "70"]);
		expect(states()).toEqual(["balanced", "over"]);
		expect(rows()[1].find("[data-mode-status]").text()).toBe("Over by CHF 10.00");
	});

	it("says how far the count is, one mark per amount, over every session (22.12.2026)", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana"), shift("OS-2", "Bob")));
		const progress = () => wrapper.find("[data-progress]");

		expect(progress().text()).toBe("4 amounts left to enter");
		expect(progress().findAll("span")).toHaveLength(4);
		await typeAll(wrapper, ["160", "50"]);
		expect(progress().text()).toBe("2 amounts left to enter");
		expect(
			progress()
				.findAll("span")
				.map((mark) => mark.classes().at(-1))
		).toEqual(["bg-green-500", "bg-red-500", "bg-amber-300", "bg-amber-300"]);
		await typeAll(wrapper, ["160", "60", "160", "60"]);
		expect(progress().text()).toBe("Everything is counted");
	});

	it("draws no card for a session that holds nothing, closes it with the others, and keeps the card of one that left something waiting (22.12.2026)", async () => {
		const nothing = {
			invoices: 0,
			grand_total: 0,
			tips_total: 0,
			payments: [{ mode_of_payment: "Cash", opening_amount: 0, expected_amount: 0 }],
		};
		const wrapper = await open(
			recap(
				shift("OS-1", "Ana"),
				shift("OS-2", "Bob", nothing),
				shift("OS-3", "Cleo", { ...nothing, waiting_bills: 2 })
			)
		);
		const cards = wrapper.findAll("[data-session]").map((card) => card.text());

		expect(cards).toHaveLength(2);
		expect(cards[0]).toContain("Ana");
		expect(cards[1]).toContain("Cleo");
		expect(cards[1]).toContain("Printed bills not paid yet, submitted by the closing: 2");

		await typeAll(wrapper, ["160", "60"]);
		await button(wrapper, "Check 3 sessions").trigger("click");
		await flushPromises();
		expect(Object.keys(JSON.parse(callMock.mock.calls.at(-1)[1].counted))).toEqual([
			"OS-1",
			"OS-2",
			"OS-3",
		]);
	});

	it("says it when no session holds money: the till closes with nothing to count (22.12.2026)", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana", { payments: [] })));

		expect(wrapper.find("[data-nothing-to-count]").exists()).toBe(true);
		expect(wrapper.find("[data-progress]").exists()).toBe(false);
		expect(button(wrapper, "Check 1 session").attributes("disabled")).toBeUndefined();
	});

	it("goes to the first amount still to enter when the grey button is pressed, and to the next one with Enter (22.12.2026)", async () => {
		callMock.mockResolvedValue({ message: recap(shift("OS-1", "Ana")) });
		const wrapper = mount(AllShiftsClosingDialog, {
			props: { posProfile: "Till", ownShift: "OS-1" },
			global: { mocks: { __: globalThis.__ } },
			attachTo: document.body,
		});
		await flushPromises();

		await wrapper.find("[data-primary-box]").trigger("click");
		expect(document.activeElement).toBe(inputs(wrapper)[0].element);

		await typeAll(wrapper, ["160"]);
		await inputs(wrapper)[0].trigger("keydown", { key: "Enter" });
		expect(document.activeElement).toBe(inputs(wrapper)[1].element);
		expect(callMock).toHaveBeenCalledTimes(1);
		wrapper.unmount();
	});

	it("selects the whole amount on entering a count field, once the click has placed its caret", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana")));
		const input = wrapper.find("input[type=number]");
		const select = vi.spyOn(input.element, "select");

		await input.trigger("focus");
		// Not at once: the mouse button going up after the click would put the caret back in the middle of the figures
		expect(select).not.toHaveBeenCalled();
		await new Promise((resolve) => setTimeout(resolve, 5));
		expect(select).toHaveBeenCalledTimes(1);
	});

	it("asks for the decimal keypad on a phone and draws no spin arrows on a computer", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana")));
		const input = wrapper.find("input[type=number]");

		expect(input.attributes("inputmode")).toBe("decimal");
		expect(input.classes().join(" ")).toContain("[appearance:textfield]");
		expect(input.classes().join(" ")).toContain(
			"[&::-webkit-inner-spin-button]:appearance-none"
		);
	});

	it("says on the cash that the float is in the expected amount, and tells a count that forgot it (22.12.2026)", async () => {
		const wrapper = await open({
			...recap(shift("OS-1", "Ana")),
			cash_mode_of_payment: "Cash",
		});
		const [cash, card] = wrapper.findAll("[data-mode-row]");

		expect(cash.find("[data-mode-icon]").exists()).toBe(true);
		expect(cash.find("[data-float-sum]").text().replace(/\s+/g, " ")).toBe(
			"Opening float CHF 100.00 + cash received CHF 60.00 = cash expected CHF 160.00"
		);
		expect(card.text()).toContain("Expected CHF 60.00");

		await typeAll(wrapper, ["60"]);
		expect(wrapper.find("[data-float-forgotten]").text()).toContain("CHF 100.00");
		await typeAll(wrapper, ["160"]);
		expect(wrapper.find("[data-float-forgotten]").exists()).toBe(false);
	});

	it("says the tips of each amount, and the part in cash of the whole till", async () => {
		const withTips = shift("OS-1", "Anna");
		withTips.payments[0].tips_amount = 4;
		withTips.payments[1].tips_amount = 6;
		const data = recap(withTips);
		data.totals.tips_in_cash = 4;
		const wrapper = await open(data);
		expect(wrapper.findAll("[data-tips]").map((said) => said.text())).toEqual([
			"of which tips CHF 4.00",
			"of which tips CHF 6.00",
		]);
		expect(wrapper.find("[data-tips-in-cash]").text().replace(/\s+/g, " ")).toBe(
			"(in cash CHF 4.00)"
		);
	});

	it("adds up what is expected, what is counted and the variance over every session, for the card", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana"), shift("OS-2", "Bob")));
		const totals = () => wrapper.vm.model.totals.value;

		// `others`: a till with its own currency only has no other total (22.12.2026)
		expect(totals()).toEqual({
			expected: 440,
			actual: 0,
			difference: -440,
			others: [],
			ready: false,
		});

		await typeAll(wrapper, ["165", "60", "160", "60"]);
		expect(totals()).toEqual({
			expected: 440,
			actual: 445,
			difference: 5,
			others: [],
			ready: true,
		});
	});

	it("shows the closing button grey until everyone is counted, then green when it all balances and red when it does not", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana")));
		const primary = () => wrapper.find("[data-primary]");

		expect(primary().text()).toBe("Check 1 session");
		expect(primary().classes()).toContain("bg-gray-200");

		await typeAll(wrapper, ["160", "60"]);
		expect(primary().classes()).toContain("bg-green-600");

		await typeAll(wrapper, ["150", "60"]);
		// cash is missing: grey until its reason is said
		expect(primary().classes()).toContain("bg-gray-200");
		await sayWhere(wrapper);
		expect(primary().classes()).toContain("bg-red-600");
	});

	it("says under the closing button why it is grey, green or red, and how many amounts are left", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana"), shift("OS-2", "Bob")));
		const hint = () => wrapper.find("[data-hint]");

		expect(hint().text()).toBe("4 amounts left to enter");
		await typeAll(wrapper, ["160", "60", "160"]);
		expect(hint().text()).toBe("1 amount left to enter");

		await typeAll(wrapper, ["160", "60", "160", "60"]);
		expect(hint().text()).toBe("✓ Everything is counted and right");
		expect(hint().classes()).toContain("text-green-600");

		await typeAll(wrapper, ["160", "60", "150", "60"]);
		expect(hint().text()).toBe("Net variance -CHF 10.00: say where each cash gap comes from");
		await sayWhere(wrapper);
		expect(hint().text()).toBe(
			"Net variance -CHF 10.00: count again, or close with the variance"
		);
		expect(hint().classes()).toContain("text-red-600");
	});

	it("reads the expected amounts again when a ticket is corrected from the list, and keeps what was counted", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana")));
		await typeAll(wrapper, ["165"]);
		callMock.mockClear();
		// The ticket moved 40 from card to cash: the sessions now expect that
		callMock.mockResolvedValue({
			message: recap(
				shift("OS-1", "Ana", {
					payments: [
						{ mode_of_payment: "Cash", opening_amount: 100, expected_amount: 200 },
						{ mode_of_payment: "Card", opening_amount: 0, expected_amount: 20 },
						{ mode_of_payment: "Twint", opening_amount: 0, expected_amount: 0 },
					],
				})
			),
		});

		// What the closing drawer does when its tickets step reports a correction
		await wrapper.vm.model.refresh();
		await flushPromises();

		expect(callMock).toHaveBeenCalledWith("pos_next.api.open_shifts.get_open_shifts_recap", {
			pos_profile: "Till",
		});
		expect(wrapper.text()).toContain("CHF 200.00");
		expect(wrapper.text()).toContain("CHF 20.00");
		// what the person typed before is still in the field
		expect(inputs(wrapper)[0].element.value).toBe("165");
	});

	it("offers no tickets when no session is open", async () => {
		const wrapper = await open(recap());

		expect(button(wrapper, "View and correct the tickets")).toBeUndefined();
	});

	it("shows the day so far as one table, a row per person and the total of the till", async () => {
		const withTable = recap(shift("OS-1", "Ana"), shift("OS-2", "Bob"));
		withTable.table = {
			columns: [
				{ label: "Person" },
				{ label: "Sales", numeric: true },
				{ label: "Expected drawer", numeric: true },
			],
			rows: [
				["Ana", "53.00", "80.00"],
				["Bob", "30.00", "44.00"],
			],
			total: ["Total", "83.00", "124.00"],
		};
		const wrapper = await open(withTable);

		const rows = wrapper
			.findAll("table tr")
			.map((tr) => tr.findAll("th,td").map((cell) => cell.text()));
		expect(rows).toEqual([
			["Person", "Sales", "Expected drawer"],
			["Ana", "53.00", "80.00"],
			["Bob", "30.00", "44.00"],
			["Total", "83.00", "124.00"],
		]);
	});
});

describe("the cash withdrawal and the tax summary of the closing of every session (20.12.2026)", () => {
	const VAT = [
		{ account_head: "22007 - TVA 8.1% - Due", rate: 8.1, amount: 2.9 },
		{ account_head: "22006 - TVA 3.8% - Due", rate: 3.8, amount: 1.1 },
	];
	// What the server adds to the recap: the taxes of the whole till, the cash mode and the template that books a withdrawal
	const withFacts = (...shifts) => ({
		...recap(...shifts),
		taxes: VAT,
		cash_mode_of_payment: "Cash",
		closing_withdrawal_template: "Takings to the safe",
		closing_withdrawal_problem: null,
	});
	const field = (wrapper) => wrapper.find("[data-withdrawal-input]");
	const withdraw = async (wrapper, value) => {
		field(wrapper).element.value = value;
		await field(wrapper).trigger("input");
	};
	const countEveryone = async (wrapper) => {
		await typeAll(wrapper, ["160", "60", "150", "55"]);
		await sayWhere(wrapper);
	};

	it("lists the taxes of the whole till as the closing of one session does, with their total", async () => {
		const wrapper = await open(withFacts(shift("OS-1", "Ana"), shift("OS-2", "Bob")));

		const card = wrapper.find("[data-tax-summary]");
		expect(card.text()).toContain("Tax Summary");
		expect(card.text()).toContain("22007 - TVA 8.1% - Due");
		expect(card.text()).toContain("CHF 2.90");
		expect(card.text()).toContain("22006 - TVA 3.8% - Due");
		expect(card.find("[data-tax-total]").text()).toBe("CHF 4.00");
	});

	it("has no tax summary when nothing was collected in taxes", async () => {
		const wrapper = await open({ ...withFacts(shift("OS-1", "Ana")), taxes: [] });

		expect(wrapper.find("[data-tax-summary]").exists()).toBe(false);
	});

	it("adds the cash counted over every session and says what stays in the drawers", async () => {
		const wrapper = await open(withFacts(shift("OS-1", "Ana"), shift("OS-2", "Bob")));
		// Nothing counted yet is not a drawer with nothing in it
		expect(wrapper.find("[data-cash-counted]").text()).toBe("–");
		expect(wrapper.find("[data-cash-remaining]").text()).toBe("–");

		await countEveryone(wrapper);
		expect(wrapper.find("[data-cash-counted]").text()).toBe("CHF 310.00");

		await withdraw(wrapper, "300");
		expect(wrapper.find("[data-cash-remaining]").text()).toBe("CHF 10.00");
	});

	it("keeps the closing grey and says why when the withdrawal is larger than the cash counted", async () => {
		const wrapper = await open(withFacts(shift("OS-1", "Ana"), shift("OS-2", "Bob")));
		await countEveryone(wrapper);
		expect(button(wrapper, "Check 2 sessions").attributes("disabled")).toBeUndefined();

		await withdraw(wrapper, "400");

		expect(wrapper.find("[data-withdrawal-warning]").text()).toContain(
			"Withdrawal amount cannot exceed the counted cash amount."
		);
		expect(wrapper.text()).toContain("The withdrawal is larger than the cash counted");
		expect(button(wrapper, "Check 2 sessions").attributes("disabled")).toBeDefined();

		await withdraw(wrapper, "310");
		expect(button(wrapper, "Check 2 sessions").attributes("disabled")).toBeUndefined();
	});

	it("sends the withdrawal with the closing and says what left the drawers once closed", async () => {
		const wrapper = await open(withFacts(shift("OS-1", "Ana"), shift("OS-2", "Bob")));
		await countEveryone(wrapper);
		await withdraw(wrapper, "300");
		callMock.mockResolvedValue({
			message: {
				closed: [
					{
						opening_shift: "OS-1",
						closing_shift: "CLO-1",
						full_name: "Ana",
						grand_total: 120,
						difference: 0,
					},
					{
						opening_shift: "OS-2",
						closing_shift: "CLO-2",
						full_name: "Bob",
						grand_total: 120,
						difference: 0,
					},
				],
				failed: [],
				cash_withdrawn: 300,
				drawers: [{ mode_of_payment: "Cash", symbol: "", withdrawn: 300, left: 5 }],
				tips_paid: 5,
			},
		});

		await button(wrapper, "Check 2 sessions").trigger("click");
		await flushPromises();

		const [method, params] = callMock.mock.calls.at(-1);
		expect(method).toBe("pos_next.api.open_shifts.close_open_shifts");
		expect(params.withdrawal).toBe(300);
		expect(field(wrapper).exists()).toBe(false);
		expect(wrapper.find("[data-withdrawn]").text()).toContain("Cash Withdrawn");
		expect(wrapper.find("[data-withdrawn]").text()).toContain("CHF 300.00");
		expect(wrapper.find("[data-withdrawn]").text()).toContain(
			"Remaining balance for next shift: CHF 5.00"
		);
		// What stays in the drawers is said once, under the last amount that left them
		expect(wrapper.find("[data-tips-paid]").text()).toContain("CHF 5.00");
		expect(wrapper.text().match(/Remaining balance for next shift/g)).toHaveLength(1);
		// The taxes stay in front of the person once everything is closed
		expect(wrapper.find("[data-tax-summary]").exists()).toBe(true);
	});

	it("says one invoice in the singular", async () => {
		const wrapper = await open(
			withFacts(shift("OS-1", "Ana", { invoices: 1 }), shift("OS-2", "Bob"))
		);

		expect(wrapper.text()).toContain("1 invoice");
		expect(wrapper.text()).not.toContain("1 invoices");
		expect(wrapper.text()).toContain("3 invoices");
	});

	it("says one invoice in the singular for the whole till too, and names a tax by its account's name", async () => {
		const till = withFacts(shift("OS-1", "Ana", { invoices: 1 }));
		till.totals.invoices = 1;
		till.taxes = [{ ...VAT[0], account_name: "VAT 8.1%" }, VAT[1]];
		const wrapper = await open(till);

		expect(wrapper.text()).not.toContain("1 invoices");
		const card = wrapper.find("[data-tax-summary]").text();
		expect(card).toContain("VAT 8.1%");
		expect(card).not.toContain("22007");
		// An account the server could not name keeps its key
		expect(card).toContain("22006 - TVA 3.8% - Due");
	});

	it("sends no withdrawal when none was typed", async () => {
		const wrapper = await open(withFacts(shift("OS-1", "Ana")));
		await typeAll(wrapper, ["160", "60"]);
		callMock.mockResolvedValue({ message: { closed: [], failed: [], cash_withdrawn: 0 } });

		await button(wrapper, "Check 1 session").trigger("click");
		await flushPromises();

		expect(callMock.mock.calls.at(-1)[1]).not.toHaveProperty("withdrawal");
	});

	it("offers no withdrawal where the till has no template to book it, and says so when the template cannot be booked", async () => {
		const none = await open({
			...withFacts(shift("OS-1", "Ana")),
			closing_withdrawal_template: "",
		});
		expect(none.find("[data-withdrawal]").exists()).toBe(false);
		await typeAll(none, ["160", "60"]);
		callMock.mockResolvedValue({ message: { closed: [], failed: [] } });
		await button(none, "Check 1 session").trigger("click");
		await flushPromises();
		expect(callMock.mock.calls.at(-1)[1]).not.toHaveProperty("withdrawal");

		const refused = await open({
			...withFacts(shift("OS-1", "Ana")),
			closing_withdrawal_template: "",
			closing_withdrawal_problem:
				"Safe puts money into the drawer: a withdrawal takes it out.",
		});
		expect(refused.find("[data-withdrawal]").exists()).toBe(false);
		expect(refused.text()).toContain(
			"No cash withdrawal at this closing: Safe puts money into the drawer: a withdrawal takes it out."
		);
	});
});

describe("the tips handed out before the Z, at the closing of every session (22.12.2026)", () => {
	const tips = (cash, other, problem = null) => ({ tips_to_pay: { cash, other, problem } });
	const till = (...shifts) => ({
		...recap(...shifts),
		cash_mode_of_payment: "Cash",
		closing_withdrawal_template: "Takings to the safe",
	});
	const two = () => till(shift("OS-1", "Ana", tips(8, 2)), shift("OS-2", "Bob", tips(0, 12)));
	const line = (wrapper, way) => wrapper.find(`[data-tip-way="${way}"]`);
	const tick = (wrapper, way) => line(wrapper, way).find("input").trigger("change");
	const countEveryone = (wrapper) => typeAll(wrapper, ["160", "60", "160", "60"]);

	it("proposes the tips the drawers hold and those that reached the bank, none ticked", async () => {
		const wrapper = await open(two());

		expect(line(wrapper, "cash").text()).toContain("CHF 8.00");
		expect(line(wrapper, "other").text()).toContain("CHF 14.00");
		expect(line(wrapper, "other").text()).toContain("paid with the cash of the drawer");
		expect(wrapper.findAll("[data-tip-way] input").every((box) => !box.element.checked)).toBe(
			true
		);
		expect(wrapper.find("[data-tips-total]").exists()).toBe(false);
	});

	it("takes what is ticked off the cash that stays, and sends the ways with the closing", async () => {
		const wrapper = await open(two());
		await countEveryone(wrapper);
		await tick(wrapper, "cash");
		await tick(wrapper, "other");

		expect(wrapper.find("[data-tips-total]").text()).toContain("CHF 22.00");
		expect(wrapper.find("[data-cash-counted]").text()).toBe("CHF 320.00");
		expect(wrapper.find("[data-cash-tips]").text()).toContain("tips CHF 22.00");
		expect(wrapper.find("[data-cash-after-tips]").text()).toBe("= CHF 298.00");
		expect(wrapper.find("[data-cash-remaining]").text()).toBe("CHF 298.00");

		callMock.mockResolvedValue({
			message: {
				closed: [
					{
						opening_shift: "OS-1",
						closing_shift: "CLO-1",
						full_name: "Ana",
						grand_total: 120,
						difference: 0,
					},
				],
				failed: [],
				cash_withdrawn: 0,
				drawers: [{ mode_of_payment: "Cash", symbol: "", withdrawn: 0, left: 298 }],
				tips_paid: 22,
			},
		});
		await button(wrapper, "Check 2 sessions").trigger("click");
		await flushPromises();

		expect(JSON.parse(callMock.mock.calls.at(-1)[1].tips_out)).toEqual(["cash", "other"]);
		expect(wrapper.find("[data-tips-paid]").text()).toContain("CHF 22.00");
		expect(wrapper.find("[data-tips-payout]").exists()).toBe(false);
	});

	it("sends nothing of the tips when none is ticked, and unticks a line", async () => {
		const wrapper = await open(two());
		await countEveryone(wrapper);
		await tick(wrapper, "cash");
		await tick(wrapper, "cash");
		await button(wrapper, "Check 2 sessions").trigger("click");
		await flushPromises();

		expect(callMock.mock.calls.at(-1)[1]).not.toHaveProperty("tips_out");
	});

	it("says whose drawer does not hold the tips ticked: theirs stays to hand out", async () => {
		const wrapper = await open(
			till(shift("OS-1", "Ana", tips(8, 2)), shift("OS-2", "Bob", tips(0, 200)))
		);
		await countEveryone(wrapper);
		await tick(wrapper, "other");

		expect(wrapper.find("[data-tips-kept]").text()).toBe(
			"Bob: not enough cash, CHF 200.00 stays to hand out"
		);
		expect(wrapper.find("[data-tips-total]").text()).toContain("CHF 2.00");
	});

	it("refuses a withdrawal larger than what the tips leave", async () => {
		const wrapper = await open(two());
		await countEveryone(wrapper);
		await tick(wrapper, "cash");
		const field = wrapper.find("[data-withdrawal-input]");
		field.element.value = "315";
		await field.trigger("input");

		expect(wrapper.find("[data-withdrawal-warning]").text()).toContain(
			"The withdrawal is larger than the cash the tips leave in the drawer."
		);
		expect(button(wrapper, "Check 2 sessions").attributes("disabled")).toBeDefined();
	});

	it("shows no such card where nobody has tips to be paid, and says why where the till cannot pay them", async () => {
		const none = await open(till(shift("OS-1", "Ana", tips(0, 0))));
		expect(none.find("[data-tips-payout]").exists()).toBe(false);

		const refused = await open(
			till(shift("OS-1", "Ana", tips(8, 0, "This till has no account for its tips.")))
		);
		expect(refused.find("[data-tips-payout]").text()).toContain(
			"This till has no account for its tips."
		);
		expect(refused.find("[data-tip-way]").exists()).toBe(false);
	});
});
