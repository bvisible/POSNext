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

// Seen on 27.12.2026: of two people of the same name, one carries her e-mail address after it: 355 px of a header of 1280, and the name of the till beside
// the logo was cut to a few letters. jsdom draws nothing: the widths are read here, and seen on a screen by scripts/e2e of neoffice-devops.
describe("the name of a person leaves the header its room", () => {
	const long = "Marie-Antoinette (marie-antoinette.de-rougemont@example.ch)";

	it("is cut, by the width of the screen, and whole at the pointer and in the menu", async () => {
		const wrapper = await openMenu({ userName: long });
		const name = wrapper.get("[data-test='user-name']");

		expect(name.classes()).toEqual(expect.arrayContaining(["truncate", "max-w-28", "lg:max-w-40", "min-[1536px]:max-w-72"]));
		expect(name.attributes("title")).toBe(long);
		const inTheMenu = wrapper.get("div.absolute").findAll("p").find((p) => p.text() === long);
		expect(inTheMenu.classes()).not.toContain("truncate");
		expect(inTheMenu.classes()).toContain("[overflow-wrap:anywhere]");
	});

	it("leaves it whole under 1280 px when a sign of the header asks for it: the initials stay, and the menu says the name", async () => {
		const wrapper = await openMenu();
		const box = () => wrapper.get("[data-test='user-name']").element.parentElement.className;

		expect(box()).not.toContain("max-xl:!hidden");
		await wrapper.setProps({ nameGivesWay: true });
		expect(box()).toContain("max-xl:!hidden");
		expect(wrapper.get("div.absolute").text()).toContain("Camille Caisse");
	});
});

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
