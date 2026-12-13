/**
 * //// Neoffice — added file (no upstream equivalent). The tickets of a session, to search and to filter (14.12.2026): the dialog asks
 * the server for the sessions it was given (its own when none), lists the tickets newest first, narrows them as the person types or picks a
 * payment mode or a cashier, and adds up what is left, mode by mode.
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

vi.mock("@/utils/apiWrapper", () => ({ call: callMock }));
vi.mock("../../composables/useFormatters", () => ({
	useFormatters: () => ({ formatCurrency: (value) => `CHF ${Number(value).toFixed(2)}` }),
}));
vi.mock("frappe-ui", () => ({
	Button: defineComponent({
		emits: ["click"],
		setup:
			(_, { slots, emit }) =>
			() =>
				h("button", { onClick: () => emit("click") }, slots.default?.()),
	}),
	Dialog: defineComponent({
		props: ["modelValue", "options"],
		setup:
			(props, { slots }) =>
			() =>
				h("div", { "data-title": props.options?.title }, [
					slots["body-content"]?.(),
					slots.actions?.(),
				]),
	}),
}));

const { default: ShiftTicketsDialog } = await import("../ShiftTicketsDialog.vue");

afterEach(() => vi.clearAllMocks());

const ana = { user: "ana@example.test", cashier: "Ana Keller" };
const bob = { user: "bob@example.test", cashier: "Bob Meier" };
const ticket = (name, time, who, payments, overrides = {}) => ({
	name,
	time,
	date: "2026-12-13",
	...who,
	customer: "Walk-in",
	table: "",
	total: payments.reduce((sum, p) => sum + p.amount, 0),
	tips: 0,
	is_return: 0,
	return_against: "",
	payments: payments.map((p) => ({ online: false, ...p })),
	...overrides,
});

const listing = (overrides = {}) => ({
	pos_profile: "Till",
	sessions: [],
	truncated: false,
	modes: ["Card", "Cash"],
	cashiers: [
		{ user: ana.user, full_name: ana.cashier },
		{ user: bob.user, full_name: bob.cashier },
	],
	tickets: [
		ticket("INV-3", "14:32", bob, [{ mode_of_payment: "Card", amount: 45.5 }]),
		ticket("INV-2", "12:05", ana, [{ mode_of_payment: "Cash", amount: 30 }], { table: "T4" }),
		ticket("INV-1", "11:40", ana, [{ mode_of_payment: "Card", amount: 12 }]),
	],
	...overrides,
});

async function open(data, props = {}) {
	callMock.mockResolvedValue({ message: data });
	const wrapper = mount(ShiftTicketsDialog, {
		props: { modelValue: true, posProfile: "Till", ...props },
		global: { mocks: { __: globalThis.__ } },
	});
	await flushPromises();
	return wrapper;
}

const rows = (wrapper) => wrapper.findAll("tbody tr");
const chip = (wrapper, text) => wrapper.findAll("button").find((b) => b.text() === text);
const search = async (wrapper, text) => {
	await wrapper.find("input[type=search]").setValue(text);
};

describe("the tickets of a session", () => {
	it("asks for the caller's own session when none is named, and for the named sessions otherwise", async () => {
		await open(listing());
		expect(callMock).toHaveBeenLastCalledWith("pos_next.api.shift_tickets.get_shift_tickets", {
			pos_profile: "Till",
			opening_shifts: undefined,
		});

		await open(listing(), { openingShifts: ["OS-1", "OS-2"] });
		expect(callMock).toHaveBeenLastCalledWith("pos_next.api.shift_tickets.get_shift_tickets", {
			pos_profile: "Till",
			opening_shifts: JSON.stringify(["OS-1", "OS-2"]),
		});
	});

	it("lists the tickets as the server gives them, newest first, with what each was paid with", async () => {
		const wrapper = await open(listing());

		expect(rows(wrapper).map((row) => row.find("td").text())).toEqual([
			"14:32",
			"12:05",
			"11:40",
		]);
		expect(wrapper.text()).toContain("INV-3");
		expect(wrapper.text()).toContain("CHF 45.50");
		expect(wrapper.text()).toContain("3 tickets");
		expect(wrapper.text()).toContain("CHF 87.50");
	});

	it("narrows the list as a time or an amount is typed", async () => {
		const wrapper = await open(listing());

		await search(wrapper, "12:0");
		expect(rows(wrapper)).toHaveLength(1);
		expect(rows(wrapper)[0].text()).toContain("INV-2");

		await search(wrapper, "45");
		expect(rows(wrapper)).toHaveLength(1);
		expect(rows(wrapper)[0].text()).toContain("INV-3");

		await search(wrapper, "99:99");
		expect(rows(wrapper)).toHaveLength(0);
		expect(wrapper.text()).toContain("No ticket matches this search.");
	});

	it("filters by payment mode and adds up what that mode took, to hold against the terminal's own total", async () => {
		const wrapper = await open(listing());

		await chip(wrapper, "Card").trigger("click");

		expect(rows(wrapper)).toHaveLength(2);
		expect(wrapper.text()).toContain("2 tickets");
		expect(wrapper.text()).toContain("CHF 57.50");

		// the same chip again takes the filter off
		await chip(wrapper, "Card").trigger("click");
		expect(rows(wrapper)).toHaveLength(3);
		await chip(wrapper, "Cash").trigger("click");
		await chip(wrapper, "All payment modes").trigger("click");
		expect(rows(wrapper)).toHaveLength(3);
	});

	it("leads with what the picked mode took when a ticket was paid in two modes, the other mode coming after", async () => {
		const split = ticket("INV-4", "14:32", ana, [
			{ mode_of_payment: "Card", amount: 40 },
			{ mode_of_payment: "Cash", amount: 20 },
		]);
		const wrapper = await open(listing({ tickets: [split, ...listing().tickets] }));

		await chip(wrapper, "Card").trigger("click");

		const summary = wrapper.find(".bg-gray-100").text();
		// 3 tickets paid with a card: 40 + 45.50 + 12 = 97.50 (not their total of 117.50)
		expect(summary).toContain("3 tickets · Card CHF 97.50");
		expect(summary).toContain("Cash CHF 20.00");
		expect(summary).not.toContain("CHF 117.50");
	});

	it("filters by cashier when several people sold, and a mode and a search narrow it further", async () => {
		const wrapper = await open(listing());

		await wrapper.find("select").setValue(ana.user);
		expect(rows(wrapper)).toHaveLength(2);

		await chip(wrapper, "Card").trigger("click");
		expect(rows(wrapper)).toHaveLength(1);
		expect(rows(wrapper)[0].text()).toContain("INV-1");

		await search(wrapper, "11:5");
		expect(rows(wrapper)).toHaveLength(0);
	});

	it("shows no cashier filter nor column for a single person", async () => {
		const wrapper = await open(
			listing({
				cashiers: [{ user: ana.user, full_name: ana.cashier }],
				tickets: [listing().tickets[2]],
			})
		);

		expect(wrapper.find("select").exists()).toBe(false);
		expect(wrapper.findAll("th").map((th) => th.text())).not.toContain("Cashier");
	});

	it("says a return, an online payment, a table and the tip", async () => {
		const wrapper = await open(
			listing({
				tickets: [
					ticket(
						"INV-9",
						"10:00",
						ana,
						[{ mode_of_payment: "Card", amount: -12, online: true }],
						{
							is_return: 1,
							table: "T9",
							tips: 2,
						}
					),
				],
			})
		);

		const text = wrapper.text();
		expect(text).toContain("Return");
		expect(text).toContain("Paid online");
		expect(text).toContain("T9");
		expect(text).toContain("of which tips CHF 2.00");
	});

	it("says when the session sold nothing yet, and when the list was cut", async () => {
		const empty = await open(listing({ tickets: [], modes: [], cashiers: [] }));
		expect(empty.text()).toContain("No ticket in this session yet.");

		const cut = await open(listing({ truncated: true }));
		expect(cut.text()).toContain("The list is cut at 3 tickets");
	});

	it("says what went wrong when the server refuses", async () => {
		callMock.mockRejectedValue(new Error("Not permitted"));
		const wrapper = mount(ShiftTicketsDialog, {
			props: { modelValue: true, posProfile: "Till" },
			global: { mocks: { __: globalThis.__ } },
		});
		await flushPromises();

		expect(wrapper.text()).toContain("Not permitted");
		expect(wrapper.find("input[type=search]").exists()).toBe(false);
	});

	it("names the sessions in its title when there are several", async () => {
		const several = await open(listing(), { openingShifts: ["OS-1", "OS-2"] });
		expect(several.find("[data-title]").attributes("data-title")).toBe(
			"Tickets of the sessions"
		);
		const one = await open(listing());
		expect(one.find("[data-title]").attributes("data-title")).toBe("Tickets of the session");
	});
});
