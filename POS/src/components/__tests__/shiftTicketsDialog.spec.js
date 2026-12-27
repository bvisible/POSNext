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
}));

// The drawer has its own spec: here it only gives out what it was handed, slot by slot
vi.mock("../NeoDrawer.vue", () => ({
	default: defineComponent({
		props: ["modelValue", "title", "eyebrow"],
		setup:
			(props, { slots }) =>
			() =>
				h("div", { "data-title": props.title, "data-eyebrow": props.eyebrow }, [
					slots.tools?.(),
					slots.default?.(),
					h("div", { "data-card": true }, slots.card?.()),
					h("div", { "data-foot": true }, slots.foot?.()),
				]),
	}),
}));

const { default: ShiftTicketsDialog } = await import("../ShiftTicketsDialog.vue");

// The correction window has its own spec: here it only shows what it was given and answers with a result
const CorrectionStub = defineComponent({
	props: ["modelValue", "ticket", "modes"],
	emits: ["update:modelValue", "corrected", "refused"],
	setup(props, { emit }) {
		return () =>
			h("div", { "data-correction": props.modelValue ? props.ticket?.name : "" }, [
				h(
					"button",
					{
						"data-finish": true,
						onClick: () =>
							emit("corrected", { cancelled: "INV-2", corrected: "INV-2-1" }),
					},
					"finish"
				),
				h("button", { "data-refuse": true, onClick: () => emit("refused") }, "refuse"),
			]);
	},
});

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
		global: {
			mocks: { __: globalThis.__ },
			stubs: { TicketCorrectionDialog: CorrectionStub },
		},
	});
	await flushPromises();
	return wrapper;
}

