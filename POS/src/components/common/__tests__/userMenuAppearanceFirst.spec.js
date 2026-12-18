//// Neoffice — added file (no upstream equivalent). The appearance switch (System / Light / Dark) is the first row of the till's user menu, right under the user (asked on 18.12.2026: a cashier looking for the dark look did not find it at the bottom).
// The row stays in the part of the menu that never scrolls, ahead of the two ways out and of every entry, and a choice made in it paints the till and keeps the menu open.
// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (text, args = []) =>
		(args || []).reduce((out, arg, at) => out.replace(`{${at}}`, arg), text);
});
vi.mock("@/composables/useLocale", () => ({
	useLocale: () => ({
		locale: { value: "fr" },
		supportedLocales: {
			fr: { name: "French", nativeName: "Français", flagUrlSvg: "" },
		},
		changeLocale: vi.fn(),
	}),
}));

const UserMenu = (await import("../UserMenu.vue")).default;

let wrapper;

function openMenu() {
	wrapper = mount(UserMenu, {
		props: { userName: "Test Cashier", profileName: "Till 1" },
		slots: {
			"additional-actions": `<button data-test="close-shift">Close shift</button>`,
			"menu-items": `<button data-test="an-entry">An entry</button>`,
		},
		global: { mocks: { __: globalThis.__ } },
		attachTo: document.body,
	});
	return wrapper.find("button").trigger("click");
}

// The place of a node among all the nodes of the menu, in the order a person reads them
function rank(selector) {
	const all = [...document.body.querySelectorAll("*")];
	return all.indexOf(document.body.querySelector(selector));
}

beforeEach(() => {
	localStorage.clear();
	// Choosing a mode also writes the user's desk theme, over the network: answered here by nobody
	vi.stubGlobal(
		"fetch",
		vi.fn(() => Promise.reject(new Error("offline")))
	);
});

afterEach(() => {
	wrapper?.unmount();
	wrapper = null;
	vi.unstubAllGlobals();
	document.documentElement.removeAttribute("data-theme");
	document.documentElement.classList.remove("dark");
});

describe("the appearance row of the user menu", () => {
	it("comes before the two ways out and the entries, and does not scroll with them", async () => {
		await openMenu();
		const row = '[data-test="menu-appearance"]';
		expect(document.body.querySelector(row)).not.toBeNull();
		expect(rank(row)).toBeLessThan(rank('[data-test="close-shift"]'));
		expect(rank(row)).toBeLessThan(rank('[data-test="an-entry"]'));
		const logout = [...document.body.querySelectorAll("button")].find((b) =>
			b.textContent.includes("Logout")
		);
		expect(rank(row)).toBeLessThan([...document.body.querySelectorAll("*")].indexOf(logout));
		// the band that scrolls holds the entries and the language, never the appearance row
		const scrolling = document.body.querySelector(".overflow-y-auto");
		expect(scrolling.contains(document.body.querySelector(row))).toBe(false);
		expect(scrolling.contains(document.body.querySelector('[data-test="an-entry"]'))).toBe(
			true
		);
	});

	it("comes right after the user: nothing but the user band is above it", async () => {
		await openMenu();
		const row = document.body.querySelector('[data-test="menu-appearance"]');
		const dropdown = row.parentElement;
		expect([...dropdown.children].indexOf(row)).toBe(1);
		expect(dropdown.children[0].textContent).toContain("Test Cashier");
	});

	it("offers the three modes, Auto, light and dark", async () => {
		await openMenu();
		const buttons = document.body.querySelectorAll('[data-test="menu-appearance"] button');
		expect([...buttons].map((b) => b.getAttribute("title"))).toEqual([
			"System",
			"Light",
			"Dark",
		]);
	});

	it("paints the till dark when the moon is chosen, and keeps the menu open", async () => {
		await openMenu();
		const moon = document.body.querySelectorAll('[data-test="menu-appearance"] button')[2];
		await moon.click();
		expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
		expect(document.documentElement.classList.contains("dark")).toBe(true);
		expect(localStorage.getItem("neocockpit-colormode")).toBe("dark");
		// the dropdown is still there: a choice made in it is not a click on an entry
		expect(document.body.querySelector('[data-test="menu-appearance"]')).not.toBeNull();
	});
});
