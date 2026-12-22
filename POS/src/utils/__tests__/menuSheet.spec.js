/**
 * //// Neoffice — added file (no upstream equivalent). The rules of the recipe behind a dish at the till (22.12.2026): the chip a dish wears, the recipe as the
 * //// drawer holds it, what is sent to the server and what is refused on the screen first.
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (text, replace) =>
		replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text;
});

const {
	badgesChanged,
	blankRow,
	chipOf,
	payloadOf,
	portionsAsked,
	problemOf,
	stateOf,
	toggled,
} = await import("../menuSheet");

const money = (amount) => `CHF ${Number(amount).toFixed(2)}`;
const SHEET = {
	dish: "RISOTTO",
	dish_name: "Risotto aux cèpes",
	badges: ["Milk"],
	spice_level: 0,
	can: { manage_badges: true },
	start: { recipe_name: "Risotto aux cèpes", allergens: "Au moins : Lait", vegetarian: true },
	recipe: null,
};
const RECIPE = {
	recipe: "Risotto aux cèpes",
	base_portions: 4,
	minutes: 35,
	steps: ["Suer l'oignon.", "Mouiller."],
	allergens: "Lait",
	vegetarian: true,
	status: "Draft",
	cooked_and_tested: false,
	ingredients: [
		{ name: "Riz", qty: 320, unit: "g", without_quantity: false, item: "RIZ", item_name: "Riz arborio" },
		{ name: "Sel", qty: null, unit: null, without_quantity: true, item: null },
	],
};

describe("the chip of a dish", () => {
	it("says there is no recipe", () => {
		expect(chipOf(null, money)).toEqual({ tone: "none", text: "No recipe" });
	});
	it("says the cost per portion when the recipe is written and priced", () => {
		const chip = chipOf({ chip: "priced", ingredients: 6, linked: 6, cost: { per_portion: 4.2 } }, money);
		expect(chip.tone).toBe("ok");
		expect(chip.text).toBe("Recipe · 6 ingredients · CHF 4.20 / portion");
	});
	it("says how many ingredients have no price, at least one", () => {
		expect(chipOf({ chip: "unpriced", ingredients: 6, linked: 6, cost: { missing: 2 } }, money)).toEqual({
			tone: "warn",
			text: "2 ingredients without a price",
		});
		expect(chipOf({ chip: "unpriced", ingredients: 6, linked: 6, cost: { missing: 0 } }, money).text).toBe(
			"1 ingredient without a price"
		);
	});
	it("says how many ingredients are still to link", () => {
		expect(chipOf({ chip: "unlinked", ingredients: 5, linked: 2 }, money).text).toBe("3 ingredients to link");
	});
	it("says an empty recipe is empty", () => {
		expect(chipOf({ chip: "empty", ingredients: 0, linked: 0 }, money)).toEqual({
			tone: "warn",
			text: "Empty recipe",
		});
	});
});

describe("the recipe as the drawer holds it", () => {
	it("starts a dish with no recipe from its name and what it carries", () => {
		const state = stateOf(SHEET);
		expect(state.recipe_name).toBe("Risotto aux cèpes");
		expect(state.allergens).toBe("Au moins : Lait");
		expect(state.vegetarian).toBe(true);
		expect(state.rows).toEqual([blankRow()]);
		expect(state.badges).toEqual(["Milk"]);
	});
	it("holds the ingredients of a recipe that is written, a row to taste included", () => {
		const state = stateOf({ ...SHEET, recipe: RECIPE });
		expect(state.rows).toHaveLength(2);
		expect(state.rows[0]).toMatchObject({ name: "Riz", qty: 320, unit: "g", item: "RIZ", to_taste: 0 });
		expect(state.rows[1]).toMatchObject({ name: "Sel", qty: "", to_taste: 1, item: "" });
		expect(state.steps).toBe("Suer l'oignon.\nMouiller.");
		expect(state.total_minutes).toBe(35);
	});
	it("puts or takes a badge, the list it was given left as it was", () => {
		const names = ["Milk"];
		expect(toggled(names, "Gluten")).toEqual(["Milk", "Gluten"]);
		expect(toggled(names, "Milk")).toEqual([]);
		expect(names).toEqual(["Milk"]);
	});
	it("knows when the badges asked are not those the dish carries", () => {
		const state = stateOf(SHEET);
		expect(badgesChanged(state, SHEET)).toBe(false);
		state.badges.push("Gluten");
		expect(badgesChanged(state, SHEET)).toBe(true);
		state.badges.pop();
		state.spice = 2;
		expect(badgesChanged(state, SHEET)).toBe(true);
	});
});

describe("what is checked before the recipe goes", () => {
	it("refuses a recipe with no name when it is a new one", () => {
		const state = stateOf(SHEET);
		state.recipe_name = "  ";
		expect(problemOf(state, true)).toBe("name");
		expect(problemOf(state, false)).toBe("");
	});
	it("refuses portions that are not a whole number of one or more", () => {
		const state = stateOf(SHEET);
		state.base_portions = 0;
		expect(problemOf(state, true)).toBe("portions");
		state.base_portions = 2.5;
		expect(problemOf(state, true)).toBe("portions");
	});
	it("refuses a quantity that is not a number of zero or more, a comma let through", () => {
		const state = stateOf({ ...SHEET, recipe: RECIPE });
		state.rows[0].qty = "2,5";
		expect(problemOf(state, false)).toBe("");
		state.rows[0].qty = "-1";
		expect(problemOf(state, false)).toBe("quantity");
		state.rows[0].qty = "beaucoup";
		expect(problemOf(state, false)).toBe("quantity");
	});
});

describe("what is sent", () => {
	it("sends a new recipe under the dish's name, with no row that has no name", () => {
		const state = stateOf(SHEET);
		state.rows = [{ ...blankRow(), name: " Riz ", qty: "320", unit: "g", item: "RIZ" }, blankRow()];
		const args = payloadOf(state, SHEET);
		expect(args.dish).toBe("RISOTTO");
		expect(args.recipe.recipe_name).toBe("Risotto aux cèpes");
		expect(args.recipe.ingredients).toEqual([
			{ ingredient_name: "Riz", qty: 320, unit: "g", to_taste: 0, shelf: "", item: "RIZ" },
		]);
		expect(args.badges).toBeUndefined();
	});
	it("does not name a recipe that is written already, and says the badges only when they changed", () => {
		const sheet = { ...SHEET, recipe: RECIPE };
		const state = stateOf(sheet);
		state.badges = ["Milk", "Gluten"];
		state.spice = 1;
		const args = payloadOf(state, sheet);
		expect(args.recipe.recipe_name).toBeUndefined();
		expect(args.badges).toEqual(["Milk", "Gluten"]);
		expect(args.spice_level).toBe(1);
	});
	it("leaves the badges alone for a person who may not manage them", () => {
		const sheet = { ...SHEET, can: { manage_badges: false } };
		const state = stateOf(sheet);
		state.badges = ["Gluten"];
		expect(payloadOf(state, sheet).badges).toBeUndefined();
	});
	it("sends the portions typed for a dish, and none that is empty or not above zero", () => {
		expect(portionsAsked({ SOUP: "7", SALAD: "", ROAST: "0", CAKE: "2,5", ODD: "x" })).toEqual({
			SOUP: 7,
			CAKE: 2.5,
		});
	});
});
