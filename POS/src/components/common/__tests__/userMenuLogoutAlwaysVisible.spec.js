/**
 * //// Neoffice — added file (no upstream equivalent). On a short tablet screen the user menu grew past the bottom of the screen and "Logout", its last entry,
 * //// was out of reach. The menu is now three bands: the user, the two ways out ("Close shift" and "Logout") at the very top, then the entries (they scroll).
 * jsdom has no layout, so this pins the structure that makes it hold: the menu is capped to the screen, and the two ways out come first and are not inside the band that scrolls.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s) => s;
});
vi.mock("@/composables/useLocale", () => ({
	useLocale: () => ({ locale: { value: "fr" }, supportedLocales: [], changeLocale: vi.fn() }),
}));
vi.mock("@/utils/colorMode", () => ({
	applyColorMode: vi.fn(),
	readColorMode: vi.fn(() => "light"),
}));

const { default: UserMenu } = await import("../UserMenu.vue");

async function openMenu(props = {}) {
	const wrapper = mount(UserMenu, {
		props: { userName: "Camille Caisse", ...props },
		slots: {
			"menu-items": "<button data-test='entry'>An entry</button>",
			"additional-actions": "<button data-test='close-shift'>Close Shift</button>",
		},
		global: { mocks: { __: globalThis.__ } },
	});
	await wrapper.get("button").trigger("click");
	return wrapper;
}

const logoutButton = (wrapper) =>
	wrapper.findAll("button").find((button) => button.text() === "Logout");

describe("the user menu keeps Logout on screen", () => {
	it("is capped to the height of the screen", async () => {
		const wrapper = await openMenu();
		const menu = wrapper.get("div.absolute");

		expect(menu.attributes("style")).toContain("max-height");
		expect(menu.classes()).toContain("flex-col");
	});

	it("scrolls the entries and leaves Logout outside the scrolling band", async () => {
		const wrapper = await openMenu();
		const scrolling = wrapper.get("div.overflow-y-auto");

		expect(scrolling.find("[data-test='entry']").exists()).toBe(true);
		expect(scrolling.element.contains(logoutButton(wrapper).element)).toBe(false);
	});

	it("puts Close Shift and Logout at the very top, before every entry", async () => {
		const wrapper = await openMenu();
		const closeShift = wrapper.get("[data-test='close-shift']").element;
		const entry = wrapper.get("[data-test='entry']").element;
		const scrolling = wrapper.get("div.overflow-y-auto").element;
		const before = (a, b) =>
			Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

		expect(scrolling.contains(closeShift)).toBe(false);
		expect(before(closeShift, logoutButton(wrapper).element)).toBe(true);
		expect(before(logoutButton(wrapper).element, entry)).toBe(true);
	});

	it("tells the till to log out when it is pressed", async () => {
		const wrapper = await openMenu();

		await logoutButton(wrapper).trigger("click");

		expect(wrapper.emitted("logout")).toHaveLength(1);
	});

	it("shows no Logout where the till asks for none", async () => {
		const wrapper = await openMenu({ showLogout: false });

		expect(logoutButton(wrapper)).toBeUndefined();
	});
});