const rows = (wrapper) => wrapper.findAll("tbody tr");
// The number of a ticket, without the figure the number's cell carries on a phone
const numberOf = (row) => row.findAll("td")[3].text().split(" ")[0];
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

		expect(rows(wrapper).map((row) => row.findAll("td")[2].text())).toEqual([
			"14:32",
			"12:05",
			"11:40",
		]);
		expect(wrapper.text()).toContain("INV-3");
		expect(wrapper.text()).toContain("CHF 45.50");
		expect(wrapper.text()).toContain("3 tickets");
		expect(wrapper.text()).toContain("CHF 87.50");
	});

	it("reads the total under the number on a phone, where the Total column gives way", async () => {
		const wrapper = await open(listing());

		for (const row of rows(wrapper)) {
			const cells = row.findAll("td");
			// the number's cell carries the figure for the small screens only...
			expect(cells[3].find(".sm\\:hidden").exists()).toBe(true);
			expect(cells[3].text()).toMatch(/CHF \d+\.\d{2}/);
		}
		// ...and the Total column itself is the one that gives way
		const total = wrapper.findAll("th").find((th) => th.text() === "Total");
		expect(total.classes()).toEqual(expect.arrayContaining(["hidden", "sm:table-cell"]));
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

		const summary = wrapper.find("[data-card]").text();
		// 3 tickets paid with a card: 40 + 45.50 + 12 = 97.50 (not their total of 117.50)
		expect(summary).toContain("3 tickets · Card CHF 97.50");
		expect(summary).toMatch(/Cash\s*CHF 20\.00/);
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

	it("says what went wrong when the server refuses, in its own sentence", async () => {
		// The shape frappe-ui gives a refused call: the method and the exception's name as `message`, the server's sentence in `messages`
		callMock.mockRejectedValue(
			Object.assign(
				new Error("pos_next.api.shift_tickets.get_shift_tickets PermissionError"),
				{
					messages: ["Not permitted"],
				}
			)
		);
		const wrapper = mount(ShiftTicketsDialog, {
			props: { modelValue: true, posProfile: "Till" },
			global: { mocks: { __: globalThis.__ } },
		});
		await flushPromises();

		expect(wrapper.text()).toContain("Not permitted");
		expect(wrapper.text()).not.toContain("PermissionError");
		expect(wrapper.find("input[type=search]").exists()).toBe(false);
	});

	it("never shows the name of the method when the server gave no sentence", async () => {
		callMock.mockRejectedValue(
			new Error("pos_next.api.shift_tickets.get_shift_tickets Error")
		);
		const wrapper = mount(ShiftTicketsDialog, {
			props: { modelValue: true, posProfile: "Till" },
			global: { mocks: { __: globalThis.__ } },
		});
		await flushPromises();

		expect(wrapper.text()).toContain("Unable to load the tickets.");
		expect(wrapper.text()).not.toContain("get_shift_tickets");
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

describe("correcting a ticket", () => {
	// What the server gives a till manager: the way to correct, and for each ticket whether it can be and why not
	const asManager = (overrides = {}) => {
		const base = listing();
		return listing({
			can_correct: true,
			correct_modes: ["Cash", "Card"],
			tickets: base.tickets.map((t) => ({
				...t,
				correctable: t.name !== "INV-3",
				why_not:
					t.name === "INV-3" ? "This ticket was paid through a payment provider." : "",
			})),
			...overrides,
		});
	};
	const correctButtons = (wrapper) => wrapper.findAll("tbody button");
	const correctionOf = (wrapper) =>
		wrapper.find("[data-correction]").attributes("data-correction");

	it("offers nothing to a cashier: no column, no button, no window", async () => {
		const wrapper = await open(listing({ can_correct: false, correct_modes: [] }));

		expect(correctButtons(wrapper)).toHaveLength(0);
		expect(wrapper.find("[data-correction]").exists()).toBe(false);
	});

	it("gives a till manager a button on every ticket", async () => {
		const wrapper = await open(asManager());

		expect(correctButtons(wrapper).map((b) => b.text())).toEqual([
			"Correct",
			"Correct",
			"Correct",
		]);
	});

	it("opens the correction of the ticket whose button was tapped, with the modes it may be moved to", async () => {
		const wrapper = await open(asManager());
		expect(correctionOf(wrapper)).toBe("");

		await correctButtons(wrapper)[1].trigger("click");

		expect(correctionOf(wrapper)).toBe("INV-2");
		expect(wrapper.findComponent(CorrectionStub).props("modes")).toEqual(["Cash", "Card"]);
	});

	it("says why a ticket cannot be corrected, and opens nothing", async () => {
		const wrapper = await open(asManager());

		await correctButtons(wrapper)[0].trigger("click");

		expect(wrapper.text()).toContain("This ticket was paid through a payment provider.");
		expect(correctionOf(wrapper)).toBe("");
		expect(correctButtons(wrapper)[0].attributes("aria-disabled")).toBe("true");
		expect(correctButtons(wrapper)[0].attributes("title")).toBe(
			"This ticket was paid through a payment provider."
		);
	});

	it("reads the list again after a correction, keeps the search, and says what was done", async () => {
		const wrapper = await open(asManager());
		await search(wrapper, "12:0");
		await correctButtons(wrapper)[0].trigger("click");
		callMock.mockClear();

		await wrapper.find("[data-finish]").trigger("click");
		await flushPromises();

		expect(callMock).toHaveBeenCalledTimes(1);
		expect(wrapper.text()).toContain("Ticket INV-2 was cancelled and sold again as INV-2-1.");
		expect(wrapper.find("input[type=search]").element.value).toBe("12:0");
	});

	it("tells the closing windows behind it what was corrected, so that they read their figures again", async () => {
		const wrapper = await open(asManager());
		await correctButtons(wrapper)[0].trigger("click");

		await wrapper.find("[data-finish]").trigger("click");
		await flushPromises();

		expect(wrapper.emitted("corrected")).toEqual([
			[{ cancelled: "INV-2", corrected: "INV-2-1" }],
		]);
	});

	it("reads the list again when the server refused: another manager corrected the ticket a moment ago", async () => {
		const wrapper = await open(asManager());
		await wrapper.find("input[type=search]").setValue("12:0");
		await correctButtons(wrapper)[0].trigger("click");
		callMock.mockClear();

		await wrapper.find("[data-refuse]").trigger("click");
		await flushPromises();

		expect(callMock).toHaveBeenCalledTimes(1);
		expect(wrapper.find("input[type=search]").element.value).toBe("12:0");
		expect(wrapper.emitted("corrected")).toBeUndefined();
	});
});

const ticketOn = (name, date, time, total = 10) =>
	ticket(name, time, ana, [{ mode_of_payment: "Cash", amount: total }], { date });

const twoDays = () =>
	listing({
		// The server's order is not the screen's: the screen sorts
		tickets: [
			ticketOn("INV-5", "2026-12-19", "18:12", 45.5),
			ticketOn("INV-8", "2026-12-20", "13:37", 26),
			ticketOn("INV-4", "2026-12-19", "09:15", 22),
			ticketOn("INV-7", "2026-12-20", "13:40", 2.9),
		],
		cashiers: [{ user: ana.user, full_name: ana.cashier }],
	});

describe("the tickets of a closing that covers several days", () => {
	it("gives every ticket its day, in a column before the time, as day.month.year", async () => {
		const wrapper = await open(twoDays());
		const heads = wrapper.findAll("th").map((th) => th.text());
		expect(heads.slice(1, 4)).toEqual(["Date", "Time", "Number"]);
		expect(rows(wrapper)[0].findAll("td")[1].text()).toBe("20.12.2026");
	});

	it("puts the newest first, by day and then by time, whatever order the server gave", async () => {
		const wrapper = await open(twoDays());
		expect(rows(wrapper).map(numberOf)).toEqual([
			"INV-7",
			"INV-8",
			"INV-5",
			"INV-4",
		]);
		expect(wrapper.find("th[aria-sort]").text()).toBe("Date");
		expect(wrapper.find("th[aria-sort]").attributes("aria-sort")).toBe("descending");
	});

	it("sorts on a click on a title: the first click puts the biggest total first, the second the smallest", async () => {
		const wrapper = await open(twoDays());
		const head = (text) => wrapper.findAll("th button").find((b) => b.text() === text);

		await head("Total").trigger("click");
		expect(rows(wrapper).map(numberOf)).toEqual([
			"INV-5",
			"INV-8",
			"INV-4",
			"INV-7",
		]);
		expect(wrapper.find("th[aria-sort]").attributes("aria-sort")).toBe("descending");

		await head("Total").trigger("click");
		expect(numberOf(rows(wrapper)[0])).toBe("INV-7");
		expect(wrapper.find("th[aria-sort]").attributes("aria-sort")).toBe("ascending");

		// Back on the date: the oldest first the second time, since the newest came first by default
		await head("Date").trigger("click");
		expect(numberOf(rows(wrapper)[0])).toBe("INV-7");
		await head("Date").trigger("click");
		expect(numberOf(rows(wrapper)[0])).toBe("INV-4");
	});

	it("offers a day filter when there are several days, newest day first, and narrows to the day picked", async () => {
		const wrapper = await open(twoDays());
		const days = wrapper.find("select[aria-label='Date']");
		expect(days.exists()).toBe(true);
		expect(days.findAll("option").map((o) => o.text())).toEqual([
			"All dates",
			"20.12.2026",
			"19.12.2026",
		]);

		await days.setValue("2026-12-19");
		expect(rows(wrapper)).toHaveLength(2);
		expect(wrapper.text()).toContain("2 tickets");
		expect(wrapper.text()).toContain("CHF 67.50");
	});

	it("offers no day filter for a single day", async () => {
		const wrapper = await open(listing());
		expect(wrapper.find("select[aria-label='Date']").exists()).toBe(false);
	});

	it("finds a day by what is typed of it", async () => {
		const wrapper = await open(twoDays());
		await search(wrapper, "19.12");
		expect(rows(wrapper)).toHaveLength(2);
	});

	it("says in its card the days the list covers", async () => {
		const wrapper = await open(twoDays());
		expect(wrapper.find("[data-card]").text()).toContain("19.12.2026");
		expect(wrapper.find("[data-card]").text()).toContain("20.12.2026");

		const one = await open(listing());
		expect(one.find("[data-card]").text()).toContain("13.12.2026");
		expect(one.find("[data-card]").text()).not.toContain("–");
	});

	it("keeps what the list adds up to in the card, mode by mode", async () => {
		const wrapper = await open(listing());
		const card = wrapper.find("[data-card]").text();
		expect(card).toContain("3 tickets");
		expect(card).toContain("CHF 87.50");
		expect(card).toContain("Card");
		expect(card).toContain("CHF 57.50");
	});

	it("names the till and the number of sessions in its eyebrow", async () => {
		const several = await open(listing(), { openingShifts: ["OS-1", "OS-2"] });
		expect(several.find("[data-eyebrow]").attributes("data-eyebrow")).toBe("Till · 2 sessions");
		const one = await open(listing());
		expect(one.find("[data-eyebrow]").attributes("data-eyebrow")).toBe("Till");
	});

	it("closes from the foot, the ink action", async () => {
		const wrapper = await open(listing());
		await wrapper.find("[data-foot] button").trigger("click");
		expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([false]);
	});
});
