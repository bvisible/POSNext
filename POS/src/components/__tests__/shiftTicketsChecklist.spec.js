/**
 * //// Neoffice — added file (no upstream equivalent). Checking the tickets off before a closing (20.12.2026): a till that is not wired to its
 * card terminal gets a payment mode wrong now and then (cash typed for card), and the manager finds it by holding the list of tickets against
 * the terminal's own slip, ticket by ticket. The list gives a box to tick on every ticket and remembers the ticks on the device.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
vi.mock("../NeoDrawer.vue", () => ({
	default: defineComponent({
		props: ["modelValue", "title", "eyebrow"],
		setup:
			(props, { slots }) =>
			() =>
				h("div", [
					slots.tools?.(),
					slots.default?.(),
					h("div", { "data-card": true }, slots.card?.()),
					h("div", { "data-foot": true }, slots.foot?.()),
				]),
	}),
}));

const { default: ShiftTicketsDialog } = await import("../ShiftTicketsDialog.vue");

const CorrectionStub = defineComponent({ props: ["modelValue", "ticket", "modes"], setup: () => () => h("div") });

const KEY = "pos_next.tickets_checked.Till";
const ana = { user: "ana@example.test", cashier: "Ana Keller" };
const bob = { user: "bob@example.test", cashier: "Bob Meier" };
const ticket = (name, time, who, payments) => ({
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
});
const listing = () => ({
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
		ticket("INV-2", "12:05", ana, [{ mode_of_payment: "Cash", amount: 30 }]),
		ticket("INV-1", "11:40", ana, [{ mode_of_payment: "Card", amount: 12 }]),
	],
});

beforeEach(() => {
	localStorage.clear();
});
afterEach(() => {
	vi.clearAllMocks();
});

async function open(data = listing(), props = {}) {
	callMock.mockResolvedValue({ message: data });
	const wrapper = mount(ShiftTicketsDialog, {
		props: { modelValue: true, posProfile: "Till", ...props },
		global: { mocks: { __: globalThis.__ }, stubs: { TicketCorrectionDialog: CorrectionStub } },
	});
	await flushPromises();
	return wrapper;
}

const boxes = (wrapper) => wrapper.findAll("tbody input[type=checkbox]");
const headBox = (wrapper) => wrapper.find("thead input[type=checkbox]");
const chip = (wrapper, text) => wrapper.findAll("button").find((b) => b.text() === text);
const stored = () => JSON.parse(localStorage.getItem(KEY) || "{}");

describe("ticking the tickets off", () => {
	it("gives every ticket a box to tick, and says in the card how many are ticked", async () => {
		const wrapper = await open();
		expect(boxes(wrapper)).toHaveLength(3);
		expect(wrapper.find("[data-card]").text()).toContain("Ticked 0 of 3");

		await boxes(wrapper)[0].setValue(true);

		expect(boxes(wrapper)[0].element.checked).toBe(true);
		expect(boxes(wrapper)[1].element.checked).toBe(false);
		expect(wrapper.find("[data-card]").text()).toContain("Ticked 1 of 3");
		expect(Object.keys(stored())).toEqual(["INV-3"]);
	});

	it("names the ticket a box belongs to, for whoever reads the screen aloud", async () => {
		const wrapper = await open();
		expect(boxes(wrapper)[0].attributes("aria-label")).toBe("Tick ticket INV-3");
	});

	it("ticks all the tickets in front of the person with the box of the head, and only those", async () => {
		const wrapper = await open();
		await chip(wrapper, "Card").trigger("click");
		expect(boxes(wrapper)).toHaveLength(2);

		await headBox(wrapper).setValue(true);
		expect(boxes(wrapper).map((box) => box.element.checked)).toEqual([true, true]);
		expect(Object.keys(stored()).sort()).toEqual(["INV-1", "INV-3"]);

		// every payment mode again: the cash ticket was never in front of the person, so it is not ticked
		await chip(wrapper, "All payment modes").trigger("click");
		expect(boxes(wrapper).map((box) => box.element.checked)).toEqual([true, false, true]);
		expect(headBox(wrapper).element.checked).toBe(false);

		await headBox(wrapper).setValue(true);
		await headBox(wrapper).setValue(false);
		expect(Object.keys(stored())).toEqual([]);
	});

	it("keeps the ticks on the device when the window is opened again", async () => {
		const first = await open();
		await boxes(first)[1].setValue(true);
		first.unmount();

		const second = await open();
		expect(boxes(second).map((box) => box.element.checked)).toEqual([false, true, false]);
	});

	it("forgets a tick older than two weeks, so that the memory of the device does not grow for ever", async () => {
		const day = 24 * 60 * 60 * 1000;
		localStorage.setItem(KEY, JSON.stringify({ "INV-OLD": Date.now() - 15 * day, "INV-2": Date.now() - 2 * day }));

		const wrapper = await open();

		expect(boxes(wrapper).map((box) => box.element.checked)).toEqual([false, true, false]);
		expect(Object.keys(stored())).toEqual(["INV-2"]);
	});

	it("adds up what is ticked, and what a picked mode took in the ticked tickets", async () => {
		const wrapper = await open();
		await boxes(wrapper)[0].setValue(true); // INV-3, card 45.50
		await boxes(wrapper)[2].setValue(true); // INV-1, card 12.00
		const card = () => wrapper.find("[data-card]").find("[data-test=ticked-summary]").text();
		expect(card()).toContain("Ticked 2 of 3");
		expect(card()).toContain("CHF 57.50");

		await chip(wrapper, "Cash").trigger("click");
		expect(card()).toContain("Ticked 0 of 1");
		expect(card()).not.toContain("CHF");
	});

	it("unticks everything with one button, and offers it only when something is ticked", async () => {
		const wrapper = await open();
		expect(wrapper.find("[data-test=untick-all]").exists()).toBe(false);

		await boxes(wrapper)[0].setValue(true);
		await boxes(wrapper)[1].setValue(true);
		await wrapper.find("[data-test=untick-all]").trigger("click");

		expect(boxes(wrapper).map((box) => box.element.checked)).toEqual([false, false, false]);
		expect(localStorage.getItem(KEY)).toBeNull();
		expect(wrapper.find("[data-test=untick-all]").exists()).toBe(false);
	});

	it("keeps the ticks of one till apart from another's", async () => {
		localStorage.setItem("pos_next.tickets_checked.Other", JSON.stringify({ "INV-3": Date.now() }));
		const wrapper = await open();
		expect(boxes(wrapper).map((box) => box.element.checked)).toEqual([false, false, false]);
	});
});
