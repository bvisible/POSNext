/**
 * //// Neoffice — added file (no upstream equivalent). The recipe behind a dish, at the till (22.12.2026): a dish with no recipe offers a fiche of the free library, writing
 * //// one, or following one that exists; a recipe is read with its ingredients and the article each is bought as; the dish's allergens and the recipe's are one list, offered both
 * //// ways and applied only when the person says so; and what is sent is what is on the screen. The server is mocked.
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
vi.mock("@/utils/errorHandler", () => ({ parseError: (error) => ({ message: error.message }) }));

const { default: RecipeSheetDialog } = await import("../RecipeSheetDialog.vue");

const CATALOGUE = [
	{ name: "Gluten", badge_name: "Gluten", badge_type: "Allergen", icon: "gluten.svg", color: "#b45309" },
	{ name: "Milk", badge_name: "Milk", badge_type: "Allergen", icon: "milk.svg", color: "#2563eb" },
	{ name: "Vegan", badge_name: "Vegan", badge_type: "Dietary", icon: "vegan.svg", color: "#16a34a" },
];
const CAN = {
	write_recipe: true,
	create_recipe: true,
	write_dish: true,
	create_dish: true,
	manage_badges: true,
};
const WRITTEN = {
	name: "RECIPE-1",
	recipe: "Risotto aux cèpes",
	base_portions: 4,
	minutes: 35,
	steps: ["Suer l'oignon.", "Mouiller."],
	allergens: "Lait",
	vegetarian: true,
	status: "To review",
	cooked_and_tested: false,
	source: { origin: "Own" },
	dishes: [
		{ item: "RISOTTO", item_name: "Risotto aux cèpes" },
		{ item: "RISOTTO-2", item_name: "Risotto du jour" },
	],
	cost: { per_portion: 4.2, partial: false, missing: 0 },
	ingredients: [
		{ name: "Riz", qty: 320, unit: "g", without_quantity: false, item: "RIZ", item_name: "Riz arborio" },
		{ name: "Cèpes", qty: 200, unit: "g", without_quantity: false, item: null },
	],
};
const sheet = (more = {}) => ({
	dish: "RISOTTO",
	dish_name: "Risotto aux cèpes",
	item_group: "Plats",
	recipe: WRITTEN,
	badges: ["Milk"],
	spice_level: 0,
	catalogue: CATALOGUE,
	named_by_recipe: [],
	missing_in_recipe: [],
	start: { recipe_name: "Risotto aux cèpes", allergens: "", vegetarian: false },
	can: CAN,
	currency: "CHF",
	...more,
});
const FICHE = {
	id: "risotto-aux-cepes",
	title: "Risotto aux cèpes",
	subtitle: "Un classique",
	ingredients: 7,
	author: "Une cuisinière",
	state: "new",
};

let wrapper;
async function open(props = {}) {
	wrapper = mount(RecipeSheetDialog, {
		props: { dish: "RISOTTO", menuName: "Menu de la semaine", ...props },
		global: { mocks: { __: globalThis.__ } },
		attachTo: document.body,
	});
	await flushPromises();
	return wrapper;
}
const get = (name) => wrapper.get(`[data-test="${name}"]`);
const all = (name) => wrapper.findAll(`[data-test="${name}"]`);
const called = (method) => calls.filter((entry) => entry.method === method);

beforeEach(() => {
	calls.length = 0;
	for (const key of Object.keys(answers)) delete answers[key];
	toast.showSuccess.mockClear();
	toast.showError.mockClear();
	answers["pos_next.api.menu_sheet.get_dish_sheet"] = () => sheet();
	answers["pos_next.api.menu_sheet.save_dish_recipe"] = () => sheet();
	answers["pos_next.api.recipes.get_link_suggestions"] = {
		ingredients: [
			{ name: "Riz", item: "RIZ", suggestions: [] },
			{ name: "Cèpes", item: null, suggestions: [{ item: "CEPES-SEC", item_name: "Cèpes séchés" }] },
		],
	};
});
afterEach(() => wrapper?.unmount());

describe("the recipe of a dish that has one", () => {
	it("is read with its ingredients, the article of each, and what it costs", async () => {
		await open();
		expect(get("recipe-title").text()).toBe("Risotto aux cèpes");
		expect(all("ingredient-row")).toHaveLength(2);
		expect(get("ingredient-article").text()).toBe("Riz arborio");
		expect(get("recipe-cost").text()).toContain("4");
		expect(get("recipe-summary").text()).toContain("Risotto du jour");
		expect(get("recipe-steps").element.value).toBe("Suer l'oignon.\nMouiller.");
	});

	it("offers the article the server finds for an ingredient and links it only when the person picks it", async () => {
		await open();
		const suggest = get("ingredient-suggest");
		expect(suggest.text()).toBe("Cèpes séchés");
		await suggest.trigger("click");
		expect(all("ingredient-article")).toHaveLength(2);
		await get("recipe-save").trigger("click");
		await flushPromises();
		const sent = called("pos_next.api.menu_sheet.save_dish_recipe")[0].params;
		expect(sent.recipe.ingredients.map((row) => row.item)).toEqual(["RIZ", "CEPES-SEC"]);
	});

	it("looks for an article for an ingredient typed, and says when there is none", async () => {
		answers["pos_next.api.menu_sheet.get_article_suggestions"] = [];
		await open();
		await all("ingredient-find")[0].trigger("click");
		await flushPromises();
		expect(called("pos_next.api.menu_sheet.get_article_suggestions")[0].params).toEqual({ text: "Cèpes" });
		expect(toast.showError).toHaveBeenCalledWith("No article bought matches «Cèpes».");
	});

	it("writes what is on the screen, whole, and says the recipe is saved", async () => {
		await open();
		await get("recipe-portions").setValue("6");
		await get("recipe-steps").setValue("Suer.\nMouiller.\nServir.");
		await get("ingredient-add").trigger("click");
		await all("ingredient-name")[2].setValue("Parmesan");
		await all("ingredient-qty")[2].setValue("80");
		await all("ingredient-unit")[2].setValue("g");
		await get("recipe-save").trigger("click");
		await flushPromises();
		const sent = called("pos_next.api.menu_sheet.save_dish_recipe")[0].params;
		expect(sent.dish).toBe("RISOTTO");
		expect(sent.recipe.base_portions).toBe(6);
		expect(sent.recipe.steps).toBe("Suer.\nMouiller.\nServir.");
		expect(sent.recipe.ingredients[2]).toEqual({
			ingredient_name: "Parmesan",
			qty: 80,
			unit: "g",
			to_taste: 0,
			shelf: "",
			item: null,
		});
		expect(sent.recipe.recipe_name).toBeUndefined();
		expect(sent.badges).toBeUndefined();
		expect(toast.showSuccess).toHaveBeenCalledWith("Recipe saved");
	});

	it("refuses a quantity that is not a number before it leaves the screen", async () => {
		await open();
		await all("ingredient-qty")[0].setValue("beaucoup");
		expect(get("recipe-problem").text()).toBe("A quantity is a number of zero or more.");
		expect(get("recipe-save").attributes("disabled")).toBeDefined();
	});

	it("does not let a cashier who may only read save it", async () => {
		answers["pos_next.api.menu_sheet.get_dish_sheet"] = () => sheet({ can: { ...CAN, write_recipe: false } });
		await open();
		expect(get("recipe-save").attributes("disabled")).toBeDefined();
	});

	it("says the recipe could not be read and offers to try again", async () => {
		answers["pos_next.api.menu_sheet.get_dish_sheet"] = new Error("down");
		await open();
		expect(get("recipe-failed").text()).toContain("could not be read");
		answers["pos_next.api.menu_sheet.get_dish_sheet"] = () => sheet();
		await get("recipe-failed").find("button").trigger("click");
		await flushPromises();
		expect(get("recipe-edit").exists()).toBe(true);
	});
});

describe("what the dish and its recipe share", () => {
	it("shows the badges of the dish as the item sheet does, and sends them when they changed", async () => {
		await open();
		const badges = all("badge");
		expect(badges).toHaveLength(3);
		expect(badges[1].attributes("aria-pressed")).toBe("true");
		await badges[0].trigger("click");
		await all("spice")[2].trigger("click");
		await get("recipe-save").trigger("click");
		await flushPromises();
		const sent = called("pos_next.api.menu_sheet.save_dish_recipe")[0].params;
		expect(sent.badges.sort()).toEqual(["Gluten", "Milk"]);
		expect(sent.spice_level).toBe(2);
	});

	it("offers the allergens the recipe names to the dish, and adds them only on the click", async () => {
		answers["pos_next.api.menu_sheet.get_dish_sheet"] = () => sheet({ named_by_recipe: ["Gluten"] });
		await open();
		expect(get("badges-from-recipe").text()).toContain("Gluten");
		expect(all("badge")[0].attributes("aria-pressed")).toBe("false");
		await get("badges-take").trigger("click");
		expect(all("badge")[0].attributes("aria-pressed")).toBe("true");
		expect(wrapper.find('[data-test="badges-from-recipe"]').exists()).toBe(false);
	});

	it("offers the allergens the dish carries to the recipe, and writes them into its text on the click", async () => {
		answers["pos_next.api.menu_sheet.get_dish_sheet"] = () => sheet({ missing_in_recipe: ["Milk"] });
		await open();
		expect(get("badges-for-recipe").text()).toContain("Milk");
		await get("badges-name").trigger("click");
		expect(get("recipe-allergens").element.value).toBe("Lait, Milk");
		expect(wrapper.find('[data-test="badges-for-recipe"]').exists()).toBe(false);
	});

	it("leaves the badges alone for a person who may not manage the card", async () => {
		answers["pos_next.api.menu_sheet.get_dish_sheet"] = () => sheet({ can: { ...CAN, manage_badges: false } });
		await open();
		expect(all("badge")[0].attributes("disabled")).toBeDefined();
	});
});

describe("a dish with no recipe", () => {
	beforeEach(() => {
		answers["pos_next.api.menu_sheet.get_dish_sheet"] = () => sheet({ recipe: null });
		answers["pos_next.api.menu_sheet.get_library_fits"] = { fits: [FICHE], note: "Fiches libres, à relire." };
	});

	it("offers the fiches of the free library that fit its name", async () => {
		await open();
		expect(get("recipe-choose").exists()).toBe(true);
		expect(get("library-fiche").text()).toContain("Risotto aux cèpes");
		expect(get("library-fiche").text()).toContain("Une cuisinière");
		expect(get("recipe-choose").text()).toContain("Fiches libres, à relire.");
	});

	it("takes the fiche chosen, and shows the recipe it made", async () => {
		answers["pos_next.api.menu_sheet.adopt_fiche"] = () => sheet();
		await open();
		await get("library-take").trigger("click");
		await flushPromises();
		expect(called("pos_next.api.menu_sheet.adopt_fiche")[0].params).toEqual({
			dish: "RISOTTO",
			fiche: "risotto-aux-cepes",
		});
		expect(get("recipe-edit").exists()).toBe(true);
		expect(toast.showSuccess).toHaveBeenCalled();
	});

	it("says a fiche's name is taken instead of offering it", async () => {
		answers["pos_next.api.menu_sheet.get_library_fits"] = { fits: [{ ...FICHE, state: "name_taken" }], note: "" };
		await open();
		expect(wrapper.find('[data-test="library-take"]').exists()).toBe(false);
		expect(get("library-fiche").text()).toContain("A recipe has this name");
	});

	it("searches the whole library by the words typed", async () => {
		answers["pos_next.api.recipes.get_library"] = {
			recipes: [
				{ id: "a", title: "Soupe à l'oignon", family: "Soupes", state: "new", ingredients: 5 },
				{ id: "b", title: "Risotto safran", family: "Plats", state: "new", ingredients: 6 },
			],
		};
		await open();
		await get("library-search").setValue("soupe oignon");
		await new Promise((resolve) => setTimeout(resolve, 300));
		await flushPromises();
		const found = all("library-fiche");
		expect(found).toHaveLength(1);
		expect(found[0].text()).toContain("Soupe à l'oignon");
	});

	it("starts a new recipe in the dish's name and sends it under that name", async () => {
		answers["pos_next.api.menu_sheet.save_dish_recipe"] = () => sheet();
		await open();
		await get("recipe-write").trigger("click");
		await all("ingredient-name")[0].setValue("Riz");
		await all("ingredient-qty")[0].setValue("320");
		await all("ingredient-unit")[0].setValue("g");
		await get("recipe-save").trigger("click");
		await flushPromises();
		const sent = called("pos_next.api.menu_sheet.save_dish_recipe")[0].params;
		expect(sent.recipe.recipe_name).toBe("Risotto aux cèpes");
		expect(sent.recipe.ingredients).toHaveLength(1);
	});

	it("links a recipe the restaurant already has", async () => {
		answers["pos_next.api.recipes.search_recipes"] = { recipes: [{ name: "RECIPE-9", recipe: "Risotto maison" }] };
		answers["pos_next.api.recipes.set_dish_recipe"] = { ok: 1 };
		await open();
		await get("own-search").setValue("risotto");
		await new Promise((resolve) => setTimeout(resolve, 300));
		await flushPromises();
		answers["pos_next.api.menu_sheet.get_dish_sheet"] = () => sheet();
		await get("own-link").trigger("click");
		await flushPromises();
		expect(called("pos_next.api.recipes.set_dish_recipe")[0].params).toEqual({
			dish: "RISOTTO",
			recipe: "RECIPE-9",
		});
		expect(get("recipe-edit").exists()).toBe(true);
	});

	it("offers neither to write nor to take a fiche to a person who may not create recipes", async () => {
		answers["pos_next.api.menu_sheet.get_dish_sheet"] = () =>
			sheet({ recipe: null, can: { ...CAN, create_recipe: false } });
		await open();
		expect(get("recipe-write").attributes("disabled")).toBeDefined();
		expect(get("library-take").attributes("disabled")).toBeDefined();
	});
});

describe("leaving", () => {
	it("closes at once when nothing was changed", async () => {
		await open();
		await get("recipe-close").trigger("click");
		expect(wrapper.emitted("close")).toHaveLength(1);
	});

	it("asks before throwing away what was typed", async () => {
		const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
		await open();
		await get("recipe-steps").setValue("Autre chose.");
		await get("recipe-close").trigger("click");
		expect(ask).toHaveBeenCalled();
		expect(wrapper.emitted("close")).toBeUndefined();
		ask.mockReturnValue(true);
		await get("recipe-close").trigger("click");
		expect(wrapper.emitted("close")).toHaveLength(1);
		ask.mockRestore();
	});
});

describe("ordering what the recipe needs", () => {
	it("is offered only where the window around can order, and only for a dish that has a recipe", async () => {
		await open();
		expect(all("recipe-order")).toHaveLength(0);
		wrapper.unmount();
		await open({ orderable: true });
		expect(all("recipe-order")).toHaveLength(1);
		wrapper.unmount();
		answers["pos_next.api.menu_sheet.get_dish_sheet"] = () => sheet({ recipe: null });
		await open({ orderable: true });
		expect(all("recipe-order")).toHaveLength(0);
	});

	it("names the dish and the portions of its recipe, and waits for a change to be saved", async () => {
		await open({ orderable: true });
		await get("recipe-order").trigger("click");
		expect(wrapper.emitted("order")[0][0]).toEqual({ item: "RISOTTO", item_name: "Risotto aux cèpes", portions: 4 });
		await get("recipe-steps").setValue("Autre chose.");
		await get("recipe-order").trigger("click");
		expect(wrapper.emitted("order")).toHaveLength(1);
		expect(toast.showError).toHaveBeenCalledWith("Save the recipe first: what is ordered is what is saved.");
	});
});
