/**
 * //// Neoffice — added file (no upstream equivalent). Money that leaves another device while a manager counts every session of the till (26.12.2026): the session it moved in is not closed, the
 * //// window says which and why, reads its amounts again and keeps what was counted; the others are closed. One more press closes it, and the Z says them all. The window and its state are the real ones.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";

vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s;
});
const site = vi.hoisted(() => ({ open: [], asked: [], close: null, read: null }));
const errors = vi.hoisted(() => []);

vi.mock("@/utils/apiWrapper", () => ({
	call: async (method, args) => {
		if (method.endsWith("get_open_shifts_recap")) return { message: site.read() };
		site.asked.push(
			Object.fromEntries(
				Object.entries(args).map(([key, value]) => [
					key,
					/^[[{]/.test(value) ? JSON.parse(value) : value,
				])
			)
		);
		return { message: site.close(site.asked.at(-1)) };
	},
}));
vi.mock("@/utils/offline/waitingForColleagues", () => ({ movementsWaitingIn: async () => [] }));
vi.mock("@/utils/offline/cashMovements", () => ({
	receiptsLeftBehind: async () => [],
	syncOfflineCashMovements: async () => ({ success: 0, errors: [] }),
}));
vi.mock("../../composables/useToast", () => ({
	useToast: () => ({ showError: (words) => errors.push(words), showSuccess: () => {} }),
}));
vi.mock("../EodPrintDialog.vue", () => ({
	default: {
		props: ["modelValue", "recap"],
		template: "<i v-if='modelValue' data-z>{{ recap.closingShifts.join(' ') }}</i>",
	},
}));
vi.mock("../../composables/useFormatters", () => ({
	useFormatters: () => ({
		formatCurrency: (value) => `CHF ${Number(value).toFixed(2)}`,
		formatQuantity: String,
	}),
}));
vi.mock("frappe-ui", () => ({ Button: { render: () => null }, Dialog: { render: () => null } }));

const { default: AllShiftsClosingActions } = await import("../AllShiftsClosingActions.vue");
const { default: AllShiftsClosingBody } = await import("../AllShiftsClosingBody.vue");
const { useAllShiftsClosing } = await import("../../composables/useAllShiftsClosing");

const session = (person, expected) => ({
	opening_shift: `OS-${person}`,
	full_name: person,
	started: "2026-12-26 08:00:00",
	invoices: 0,
	grand_total: 0,
	payments: [
		{ mode_of_payment: "Cash", opening_amount: expected, expected_amount: expected },
		{ mode_of_payment: "Card", opening_amount: 0, expected_amount: 0 },
	],
});
const spend = (person, amount) => {
	const [cash] = site.open.find((one) => one.full_name === person).payments;
	cash.expected_amount -= amount;
};
const WHY = "Money moved in this session while it was being counted: Cash 100.00 → 90.00.";
/** What the site does: it closes the sessions whose amounts are those the window showed. */
const closes = ({ shown, withdrawal = 0 }) => {
	const as = ({ opening_shift, full_name }) => ({ opening_shift, full_name });
	const stands = (one) => shown[one.opening_shift]?.Cash === one.payments[0].expected_amount;
	const closed = site.open.filter(stands);
	const failed = site.open.filter((one) => !stands(one));
	site.open = failed;
	const withdrawn = closed.length ? Math.min(Number(withdrawal), 200) : 0;
	return {
		closed: closed.map((one) => ({
			...as(one),
			closing_shift: `CLO-${one.full_name}`,
			grand_total: 0,
			difference: 0,
		})),
		failed: failed.map((one) => ({ ...as(one), error: WHY, figures_moved: true })),
		cash_withdrawn: withdrawn,
		drawers: [{ mode_of_payment: "Cash", symbol: "", withdrawn, left: closed.length * 10 }],
		tips_paid: 0,
	};
};

let model;
let left;
async function open() {
	const wrapper = mount(
		defineComponent({
			setup() {
				model = useAllShiftsClosing(() => "Till");
				model.load();
				return () => [
					h(AllShiftsClosingBody, { model, posProfile: "Till", ownShift: "OS-Maud" }),
					h(AllShiftsClosingActions, {
						model,
						// the check before closing is the dialog's (theClosingIsCheckedBeforeItIsMade): here it is confirmed at once
						onCheck: () => model.closeAll(),
						onBack: () => left.push("back"),
						onFinish: () => left.push("finish"),
					}),
				];
			},
		}),
		{ global: { mocks: { __: globalThis.__ } }, attachTo: document.body }
	);
	await flushPromises();
	return wrapper;
}
const count = (amounts) => {
	for (const shift of model.recap.value.shifts) {
		if (amounts[shift.full_name] === undefined) continue;
		model.setCounted(shift, shift.payments[0], String(amounts[shift.full_name]));
	}
	return flushPromises();
};
const button = (wrapper, label) =>
	wrapper.findAll("button").find((one) => one.text().replace(/\s+/g, " ").includes(label));
async function press(wrapper, label) {
	await button(wrapper, label).trigger("click");
	await flushPromises();
}
const said = (wrapper) => wrapper.find('[role="alert"]');

beforeEach(() => {
	document.body.innerHTML = "";
	left = [];
	errors.length = 0;
	Object.assign(site, {
		open: [session("Maud", 50), session("Ana", 200), session("Bea", 100)],
		asked: [],
		close: closes,
		read: () =>
			structuredClone({
				pos_profile: "Till",
				cash_mode_of_payment: "Cash",
				closing_withdrawal_template: "Takings to the bank",
				totals: { sessions: site.open.length },
				shifts: site.open,
			}),
	});
});

