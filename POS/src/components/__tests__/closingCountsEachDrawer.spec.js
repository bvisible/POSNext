//// Neoffice — added file (no upstream equivalent). The closing of a session, and of every session, of a till that takes euros (asked on
//// 21.12.2026, design validated on 22.12.2026): the drawer in euros is counted in euros, its gap is said in euros with its worth in
//// francs, the rate of the session is only read, and francs and euros are never added.
// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, reactive, ref } from "vue";

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s);
});
const server = vi.hoisted(() => ({ closing: null, recap: null, submitted: [], sent: [], result: null }));
const hidden = vi.hoisted(() => ({ value: false }));
// The pieces of the window this spec is not about
const nothing = vi.hoisted(() => () => ({ default: { template: "<div />" } }));

vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	FeatherIcon: { template: "<i />" },
	Input: { template: "<input />" },
	createResource: () => ({ fetch: vi.fn(), submit: vi.fn(), data: null }),
}));
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, args) => {
		server.sent.push([method.split(".").pop(), args]);
		if (method.endsWith("get_open_shifts_recap")) return server.recap;
		if (method.endsWith("close_open_shifts")) return server.result;
		return null;
	}),
}));
vi.mock("../../composables/useShift", () => ({
	shiftState: { value: {} },
	useShift: () => ({
		getClosingShiftData: { loading: false, submit: vi.fn(async () => structuredClone(server.closing)) },
		submitClosingShift: {
			loading: false,
			submit: vi.fn(async (args) => {
				server.submitted.push(structuredClone(JSON.parse(JSON.stringify(args))));
				return { name: "POSA-CS-1" };
			}),
		},
	}),
}));
vi.mock("../../composables/useFormatters", () => ({
	useFormatters: () => ({
		formatCurrency: (value) => Number(value || 0).toFixed(2),
		formatQuantity: String,
		formatDateTime: String,
		formatTime: (value) => String(value).slice(11, 16),
	}),
}));
vi.mock("../../composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showWarning: vi.fn(), showError: vi.fn() }),
}));
vi.mock("../../stores/posSettings", async () => {
	const { defineStore } = await import("pinia");
	return {
		usePOSSettingsStore: defineStore("posSettings", () => ({
			hideExpectedAmount: ref(hidden.value),
			reloadSettings: async () => {},
		})),
	};
});
vi.mock("../../stores/restaurant", () => ({
	useRestaurantStore: () => ({ can: { manage_till_settings: true } }),
}));
vi.mock("../../stores/posShift", () => ({ usePOSShiftStore: () => reactive({ shiftTimerPaused: false }) }));
vi.mock("../../composables/useShiftRecapTable", () => ({
	useShiftRecapTable: () => ({ table: ref(null), load: vi.fn() }),
}));
vi.mock("../../composables/useShiftTickets", () => ({ useShiftTickets: () => ({ load: vi.fn() }) }));
vi.mock("../../utils/offline/cashMovements", () => ({
	getRefusedCashMovements: vi.fn(async () => []),
	sessionUserId: () => "",
}));
vi.mock("../EodPrintDialog.vue", nothing);
vi.mock("../ShiftTicketsCard.vue", nothing);
vi.mock("../ShiftTicketsList.vue", nothing);
vi.mock("../ShiftTicketsTools.vue", nothing);
vi.mock("../pos/OtherOpenSessionsNotice.vue", nothing);
vi.mock("../pos/CashDrawerSummary.vue", nothing);
vi.mock("../pos/ClosingStillOpen.vue", nothing);
vi.mock("../NeoDrawer.vue", () => ({
	default: { template: "<div><slot /><slot name='card' /><slot name='foot' /></div>" },
}));

