/**
 * //// Neoffice — added file (no upstream equivalent). Another dish for a guest of a menu (layer 3b, 14.12.2026): the dishes of the cards offered in
 * //// its place, what it costs more, what the guest then pays and what the kitchen reads.
 */
import { describe, expect, it } from "vitest";
import {
	AT_THE_DIFFERENCE,
	FREE,
	changesDishes,
	cardPriceOf,
	dishesInPlaceOf,
	dishesOfCards,
	supplementOfChange,
} from "../menuChange";
import {
	linesOf,
	setChange,
	setGuests,
	setSame,
	startCompose,
	togglePick,
	totalOf,
} from "../menuCompose";
import { menuItemToCartItem } from "../cartLineUnits";

globalThis.__ = (s, args) => (args ? s.replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s);

const dish = (item, item_name, extra = {}) => ({
	item,
	item_name,
	stock_uom: "Nos",
	item_uoms: [],
	...extra,
});
const MENU = {
	name: "GASTRO",
	menu_name: "Gastro",
	price: 45,
	dish_change: AT_THE_DIFFERENCE,
	courses: [
		{
			course_name: "Plat",
			choose: 1,
			items: [
				dish("ROTI", "Rôti", { price: 24 }),
				dish("POISSON", "Poisson", { price: 31, supplement: 8.5 }),
			],
		},
		{ course_name: "Dessert", choose: 1, items: [dish("TARTE", "Tarte", { price: 9 })] },
	],
};
const row = (item, item_name, price) => ({
	item_type: "Item",
	item,
	item_name,
	price,
	stock_uom: "Nos",
	item_uoms: [],
});
const CARDS = [
	{
		items: [
			{ item_type: "Category", label: "Entrées" },
			row("SOUPE", "Soupe", 9.5),
			{ item_type: "Category", label: "Plats" },
			row("ROTI", "Rôti", 24),
			row("ENTRECOTE", "Entrecôte", 30),
			{ item_type: "Menu", menu: "GASTRO" },
		],
	},
	// The same dish on a second card is offered once
	{
		items: [
			row("ENTRECOTE", "Entrecôte", 32),
			{ ...row("GLACE", "Glace", 0), default_price: 7 },
		],
	},
];
const ENTRECOTE = dish("ENTRECOTE", "Entrecôte", { price: 30 });

describe("the dishes a guest may have instead", () => {
	it("are those of the cards, once each, with their price", () => {
		expect(dishesOfCards(CARDS).map((d) => [d.category, d.item, d.price])).toEqual([
			["Entrées", "SOUPE", 9.5],
			["Plats", "ROTI", 24],
			["Plats", "ENTRECOTE", 30],
			["", "GLACE", 7],
		]);
	});

	it("come with the category of the replaced dish first, without the dishes the course already holds", () => {
		const groups = dishesInPlaceOf(dishesOfCards(CARDS), {
			course: MENU.courses[0],
			replaced: MENU.courses[0].items[0],
		});
		expect(groups.map((g) => [g.category, g.dishes.map((d) => d.item)])).toEqual([
			["Plats", ["ENTRECOTE"]],
			["Entrées", ["SOUPE"]],
			["", ["GLACE"]],
		]);
	});

	it("are those whose name holds what is typed", () => {
		const groups = dishesInPlaceOf(dishesOfCards(CARDS), {
			course: MENU.courses[0],
			replaced: MENU.courses[0].items[0],
			query: " sou ",
		});
		expect(groups.flatMap((g) => g.dishes.map((d) => d.item))).toEqual(["SOUPE"]);
	});

	it("are offered only by a menu that says so", () => {
		expect(changesDishes(MENU)).toBe(true);
		expect(changesDishes({ dish_change: FREE })).toBe(true);
		expect(changesDishes({ dish_change: "Not allowed" })).toBe(false);
		expect(changesDishes({})).toBe(false);
	});

	it("take the price of their card line, else the price of the article", () => {
		const cards = dishesOfCards(CARDS);
		expect(cardPriceOf(cards, { item: "ENTRECOTE", price: 99 })).toBe(30);
		expect(cardPriceOf(cards, { item: "POISSON", price: 31 })).toBe(31);
		expect(cardPriceOf(cards, { item: "NOWHERE" })).toBe(0);
	});
});

