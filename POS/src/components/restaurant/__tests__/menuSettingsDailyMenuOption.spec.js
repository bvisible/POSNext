/**
 * //// Neoffice — added file (no upstream equivalent). The menu designer's option « Menu of the day » (13.12.2026): it prints the
 * //// menus sold today, with their dishes of today, under the head of the printed card. It is sent with the rest of the design,
 * //// restored from a saved design, and where no menu is sold today the panel says why nothing will be printed.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (text) => text;
});

const { default: MenuSettings } = await import("../MenuSettings.vue");

const TEMPLATE = {
	name: "Modern",
	template_name: "Modern",
	style_theme: "modern",
	show_descriptions: 1,
	show_daily_menu: 0,
};
const NONE_HINT = "No menu is sold today, so nothing is printed.";

function panel({ current = {}, templates = [TEMPLATE] } = {}) {
	return mount(MenuSettings, {
		props: {
			templates,
			currentTemplate: { name: "Modern", ...current },
			cardName: "Card",
			cards: [],
		},
		global: { mocks: { __: globalThis.__ } },
	});
}

const option = (wrapper) =>
	wrapper
		.findAll("label")
		.find((label) => label.text() === "Menu of the day")
		?.find("input");

describe("the menu of the day option of the designer", () => {
	it("is among the display options, off to begin with", async () => {
		const wrapper = panel({ current: { daily_menu_available: true } });
		await wrapper.vm.$nextTick();

		expect(option(wrapper)).toBeTruthy();
		expect(option(wrapper).element.checked).toBe(false);
	});

	it("is sent with the design when it is ticked", async () => {
		const wrapper = panel({ current: { daily_menu_available: true } });
		await wrapper.vm.$nextTick();

		await option(wrapper).setValue(true);

		expect(wrapper.emitted("update:config").at(-1)[0].show_daily_menu).toBe(true);
	});

	it("is restored from a saved design", async () => {
		const wrapper = panel({ current: { daily_menu_available: true, show_daily_menu: true } });
		await wrapper.vm.$nextTick();

		expect(option(wrapper).element.checked).toBe(true);
		expect(wrapper.emitted("update:config").at(-1)[0].show_daily_menu).toBe(true);
	});

	it("comes from the template when the design says nothing", async () => {
		const wrapper = panel({
			current: { daily_menu_available: true },
			templates: [{ ...TEMPLATE, show_daily_menu: 1 }],
		});
		await wrapper.vm.$nextTick();

		expect(option(wrapper).element.checked).toBe(true);
	});

	it("says why nothing is printed where no menu is sold today", async () => {
		const wrapper = panel({ current: { daily_menu_available: false, show_daily_menu: true } });
		await wrapper.vm.$nextTick();

		expect(wrapper.text()).toContain(NONE_HINT);
	});

	it("says nothing where a menu is sold today, nor to a person who did not ask for it", async () => {
		const sold = panel({ current: { daily_menu_available: true, show_daily_menu: true } });
		await sold.vm.$nextTick();
		expect(sold.text()).not.toContain(NONE_HINT);

		const notAsked = panel({ current: { daily_menu_available: false } });
		await notAsked.vm.$nextTick();
		expect(notAsked.text()).not.toContain(NONE_HINT);
	});
});
