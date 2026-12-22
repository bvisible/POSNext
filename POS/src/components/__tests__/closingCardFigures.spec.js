/**
 * //// Neoffice — added file (no upstream equivalent). The figures at the top of the closing drawer's card (20.12.2026): the net variance
 * //// large, in the colour of the count, with what was expected and what was counted under it. Grey until everything is counted.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s;
});
vi.mock("../../composables/useFormatters", () => ({
	useFormatters: () => ({ formatCurrency: (value) => `CHF ${Number(value).toFixed(2)}` }),
}));

const { default: ClosingCardFigures } = await import("../ClosingCardFigures.vue");

const figures = (props) =>
	mount(ClosingCardFigures, {
		props: { expected: 62.9, actual: 0, difference: -62.9, ready: false, ...props },
		global: { mocks: { __: globalThis.__ } },
	});
const variance = (wrapper) => wrapper.find("[data-variance]");

describe("the figures of the closing card", () => {
	it("say what is expected and what is counted, and show the variance large", () => {
		const wrapper = figures({});
		expect(wrapper.text()).toContain("Total Expected");
		expect(wrapper.text()).toContain("CHF 62.90");
		expect(wrapper.text()).toContain("Total Actual");
		expect(variance(wrapper).classes()).toContain("text-3xl");
	});

	it("keep the variance grey until everything is counted", () => {
		expect(variance(figures({})).classes()).toContain("text-gray-400");
	});

	it("give it its minus while it is grey too: the card beside it says the same figure", () => {
		expect(variance(figures({ difference: -200 })).text()).toBe("-CHF 200.00");
	});

	it("turn it green with a tick when the count balances", () => {
		const wrapper = figures({ actual: 62.9, difference: 0, ready: true });
		expect(variance(wrapper).classes()).toContain("text-green-600");
		expect(variance(wrapper).text()).toBe("✓ CHF 0.00");
	});

	it("turn it red when short and, with a plus, when over: a variance either way (22.12.2026)", async () => {
		const wrapper = figures({ actual: 50, difference: -12.9, ready: true });
		expect(variance(wrapper).classes()).toContain("text-red-600");
		expect(variance(wrapper).text()).toBe("-CHF 12.90");
		await wrapper.setProps({ actual: 70, difference: 7.1 });
		expect(variance(wrapper).classes()).toContain("text-red-600");
		expect(variance(wrapper).text()).toBe("+CHF 7.10");
	});

	it("tell how many sessions and tickets they cover when asked to", () => {
		expect(figures({ sub: "8 open sessions · 24 invoices" }).text()).toContain(
			"8 open sessions · 24 invoices"
		);
	});
});
