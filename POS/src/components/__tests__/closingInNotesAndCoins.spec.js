/**
 * //// Neoffice — added file (no upstream equivalent). The cash of a closing is counted as a total or in notes and coins, and a gap is closed with
 * //// where it comes from (asked on 2026-12-23). The way is one choice for the window, kept by the device, that a till may impose; the pieces are
 * //// sent with the amount they make, and never with another one. The button says what it waits for. A till that counts blind learns its gap after
 * //// the closing, and is asked then. The window that closes every session does the same, person by person.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";

vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s;
});
const hide = vi.hoisted(() => ({ ref: null }));
const read = vi.hoisted(() => vi.fn());
const submit = vi.hoisted(() => vi.fn());
const call = vi.hoisted(() => vi.fn());
const showError = vi.hoisted(() => vi.fn());

vi.mock("@/utils/apiWrapper", () => ({ call }));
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
	useToast: () => ({ showSuccess: vi.fn(), showWarning: vi.fn(), showError }),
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
// The window that asks how to print the Z: « later » goes on
vi.mock("../EodPrintDialog.vue", () => ({
	default: defineComponent({
		props: ["modelValue"],
		emits: ["later"],
		setup:
			(props, { emit }) =>
			() =>
				props.modelValue
					? h("button", { "data-print-later": "", onClick: () => emit("later") })
					: null,
	}),
}));
vi.mock("../pos/OtherOpenSessionsNotice.vue", () => nothing);
vi.mock("../pos/CashDrawerSummary.vue", () => nothing);
vi.mock("../pos/ClosingStillOpen.vue", () => nothing);
vi.mock("../ClosingRecapTable.vue", () => nothing);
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
vi.mock("frappe-ui", () => ({ Button: nothing.default, FeatherIcon: nothing.default }));

const { holdsCoins, piecesFor, piecesOf, withPiece, worthOfPieces } = await import(
	"../../utils/cashPieces"
);
const { useCountWay } = await import("../../composables/useCountWay");
const { useAllShiftsClosing } = await import("../../composables/useAllShiftsClosing");
const { default: ShiftClosingDialog } = await import("../ShiftClosingDialog.vue");
const { default: AllShiftsClosingBody } = await import("../AllShiftsClosingBody.vue");
const { default: AllShiftsClosingActions } = await import("../AllShiftsClosingActions.vue");

const BOOKED = { account: "6946 Cash differences", proposal: "", may_choose: false };
const said = (wrapper) => wrapper.text().replace(/\s+/g, " ");
const row = (wrapper, index = 0) => wrapper.findAll("[data-mode-row]")[index];
const total = (wrapper, index) => row(wrapper, index).find("[data-pieces-total]");
const primary = (wrapper) => wrapper.find("[data-primary]");
// The button of the count opens the check of the closing, where it is confirmed
async function confirmed(wrapper) {
	await primary(wrapper).trigger("click");
	await flushPromises();
	await primary(wrapper).trigger("click");
	await flushPromises();
}
const inPieces = (wrapper) => wrapper.find('[data-way="pieces"]').trigger("click");
const tap = (wrapper, value, index = 0) =>
	row(wrapper, index).find(`[data-piece="${value}"] button`).trigger("click");
const typeOf = (wrapper, value, count) =>
	row(wrapper).find(`[data-piece="${value}"] input`).setValue(count);

beforeEach(() => {
	localStorage.clear();
	useCountWay(
		() => null,
		() => []
	).choose("total");
	localStorage.clear();
	call.mockImplementation(async () => ({ message: {} }));
});
afterEach(() => {
	document.body.replaceChildren();
	vi.clearAllMocks();
});

describe("the notes and coins of a drawer", () => {
	it("are the Swiss ones for francs, notes only for another currency, and none for a money the till does not know", () => {
		const francs = piecesOf("", "CHF");
		expect(francs.notes).toEqual([1000, 2000, 5000, 10000, 20000, 100000]);
		expect(francs.coins).toEqual([500, 200, 100, 50, 20, 10, 5]);
		expect(piecesOf("EUR", "CHF")).toMatchObject({ coins: [] });
		expect(piecesOf("EUR", "CHF").notes).toContain(5000);
		expect(piecesOf("EUR", "CHF", true)).toMatchObject({ coins: [200, 100, 50, 20, 10, 5] });
		expect(piecesOf("JPY", "CHF")).toBeNull();
		expect(piecesOf("", "XOF")).toBeNull();
	});

	it("count the coins of a drawer in euros that gives change, or gave some earlier in the day (24.12.2026)", () => {
		const euros = (expected) => ({
			mode_of_payment: "Espèces en euros",
			currency: "EUR",
			expected_in_currency: expected,
		});
		expect(holdsCoins(euros(70), ["Espèces en euros"])).toBe(true);
		expect(holdsCoins(euros(70), [])).toBe(false);
		expect(holdsCoins(euros(63.45), undefined)).toBe(true);
		expect(holdsCoins(euros(0), undefined)).toBe(false);
		const { kindsOf, choose } = useCountWay(
			() => ({
				company_currency: "CHF",
				cash_mode_of_payment: "Espèces",
				change_in_currency: ["Espèces en euros"],
			}),
			() => [euros(70)]
		);
		choose("pieces");
		expect(kindsOf(euros(70)).coins).toHaveLength(6);
	});

	it("tell a counted zero from a drawer nobody counted", () => {
		expect(worthOfPieces({})).toBe("");
		expect(worthOfPieces({ 500: 0 })).toBe(0);
		expect(worthOfPieces({ 5000: 2, 20: 3, 5: 1 })).toBe(100.65);
		expect(withPiece({ 500: 2 }, 500, "")).toEqual({});
		expect(withPiece({}, 500, "3")).toEqual({ 500: 3 });
	});

	it("go only with the amount they make", () => {
		expect(piecesFor({ 5000: 2 }, 100)).toEqual({ 5000: 2 });
		expect(piecesFor({ 5000: 2 }, "120")).toEqual({});
		expect(piecesFor({}, 0)).toEqual({});
	});
});

describe("the closing of one session", () => {
	async function open({ blind = false, ...more } = {}) {
		hide.ref.value = blind;
		read.mockImplementation(async () => ({
			pos_profile: "Till",
			company_currency: "CHF",
			cash_mode_of_payment: "Cash",
			cash_count_way: "",
			gap_booking: BOOKED,
			payment_reconciliation: [
				{ mode_of_payment: "Cash", opening_amount: 50, expected_amount: 102.9 },
				{ mode_of_payment: "Card", opening_amount: 0, expected_amount: 80 },
			],
			pos_transactions: [],
			taxes: [],
			...more,
		}));
		submit.mockResolvedValue({ name: "CLO-1" });
		const wrapper = mount(ShiftClosingDialog, {
			props: { modelValue: false, openingShift: "OS-1" },
			global: { mocks: { __: globalThis.__ } },
			attachTo: document.body,
		});
		await wrapper.setProps({ modelValue: true });
		await flushPromises();
		return wrapper;
	}
	const card = (wrapper) => row(wrapper, 1).find("input").setValue("80");
	const sent = () => submit.mock.calls[0][0].closing_shift;

	it("adds up what is tapped and typed, and sends the pieces with the amount they make", async () => {
		const wrapper = await open();
		await inPieces(wrapper);
		expect(total(wrapper).text()).toBe("To enter");

		await tap(wrapper, 5000);
		await tap(wrapper, 5000);
		await typeOf(wrapper, 100, "2");
		await typeOf(wrapper, 50, "1");
		await typeOf(wrapper, 20, "2");
		expect(total(wrapper).text()).toBe("102.90");
		expect(row(wrapper).attributes("data-state")).toBe("balanced");
		// a card has no pieces: its total is typed
		expect(row(wrapper, 1).find("[data-cash-pieces]").exists()).toBe(false);
		await card(wrapper);

		expect(primary(wrapper).text()).toBe("Check the closing");
		await confirmed(wrapper);
		const [cash, cardRow] = sent().payment_reconciliation;
		expect(cash.closing_amount).toBe(102.9);
		expect(JSON.parse(cash.pieces)).toEqual({ 5000: 2, 100: 2, 50: 1, 20: 2 });
		expect(cardRow.pieces).toBe("{}");
	});

	it("keeps what was tapped when the way changes, and forgets it once a total is typed", async () => {
		const wrapper = await open();
		await inPieces(wrapper);
		await tap(wrapper, 10000);
		await wrapper.find('[data-way="total"]').trigger("click");
		expect(row(wrapper).find("input").element.value).toBe("100");

		await row(wrapper).find("input").setValue("102.90");
		await card(wrapper);
		await confirmed(wrapper);
		expect(sent().payment_reconciliation[0].pieces).toBe("{}");
	});

	it("opens on the way used last on this device", async () => {
		await inPieces(await open());
		expect(localStorage.getItem("pos_next_closing_count")).toBe("pieces");
		expect((await open()).find("[data-cash-pieces]").exists()).toBe(true);
	});

	it("does not offer what the till imposes", async () => {
		const wrapper = await open({ cash_count_way: "pieces" });
		expect(wrapper.find("[data-count-way]").exists()).toBe(false);
		expect(row(wrapper).find("[data-cash-pieces]").exists()).toBe(true);

		useCountWay(
			() => null,
			() => []
		).choose("pieces");
		const totals = await open({ cash_count_way: "total" });
		expect(totals.find("[data-cash-pieces]").exists()).toBe(false);
	});

	it("leaves by Enter from piece to piece, then to the next amount to enter", async () => {
		const wrapper = await open();
		await inPieces(wrapper);
		await tap(wrapper, 5000);
		const fields = row(wrapper).findAll("[data-piece] input");
		fields[0].element.focus();
		await fields[0].trigger("keydown", { key: "Enter" });
		expect(document.activeElement).toBe(fields[1].element);
		await fields.at(-1).trigger("keydown", { key: "Enter" });
		expect(document.activeElement).toBe(row(wrapper, 1).find("input").element);
	});

	it("asks where a cash gap comes from before it closes, and sends the answer", async () => {
		const wrapper = await open();
		await row(wrapper).find("input").setValue("100");
		// not asked while an amount is missing
		expect(wrapper.find("[data-gap-reason]").exists()).toBe(false);
		await card(wrapper);

		expect(said(wrapper.find("[data-gap-reason]"))).toContain(
			"In the books: -2.90 in « 6946 Cash differences »"
		);
		expect(primary(wrapper).text()).toBe("Say where the gap comes from");
		expect(primary(wrapper).element.disabled).toBe(true);
		await wrapper.find("[data-primary-box]").trigger("click");
		expect(document.activeElement.dataset.reason).toBe("Change given wrong");

		await wrapper.find('[data-reason="Not known"]').trigger("click");
		await wrapper.find("[data-gap-note]").setValue("A busy evening");
		expect(primary(wrapper).text()).toBe("Check with this gap");
		await confirmed(wrapper);
		expect(sent()).toMatchObject({ gap_reason: "Not known", gap_note: "A busy evening" });
	});

	it("keeps the notes and coins where they are on a phone once the first one is tapped", async () => {
		const wrapper = await open();
		await inPieces(wrapper);
		await card(wrapper);
		await tap(wrapper, 5000);
		// The total of the gaps comes over the drawer with the last amount: a phone leaves it out while counting
		const total = wrapper.find('[data-test="closing-variance"]');
		expect(total.classes()).toEqual(expect.arrayContaining(["hidden", "sm:block"]));
	});

	it("offers no unwritten expense for too much cash, and forgets it once the count is corrected", async () => {
		const wrapper = await open();
		await row(wrapper).find("input").setValue("100");
		await card(wrapper);
		await wrapper.find('[data-reason="Expense not written down"]').trigger("click");
		expect(primary(wrapper).text()).toBe("Check with this gap");

		await row(wrapper).find("input").setValue("110");
		await flushPromises();
		expect(wrapper.find('[data-reason="Expense not written down"]').exists()).toBe(false);
		expect(wrapper.findAll("[data-reason]")).toHaveLength(2);
		expect(primary(wrapper).text()).toBe("Say where the gap comes from");
	});

	it("asks nothing for a gap of the card terminal, which is the bank's to explain", async () => {
		const wrapper = await open();
		await row(wrapper).find("input").setValue("102.90");
		await row(wrapper, 1).find("input").setValue("75");
		expect(wrapper.find("[data-gap-reason]").exists()).toBe(false);
		expect(primary(wrapper).element.disabled).toBe(false);
	});

	it("proposes the account to a till manager, and takes it in one click", async () => {
		const wrapper = await open({
			gap_booking: { account: "", proposal: "6946 Cash differences", may_choose: true },
		});
		await row(wrapper).find("input").setValue("100");
		await card(wrapper);
		call.mockImplementation(async () => ({ message: BOOKED }));
		await wrapper.find("[data-gap-propose] button").trigger("click");
		await flushPromises();
		expect(call).toHaveBeenCalledWith("pos_next.cash_gap.choose_gap_account", {
			pos_profile: "Till",
		});
		expect(wrapper.find("[data-gap-account]").exists()).toBe(true);
	});

	it("says nothing of a gap on a till that counts blind, then asks once it is closed", async () => {
		const wrapper = await open({ blind: true });
		await row(wrapper).find("input").setValue("100");
		await card(wrapper);
		expect(wrapper.find("[data-gap-reason]").exists()).toBe(false);
		expect(primary(wrapper).text()).toBe("Check the closing");
		await confirmed(wrapper);
		await wrapper.find("[data-print-later]").trigger("click");

		expect(wrapper.find("[data-gap-reason]").exists()).toBe(true);
		await wrapper.find('[data-reason="Change given wrong"]').trigger("click");
		await wrapper.find("[data-gap-save]").trigger("click");
		await flushPromises();
		expect(call).toHaveBeenCalledWith("pos_next.cash_gap.say_where_the_gap_comes_from", {
			closing_shift: "CLO-1",
			reason: "Change given wrong",
			note: "",
		});
		expect(wrapper.find("[data-gap-said]").exists()).toBe(true);
	});

	it("says which closing it replaces, when the day was reopened", async () => {
		const wrapper = await open({
			reopened: {
				closed_on: "18:42",
				reopened_on: "18:55",
				by: "Anna",
				why: "Closed too early",
			},
		});
		expect(said(wrapper.find("[data-reopened]"))).toBe(
			"Reopened on 18:55 by Anna (Closed too early). This closing replaces the one of 18:42."
		);
	});
});

describe("the closing of every session", () => {
	const session = (name, person) => ({
		opening_shift: name,
		full_name: person,
		started: "2026-12-23 09:00:00",
		invoices: 2,
		grand_total: 60,
		payments: [
			{ mode_of_payment: "Cash", opening_amount: 50, expected_amount: 100 },
			{ mode_of_payment: "Card", opening_amount: 0, expected_amount: 10 },
		],
	});
	async function open() {
		call.mockImplementation(async (method) =>
			method.endsWith("get_open_shifts_recap")
				? {
						message: {
							pos_profile: "Till",
							company_currency: "CHF",
							cash_mode_of_payment: "Cash",
							cash_count_way: "",
							gap_booking: BOOKED,
							shifts: [session("OS-1", "Anna"), session("OS-2", "Marc")],
							totals: { sessions: 2, invoices: 4, grand_total: 120 },
						},
				  }
				: { message: { closed: [], failed: [], drawers: [] } }
		);
		const model = useAllShiftsClosing(() => "Till");
		const wrapper = mount(
			defineComponent({
				setup: () => () =>
					h("div", [
						h(AllShiftsClosingBody, { model, posProfile: "Till" }),
						// the check before closing is the dialog's: here it is confirmed at once
						h(AllShiftsClosingActions, { model, onCheck: () => model.closeAll() }),
					]),
			}),
			{ global: { mocks: { __: globalThis.__ } }, attachTo: document.body }
		);
		await model.load();
		await flushPromises();
		return wrapper;
	}

	it("counts each person in pieces, asks each gap where it comes from, and sends both by session", async () => {
		const wrapper = await open();
		await inPieces(wrapper);
		await tap(wrapper, 10000, 0);
		await row(wrapper, 1).find("input").setValue("10");
		await tap(wrapper, 5000, 2);
		await row(wrapper, 3).find("input").setValue("10");

		expect(wrapper.findAll("[data-gap-reason]")).toHaveLength(1);
		expect(primary(wrapper).text()).toBe("Say where the gap comes from");
		expect(primary(wrapper).element.disabled).toBe(true);
		await wrapper.find('[data-reason="Expense not written down"]').trigger("click");
		expect(primary(wrapper).text()).toBe("Check 2 sessions");
		await primary(wrapper).trigger("click");
		await flushPromises();

		const [, params] = call.mock.calls.find(([method]) =>
			method.endsWith("close_open_shifts")
		);
		expect(JSON.parse(params.counted)["OS-2"].Cash).toBe(50);
		expect(JSON.parse(params.pieces)).toEqual({
			"OS-1": { Cash: { 10000: 1 } },
			"OS-2": { Cash: { 5000: 1 } },
		});
		expect(JSON.parse(params.gaps)).toEqual({
			"OS-2": { reason: "Expense not written down", note: "" },
		});
	});

	it("says the account once, whatever the number of gaps", async () => {
		const wrapper = await open();
		for (const [index, amount] of ["90", "10", "95", "10"].entries()) {
			await row(wrapper, index).find("input").setValue(amount);
		}
		expect(wrapper.findAll("[data-gap-reason]")).toHaveLength(2);
		expect(wrapper.findAll("[data-gap-account]")).toHaveLength(1);
	});
});