const { default: ShiftClosingDialog } = await import("../ShiftClosingDialog.vue");
const { default: AllShiftsClosingBody } = await import("../AllShiftsClosingBody.vue");
const { default: AllShiftsClosingActions } = await import("../AllShiftsClosingActions.vue");
const { default: ClosingRecapTable } = await import("../ClosingRecapTable.vue");
const { useAllShiftsClosing } = await import("../../composables/useAllShiftsClosing");

// The mode the drawer in francs holds is told by the server (`cash_mode_of_payment`), never guessed from its name
const CASH = { mode_of_payment: "Espèces", opening_amount: 200, expected_amount: 440, closing_amount: 0 };
const EUROS = {
	mode_of_payment: "Espèces en euros",
	currency: "EUR",
	exchange_rate: 0.93,
	opening_amount: 46.5,
	opening_in_currency: 50,
	expected_amount: 65.1,
	expected_in_currency: 70,
	closing_amount: 0,
	closing_in_currency: 0,
};
const closing = (extra = {}) => ({
	pos_profile: "Caisse bar",
	company_currency: "CHF",
	cash_mode_of_payment: "Espèces",
	pos_transactions: [],
	taxes: [],
	payment_reconciliation: [CASH, EUROS],
	drawer_currencies: [
		{
			mode_of_payment: "Espèces en euros",
			currency: "EUR",
			symbol: "€",
			rates: [{ rate: 0.93, since: "2026-12-22 08:00:00" }],
		},
	],
	...extra,
});
const options = { global: { mocks: { __: globalThis.__ } } };
const said = (node) => node.text().replace(/[\s\u00a0]+/g, " ");

let wrapper;
beforeEach(() => {
	setActivePinia(createPinia());
	hidden.value = false;
	Object.assign(server, { closing: closing(), recap: null, submitted: [], sent: [], result: null });
});
afterEach(() => {
	wrapper?.unmount();
	wrapper = null;
});

