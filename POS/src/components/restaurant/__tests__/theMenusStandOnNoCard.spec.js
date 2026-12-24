/**
 * //// Neoffice — added file (no upstream equivalent). The menus are the restaurant's own, on no card (22.12.2026): their tab ahead of the cards, the list it opens, their sheet printed apart, and
 * //// the entry of the rail that leads to their window.
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (text, replace) =>
		Array.isArray(replace) ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text;
});
vi.mock("@/stores/restaurant", () => ({
	useRestaurantStore: () => ({ ofTheRestaurant: () => ({ restaurant: "Chez Test" }) }),
}));
vi.mock("@/utils/csrf", () => ({ currentCSRFToken: async () => "token" }));
vi.mock("@/utils/errorHandler", () => ({ parseError: () => ({ message: "No menu is served on 24.12.2026." }) }));

const { default: RestaurantMenusTab } = await import("../RestaurantMenusTab.vue");
const { default: RestaurantMenuGrid } = await import("../RestaurantMenuGrid.vue");
const { default: MenuPrintRow } = await import("../MenuPrintRow.vue");

const LUNCH = {
	name: "Lunch",
	menu_name: "Menu du jour",
	price: 24,
	courses: [
		{ course_name: "Starter", items: [{ item_name: "Soup" }, { item_name: "Salad" }] },
		{ course_name: "Main", items: [{ item_name: "Roast" }] },
	],
};
const TASTING = { name: "Tasting", menu_name: "Menu découverte", price: 95, is_card_menu: 1, min_guests: 2, served_from: "19:00", served_to: "22:00", courses: [] };
const money = (value) => `CHF ${Number(value).toFixed(2)}`;
const mocks = { global: { mocks: { __: globalThis.__ } } };
let wrapper;
const show = (component, props) => {
	wrapper = mount(component, { props, ...mocks });
	return wrapper;
};
const part = (name) => wrapper.find(`[data-test="${name}"]`);
afterEach(() => wrapper?.unmount());

describe("the tab of the menus", () => {
	it("opens the only menu there is in one touch, and says its price", async () => {
		show(RestaurantMenusTab, { menus: [LUNCH], formatPrice: money });

		expect(part("menus-tab-name").text()).toBe("Menu");
		expect(part("menus-tab-price").text()).toBe("CHF 24.00");
		await part("menus-tab").trigger("click");
		expect(wrapper.emitted("pick")).toEqual([[LUNCH]]);
		expect(wrapper.emitted("toggle")).toBeUndefined();
	});

	it("opens and closes the list when there are several, and says whether it is open", async () => {
		show(RestaurantMenusTab, { menus: [LUNCH, TASTING], formatPrice: money });

		expect(part("menus-tab-name").text()).toBe("Menus");
		expect(part("menus-tab").attributes("aria-pressed")).toBe("false");
		await part("menus-tab").trigger("click");
		expect(wrapper.emitted("toggle")).toHaveLength(1);
		expect(wrapper.emitted("pick")).toBeUndefined();
		await wrapper.setProps({ open: true });
		expect(part("menus-tab").attributes("aria-pressed")).toBe("true");
	});

	it("is not there when no menu is served", () => {
		show(RestaurantMenusTab, { menus: [] });
		expect(part("menus-tab").exists()).toBe(false);
	});
});

describe("the list of the menus", () => {
	it("says each menu, its price and the dishes of today course by course, and a touch picks it", async () => {
		show(RestaurantMenuGrid, { menus: [LUNCH, TASTING], formatPrice: money });
		const [lunch, tasting] = wrapper.findAll('[data-test="menu-tile"]');

		expect(lunch.text()).toContain("Menu du jour");
		expect(lunch.text()).toContain("CHF 24.00");
		expect(lunch.findAll('[data-test="menu-tile-course"]').map((course) => course.text())).toEqual([
			"Starter Soup · Salad",
			"Main Roast",
		]);
		expect(lunch.find('[data-test="menu-served-line"]').exists()).toBe(false);
		expect(tasting.find('[data-test="menu-served-line"]').text()).toBe("per guest · 19:00–22:00 · from 2 guests");
		await tasting.trigger("click");
		expect(wrapper.emitted("pick")).toEqual([[TASTING]]);
	});
});

describe("the menus printed apart from the card", () => {
	let tab;
	beforeEach(() => {
		tab = { location: { href: "" }, close: vi.fn() };
		vi.stubGlobal("open", vi.fn(() => tab));
		URL.createObjectURL = vi.fn(() => "blob:menus");
		URL.revokeObjectURL = vi.fn();
	});
	afterEach(() => vi.unstubAllGlobals());
	const sent = () => JSON.parse(fetch.mock.calls[0][1].body);

	it("prints the menu on screen for the day asked, in a tab opened by the touch itself", async () => {
		vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, blob: async () => new Blob(["%PDF"]) })));
		show(MenuPrintRow, { menu: "Lunch" });
		await part("menu-print-day").setValue("2026-12-24");
		await part("menu-print-A5").trigger("click");
		await part("menu-print-go").trigger("click");
		await flushPromises();

		expect(fetch.mock.calls[0][0]).toBe("/api/method/pos_next.api.menu_pdf.print_menus");
		expect(sent()).toEqual({ restaurant: "Chez Test", menus: ["Lunch"], day: "2026-12-24", paper: "A5" });
		expect(tab.location.href).toBe("blob:menus");
	});

	it("prints every menu of the day when asked", async () => {
		vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, blob: async () => new Blob(["%PDF"]) })));
		show(MenuPrintRow, { menu: "Lunch" });
		await part("menu-print-all").trigger("click");
		await part("menu-print-go").trigger("click");
		await flushPromises();

		expect(sent().menus).toBeUndefined();
	});

	it("closes the tab and says what the server answered when nothing is served that day", async () => {
		vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({ _server_messages: "[]" }) })));
		show(MenuPrintRow, { menu: "Lunch" });
		await part("menu-print-go").trigger("click");
		await flushPromises();

		expect(tab.close).toHaveBeenCalled();
		expect(part("menu-print-problem").text()).toBe("No menu is served on 24.12.2026.");
	});
});

describe("where the menus are reached", () => {
	const source = (file) => readFileSync(path.resolve(__dirname, "../../..", file), "utf8");

	it("the rail has an entry for whoever may write the menus, and both pages open their window from it", () => {
		expect(source("components/pos/ManagementSlider.vue")).toMatch(
			/v-if="restaurantCan\.manage_menus"\s+@click="handleMenuClick\('menus'\)"/,
		);
		expect(source("pages/POSManage.vue")).toContain('item === "menus") showMenuEditor.value = true');
		expect(source("pages/POSSale.vue")).toMatch(/menuItem === "menus"\) \{\s+showMenuEditor\.value = true/);
		for (const page of ["pages/POSManage.vue", "pages/POSSale.vue"])
			expect(source(page)).toContain('<MenuEditorDialog v-if="showMenuEditor"');
	});

	it("the list of the menus closes when a card is chosen and when another table arrives", () => {
		const page = source("pages/POSSale.vue");
		expect(page).toMatch(/function selectCard\(name\) \{\s+menusOpen\.value = false/);
		expect(page).toMatch(/if \(!arrived\) return;\s+\/\/.*\s+menusOpen\.value = false/);
	});
});
