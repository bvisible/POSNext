/**
 * //// Neoffice — added file (no upstream equivalent). The composing of a menu at the till (13.12.2026, layer 1 of the gastro menus): how many
 * //// guests, what each takes in each course, what keeps the menu from being added, the total, and the cart lines it becomes.
 */
import { describe, expect, it } from "vitest";
import {
	MOST_GUESTS,
	isComplete,
	linesOf,
	missingOf,
	needOf,
	servedToAll,
	setGuests,
	setSame,
	startCompose,
	supplementOf,
	supplementsOfGuest,
	togglePick,
	totalOf,
} from "../menuCompose";

const dish = (code, name) => ({ item: code, item_name: name, stock_uom: "Nos", item_uoms: [] });
const MENU = {
	name: "CHASSE",
	menu_name: "Menu Chasse",
	price: 98,
	courses: [
		{ course_name: "Amuse-bouche", choose: 1, items: [dish("TERRINE", "Terrine de gibier")] },
		{
			course_name: "Plat",
			choose: 1,
			items: [
				dish("SELLE", "Selle de chevreuil"),
				dish("CIVET", "Civet de cerf"),
				dish("FILET", "Filet de cerf"),
			],
		},
		{
			course_name: "Dessert",
			choose: 2,
			items: [
				dish("VACHERIN", "Vacherin"),
				dish("POIRE", "Poire pochée"),
				dish("TARTE", "Tarte"),
			],
		},
	],
};
const group = (guest) => `G${guest}`;

describe("what a guest takes in a course", () => {
	it("is one dish unless the menu says more, never more than the course holds", () => {
		expect(needOf(MENU.courses[1])).toBe(1);
		expect(needOf(MENU.courses[2])).toBe(2);
		expect(needOf({ choose: 5, items: [dish("A", "A"), dish("B", "B")] })).toBe(2);
		expect(needOf({ items: [dish("A", "A")] })).toBe(1);
	});

	it("is not asked when the course has one dish: it is served to everyone", () => {
		expect(servedToAll(MENU.courses[0])).toBe(true);
		expect(servedToAll(MENU.courses[1])).toBe(false);
	});
});

describe("a menu being composed", () => {
	it("starts with one guest and the courses served to everyone already filled", () => {
		const state = startCompose(MENU);
		expect(state.guests).toBe(1);
		expect(state.picks).toEqual([{ "Amuse-bouche": ["TERRINE"], Plat: [], Dessert: [] }]);
	});

	it("starts with the guests of the table when it has them", () => {
		expect(startCompose(MENU, 4).guests).toBe(4);
		expect(startCompose(MENU, 4).picks).toHaveLength(4);
		expect(startCompose(MENU, 0).guests).toBe(1);
		expect(startCompose(MENU, 500).guests).toBe(MOST_GUESTS);
		expect(startCompose(MENU, "x").guests).toBe(1);
	});

	it("takes one dish by a touch, a second touch on another dish changes it", () => {
		const state = startCompose(MENU);
		togglePick(state, MENU, 0, "Plat", "SELLE");
		expect(state.picks[0].Plat).toEqual(["SELLE"]);
		togglePick(state, MENU, 0, "Plat", "FILET");
		expect(state.picks[0].Plat).toEqual(["FILET"]);
		togglePick(state, MENU, 0, "Plat", "FILET");
		expect(state.picks[0].Plat).toEqual(["FILET"]);
	});

	it("takes two dishes of a course that asks for two, and a third touch replaces the oldest", () => {
		const state = startCompose(MENU);
		togglePick(state, MENU, 0, "Dessert", "VACHERIN");
		togglePick(state, MENU, 0, "Dessert", "POIRE");
		expect(state.picks[0].Dessert).toEqual(["VACHERIN", "POIRE"]);
		togglePick(state, MENU, 0, "Dessert", "VACHERIN");
		expect(state.picks[0].Dessert).toEqual(["POIRE"]);
		togglePick(state, MENU, 0, "Dessert", "TARTE");
		togglePick(state, MENU, 0, "Dessert", "VACHERIN");
		expect(state.picks[0].Dessert).toEqual(["TARTE", "VACHERIN"]);
	});

	it("leaves a course served to everyone alone, and a dish that is not in the course", () => {
		const state = startCompose(MENU);
		togglePick(state, MENU, 0, "Amuse-bouche", "TERRINE");
		expect(state.picks[0]["Amuse-bouche"]).toEqual(["TERRINE"]);
		togglePick(state, MENU, 0, "Plat", "NOPE");
		expect(state.picks[0].Plat).toEqual([]);
	});

	it("is complete when every guest has all the dishes of every course", () => {
		const state = startCompose(MENU);
		expect(isComplete(state, MENU)).toBe(false);
		expect(missingOf(state, MENU)).toEqual([
			{ guest: 0, course: "Plat" },
			{ guest: 0, course: "Dessert" },
		]);
		togglePick(state, MENU, 0, "Plat", "SELLE");
		togglePick(state, MENU, 0, "Dessert", "VACHERIN");
		expect(isComplete(state, MENU)).toBe(false);
		togglePick(state, MENU, 0, "Dessert", "POIRE");
		expect(isComplete(state, MENU)).toBe(true);
		expect(missingOf(state, MENU)).toEqual([]);
	});
});

