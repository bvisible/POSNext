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
