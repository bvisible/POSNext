/**
 * //// Neoffice — added file (no upstream equivalent). The cash-received block of the payment window (design system readme §6.27): it
 * //// opens on what is collected, the first piece tapped replaces it and the next ones add up, the change is said in notes then coins
 * //// rounded to 5 centimes, below what is owed nothing can be added.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import CashTender from "../CashTender.vue";

// the till's `__` is a global property of the app
const __ = (s, args) => (args ? s.replace(/{(\d+)}/g, (_, n) => args?.[n] ?? _) : s);
const format = (v) => `CHF ${Number(v).toFixed(2)}`;
const block = (due = 5560) => mount(CashTender, { props: { due, currency: "CHF", format }, global: { mocks: { __ } } });
const piece = (wrapper, kind) => wrapper.find(`[data-piece="${kind}"]`);
const said = (wrapper) => wrapper.findAll(".till-cash__said .till-cash__piece").map((p) => p.text());

describe("the cash block of the till", () => {
	it("opens on what is due, with nothing to give back", () => {
		const wrapper = block();
		expect(wrapper.find("[data-test=cash-received]").element.value).toBe("55.60");
		expect(wrapper.find("[data-test=cash-change]").text()).toBe("CHF 0.00");
		expect(wrapper.vm.enough()).toBe(true);
	});

	it("replaces the amount with the first piece tapped and adds the next ones", async () => {
		const wrapper = block();
		await piece(wrapper, 5000).trigger("click");
		expect(wrapper.find("[data-test=cash-received]").element.value).toBe("50.00");
		await piece(wrapper, 1000).trigger("click");
		await piece(wrapper, 1000).trigger("click");
		expect(wrapper.find("[data-test=cash-received]").element.value).toBe("70.00");
		expect(wrapper.find("[data-test=cash-made]").text()).toBe("50 + 2 × 10");
	});

	it("says the change in notes then coins, rounded to 5 centimes", async () => {
		const wrapper = block(2288);
		await piece(wrapper, 5000).trigger("click");
		expect(wrapper.find("[data-test=cash-change]").text()).toBe("CHF 27.10");
		expect(said(wrapper)).toEqual(["20", "5", "2", "10 ct"]);
	});

	it("refuses to add below what is owed, and says why", async () => {
		const wrapper = block(2288);
		await piece(wrapper, 1000).trigger("click");
		expect(wrapper.find("[data-test=cash-change]").text()).toBe("–");
		expect(wrapper.vm.enough()).toBe(false);
		expect(wrapper.text()).toContain("The amount received is below what is owed.");
		wrapper.vm.add();
		expect(wrapper.emitted("add")).toBeUndefined();
	});

	it("adds what was received, in centimes", async () => {
		const wrapper = block(2010);
		await piece(wrapper, 5000).trigger("click");
		wrapper.vm.add();
		expect(wrapper.emitted("add")).toEqual([[5000, 0]]);
	});

	it("starts again on the exact amount when what is collected changes", async () => {
		const wrapper = block(10200);
		await piece(wrapper, 5000).trigger("click");
		await wrapper.setProps({ due: 2200 });
		expect(wrapper.find("[data-test=cash-received]").element.value).toBe("22.00");
	});

	it("takes a typed amount, a comma included", async () => {
		const wrapper = block(2200);
		const field = wrapper.find("[data-test=cash-received]");
		await field.setValue("50,10");
		expect(wrapper.find("[data-test=cash-change]").text()).toBe("CHF 28.10");
		await field.trigger("keydown", { key: "Enter" });
		expect(wrapper.emitted("enter")).toEqual([[5010, 0]]);
	});

	it("starts over on the first digit typed with nothing focused", async () => {
		const wrapper = block(2200);
		wrapper.vm.typeIn("5");
		await wrapper.vm.$nextTick();
		expect(wrapper.find("[data-test=cash-received]").element.value).toBe("5");
		expect(wrapper.find("[data-test=cash-change]").text()).toBe("–");
	});
});

describe("the cash block of a till that takes tips (asked on 2026-12-21)", () => {
	const withTips = (due = 6750) =>
		mount(CashTender, { props: { due, currency: "CHF", format, tips: true }, global: { mocks: { __ } } });
	const give = (wrapper) => wrapper.find("[data-test=cash-give-back]");
	const tip = (wrapper) => wrapper.find("[data-test=cash-tip]");

	it("gives the whole change back by default and keeps no tip", async () => {
		const wrapper = withTips();
		await wrapper.find("[data-test=cash-received]").setValue("100");
		expect(give(wrapper).element.value).toBe("32.50");
		expect(tip(wrapper).exists()).toBe(false);
		wrapper.vm.add();
		expect(wrapper.emitted("add")).toEqual([[10000, 0]]);
	});

	it("keeps the difference as the tip when the cashier lowers what goes back", async () => {
		const wrapper = withTips();
		await wrapper.find("[data-test=cash-received]").setValue("100");
		await give(wrapper).setValue("30.50");
		expect(tip(wrapper).text()).toContain("CHF 2.00");
		wrapper.vm.enter();
		expect(wrapper.emitted("enter")).toEqual([[10000, 200]]);
	});

	it("says the pieces of what goes back, not of the whole change", async () => {
		const wrapper = withTips();
		await wrapper.find("[data-test=cash-received]").setValue("100");
		await give(wrapper).setValue("30.50");
		expect(said(wrapper)).toEqual(["20", "10", "50 ct"]);
	});

	it("keeps the whole change as the tip in one tap", async () => {
		const wrapper = withTips();
		await wrapper.find("[data-test=cash-received]").setValue("100");
		await wrapper.find("[data-test=cash-keep-as-tip]").trigger("click");
		expect(give(wrapper).element.value).toBe("0.00");
		expect(tip(wrapper).text()).toContain("CHF 32.50");
	});

	it("starts again on the whole change when the amount received changes", async () => {
		const wrapper = withTips();
		await wrapper.find("[data-test=cash-received]").setValue("100");
		await give(wrapper).setValue("30.50");
		await wrapper.find("[data-test=cash-received]").setValue("80");
		expect(give(wrapper).element.value).toBe("12.50");
		expect(tip(wrapper).exists()).toBe(false);
	});

	it("takes no more than the change back: a higher figure is no tip and no extra change", async () => {
		const wrapper = withTips();
		await wrapper.find("[data-test=cash-received]").setValue("100");
		await give(wrapper).setValue("50");
		expect(tip(wrapper).exists()).toBe(false);
		wrapper.vm.add();
		expect(wrapper.emitted("add")).toEqual([[10000, 0]]);
	});

	it("shows no field and no tip to a till that takes no tips: the figure stays a figure", async () => {
		const wrapper = block(6750);
		await wrapper.find("[data-test=cash-received]").setValue("100");
		expect(give(wrapper).exists()).toBe(false);
		expect(wrapper.find("[data-test=cash-change]").text()).toBe("CHF 32.50");
		expect(tip(wrapper).exists()).toBe(false);
	});
});

