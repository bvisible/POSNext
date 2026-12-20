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
// The tickets list has its own spec: here it only shows which sessions it was asked to list.
vi.mock("../ShiftTicketsDialog.vue", () => ({
	default: defineComponent({
		props: ["modelValue", "posProfile", "openingShifts"],
		emits: ["corrected"],
		setup:
			(props, { emit }) =>
			() =>
				props.modelValue
					? h("div", { "data-tickets": JSON.stringify(props.openingShifts) }, [
							"tickets list",
							h(
								"button",
								{ "data-correct": true, onClick: () => emit("corrected", {}) },
								"correct"
							),
					  ])
					: null,
	}),
}));
vi.mock("../../composables/useFormatters", () => ({
	useFormatters: () => ({ formatCurrency: (value) => `CHF ${Number(value).toFixed(2)}` }),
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
	emits: ["done", "back"],
	setup(props, { emit }) {
		const model = useAllShiftsClosing(() => props.posProfile);
		model.load();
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
					onBack: () => emit("back"),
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
		const close = () => button(wrapper, "Close 2 sessions");

		expect(close().attributes("disabled")).toBeDefined();
		expect(wrapper.text()).toContain("Please enter all closing amounts");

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

		await button(wrapper, "Close 2 sessions").trigger("click");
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
		await button(wrapper, "Close 1 sessions").trigger("click");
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
		});
		// Nothing was closed by asking for it
		expect(callMock).not.toHaveBeenCalledWith(
			"pos_next.api.open_shifts.close_open_shifts",
			expect.anything()
		);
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
		await button(wrapper, "Close 2 sessions").trigger("click");
		await flushPromises();

		expect(button(wrapper, "X recap")).toBeUndefined();
		await button(wrapper, "Print the recap").trigger("click");

		const sheet = wrapper.find("[data-recap]");
		expect(JSON.parse(sheet.attributes("data-recap"))).toEqual({
			posProfile: "Till",
			closingShifts: ["CLO-1", "CLO-2"],
		});
	});

	it("lists the tickets of every open session, to search and to filter, before anything is closed", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana"), shift("OS-2", "Bob")));

		await button(wrapper, "Tickets").trigger("click");

		expect(JSON.parse(wrapper.find("[data-tickets]").attributes("data-tickets"))).toEqual([
			"OS-1",
			"OS-2",
		]);
		expect(callMock).not.toHaveBeenCalledWith(
			"pos_next.api.open_shifts.close_open_shifts",
			expect.anything()
		);
	});

	it("lists the tickets of the sessions just closed, once they are closed", async () => {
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
		await button(wrapper, "Close 2 sessions").trigger("click");
		await flushPromises();

		await button(wrapper, "Tickets").trigger("click");

		expect(JSON.parse(wrapper.find("[data-tickets]").attributes("data-tickets"))).toEqual([
			"OS-1",
			"OS-2",
		]);
	});

	it("reads the expected amounts again when a ticket is corrected from the list, and keeps what was counted", async () => {
		const wrapper = await open(recap(shift("OS-1", "Ana")));
		await typeAll(wrapper, ["165"]);
		await button(wrapper, "Tickets").trigger("click");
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

		await wrapper.find("[data-correct]").trigger("click");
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

		expect(button(wrapper, "Tickets")).toBeUndefined();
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
