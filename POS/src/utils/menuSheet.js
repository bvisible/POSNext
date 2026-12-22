//// Neoffice — added file (no upstream equivalent). The rules of the recipe behind a dish, as the till shows them (22.12.2026): the chip a dish
//// wears in the menu editor, the recipe as the drawer holds it while it is changed, and what is sent to the server. The server checks all of it
//// (pos_next/restaurant/menu_sheet.py); this is the quick answer on the screen and the shape of what is sent.

export const MOST_INGREDIENTS = 200;
export const SPICE_LEVELS = [0, 1, 2, 3];
const STATES = ["Draft", "To review", "Validated"];

const plural = (count, one, other) => (count === 1 ? __(one) : __(other, [count]));

/**
 * What a dish of a menu says about its recipe: a tone (`ok` green, `warn` amber, `none` dashed) and the words.
 * `recipe` is what the menu overview says of the dish (null when it follows none); `money` writes an amount.
 */
export function chipOf(recipe, money) {
	if (!recipe) return { tone: "none", text: __("No recipe") };
	if (recipe.chip === "priced") {
		return {
			tone: "ok",
			text: [
				plural(recipe.ingredients, "Recipe · 1 ingredient", "Recipe · {0} ingredients"),
				__("{0} / portion", [money(recipe.cost.per_portion)]),
			].join(" · "),
		};
	}
	if (recipe.chip === "unpriced") {
		const missing = Math.max(1, recipe.cost?.missing ?? 1);
		return {
			tone: "warn",
			text: plural(missing, "1 ingredient without a price", "{0} ingredients without a price"),
		};
	}
	if (recipe.chip === "unlinked") {
		const open = Math.max(1, recipe.ingredients - recipe.linked);
		return { tone: "warn", text: plural(open, "1 ingredient to link", "{0} ingredients to link") };
	}
	return { tone: "warn", text: __("Empty recipe") };
}

/** A blank ingredient row. */
export function blankRow() {
	return { name: "", qty: "", unit: "", to_taste: 0, shelf: "", item: "", item_name: "" };
}

/** The recipe of a dish as the drawer holds it: the server's sheet turned into fields that can be typed in. */
export function stateOf(sheet) {
	const recipe = sheet.recipe;
	return {
		recipe_name: recipe ? recipe.recipe : sheet.start.recipe_name,
		base_portions: recipe ? recipe.base_portions : 4,
		total_minutes: recipe?.minutes || "",
		steps: recipe ? recipe.steps.join("\n") : "",
		allergens: recipe ? recipe.allergens || "" : sheet.start.allergens,
		vegetarian: recipe ? !!recipe.vegetarian : !!sheet.start.vegetarian,
		status: recipe ? recipe.status : "Draft",
		tested: recipe ? !!recipe.cooked_and_tested : false,
		rows: recipe?.ingredients?.length
			? recipe.ingredients.map((row) => ({
					name: row.name,
					qty: row.qty ?? "",
					unit: row.unit || "",
					to_taste: row.without_quantity ? 1 : 0,
					shelf: row.shelf || "",
					item: row.item || "",
					item_name: row.item_name || "",
				}))
			: [blankRow()],
		badges: [...(sheet.badges || [])],
		spice: sheet.spice_level || 0,
	};
}

/** `true` when the badges (or the spice) typed are not those the dish carries. */
export function badgesChanged(state, sheet) {
	const asked = [...state.badges].sort().join("|");
	const carried = [...(sheet.badges || [])].sort().join("|");
	return asked !== carried || (state.spice || 0) !== (sheet.spice_level || 0);
}

/** A badge put on or taken off a list of badge names, the list itself left as it was. */
export function toggled(names, name) {
	return names.includes(name) ? names.filter((n) => n !== name) : [...names, name];
}

/** What the recipe of a dish is checked for before it is sent: a word for the first problem, or "" when it can go. */
export function problemOf(state, creating) {
	if (creating && !String(state.recipe_name || "").trim()) return "name";
	const portions = Number(state.base_portions);
	if (!Number.isInteger(portions) || portions < 1) return "portions";
	const rows = state.rows.filter((row) => String(row.name || "").trim());
	if (rows.length > MOST_INGREDIENTS) return "many";
	for (const row of rows) {
		const qty = row.qty === "" || row.qty == null ? 0 : Number(String(row.qty).replace(",", "."));
		if (Number.isNaN(qty) || qty < 0) return "quantity";
	}
	return "";
}

/** The call that writes the recipe: the recipe's fields, and the badges only when they changed (writing them asks the right to manage the card). */
export function payloadOf(state, sheet) {
	const creating = !sheet.recipe;
	const recipe = {
		base_portions: Number(state.base_portions) || 4,
		total_minutes: Number(state.total_minutes) || 0,
		steps: state.steps,
		allergens: state.allergens,
		vegetarian: state.vegetarian ? 1 : 0,
		status: state.status,
		culinary_status: state.tested ? "Tested" : "Not tested",
		ingredients: state.rows
			.filter((row) => String(row.name || "").trim())
			.map((row) => ({
				ingredient_name: String(row.name).trim(),
				qty: row.qty === "" || row.qty == null ? 0 : Number(String(row.qty).replace(",", ".")),
				unit: row.unit,
				to_taste: row.to_taste ? 1 : 0,
				shelf: row.shelf,
				item: row.item || null,
			})),
	};
	if (creating) recipe.recipe_name = String(state.recipe_name).trim();
	const args = { dish: sheet.dish, recipe };
	if (sheet.can?.manage_badges && badgesChanged(state, sheet)) {
		args.badges = state.badges;
		args.spice_level = state.spice;
	}
	return args;
}

/** The words of a recipe state, in the language of the till. */
export function stateLabel(status) {
	return { Draft: __("Draft"), "To review": __("To review"), Validated: __("Validated") }[status] || status;
}

export const RECIPE_STATES = STATES;

/** The shopping of a menu, as the dialog holds it: the portions typed for a dish, by its code. Typing nothing asks the server's share. */
export function portionsAsked(typed) {
	const out = {};
	for (const [item, value] of Object.entries(typed || {})) {
		const portions = Number(String(value).replace(",", "."));
		if (Number.isFinite(portions) && portions > 0) out[item] = portions;
	}
	return out;
}
