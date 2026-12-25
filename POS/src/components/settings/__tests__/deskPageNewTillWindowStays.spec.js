/**
 * //// Neoffice — added file (no upstream equivalent). « New till », asked by the original lists and forms (frappe.route_options.new_till), opens
 * //// once the page has its till and its address: opened before, the window was closed half a second later, by itself, at a first visit
 * //// (seen on screen, 25.12.2026). The page then writes the till it chose in the address, and Frappe closes the open window when the
 * //// address changes.
 * @vitest-environment node
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

const PAGE = fileURLToPath(
	new URL(
		"../../../../../pos_next/pos_next/page/till_settings/till_settings.js",
		import.meta.url
	)
);
const API = "pos_next.till_settings.api.";

// An element of the desk, as much of jQuery as the page's opening uses
function element() {
	const el = {};
	for (const name of ["appendTo", "on", "html", "closest", "toggle"]) el[name] = () => el;
	el.find = () => element();
	return el;
}
const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const SETTINGS = {
	pos_profile: "Bar",
	can: { till: true, restaurant: true, create: true, delete: false },
	tabs: [{ key: "general", label: "General", section: "general" }],
	groups: [],
	settings: [],
	values: {},
};

/** The page, sent « make a till » by a list, at an address that names a till or none, with a till remembered or none. */
function sent({
	tills = [{ name: "Bar" }],
	address = [],
	remembered = null,
	readable = true,
} = {}) {
	let route = ["till-settings", ...address];
	const page = {
		main: element(),
		btn_primary: element(),
		btn_secondary: element(),
		set_primary_action() {},
		set_secondary_action() {},
		add_menu_item: () => element(),
	};
	const answers = {
		get_desk_tills: () => ({ tills, can: { create: true } }),
		get_desk_settings: () => {
			if (!readable) throw new Error("Not permitted");
			return SETTINGS;
		},
	};
	// What is on screen: the window, closed by a move to another address as Frappe's container does it
	const screen = { window: false, moves: 0 };
	const frappe = {
		pages: { "till-settings": {} },
		ui: { make_app_page: () => page },
		model: { can_read: () => true },
		call: async ({ method }) => {
			await later(1);
			return { message: answers[method.replace(API, "")]() };
		},
		get_route: () => route,
		set_route: async (...parts) => {
			await later(5);
			route = parts;
			screen.moves += 1;
			screen.window = false;
		},
		route_options: { new_till: 1 },
		utils: { escape_html: (text) => text, debounce: (fn) => fn },
	};
	const window = {
		localStorage: { getItem: () => remembered, setItem() {}, removeItem() {} },
	};
	new Function("frappe", "__", "$", "window", "document", readFileSync(PAGE, "utf8"))(
		frappe,
		(text) => text,
		() => element(),
		window,
		{ getElementById: () => null, head: element() }
	);
	const wrapper = {};
	frappe.pages["till-settings"].on_page_load(wrapper);
	const shown = wrapper.till_settings;
	shown.render = vi.fn();
	shown.new_till = vi.fn(() => {
		screen.window = true;
	});
	return { frappe, screen, shown };
}

async function shownWhole(options) {
	const mounted = sent(options);
	await mounted.shown.show();
	await later(30);
	return mounted;
}

describe("« New till », asked before the page has a till", () => {
	it("is still there once the page has written the till it chose in its address", async () => {
		const { screen, shown, frappe } = await shownWhole();

		expect(screen.moves).toBe(1);
		expect(screen.window).toBe(true);
		expect(shown.new_till).toHaveBeenCalledTimes(1);
		expect(frappe.route_options.new_till).toBeUndefined();
	});

	it("is still there when the page goes back to the till it remembers", async () => {
		const { screen } = await shownWhole({ remembered: "Bar" });

		expect(screen.moves).toBe(1);
		expect(screen.window).toBe(true);
	});

	it("opens where the address already names the till, where there is none yet, and where it cannot be read", async () => {
		for (const options of [
			{ address: ["Bar"] },
			{ tills: [] },
			{ address: ["Bar"], readable: false },
		]) {
			const { screen, shown } = await shownWhole(options);
			expect(screen.window).toBe(true);
			expect(shown.new_till).toHaveBeenCalledTimes(1);
		}
	});

	it("is not opened by a visit that did not ask for it", async () => {
		const { frappe, shown } = sent();
		frappe.route_options = null;
		await shown.show();
		await later(30);

		expect(shown.new_till).not.toHaveBeenCalled();
	});
});