it("sends what each drawer should hold as it showed it, the empty ones too", async () => {
	const wrapper = await open();
	await count({ Maud: 50, Ana: 200, Bea: 100 });
	await press(wrapper, "Check 3 sessions");

	expect(site.asked[0].shown).toEqual({
		"OS-Maud": { Cash: 50, Card: 0 },
		"OS-Ana": { Cash: 200, Card: 0 },
		"OS-Bea": { Cash: 100, Card: 0 },
	});
	expect(said(wrapper).exists()).toBe(false);
	expect(model.result.value.closed).toHaveLength(3);
});

it("says which session is not closed and why, reads its amounts again and keeps its count", async () => {
	const wrapper = await open();
	await count({ Maud: 50, Ana: 200, Bea: 100 });
	spend("Bea", 10);
	await press(wrapper, "Check 3 sessions");

	const alert = said(wrapper).text();
	expect(alert).toContain("Bea: session not closed");
	expect(alert).toContain(WHY);
	expect(alert).toContain("what you counted is kept");
	expect(alert).toContain("Maud, Ana");
	expect(model.result.value).toBe(null);

	const [bea, ...others] = model.recap.value.shifts;
	expect(others).toEqual([]);
	expect(bea.payments[0].expected_amount).toBe(90);
	expect(model.typed(bea, bea.payments[0])).toBe("100");
	expect(model.differenceOf(bea, bea.payments[0])).toBe(10);
});

it("closes it at the next press, and the Z says every session", async () => {
	const wrapper = await open();
	await count({ Maud: 50, Ana: 200, Bea: 100 });
	spend("Bea", 10);
	await press(wrapper, "Check 3 sessions");
	await count({ Bea: 90 });
	await press(wrapper, "Check 1 session");

	expect(site.asked[1].counted).toEqual({ "OS-Bea": { Cash: 90 } });
	expect(site.asked[1].shown).toEqual({ "OS-Bea": { Cash: 90, Card: 0 } });
	expect(said(wrapper).exists()).toBe(false);
	expect(model.result.value.closed.map((row) => row.full_name)).toEqual(["Maud", "Ana", "Bea"]);
	await press(wrapper, "Print the Z");
	expect(wrapper.find("[data-z]").text()).toBe("CLO-Maud CLO-Ana CLO-Bea");
});

it("asks again only for the money that did not leave yet, and adds up what left", async () => {
	const wrapper = await open();
	await count({ Maud: 50, Ana: 200, Bea: 100 });
	model.takeOut("Cash", "250");
	spend("Bea", 10);
	await flushPromises();
	await press(wrapper, "Check 3 sessions");
	expect(model.withdrawals.value[0].amount).toBe(50);

	await count({ Bea: 90 });
	await press(wrapper, "Check 1 session");

	expect(site.asked.map((one) => one.withdrawal)).toEqual([250, 50]);
	expect(model.result.value.drawers).toEqual([
		{ mode_of_payment: "Cash", symbol: "", withdrawn: 250, left: 30 },
	]);
});

it("is left as a closing once some sessions are closed, and says which", async () => {
	const wrapper = await open();
	await count({ Maud: 50, Ana: 200, Bea: 100 });
	expect(button(wrapper, "← Back")).toBeDefined();
	spend("Bea", 10);
	await press(wrapper, "Check 3 sessions");

	expect(button(wrapper, "← Back")).toBeUndefined();
	expect(model.outcome.value.closed.map((row) => row.opening_shift)).toEqual([
		"OS-Maud",
		"OS-Ana",
	]);
	await wrapper.find("[data-way-out]").trigger("click");
	expect(left).toEqual(["finish"]);
});

it("no longer lists the sessions it closed when the amounts cannot be read again, and does not say they were", async () => {
	const wrapper = await open();
	await count({ Maud: 50, Ana: 200, Bea: 100 });
	spend("Bea", 10);
	site.read = () => {
		throw new TypeError("Failed to fetch");
	};
	await press(wrapper, "Check 3 sessions");

	expect(model.recap.value.shifts.map((shift) => shift.full_name)).toEqual(["Bea"]);
	expect(said(wrapper).text()).toContain(WHY);
	expect(said(wrapper).text()).not.toContain("read again");
	expect(errors).toHaveLength(1);
});

it("says that none is closed when the money moved during the closing itself", async () => {
	const wrapper = await open();
	await count({ Maud: 50, Ana: 200, Bea: 100 });
	site.close = () => {
		throw Object.assign(
			new Error("pos_next.api.open_shifts.close_open_shifts CashMovementsChanged"),
			{
				exc_type: "CashMovementsChanged",
				messages: ["Open the closing again"],
			}
		);
	};
	spend("Bea", 10);
	await press(wrapper, "Check 3 sessions");

	expect(said(wrapper).text()).toContain("none of them is closed");
	expect(said(wrapper).text()).not.toContain("Open the closing again");
	expect(model.recap.value.shifts).toHaveLength(3);
	expect(model.recap.value.shifts[2].payments[0].expected_amount).toBe(90);
	expect(errors).toEqual([]);
});

it("shows the site's own words when it refuses the whole closing, never the name of a method", async () => {
	const wrapper = await open();
	await count({ Maud: 50, Ana: 200, Bea: 100 });
	site.close = () => {
		throw Object.assign(
			new Error("pos_next.api.open_shifts.close_open_shifts ValidationError"),
			{
				messages: ["The tips have no account"],
			}
		);
	};
	await press(wrapper, "Check 3 sessions");

	expect(errors).toEqual(["Error submitting closing shift: The tips have no account"]);
});