describe("several guests", () => {
	it("share the choice of the first when they take the same, and each has his own when they do not", () => {
		const state = startCompose(MENU, 2);
		expect(state.same).toBe(true);
		togglePick(state, MENU, 0, "Plat", "SELLE");
		expect(state.picks[1].Plat).toEqual(["SELLE"]);
		setSame(state, MENU, false);
		togglePick(state, MENU, 1, "Plat", "CIVET");
		expect(state.picks[0].Plat).toEqual(["SELLE"]);
		expect(state.picks[1].Plat).toEqual(["CIVET"]);
	});

	it("start from the first guest's choices when they are added", () => {
		const state = startCompose(MENU, 1);
		togglePick(state, MENU, 0, "Plat", "FILET");
		setGuests(state, MENU, 3);
		expect(state.guests).toBe(3);
		expect(state.picks.map((p) => p.Plat)).toEqual([["FILET"], ["FILET"], ["FILET"]]);
		setGuests(state, MENU, 2);
		expect(state.picks).toHaveLength(2);
		setGuests(state, MENU, 0);
		expect(state.guests).toBe(1);
	});

	it("put one guest's choice on all when they take the same again", () => {
		const state = startCompose(MENU, 2);
		setSame(state, MENU, false);
		togglePick(state, MENU, 0, "Plat", "SELLE");
		togglePick(state, MENU, 1, "Plat", "CIVET");
		setSame(state, MENU, true);
		expect(state.picks[1].Plat).toEqual(["SELLE"]);
	});

	it("are not complete while one of them has a course to choose", () => {
		const state = startCompose(MENU, 2);
		setSame(state, MENU, false);
		for (const course of ["Plat"]) togglePick(state, MENU, 0, course, "SELLE");
		togglePick(state, MENU, 0, "Dessert", "VACHERIN");
		togglePick(state, MENU, 0, "Dessert", "POIRE");
		expect(isComplete(state, MENU)).toBe(false);
		expect(missingOf(state, MENU).map((m) => m.guest)).toEqual([1, 1]);
	});
});

describe("the total and the lines", () => {
	const done = (guests) => {
		const state = startCompose(MENU, guests);
		togglePick(state, MENU, 0, "Plat", "SELLE");
		togglePick(state, MENU, 0, "Dessert", "VACHERIN");
		togglePick(state, MENU, 0, "Dessert", "POIRE");
		return state;
	};

	it("is the price of the menu for each guest", () => {
		expect(totalOf(MENU, startCompose(MENU, 2))).toBe(196);
		expect(totalOf({ price: 5.55 }, { guests: 3 })).toBe(16.65);
	});

	it("becomes one line per dish, the first of each guest carrying the price of the menu", () => {
		const lines = linesOf(MENU, done(2), group);
		expect(lines.map((l) => [l.menu_group, l.item_code, l.price_override])).toEqual([
			["G1", "TERRINE", 98],
			["G1", "SELLE", 0],
			["G1", "VACHERIN", 0],
			["G1", "POIRE", 0],
			["G2", "TERRINE", 98],
			["G2", "SELLE", 0],
			["G2", "VACHERIN", 0],
			["G2", "POIRE", 0],
		]);
	});

	it("keeps the shape the till has always made for a menu line", () => {
		const [first] = linesOf(MENU, done(1), group);
		expect(first).toEqual({
			item_code: "TERRINE",
			item_name: "Terrine de gibier",
			stock_uom: "Nos",
			item_uoms: [],
			course_name: "Amuse-bouche",
			menu_name: "Menu Chasse",
			menu_price: 98,
			menu_group: "G1",
			is_menu_item: true,
			price_override: 98,
		});
	});

	it("is in the order of the menu: its courses, then the dishes in the order the course holds them", () => {
		const state = startCompose(MENU);
		togglePick(state, MENU, 0, "Plat", "FILET");
		togglePick(state, MENU, 0, "Dessert", "POIRE");
		togglePick(state, MENU, 0, "Dessert", "VACHERIN");
		expect(linesOf(MENU, state, group).map((l) => l.item_code)).toEqual([
			"TERRINE",
			"FILET",
			"VACHERIN",
			"POIRE",
		]);
	});
});

