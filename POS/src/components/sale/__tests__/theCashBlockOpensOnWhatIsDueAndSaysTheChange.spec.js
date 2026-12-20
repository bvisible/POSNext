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
		expect(wrapper.find("[data-test=cash-add]").attributes("disabled")).toBeUndefined();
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
		expect(wrapper.find("[data-test=cash-add]").attributes("disabled")).toBeDefined();
		expect(wrapper.text()).toContain("The amount received is below what is owed.");
		await wrapper.find("[data-test=cash-add]").trigger("click");
		expect(wrapper.emitted("add")).toBeUndefined();
	});

	it("adds what was received, in centimes", async () => {
		const wrapper = block(2010);
		await piece(wrapper, 5000).trigger("click");
		await wrapper.find("[data-test=cash-add]").trigger("click");
		expect(wrapper.emitted("add")).toEqual([[5000]]);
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
		expect(wrapper.emitted("enter")).toEqual([[5010]]);
	});

	it("starts over on the first digit typed with nothing focused", async () => {
		const wrapper = block(2200);
		wrapper.vm.typeIn("5");
		await wrapper.vm.$nextTick();
		expect(wrapper.find("[data-test=cash-received]").element.value).toBe("5");
		expect(wrapper.find("[data-test=cash-change]").text()).toBe("–");
	});
});
