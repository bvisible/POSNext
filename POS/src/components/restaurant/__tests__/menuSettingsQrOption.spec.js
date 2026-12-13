/**
 * //// Neoffice — added file (no upstream equivalent). The menu designer's option « Menu QR code »: it puts the QR code of
 * //// the restaurant's public menu at the foot of the printed card. It is sent with the rest of the design, restored from a
 * //// saved design, and where the public menu is off the panel says why nothing will be printed.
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
	show_menu_qr: 0,
};
const OFF_HINT = "The public menu is off, so no QR code is printed.";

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
		.find((label) => label.text() === "Menu QR code")
		?.find("input");

describe("the menu QR option of the designer", () => {
	it("is among the display options, off to begin with", async () => {
		const wrapper = panel({ current: { menu_qr_available: true } });
		await wrapper.vm.$nextTick();

		expect(option(wrapper)).toBeTruthy();
		expect(option(wrapper).element.checked).toBe(false);
	});

	it("is sent with the design when it is ticked", async () => {
		const wrapper = panel({ current: { menu_qr_available: true } });
		await wrapper.vm.$nextTick();

		await option(wrapper).setValue(true);

		const sent = wrapper.emitted("update:config").at(-1)[0];
		expect(sent.show_menu_qr).toBe(true);
	});

	it("is restored from a saved design", async () => {
		const wrapper = panel({ current: { menu_qr_available: true, show_menu_qr: true } });
		await wrapper.vm.$nextTick();

		expect(option(wrapper).element.checked).toBe(true);
		expect(wrapper.emitted("update:config").at(-1)[0].show_menu_qr).toBe(true);
	});

	it("comes from the template when the design says nothing", async () => {
		const wrapper = panel({
			current: { menu_qr_available: true },
			templates: [{ ...TEMPLATE, show_menu_qr: 1 }],
		});
		await wrapper.vm.$nextTick();

		expect(option(wrapper).element.checked).toBe(true);
	});

	it("says why nothing is printed where the public menu is off", async () => {
		const wrapper = panel({ current: { menu_qr_available: false, show_menu_qr: true } });
		await wrapper.vm.$nextTick();

		expect(wrapper.text()).toContain(OFF_HINT);
	});

	it("says nothing where the public menu is on", async () => {
		const wrapper = panel({ current: { menu_qr_available: true, show_menu_qr: true } });
		await wrapper.vm.$nextTick();

		expect(wrapper.text()).not.toContain(OFF_HINT);
	});

	it("does not nag a person who did not ask for the code", async () => {
		const wrapper = panel({ current: { menu_qr_available: false } });
		await wrapper.vm.$nextTick();

		expect(wrapper.text()).not.toContain(OFF_HINT);
	});
});
