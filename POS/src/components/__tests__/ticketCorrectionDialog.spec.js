/**
 * //// Neoffice — added file (no upstream equivalent). Correcting how a ticket was paid (14.12.2026): the window starts from what the ticket
 * took, lets a till manager move it to other modes, says what is left to place, sends the correction only when the lines add up and a
 * reason is given, and shows the server's own sentence when it refuses.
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
		props: ["disabled", "loading", "variant"],
		emits: ["click"],
		setup:
			(props, { slots, emit, attrs }) =>
			() =>
				h(
					"button",
					{
						type: attrs.type || "button",
						disabled: props.disabled,
						onClick: () => emit("click"),
					},
					slots.default?.()
				),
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

const { default: TicketCorrectionDialog } = await import("../TicketCorrectionDialog.vue");

afterEach(() => vi.clearAllMocks());

const ticket = (payments) => ({
	name: "INV-7",
	time: "12:05",
	total: payments.reduce((sum, p) => sum + p.amount, 0),
	payments: payments.map((p) => ({ online: false, ...p })),
});

async function open(payments = [{ mode_of_payment: "Cash", amount: 30 }], props = {}) {
	const wrapper = mount(TicketCorrectionDialog, {
		props: {
			modelValue: true,
			ticket: ticket(payments),
			modes: ["Cash", "Card"],
			...props,
		},
		global: { mocks: { __: globalThis.__ } },
	});
	await flushPromises();
	return wrapper;
}

const selects = (wrapper) => wrapper.findAll("select");
const amounts = (wrapper) => wrapper.findAll("input[type=number]");
const reasonBox = (wrapper) => wrapper.find("input[type=text]");
const send = (wrapper) =>
	wrapper.findAll("button").find((b) => b.text() === "Cancel the ticket and sell it again");
const button = (wrapper, text) => wrapper.findAll("button").find((b) => b.text() === text);

describe("correcting how a ticket was paid", () => {
	it("starts from what the ticket took and sends nothing yet", async () => {
		const wrapper = await open([
			{ mode_of_payment: "Card", amount: 40 },
			{ mode_of_payment: "Cash", amount: 20 },
		]);

		expect(selects(wrapper).map((s) => s.element.value)).toEqual(["Card", "Cash"]);
		expect(amounts(wrapper).map((a) => a.element.value)).toEqual(["40", "20"]);
		expect(wrapper.text()).toContain("Ticket INV-7 of 12:05 is cancelled and sold again");
		expect(wrapper.text()).toContain("Ticket paid CHF 60.00.");
		expect(send(wrapper).attributes("disabled")).toBeDefined();
	});

	it("sends the correction once a mode is changed and a reason is given", async () => {
		callMock.mockResolvedValue({ message: { cancelled: "INV-7", corrected: "INV-7-1" } });
		const wrapper = await open();

		await selects(wrapper)[0].setValue("Card");
		// the mode changed, the reason is still missing
		expect(send(wrapper).attributes("disabled")).toBeDefined();
		await reasonBox(wrapper).setValue("  Chosen by mistake on the terminal ");
		expect(send(wrapper).attributes("disabled")).toBeUndefined();

		await send(wrapper).trigger("click");
		await flushPromises();

		expect(callMock).toHaveBeenCalledWith("pos_next.api.ticket_correction.correct_ticket", {
			invoice: "INV-7",
			payments: JSON.stringify([{ mode_of_payment: "Card", amount: 30 }]),
			reason: "Chosen by mistake on the terminal",
		});
		expect(wrapper.emitted("corrected")).toEqual([
			[{ cancelled: "INV-7", corrected: "INV-7-1" }],
		]);
		expect(wrapper.emitted("update:modelValue")).toEqual([[false]]);
	});

	it("says what is left to place and what is too much, and does not send until it adds up", async () => {
		const wrapper = await open();
		await reasonBox(wrapper).setValue("Wrong mode");

		await selects(wrapper)[0].setValue("Card");
		await amounts(wrapper)[0].setValue("20");
		expect(wrapper.text()).toContain("Ticket paid CHF 30.00: CHF 10.00 still to place.");
		expect(send(wrapper).attributes("disabled")).toBeDefined();

		await amounts(wrapper)[0].setValue("35");
		expect(wrapper.text()).toContain("Ticket paid CHF 30.00: CHF 5.00 too much.");
		expect(send(wrapper).attributes("disabled")).toBeDefined();

		await amounts(wrapper)[0].setValue("30");
		expect(send(wrapper).attributes("disabled")).toBeUndefined();
	});

	it("splits a ticket over two modes with a second line that takes what is left", async () => {
		callMock.mockResolvedValue({ message: { cancelled: "INV-7", corrected: "INV-7-1" } });
		const wrapper = await open();
		await reasonBox(wrapper).setValue("Part on the terminal");

		await amounts(wrapper)[0].setValue("10");
		await button(wrapper, "Add a payment").trigger("click");

		expect(selects(wrapper).map((s) => s.element.value)).toEqual(["Cash", "Card"]);
		expect(amounts(wrapper).map((a) => a.element.value)).toEqual(["10", "20"]);
		await send(wrapper).trigger("click");
		await flushPromises();

		expect(callMock.mock.calls[0][1].payments).toBe(
			JSON.stringify([
				{ mode_of_payment: "Cash", amount: 10 },
				{ mode_of_payment: "Card", amount: 20 },
			])
		);
	});

	it("removes a line, but never the last one", async () => {
		const wrapper = await open([
			{ mode_of_payment: "Card", amount: 40 },
			{ mode_of_payment: "Cash", amount: 20 },
		]);
		const removers = () => wrapper.findAll("button").filter((b) => b.text() === "×");

		expect(removers().every((b) => b.attributes("disabled") === undefined)).toBe(true);
		await removers()[1].trigger("click");

		expect(selects(wrapper)).toHaveLength(1);
		expect(removers()[0].attributes("disabled")).toBeDefined();
	});

	it("shows the server's own sentence when it refuses, and stays open", async () => {
		// The shape frappe-ui gives a refused call: the method and the exception's name as `message`, the server's sentence in `messages`
		callMock.mockRejectedValue(
			Object.assign(
				new Error("pos_next.api.ticket_correction.correct_ticket ValidationError"),
				{
					messages: [
						"This ticket was paid through a payment provider: refund it with a return.",
					],
				}
			)
		);
		const wrapper = await open();
		await selects(wrapper)[0].setValue("Card");
		await reasonBox(wrapper).setValue("Wrong mode");

		await send(wrapper).trigger("click");
		await flushPromises();

		expect(wrapper.find("[role=alert]").text()).toContain("refund it with a return");
		expect(wrapper.find("[role=alert]").text()).not.toContain("ValidationError");
		expect(wrapper.emitted("corrected")).toBeUndefined();
		expect(wrapper.emitted("update:modelValue")).toBeUndefined();
		// the list behind is told: what it shows of this ticket is out of date
		expect(wrapper.emitted("refused")).toHaveLength(1);
		// and the person may try again
		expect(send(wrapper).attributes("disabled")).toBeUndefined();
	});

	it("never shows the name of the method when the server gave no sentence", async () => {
		callMock.mockRejectedValue(
			new Error("pos_next.api.ticket_correction.correct_ticket ValidationError")
		);
		const wrapper = await open();
		await selects(wrapper)[0].setValue("Card");
		await reasonBox(wrapper).setValue("Wrong mode");

		await send(wrapper).trigger("click");
		await flushPromises();

		expect(wrapper.find("[role=alert]").text()).toBe(
			"Unable to correct the ticket. Please try again."
		);
		// The server said nothing of the ticket (no network, a fault): the list stands
		expect(wrapper.emitted("refused")).toBeUndefined();
	});

	it("sends on Enter in a field when the correction can be sent, and never adds a line", async () => {
		callMock.mockResolvedValue({ message: { cancelled: "INV-7", corrected: "INV-7-1" } });
		const wrapper = await open();

		// nothing changed yet: Enter in the amount sends nothing and adds no line
		await amounts(wrapper)[0].trigger("keydown.enter");
		await flushPromises();
		expect(callMock).not.toHaveBeenCalled();
		expect(amounts(wrapper)).toHaveLength(1);

		await selects(wrapper)[0].setValue("Card");
		await reasonBox(wrapper).setValue("Wrong mode");
		await amounts(wrapper)[0].trigger("keydown.enter");
		await flushPromises();

		expect(callMock).toHaveBeenCalledTimes(1);
		expect(amounts(wrapper)).toHaveLength(1);
	});

	it("starts afresh for the next ticket", async () => {
		const wrapper = await open();
		await selects(wrapper)[0].setValue("Card");
		await reasonBox(wrapper).setValue("Wrong mode");

		await wrapper.setProps({ ticket: ticket([{ mode_of_payment: "Card", amount: 12 }]) });

		expect(selects(wrapper).map((s) => s.element.value)).toEqual(["Card"]);
		expect(amounts(wrapper).map((a) => a.element.value)).toEqual(["12"]);
		expect(reasonBox(wrapper).element.value).toBe("");
	});
});