// //// Neoffice — layer 3 of the gastro menus (13.12.2026): a dish may cost more than the menu.
describe("the supplement of a dish", () => {
	const withSupplement = (code, supplement) => ({ item: code, item_name: code, supplement });
	const DEAR = {
		name: "DEAR",
		menu_name: "Menu Prix",
		price: 98,
		courses: [
			{
				course_name: "Amuse-bouche",
				choose: 1,
				items: [dish("TERRINE", "Terrine de gibier")],
			},
			{
				course_name: "Plat",
				choose: 1,
				items: [
					withSupplement("SELLE", 12),
					withSupplement("CIVET", 0),
					withSupplement("FILET", 20.5),
				],
			},
			{
				course_name: "Dessert",
				choose: 2,
				items: [
					withSupplement("VACHERIN", 0),
					withSupplement("POIRE", 3.1),
					withSupplement("TARTE", 0.2),
				],
			},
		],
	};
	const taken = (guests, choices) => {
		const state = startCompose(DEAR, guests);
		for (const [course, code] of choices) togglePick(state, DEAR, 0, course, code);
		return state;
	};

	it("is a number of zero or more to the cent, whatever the dish says", () => {
		expect(supplementOf({ supplement: 12 })).toBe(12);
		expect(supplementOf({ supplement: "7.5" })).toBe(7.5);
		for (const bad of [undefined, null, "", "much", -3, NaN, Infinity])
			expect(supplementOf({ supplement: bad })).toBe(0);
		expect(supplementOf({})).toBe(0);
	});

	it("adds up what the dishes a guest takes cost more", () => {
		const state = taken(1, [
			["Plat", "FILET"],
			["Dessert", "POIRE"],
			["Dessert", "TARTE"],
		]);
		expect(supplementsOfGuest(DEAR, state, 0)).toBe(23.8);
		expect(supplementsOfGuest(DEAR, taken(1, [["Plat", "CIVET"]]), 0)).toBe(0);
	});

	it("is on the total of the guests who take the dish, not on those who do not", () => {
		const state = taken(2, [["Plat", "SELLE"]]);
		setSame(state, DEAR, false);
		togglePick(state, DEAR, 1, "Plat", "CIVET");
		expect(totalOf(DEAR, state)).toBe(98 * 2 + 12);
		setSame(state, DEAR, true);
		expect(totalOf(DEAR, state)).toBe(98 * 2 + 12 * 2);
	});

	it("rides on the line of its dish, the price of the menu staying on the first line of the guest", () => {
		const state = taken(1, [
			["Plat", "FILET"],
			["Dessert", "POIRE"],
			["Dessert", "VACHERIN"],
		]);
		const lines = linesOf(DEAR, state, group);
		expect(lines.map((l) => [l.item_code, l.price_override, l.menu_supplement])).toEqual([
			["TERRINE", 98, undefined],
			["FILET", 20.5, 20.5],
			["VACHERIN", 0, undefined],
			["POIRE", 3.1, 3.1],
		]);
	});

	it("rides on the first line when the first dish is the dear one", () => {
		const dear = { ...DEAR, courses: DEAR.courses.slice(1) };
		const state = startCompose(dear);
		togglePick(state, dear, 0, "Plat", "SELLE");
		togglePick(state, dear, 0, "Dessert", "VACHERIN");
		togglePick(state, dear, 0, "Dessert", "TARTE");
		const [first] = linesOf(dear, state, group);
		expect([first.item_code, first.price_override, first.menu_supplement]).toEqual([
			"SELLE",
			110,
			12,
		]);
	});

	it("makes the lines of the lines of the whole table add up to the total", () => {
		const state = taken(3, [
			["Plat", "SELLE"],
			["Dessert", "POIRE"],
			["Dessert", "TARTE"],
		]);
		const sum = linesOf(DEAR, state, group).reduce(
			(total, line) => total + Math.round(line.price_override * 100),
			0
		);
		expect(sum / 100).toBe(totalOf(DEAR, state));
	});

	it("leaves a menu with no supplement exactly as it was: no field on the lines, the same total", () => {
		const plain = taken(1, [
			["Plat", "CIVET"],
			["Dessert", "VACHERIN"],
		]);
		setGuests(plain, DEAR, 1);
		const lines = linesOf(DEAR, plain, group);
		expect(lines.every((line) => !("menu_supplement" in line))).toBe(true);
		expect(totalOf(DEAR, plain)).toBe(98);
	});
});

// //// Neoffice — a dish that is alone in its course that day (the other dishes of the course are of other weekdays) is served to everyone: it carries no
// //// supplement (tester, 14.12.2026).
describe("the supplement of a dish nobody chooses", () => {
	const SOLE = {
		name: "SOLE",
		menu_name: "Menu Jour",
		price: 30,
		courses: [{ course_name: "Plat", choose: 1, items: [{ item: "ROTI", item_name: "Rôti", supplement: 5 }] }],
	};

	it("is not charged: two guests pay the price of the menu twice", () => {
		const state = startCompose(SOLE, 2);
		expect(totalOf(SOLE, state)).toBe(60);
		expect(supplementsOfGuest(SOLE, state, 0)).toBe(0);
	});

	it("is on no line", () => {
		const lines = linesOf(SOLE, startCompose(SOLE, 2), group);
		expect(lines.map((l) => [l.price_override, l.menu_supplement])).toEqual([
			[30, undefined],
			[30, undefined],
		]);
	});
});