describe("the closing of one session", () => {
	async function open() {
		wrapper = mount(ShiftClosingDialog, {
			props: { modelValue: false, openingShift: "POSA-OS-1" },
			...options,
		});
		await wrapper.setProps({ modelValue: true });
		await flushPromises();
	}
	const fields = () => wrapper.findAll("input[type=number]");
	const all = (name) => wrapper.findAll(`[data-test=${name}]`).map(said);
	async function count(...amounts) {
		for (const [index, amount] of amounts.entries()) await fields()[index].setValue(amount);
		await nextTick();
	}
	// A cash gap closes with where it comes from (23.12.2026)
	const sayWhere = () => wrapper.find('[data-reason="Not known"]').trigger("click");

	it("reads and counts the euros in euros, and says the rate of the session", async () => {
		await open();
		expect(said(wrapper)).toContain("Opening float 50.00 € + cash received 20.00 € = cash expected 70.00 €");
		expect(said(wrapper)).toContain("Opening float 200.00 + cash received 240.00 = cash expected 440.00");
		expect(all("count-symbol")).toEqual(["", "€"]);
		expect(all("closing-rate")).toEqual(["Rate of the session: 1 € = 0.93 CHF"]);
	});

	it("says a gap in euros with its worth in francs, and never adds the two", async () => {
		await open();
		await count("442", "65");
		expect(wrapper.findAll("[data-mode-status]").map(said)).toEqual(["Over by 2.00", "Short by 5.00 €"]);
		expect(all("closing-worth")).toEqual(["that is 4.65 CHF"]);
		expect(all("total-expected")).toEqual(["440.00", "70.00 €"]);
		expect(all("total-actual")).toEqual(["442.00", "65.00 €"]);
		expect(all("total-variance")).toEqual(["+2.00", "-5.00 €"]);
		expect(said(wrapper)).toContain("Cash gap: +2.00 · -5.00 €");
		await sayWhere();
		expect(said(wrapper)).toContain("Net variance +2.00 · -5.00 €: count again");
		const figures = wrapper.find("[data-closing-figures]");
		expect(said(figures.find("[data-variance]"))).toBe("+2.00");
		expect(said(figures.find("[data-variance-other]"))).toBe("-5.00 €");
	});

	it("is balanced only when both drawers are", async () => {
		await open();
		await count("440", "65");
		expect(said(wrapper)).toContain("Cash gap: -5.00 €");
		await sayWhere();
		expect(said(wrapper)).toContain("Net variance -5.00 €");
		await count("440", "70");
		expect(said(wrapper)).toContain("✓ Everything is counted and right");
		expect(wrapper.find("[data-test=closing-variance]").exists()).toBe(false);
	});

	it("says no variance in red before everything is counted: what is not typed yet is not missing", async () => {
		await open();
		await count("440");
		expect(wrapper.find("[data-test=closing-variance]").exists()).toBe(false);
		for (const total of wrapper.findAll("[data-test=total-variance]")) {
			expect(total.classes()).toContain("text-gray-400");
		}
		await count("440", "65");
		expect(all("closing-variance").join()).toContain("-5.00 €");
		expect(wrapper.findAll("[data-test=total-variance]").at(-1).classes()).toContain("text-red-600");
	});

	it("does not ask for the opening amounts when money came in without a sale", async () => {
		await open();
		expect(said(wrapper)).toContain("No Sales During This Shift");
		wrapper.unmount();
		// An order of the shop collected at the counter (24.12.2026): cash in the drawer, and no ticket
		const collected = { sales_invoice: "INV-1", customer: "A buyer", mode_of_payment: "Espèces", paid_amount: 62 };
		server.closing = closing({ external_payments: [collected] });
		await open();
		expect(said(wrapper)).toContain("External Payments");
		expect(said(wrapper)).not.toContain("No Sales During This Shift");
		expect(said(wrapper)).not.toContain("Closing amounts should match opening amounts");
	});

	it("waits for the drawer in euros as for the other", async () => {
		await open();
		await count("440");
		expect(said(wrapper)).toContain("1 amount left to enter");
	});

	it("sends what was counted in euros, and its worth", async () => {
		await open();
		await count("440", "65");
		await wrapper.vm.$.setupState.submitClosing();
		await flushPromises();
		const sent = JSON.stringify(server.submitted[0]);
		expect(server.submitted).toHaveLength(1);
		const rows = JSON.parse(sent.match(/\[\{\\?"mode_of_payment.*?\}\]/)[0].replace(/\\"/g, '"'));
		expect(rows[1]).toMatchObject({
			closing_in_currency: "65",
			difference_in_currency: -5,
			closing_amount: 60.45,
			difference: -4.65,
		});
	});

	it("says each rate of a day the manager changed it in", async () => {
		server.closing.drawer_currencies[0].rates.push({ rate: 0.92, since: "2026-12-22 14:30:00" });
		await open();
		expect(all("closing-rate")).toEqual([
			"Rates of the session: 1 € = 0.93 CHF, 1 € = 0.92 CHF from 14:30",
		]);
	});

	it("tells a till that counts blind the currency to count in, and none of the figures", async () => {
		hidden.value = true;
		await open();
		expect(all("count-symbol")).toEqual(["", "€"]);
		expect(said(wrapper)).not.toContain("70.00");
	});

	describe("what is taken out of each drawer (23.12.2026)", () => {
		const drawers = () => wrapper.findAll("[data-drawer]");
		const take = (index, amount) => drawers()[index].find("[data-withdrawal-input]").setValue(amount);
		const left = () => wrapper.findAll("[data-cash-remaining]").map(said);
		beforeEach(() => {
			server.closing = closing({ closing_withdrawal_template: "Takings to the bank" });
		});

		it("has a row per drawer, each in its currency, and « take it all out » for the euros only", async () => {
			await open();
			expect(drawers().map((row) => said(row.find("h4")))).toEqual(["Espèces", "Espèces en euros"]);
			// Nothing to take out of a drawer not counted yet
			expect(wrapper.find("[data-withdraw-all]").exists()).toBe(false);
			expect(left()).toEqual(["–", "–"]);
			await count("440", "70");
			expect(wrapper.findAll("[data-cash-counted]").map(said)).toEqual(["440.00", "70.00 €"]);
			expect(drawers().map((row) => row.find("[data-withdraw-all]").exists())).toEqual([false, true]);
			await take(0, "150");
			await wrapper.find("[data-withdraw-all]").trigger("click");
			expect(drawers()[1].find("input").element.value).toBe("70");
			expect(left()).toEqual(["290.00", "0.00 €"]);
		});

		it("keeps a float in the euros of a till that gives its change in euros (24.12.2026)", async () => {
			server.closing.change_in_currency = ["Espèces en euros"];
			await open();
			await count("440", "70");
			expect(wrapper.find("[data-withdraw-all]").exists()).toBe(false);
			expect(drawers().map((row) => said(row).includes("Leave it empty if you take nothing out"))).toEqual([true, true]);
			await take(1, "20");
			expect(left()).toEqual(["440.00", "50.00 €"]);
		});

		it("sends each amount in its currency, then says what left and what stays", async () => {
			// A till that counts blind is the one that keeps its window once closed
			hidden.value = true;
			await open();
			await count("440", "70");
			await take(0, "150");
			await take(1, "50");
			await wrapper.vm.$.setupState.submitClosing();
			await flushPromises();
			const sent = server.submitted[0].closing_shift;
			expect(sent).toMatchObject({ cash_withdrawal_amount: 150, cash_remaining_balance: 290 });
			expect(sent.payment_reconciliation.map((row) => row.withdrawn_in_currency)).toEqual([undefined, 50]);
			wrapper.vm.$.setupState.onEodLater();
			await nextTick();
			expect(wrapper.findAll("[data-withdrawn-amount]").map(said)).toEqual(["150.00", "50.00 €"]);
			expect(said(wrapper.find("[data-withdrawn]"))).toContain(
				"Remaining balance for next shift: 290.00 · 20.00 €"
			);
			expect(wrapper.find("[data-withdrawal]").exists()).toBe(false);
		});

		it("refuses more euros than were counted, under their row", async () => {
			await open();
			await count("440", "70");
			await take(1, "70.05");
			expect(drawers().map((row) => row.find("[data-withdrawal-warning]").exists())).toEqual([false, true]);
			expect(said(wrapper)).toContain("The withdrawal is larger than the cash counted");
			expect(wrapper.vm.$.setupState.canSubmit).toBe(false);
			await take(1, "70");
			expect(wrapper.vm.$.setupState.canSubmit).toBe(true);
		});

		it("refuses less than nothing, in either drawer, and says it under its row (24.12.2026)", async () => {
			await open();
			await count("440", "70");
			for (const [index, untouched] of [
				[0, "440.00"],
				[1, "70.00 €"],
			]) {
				await take(index, "-10");
				expect(said(drawers()[index].find("[data-withdrawal-warning]"))).toBe(
					"The amount taken out cannot be less than zero."
				);
				expect(left()[index]).toBe(untouched);
				expect(wrapper.vm.$.setupState.closeHint).toEqual({
					text: "The amount taken out cannot be less than zero.",
					tone: "bad",
				});
				expect(wrapper.vm.$.setupState.canSubmit).toBe(false);
				await take(index, "");
				expect(wrapper.vm.$.setupState.canSubmit).toBe(true);
			}
		});

		it("leaves the drawer in euros out when it holds nothing and should hold nothing", async () => {
			server.closing.payment_reconciliation = [
				CASH,
				{ ...EUROS, opening_amount: 0, opening_in_currency: 0, expected_amount: 0, expected_in_currency: 0 },
			];
			await open();
			await count("440");
			expect(drawers()).toHaveLength(1);
			expect(wrapper.find("[data-drawer] h4").exists()).toBe(false);
		});
	});

	it("stays as it was for a till with its own currency only", async () => {
		server.closing = closing({ payment_reconciliation: [CASH], drawer_currencies: [] });
		await open();
		await count("430");
		expect(all("count-symbol")).toEqual([]);
		expect(all("closing-rate")).toEqual([]);
		expect(all("total-variance")).toEqual(["-10.00"]);
		expect(wrapper.find("[data-variance-other]").exists()).toBe(false);
	});
});

describe("the closing of every session", () => {
	const session = (name, person) => ({
		opening_shift: name,
		full_name: person,
		started: "2026-12-22 08:00:00",
		invoices: 3,
		grand_total: 240,
		payments: [
			{ ...CASH },
			{ ...EUROS, symbol: "€" },
			{ ...EUROS, mode_of_payment: "Livres", currency: "GBP", symbol: "£", expected_in_currency: 0, opening_in_currency: 0 },
		],
	});
	const Host = defineComponent({
		setup(_, { expose }) {
			const model = useAllShiftsClosing(() => "Caisse bar");
			model.load();
			expose({ model });
			return () =>
				h("div", [
					h(AllShiftsClosingBody, { model, posProfile: "Caisse bar", ownShift: "" }),
					h(AllShiftsClosingActions, { model }),
				]);
		},
	});
	async function open(more = {}) {
		server.recap = {
			company_currency: "CHF",
			cash_mode_of_payment: "Espèces",
			shifts: [session("OS-1", "Anna"), session("OS-2", "Ben")],
			totals: { sessions: 2, invoices: 6, grand_total: 480 },
			table: null,
			...more,
		};
		wrapper = mount(Host, options);
		await flushPromises();
	}
	const count = async (...amounts) => {
		const fields = wrapper.findAll("[data-mode-row] input");
		for (const [index, amount] of amounts.entries()) await fields[index].setValue(amount);
	};

	it("counts each person's euros in euros, at the rate of their session", async () => {
		await open();
		// the empty drawer in pounds is not asked
		expect(wrapper.findAll("[data-mode-row]")).toHaveLength(4);
		expect(said(wrapper.findAll("[data-mode-row]")[1])).toContain(
			"Opening float 50.00 € + cash received 20.00 € = cash expected 70.00 €"
		);
		expect(wrapper.findAll("[data-test=count-symbol]").map(said)).toEqual(["", "€", "", "€"]);
		expect(wrapper.findAll("[data-session-rate]").map(said)).toEqual([
			"1 € = 0.93 CHF",
			"1 € = 0.93 CHF",
		]);
		await count("440", "68", "441", "70");
		expect(wrapper.findAll("[data-mode-status]").map(said)).toEqual([
			"✓ Right",
			"Short by 2.00 €",
			"Over by 1.00",
			"✓ Right",
		]);
		expect(wrapper.vm.model.totals.value).toMatchObject({
			difference: 1,
			others: [{ currency: "EUR", expected: 140, actual: 138, difference: -2 }],
		});
		expect(said(wrapper)).toContain("Net variance +1.00 · -2.00 €");
	});

	it("keeps a float in the euros of a till that gives its change in euros (24.12.2026)", async () => {
		await open({ closing_withdrawal_template: "Takings to the bank", change_in_currency: ["Espèces en euros"] });
		await count("440", "60", "441", "20");
		expect(wrapper.find("[data-withdraw-all]").exists()).toBe(false);
	});

	it("takes one amount out of each drawer of the till, counted over every session (23.12.2026)", async () => {
		await open({ closing_withdrawal_template: "Takings to the bank" });
		await count("440", "60", "441", "20");
		const drawers = wrapper.findAll("[data-drawer]");
		expect(drawers.map((row) => said(row.find("[data-cash-counted]")))).toEqual(["881.00", "80.00 €"]);
		await drawers[0].find("[data-withdrawal-input]").setValue("600");
		await wrapper.find("[data-withdraw-all]").trigger("click");
		expect(wrapper.findAll("[data-cash-remaining]").map(said)).toEqual(["281.00", "0.00 €"]);
		server.result = {
			closed: [],
			failed: [],
			cash_withdrawn: 600,
			drawers: [
				{ mode_of_payment: "Espèces", symbol: "", withdrawn: 600, left: 281 },
				{ mode_of_payment: "Espèces en euros", symbol: "€", withdrawn: 80, left: 0 },
			],
		};
		await wrapper.vm.model.closeAll();
		await nextTick();
		const [, params] = server.sent.at(-1);
		expect(params.withdrawal).toBe(600);
		expect(JSON.parse(params.withdrawal_in_currency)).toEqual({ "Espèces en euros": 80 });
		expect(wrapper.findAll("[data-withdrawn-amount]").map(said)).toEqual(["600.00", "80.00 €"]);
		expect(said(wrapper.find("[data-withdrawn]"))).toContain("281.00 · 0.00 €");
	});

	it("holds the closing back while more euros are asked than were counted", async () => {
		await open({ closing_withdrawal_template: "Takings to the bank" });
		await count("440", "60", "441", "20");
		await wrapper.findAll("[data-withdrawal-input]")[1].setValue("80.05");
		expect(said(wrapper)).toContain("The withdrawal is larger than the cash counted");
		await wrapper.findAll("[data-withdrawal-input]")[1].setValue("");
		expect(said(wrapper)).not.toContain("The withdrawal is larger than the cash counted");
		//// Neoffice — less than nothing closed the till: the francs kept -10, the euros were refused by the server alone (24.12.2026).
		await wrapper.findAll("[data-withdrawal-input]")[0].setValue("-10");
		expect(said(wrapper).split("The amount taken out cannot be less than zero.")).toHaveLength(3);
	});

	it("sends each amount in its drawer's currency, and says what came back per currency", async () => {
		await open();
		await count("440", "68", "441", "70");
		server.result = {
			closed: [
				{
					opening_shift: "OS-1",
					closing_shift: "CS-1",
					full_name: "Anna",
					grand_total: 240,
					difference: -1.86,
					differences: [
						{ currency: "CHF", symbol: "", amount: 0 },
						{ currency: "EUR", symbol: "€", amount: -2 },
					],
				},
			],
			failed: [],
		};
		await wrapper.vm.model.closeAll();
		await flushPromises();
		const [, args] = server.sent.find(([name]) => name === "close_open_shifts");
		expect(JSON.parse(args.counted)["OS-1"]).toEqual({ Espèces: 440, "Espèces en euros": 68 });
		expect(wrapper.findAll("[data-closed-difference]").map(said)).toEqual([
			"Difference 0.00",
			"Difference -2.00 €",
		]);
	});
});

describe("the recap table", () => {
	it("writes one line per currency, what the euros are worth in grey under them", () => {
		wrapper = mount(ClosingRecapTable, {
			props: {
				table: {
					columns: [
						{ label: "Person" },
						{ label: "Espèces en euros", numeric: true, key: "in_currency" },
						{ label: "Opening float", numeric: true, key: "opening_float" },
					],
					rows: [["Anna", "20.00 €\n18.60 CHF", "200.00\n50.00 €"]],
					total: ["Total", "20.00 €\n18.60 CHF", "200.00\n50.00 €"],
				},
			},
			...options,
		});
		const lines = wrapper.findAll("tbody tr:first-child td:nth-child(2) span");
		expect(lines.map(said)).toEqual(["20.00 €", "18.60 CHF"]);
		expect(lines[1].classes()).toContain("text-gray-500");
		const float = wrapper.findAll("tbody tr:first-child td:nth-child(3) span");
		expect(float.map(said)).toEqual(["200.00", "50.00 €"]);
		expect(float[1].classes()).not.toContain("text-gray-500");
	});
});
