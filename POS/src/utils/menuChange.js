//// Neoffice — added file (no upstream equivalent). Another dish for a guest of a menu (gastro menus, layer 3b, 14.12.2026): what the card offers in its
//// place, and what it costs more. The menu says whether a dish may be changed (`dish_change`: not allowed, free, or at the difference of the card
//// prices); whatever it proposes, the waiter may change the amount or offer it. The window draws this; the rules are here.
import { groupsOfCard } from "@/utils/cardGroups";
import { lookingFor } from "@/utils/spellings";

export const NOT_ALLOWED = "Not allowed";
export const FREE = "Free";
export const AT_THE_DIFFERENCE = "At the difference";

/** Whether a guest of this menu may have another dish than those of its courses. */
export function changesDishes(menu) {
	return menu?.dish_change === FREE || menu?.dish_change === AT_THE_DIFFERENCE;
}

const centsOf = (amount) => Math.round(Number(amount || 0) * 100);

/** The dishes of the cards shown at the till, once each, under their category (or sub-category), in the order of the cards. */
export function dishesOfCards(cards) {
	const seen = new Set();
	const dishes = [];
	for (const card of cards || []) {
		for (const group of groupsOfCard(card.items || [])) {
			for (const row of group.items) {
				if (row.item_type !== "Item" || !row.item || seen.has(row.item)) continue;
				seen.add(row.item);
				dishes.push({
					category: group.subcategory || group.category || "",
					item: row.item,
					item_name: row.item_name || row.label || row.item,
					price: Number(row.price || row.default_price || 0),
					stock_uom: row.stock_uom,
					item_uoms: row.item_uoms,
					// A template cannot be sold as it is
					...(row.has_variants ? { has_variants: true } : {}),
				});
			}
		}
	}
	return dishes;
}

/** What the card asks for a dish of a menu: the price of its card line, else the price of the article (`dish.price`, read with the menus); 0 when nothing says. */
export function cardPriceOf(cardDishes, dish) {
	const row = (cardDishes || []).find((entry) => entry.item === dish?.item);
	return Number(row?.price || dish?.price || 0);
}

/** At the difference of the card prices, one of the two prices is missing: there is no difference to make. */
export function noPriceToCompare(menu, { replacedPrice, newPrice }) {
	return menu?.dish_change === AT_THE_DIFFERENCE && (!(replacedPrice > 0) || !(newPrice > 0));
}

/**
 * What another dish costs more than the menu. At the difference of the card prices: the menu covers what the replaced dish costs on the card less its
 * own supplement, and the new dish pays what goes beyond; never less than zero (a menu never goes down). A free change asks nothing.
 * Where a price is not known, what the replaced dish cost more stays.
 */
export function supplementOfChange(menu, { replacedPrice, replacedSupplement, newPrice }) {
	if (menu?.dish_change === FREE) return 0;
	if (!(replacedPrice > 0) || !(newPrice > 0)) return centsOf(replacedSupplement) / 100;
	const covered = Math.max(0, centsOf(replacedPrice) - centsOf(replacedSupplement));
	return Math.max(0, centsOf(newPrice) - covered) / 100;
}

/**
 * The dishes offered in place of one, in groups [{ category, dishes }]: the category of the replaced dish first, without the dishes the course already
 * holds nor the articles with variants (the till could not send one), and only those whose name holds what is typed.
 */
export function dishesInPlaceOf(cardDishes, { course, replaced, query = "" }) {
	const held = new Set((course?.items || []).map((dish) => dish.item));
	const home = (cardDishes || []).find((dish) => dish.item === replaced?.item)?.category;
	//// Neoffice — a word in every way it is written (« roe » finds « Rœsti », utils/spellings.js), asked on 25.12.2026
	const { finds } = lookingFor(query);
	const groups = new Map();
	for (const dish of cardDishes || []) {
		if (held.has(dish.item) || dish.has_variants) continue;
		if (!finds(dish.item_name)) continue;
		if (!groups.has(dish.category)) groups.set(dish.category, []);
		groups.get(dish.category).push(dish);
	}
	return [...groups]
		.sort(([a], [b]) => Number(b === home) - Number(a === home))
		.map(([category, dishes]) => ({ category, dishes }));
}
