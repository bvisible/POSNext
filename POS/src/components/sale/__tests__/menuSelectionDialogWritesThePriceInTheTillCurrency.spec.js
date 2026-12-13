/**
 * //// Neoffice — added file (no upstream equivalent). The dialog of the choices of a menu wrote its price in dollars whatever the
 * //// till's currency (« $ 24.50 » on a till in francs, 13.12.2026): it writes it the way the till does, handed as `format-price`.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s);
});
vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: {
		template: "<div><slot name='body-content' /><slot name='actions' /></div>",
	},
}));

const { default: MenuSelectionDialog } = await import("../MenuSelectionDialog.vue");

const MENU = {
	menu_name: "Lunch",
	price: 24.5,
	courses: [{ course_name: "Starter", items: [{ item: "soup", item_name: "Soup" }] }],
};

describe("the price of a menu in its choices dialog", () => {
	it("is written the way the till writes it", async () => {
		const wrapper = mount(MenuSelectionDialog, {
			props: { formatPrice: (amount) => `CHF ${Number(amount).toFixed(2)}` },
			global: { mocks: { __: globalThis.__ } },
		});
		wrapper.vm.open(MENU);
		await flushPromises();

		expect(wrapper.text()).toContain("CHF 24.50");
		expect(wrapper.text()).not.toContain("$");
	});
});
