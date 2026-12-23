// @vitest-environment jsdom
//// Neoffice — added file (no upstream equivalent). The cash block with the notes of another currency (asked on 2026-12-21): « Cash in euros » counts
//// notes only, says what they are worth and gives the change in francs.
import { mount } from "@vue/test-utils";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import CashPartChoice from "../CashPartChoice.vue";
import CashTender from "../CashTender.vue";

const said = (text, values) => (Array.isArray(values) ? text.replace(/\{(\d)\}/g, (_, i) => values[i]) : text);
const EUROS = { currency: "EUR", symbol: "€", rate: 0.93, home: "CHF" };
const block = (props = {}) =>
	mount(CashTender, { props: { due: 1250, foreign: EUROS, ...props }, global: { mocks: { __: said } } });
const at = (wrapper, name) => wrapper.find(`[data-test="${name}"]`);
const note = (wrapper, cents) => wrapper.find(`[data-piece="${cents}"]`);
const flat = (text) => text.replace(/\s+/g, " ");

beforeAll(() => (globalThis.__ = said));
afterAll(() => delete globalThis.__);
beforeEach(() => localStorage.clear());

describe("cash in euros", () => {
	it("opens on nothing received, with the euro notes and no coin", () => {
		const wrapper = block();
		expect(at(wrapper, "cash-received").element.value).toBe("");
		expect(at(wrapper, "cash-unit").text()).toBe("€");
		expect(wrapper.findAll(".till-cash__piece--note").map((one) => one.text())).toEqual(["5", "10", "20", "50", "100", "200"]);
		expect(wrapper.findAll(".till-cash__piece--coin")).toHaveLength(0);
		expect(wrapper.findAll(".till-cash__quick button").map((one) => one.text())).toEqual(["15"]);
		expect(wrapper.vm.enough()).toBe(false);
	});

	it("asks for what its way of entering takes: the notes to tap, or the keypad", () => {
		expect(at(block(), "cash-well").text()).toBe("Tap the notes received.");
		localStorage.setItem("pos_next_cash_entry", "pad");
		const typed = block();
		expect(at(typed, "cash-well").text()).toBe("Enter the amount received.");
		expect(typed.findAll(".till-cash__quick button").map((one) => one.text())).toEqual(["15", "20", "50"]);
	});

	it("gives the change in francs", async () => {
		const wrapper = block();
		await note(wrapper, 2000).trigger("click");
		expect(at(wrapper, "cash-received").element.value).toBe("20.00");
		expect(flat(at(wrapper, "cash-well").text())).toBe("To give back in francs6.10CHF");
		expect(wrapper.vm.said()).toBe("20.00\u00a0€");
		wrapper.vm.enter();
		expect(wrapper.emitted("enter")).toEqual([[2000, 0]]);
	});

	it("adds the notes up, and takes them when they are not enough, saying what is left to pay", async () => {
		const wrapper = block({ due: 2500 });
		await note(wrapper, 1000).trigger("click");
		await note(wrapper, 500).trigger("click");
		expect(at(wrapper, "cash-made").text()).toBe("10 + 5");
		expect(flat(at(wrapper, "cash-worth").text())).toBe("15.00 € are worth 13.95 CHFstill to pay11.05CHF");
		expect(wrapper.vm.enough()).toBe(true);
		wrapper.vm.enter();
		expect(wrapper.emitted("enter")).toEqual([[1500, 0]]);
	});

	it("refuses what no note makes, and says why behind the bulb", async () => {
		const wrapper = block();
		await at(wrapper, "cash-received").setValue("22");
		expect(at(wrapper, "cash-not-in-notes").text()).toContain("22.00\u00a0€");
		expect(wrapper.vm.enough()).toBe(false);
		wrapper.vm.enter();
		expect(wrapper.emitted("enter")).toBeUndefined();
		expect(at(wrapper, "cash-notes-reason").exists()).toBe(false);
		await wrapper.find('[data-test="cash-why-notes"]').trigger("click");
		expect(at(wrapper, "cash-notes-reason").text()).toContain("a bank takes back the notes");
	});

	it("takes nothing in a session opened without its drawer", async () => {
		const wrapper = block({ foreign: { ...EUROS, rate: 0 } });
		expect(at(wrapper, "cash-no-drawer").text()).toContain("opened without a drawer in EUR");
		await note(wrapper, 2000).trigger("click");
		expect(wrapper.vm.enough()).toBe(false);
		expect(wrapper.vm.said()).toBe("");
	});

	it("keeps a tip from the change in francs", async () => {
		const wrapper = block({ tips: true });
		await note(wrapper, 2000).trigger("click");
		await at(wrapper, "cash-give-back").setValue("6");
		expect(flat(at(wrapper, "cash-tip").text())).toBe("Tip 0.10");
		wrapper.vm.enter();
		expect(wrapper.emitted("enter")).toEqual([[2000, 10]]);
	});

	it("starts again on nothing when what is collected changes", async () => {
		const wrapper = block();
		await note(wrapper, 2000).trigger("click");
		await wrapper.setProps({ due: 625 });
		expect(wrapper.vm.received()).toBe(0);
	});
});

describe("the « To collect » line in euros", () => {
	const line = (props = {}) =>
		mount(CashPartChoice, {
			props: { modelValue: "", remaining: 1250, due: 1250, currency: "CHF", foreign: EUROS, ...props },
			global: { mocks: { __: said } },
		});

	it("says what is asked in euros, its worth and the rate", () => {
		const wrapper = line();
		expect(at(wrapper, "cash-part-figure").text()).toBe("13.45");
		expect(wrapper.find(".till-collect__amount small").text()).toBe("€");
		expect(flat(at(wrapper, "cash-part-worth").text())).toBe("12.50 CHF · 1 € = 0.93 CHF");
	});

	it("keeps francs while a part is typed, with the euros under them", async () => {
		const wrapper = line({ modelValue: "5", due: 500 });
		await at(wrapper, "cash-part-other").trigger("click");
		expect(wrapper.find(".till-collect__amount small").text()).toBe("CHF");
		expect(flat(at(wrapper, "cash-part-worth").text())).toBe("5.40 € · 1 € = 0.93 CHF");
	});

	it("is unchanged for francs", () => {
		const wrapper = line({ foreign: null });
		expect(at(wrapper, "cash-part-figure").text()).toBe("12.50");
		expect(wrapper.find(".till-collect__amount small").text()).toBe("CHF");
		expect(at(wrapper, "cash-part-worth").exists()).toBe(false);
	});
});
