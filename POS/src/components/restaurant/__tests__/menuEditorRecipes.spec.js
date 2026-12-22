/**
 * //// Neoffice — added file (no upstream equivalent). The recipe behind each dish in the menu editor of the till (22.12.2026): every dish of a saved menu wears a chip that says how
 * //// far its recipe is worked out, the chip opens the recipe, the menu opens its shopping, and a recipe the restaurant has can become a dish when no article for sale matches what was
 * //// typed. The server is mocked.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (text, replace) =>
		replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text;
});

const calls = [];
const answers = {};
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, params) => {
		calls.push({ method, params });
		const answer = answers[method];
		if (answer instanceof Error) throw answer;
		return typeof answer === "function" ? answer(params) : answer;
	}),
}));
const toast = { showSuccess: vi.fn(), showError: vi.fn() };
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }));
const store = { ofTheRestaurant: () => ({}), fetchActiveMenus: vi.fn() };
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => store }));
vi.mock("@/utils/errorHandler", () => ({ parseError: (error) => ({ message: error.message }) }));
// The two drawers have their own specs: here they are only told what to open
vi.mock("../RecipeSheetDialog.vue", () => ({
	default: {
		name: "RecipeSheetDialog",
		props: ["dish", "menuName"],
		emits: ["close", "changed"],
		template: '<div data-test="recipe-sheet-stub">{{ dish }}</div>',
	},
}));
vi.mock("../MenuShoppingDialog.vue", () => ({
	default: {
		name: "MenuShoppingDialog",
		props: ["menu", "menuName", "guests"],
		emits: ["close"],
		template: '<div data-test="menu-shopping-stub">{{ menu }} {{ guests }}</div>',
	},
}));

const { default: MenuEditorDialog } = await import("../MenuEditorDialog.vue");

const MENU = {
	name: "MENU-1",
	menu_name: "Menu de la semaine",
	price: 24.5,
	description: "",
	is_active: 1,
	portions_per_service: 12,
	courses: [
		{
			course_name: "Entrée",
			items: [
				{ item: "SOUP", item_name: "Soupe", days: [] },
				{ item: "SALAD", item_name: "Salade", days: [] },
				{ item: "TERRINE", item_name: "Terrine", days: [] },
			],
		},
	],
};
const OVERVIEW = {
	menu: "MENU-1",
	currency: "CHF",
	can: { create_dish: true },
	courses: [
		{
			course_name: "Entrée",
			items: [
				{ item: "SOUP", recipe: { chip: "priced", ingredients: 6, linked: 6, cost: { per_portion: 4.2, missing: 0 } } },
				{ item: "SALAD", recipe: { chip: "unlinked", ingredients: 4, linked: 1, cost: { missing: 3 } } },
				{ item: "TERRINE", recipe: null },
			],
		},
	],
};

let wrapper;
async function open() {
	wrapper = mount(MenuEditorDialog, {
		props: {},
		global: { mocks: { __: globalThis.__ } },
		attachTo: document.body,
	});
	await flushPromises();
	return wrapper;
}
const get = (name) => wrapper.get(`[data-test="${name}"]`);
const all = (name) => wrapper.findAll(`[data-test="${name}"]`);
const called = (method) => calls.filter((entry) => entry.method === method);
const later = () => new Promise((resolve) => setTimeout(resolve, 350));

beforeEach(() => {
	calls.length = 0;
	for (const key of Object.keys(answers)) delete answers[key];
	toast.showSuccess.mockClear();
	toast.showError.mockClear();
	answers["pos_next.api.restaurant.get_menus_to_edit"] = { menus: [MENU], today: 1 };
	answers["pos_next.api.menu_sheet.get_menu_overview"] = () => OVERVIEW;
});
afterEach(() => wrapper?.unmount());

describe("the recipe behind each dish of a menu", () => {
	it("is read for the menu that is open, once", async () => {
		await open();
		const asked = called("pos_next.api.menu_sheet.get_menu_overview");
		expect(asked).toHaveLength(1);
		expect(asked[0].params).toEqual({ menu: "MENU-1" });
	});

	it("is said on each dish by a chip: written and priced, to link, none", async () => {
		await open();
		const chips = all("dish-recipe");
		expect(chips.map((chip) => chip.attributes("data-tone"))).toEqual(["ok", "warn", "none"]);
		expect(chips[0].text()).toBe("Recipe · 6 ingredients · CHF 4.20 / portion");
		expect(chips[1].text()).toBe("3 ingredients to link");
		expect(chips[2].text()).toBe("No recipe");
	});

	it("opens the recipe of the dish whose chip is pressed", async () => {
		await open();
		await all("dish-recipe")[2].trigger("click");
		expect(get("recipe-sheet-stub").text()).toBe("TERRINE");
	});

	it("reads the chips again when the recipe was changed", async () => {
		await open();
		await all("dish-recipe")[0].trigger("click");
		wrapper.findComponent({ name: "RecipeSheetDialog" }).vm.$emit("changed");
		await flushPromises();
		expect(called("pos_next.api.menu_sheet.get_menu_overview")).toHaveLength(2);
	});

	it("wears no chip where the server refuses (NeoResto off, no right to read recipes)", async () => {
		answers["pos_next.api.menu_sheet.get_menu_overview"] = new Error("Not permitted");
		await open();
		expect(all("dish-recipe")).toHaveLength(0);
		expect(wrapper.find('[data-test="menu-shopping-open"]').exists()).toBe(false);
	});

	it("reads no recipe for a menu that is not written yet", async () => {
		answers["pos_next.api.restaurant.get_menus_to_edit"] = { menus: [], today: 1 };
		await open();
		expect(called("pos_next.api.menu_sheet.get_menu_overview")).toHaveLength(0);
		expect(all("dish-recipe")).toHaveLength(0);
	});
});

describe("the shopping of the menu", () => {
	it("opens for the guests of the service of the menu", async () => {
		await open();
		await get("menu-shopping-open").trigger("click");
		expect(get("menu-shopping-stub").text()).toBe("MENU-1 12");
	});

	it("waits until what was changed is saved, because the server works from the saved menu", async () => {
		await open();
		await get("menu-price").setValue("26");
		expect(get("menu-shopping-open").attributes("disabled")).toBeDefined();
	});
});

describe("a recipe that becomes a dish", () => {
	async function typeAMissingDish() {
		answers["pos_next.api.restaurant.search_menu_dishes"] = [];
		answers["pos_next.api.recipes.search_recipes"] = { recipes: [{ name: "RECIPE-9", recipe: "Risotto maison" }] };
		answers["pos_next.api.restaurant.get_card_families"] = [{ name: "Plats" }, { name: "Desserts" }];
		await open();
		await get("dish-search").setValue("risotto");
		await later();
		await flushPromises();
	}

	it("is offered when no article for sale matches what was typed", async () => {
		await typeAMissingDish();
		expect(get("dish-no-match").exists()).toBe(true);
		expect(get("dish-from-recipe").text()).toContain("Risotto maison");
		expect(called("pos_next.api.recipes.search_recipes")[0].params).toEqual({ query: "risotto", limit: 4 });
	});

	it("is not offered to a person who may not create articles", async () => {
		answers["pos_next.api.menu_sheet.get_menu_overview"] = () => ({ ...OVERVIEW, can: { create_dish: false } });
		await typeAMissingDish();
		expect(wrapper.find('[data-test="dish-from-recipe"]').exists()).toBe(false);
	});

	it("asks the family and the price, makes the dish, and puts it on the course", async () => {
		answers["pos_next.api.menu_sheet.sell_recipe"] = { dish: "RISOTTO-NEW", created: true, price: 24 };
		await typeAMissingDish();
		await get("dish-from-recipe-pick").trigger("click");
		await flushPromises();
		expect(get("dish-making-go").attributes("disabled")).toBeDefined();
		await get("dish-making-family").setValue("Plats");
		await get("dish-making-price").setValue("24,00");
		await get("dish-making-go").trigger("click");
		await flushPromises();
		expect(called("pos_next.api.menu_sheet.sell_recipe")[0].params).toEqual({
			recipe: "RECIPE-9",
			item_group: "Plats",
			price: 24,
		});
		expect(all("dish-row").map((row) => row.text())).toEqual(
			expect.arrayContaining([expect.stringContaining("Risotto maison")])
		);
		expect(toast.showSuccess).toHaveBeenCalledWith("The dish Risotto maison is made and follows its recipe.");
		// Not in the saved menu yet, so the overview does not know it: the chip must not say « No recipe »
		const made = all("dish-row").find((row) => row.text().includes("Risotto maison"));
		expect(made.find('[data-test="dish-recipe"]').text()).toBe("Follows its recipe · save to see the cost");
	});

	it("refuses a price that is not an amount before asking the server", async () => {
		await typeAMissingDish();
		await get("dish-from-recipe-pick").trigger("click");
		await flushPromises();
		await get("dish-making-family").setValue("Plats");
		await get("dish-making-price").setValue("cher");
		await get("dish-making-go").trigger("click");
		await flushPromises();
		expect(toast.showError).toHaveBeenCalledWith("The price is an amount of zero or more.");
		expect(called("pos_next.api.menu_sheet.sell_recipe")).toHaveLength(0);
	});

	it("says why when the server refuses the dish", async () => {
		answers["pos_next.api.menu_sheet.sell_recipe"] = new Error("A dish named «Risotto maison» already follows another recipe.");
		await typeAMissingDish();
		await get("dish-from-recipe-pick").trigger("click");
		await flushPromises();
		await get("dish-making-family").setValue("Plats");
		await get("dish-making-go").trigger("click");
		await flushPromises();
		expect(toast.showError).toHaveBeenCalledWith("The dish could not be made.");
	});
});