describe("what another dish costs more", () => {
	const of = (replacedPrice, replacedSupplement, newPrice, menu = MENU) =>
		supplementOfChange(menu, { replacedPrice, replacedSupplement, newPrice });

	it("is the difference of the card prices, and never less than nothing", () => {
		expect(of(24, 0, 30)).toBe(6);
		expect(of(24, 0, 9.5)).toBe(0);
		expect(of(24.1, 0, 30.3)).toBe(6.2);
	});

	it("counts what the menu already covered of a dish with a supplement", () => {
		// Poisson costs 31 on the card and 8.50 more in the menu: the menu covers 22.50 of a plat
		expect(of(31, 8.5, 30)).toBe(7.5);
		expect(of(31, 8.5, 31)).toBe(8.5);
		expect(of(31, 8.5, 9.5)).toBe(0);
	});

	it("is nothing where the change is free", () => {
		expect(of(24, 0, 30, { dish_change: FREE })).toBe(0);
		expect(of(31, 8.5, 40, { dish_change: FREE })).toBe(0);
	});

	it("stays what the replaced dish cost more where a price is not known", () => {
		expect(of(0, 8.5, 30)).toBe(8.5);
		expect(of(24, 0, 0)).toBe(0);
	});
});

describe("a menu with a changed dish", () => {
	const composed = (guests = 2) => {
		const state = startCompose(MENU, guests);
		togglePick(state, MENU, 0, "Plat", "ROTI");
		return state;
	};

	it("charges the agreed amount and hands the new dish to the cart, with what the kitchen reads", () => {
		const state = composed(1);
		setChange(state, 0, "Plat", "ROTI", { to: ENTRECOTE, supplement: 6, note: "saignant" });
		expect(totalOf(MENU, state)).toBe(51);
		const [plat, dessert] = linesOf(MENU, state, () => "g1");
		expect(plat).toMatchObject({
			item_code: "ENTRECOTE",
			price_override: 51,
			menu_supplement: 6,
			replaces: "Rôti",
			kitchen_note: "saignant",
		});
		expect(dessert).toMatchObject({ item_code: "TARTE", price_override: 0 });
		expect(menuItemToCartItem(plat).posa_special_instructions).toBe(
			"[Gastro] Plat · instead of Rôti · saignant"
		);
		expect(menuItemToCartItem(dessert).posa_special_instructions).toBe("[Gastro] Dessert");
	});

	it("can offer the supplement the menu says", () => {
		const state = startCompose(MENU, 1);
		togglePick(state, MENU, 0, "Plat", "POISSON");
		expect(totalOf(MENU, state)).toBe(53.5);
		setChange(state, 0, "Plat", "POISSON", { supplement: 0 });
		expect(totalOf(MENU, state)).toBe(45);
		const [plat] = linesOf(MENU, state, () => "g1");
		expect(plat.price_override).toBe(45);
		expect(plat.menu_supplement).toBeUndefined();
		expect(plat.replaces).toBeUndefined();
	});

	it("is the same for everyone while the guests take the same, and for one guest when they do not", () => {
		const state = composed(2);
		setChange(state, 0, "Plat", "ROTI", { to: ENTRECOTE, supplement: 6 });
		expect(totalOf(MENU, state)).toBe(102);
		setSame(state, MENU, false);
		setChange(state, 1, "Plat", "ROTI", null);
		expect(totalOf(MENU, state)).toBe(96);
		expect(
			linesOf(MENU, state, (n) => `g${n}`).filter((l) => l.item_code === "ENTRECOTE")
		).toHaveLength(1);
	});

	it("is given to a guest added while they take the same", () => {
		const state = composed(1);
		setChange(state, 0, "Plat", "ROTI", { to: ENTRECOTE, supplement: 6 });
		setGuests(state, MENU, 3);
		expect(totalOf(MENU, state)).toBe(153);
	});

	it("is dropped with the dish it changed", () => {
		const state = composed(1);
		setChange(state, 0, "Plat", "ROTI", { to: ENTRECOTE, supplement: 6 });
		togglePick(state, MENU, 0, "Plat", "POISSON");
		togglePick(state, MENU, 0, "Plat", "ROTI");
		expect(totalOf(MENU, state)).toBe(45);
		expect(linesOf(MENU, state, () => "g1")[0].item_code).toBe("ROTI");
	});
});
