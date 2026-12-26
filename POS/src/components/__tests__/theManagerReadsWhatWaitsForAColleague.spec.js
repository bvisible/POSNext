/**
 * //// Neoffice — added file (no upstream equivalent). A manager closes every session on a device that still holds a colleague's cash movement (25.12.2026): only that
 * //// colleague can send it, and once her session is closed the site refuses it. The window says who, which way and how much, before anything is counted, and closes all the same.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";

const device = vi.hoisted(() => ({ rows: [] }));
vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s;
});
const callMock = vi.hoisted(() => vi.fn());
vi.mock("@/utils/apiWrapper", () => ({ call: callMock }));
vi.mock("@/utils/offline/cashMovements", () => ({
	getPendingCashMovements: async () => device.rows,
}));
vi.mock("../../composables/useToast", () => ({
	useToast: () => ({ showError: vi.fn(), showSuccess: vi.fn() }),
}));
vi.mock("../EodPrintDialog.vue", () => ({ default: { render: () => null } }));
vi.mock("../../composables/useFormatters", () => ({
	useFormatters: () => ({
		formatCurrency: (value) => `CHF ${Number(value).toFixed(2)}`,
		formatQuantity: String,
	}),
}));
vi.mock("frappe-ui", () => ({ Button: { render: () => null }, Dialog: { render: () => null } }));

const { default: AllShiftsClosingBody } = await import("../AllShiftsClosingBody.vue");
const { useAllShiftsClosing } = await import("../../composables/useAllShiftsClosing");

const session = (name, person) => ({
	opening_shift: name,
	user: `${person}@example.test`,
	full_name: person,
	started: "2026-12-25 08:00:00",
	invoices: 0,
	grand_total: 0,
	payments: [{ mode_of_payment: "Cash", opening_amount: 200, expected_amount: 200 }],
});
const RECAP = {
	pos_profile: "Till",
	shifts: [session("OS-1", "Maud"), session("OS-2", "Ana"), session("OS-3", "Bea")],
	totals: { sessions: 3, invoices: 0, grand_total: 0, expected_by_mode: {} },
};
const moved = (person, shift, direction, amount, more = {}) => ({
	user: `${person}@example.test`,
	data: { pos_opening_shift: shift, direction, amount },
	...more,
});

async function open() {
	callMock.mockImplementation(async (method) =>
		method.endsWith("get_open_shifts_recap")
			? { message: RECAP }
			: {
					message: {
						closed: [
							{
								opening_shift: "OS-2",
								closing_shift: "CLO-2",
								full_name: "Ana",
								grand_total: 0,
								difference: -20,
							},
						],
						failed: [],
					},
			  }
	);
	let model;
	const wrapper = mount(
		defineComponent({
			setup() {
				model = useAllShiftsClosing(() => "Till");
				model.load();
				return () =>
					h(AllShiftsClosingBody, { model, posProfile: "Till", ownShift: "OS-1" });
			},
		}),
		{ global: { mocks: { __: globalThis.__ } } }
	);
	await flushPromises();
	return { wrapper, model };
}
const notice = (wrapper) => wrapper.find('[data-test="waiting-elsewhere"]');
const lines = (wrapper) =>
	notice(wrapper)
		.findAll("li")
		.map((line) =>
			[...line.element.children]
				.map((part) => part.textContent.replace(/\s+/g, " ").trim())
				.join(" ")
				.replace(/ ?Send$/, "")
		);

beforeEach(() => {
	device.rows = [];
	callMock.mockReset();
});

describe("what a colleague's movement leaves on the device", () => {
	it("is said before the count: who, which way and how much, one line per person and way", async () => {
		device.rows = [
			moved("Ana", "OS-2", "out", 20),
			moved("Ana", "OS-2", "out", 0.1),
			moved("Ana", "OS-2", "out", 0.2),
			moved("Ana", "OS-2", "in", 50),
			moved("Bea", "OS-3", "in", 5),
		];
		const { wrapper } = await open();

		expect(lines(wrapper)).toEqual([
			"Ana · Cash Out CHF 20.30",
			"Ana · Cash In CHF 50.00",
			"Bea · Cash In CHF 5.00",
		]);
		expect(notice(wrapper).text()).toContain("they are not in these figures");
	});

	it("leaves the sessions to be closed", async () => {
		device.rows = [moved("Ana", "OS-2", "out", 20)];
		const { wrapper, model } = await open();
		for (const shift of RECAP.shifts) model.setCounted(shift, shift.payments[0], "200");

		expect(model.everyoneCounted.value).toBe(true);
		await model.closeAll();
		await flushPromises();

		expect(callMock).toHaveBeenLastCalledWith(
			"pos_next.api.open_shifts.close_open_shifts",
			expect.anything()
		);
		// Once closed, the window says what was closed
		expect(notice(wrapper).exists()).toBe(false);
	});

	it("says nothing of another till's session, nor of a movement the site has booked and whose receipt alone waits", async () => {
		device.rows = [
			moved("Ana", "OS-OF-ANOTHER-TILL", "out", 20),
			moved("Ana", "OS-2", "out", 20, { server_journal_entry: "JE-1" }),
		];
		const { wrapper } = await open();

		expect(notice(wrapper).exists()).toBe(false);
	});

	it("names whoever wrote the movement down, in whichever session it was", async () => {
		device.rows = [moved("Maud", "OS-2", "in", 30), moved("Gone", "OS-2", "in", 1)];
		const { wrapper } = await open();

		expect(lines(wrapper)).toEqual(["Maud · Cash In CHF 30.00", "Ana · Cash In CHF 1.00"]);
	});

	it("is read again with the figures", async () => {
		const { wrapper, model } = await open();
		expect(notice(wrapper).exists()).toBe(false);

		device.rows = [moved("Ana", "OS-2", "out", 20)];
		await model.refresh();
		await flushPromises();
		expect(lines(wrapper)).toEqual(["Ana · Cash Out CHF 20.00"]);
	});
});
