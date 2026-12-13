/**
 * //// Neoffice — added file (no upstream equivalent). The rules of the menu editor of the till (13.12.2026): the days of a dish, the courses,
 * //// and what keeps a menu from being saved.
 */
import { describe, expect, it } from "vitest";
import {
	MOST_COURSES,
	addCourse,
	addDish,
	draftOf,
	isChanged,
	moveCourse,
	normalDays,
	offeredEveryDay,
	offeredOn,
	payloadOf,
	problemOf,
	removeCourse,
	removeDish,
	toggleDay,
} from "../menuEditor";

const MENU = {
	name: "MENU-1",
	menu_name: "Menu du jour",
	price: 24.5,
	description: "",
	is_active: 1,
	available_from: null,
	available_to: null,
	courses: [
		{
			course_name: "Entrée",
			items: [
				{ item: "SOUP", item_name: "Soupe", days: [1] },
				{ item: "SALAD", item_name: "Salade", days: [2] },
			],
		},
		{ course_name: "Plat", items: [{ item: "ROAST", item_name: "Rôti", days: [] }] },
	],
};

describe("the days of a dish", () => {
	it("are every day when none is named, and when all seven are", () => {
		expect(offeredEveryDay([])).toBe(true);
		expect(offeredEveryDay([1, 2, 3, 4, 5, 6, 7])).toBe(true);
		expect(offeredEveryDay([1, 5])).toBe(false);
		expect(normalDays([1, 2, 3, 4, 5, 6, 7])).toEqual([]);
	});

	it("are sorted, without a repeat or a day that is none", () => {
		expect(normalDays([5, 1, 1, 0, 8, 3])).toEqual([1, 3, 5]);
	});

	it("say on which day a dish is offered", () => {
		expect(offeredOn([], 4)).toBe(true);
		expect(offeredOn([1, 4], 4)).toBe(true);
		expect(offeredOn([1, 4], 5)).toBe(false);
	});

	it("are lit and put out one at a time", () => {
		expect(toggleDay([], 3)).toEqual([3]);
		expect(toggleDay([3], 1)).toEqual([1, 3]);
		expect(toggleDay([1, 3], 3)).toEqual([1]);
		expect(toggleDay([1], 1)).toEqual([]);
	});
});

describe("a draft menu", () => {
	it("is a copy of the menu that is read, so that changing it changes nothing of what the server said", () => {
		const draft = draftOf(MENU);
		draft.courses[0].items[0].days.push(3);
		expect(MENU.courses[0].items[0].days).toEqual([1]);
	});

	it("starts empty and on for a new menu (the till offers what its manager just made)", () => {
		const draft = draftOf(null);
		expect(draft).toMatchObject({
			name: null,
			menu_name: "",
			price: "",
			is_active: true,
			courses: [],
		});
	});

	it("is sent to the server with every day list normalised and nothing that is only the screen's", () => {
		const draft = draftOf(MENU);
		draft.courses[1].items[0].days = [7, 6, 5, 4, 3, 2, 1];
		const sent = payloadOf(draft);
		expect(sent.courses[1].items[0]).toEqual({ item: "ROAST", days: [] });
		expect(sent.courses[0].items[1]).toEqual({ item: "SALAD", days: [2] });
		expect(sent).toMatchObject({
			name: "MENU-1",
			price: 24.5,
			is_active: 1,
			available_from: null,
		});
	});

	it("is changed only when something is", () => {
		const draft = draftOf(MENU);
		expect(isChanged(draft, MENU)).toBe(false);
		draft.courses[0].items[0].days = [1, 2];
		expect(isChanged(draft, MENU)).toBe(true);
	});

	it("carries the card tick: read from the menu, sent as 1 or 0", () => {
		expect(draftOf({ ...MENU, on_card: true }).on_card).toBe(true);
		expect(draftOf(MENU).on_card).toBe(false);
		expect(payloadOf(draftOf({ ...MENU, on_card: true })).on_card).toBe(1);
		expect(payloadOf(draftOf(MENU)).on_card).toBe(0);
	});

	it("does not count the tick of a new menu on the card being edited as a change, but unticking it", () => {
		const draft = draftOf(null);
		draft.on_card = true;
		expect(isChanged(draft, null, true)).toBe(false);
		draft.on_card = false;
		expect(isChanged(draft, null, true)).toBe(true);
	});

	it("is changed as soon as a new menu is given a name", () => {
		const draft = draftOf(null);
		expect(isChanged(draft, null)).toBe(false);
		draft.menu_name = "Menu";
		expect(isChanged(draft, null)).toBe(true);
	});
});

describe("the courses of a draft", () => {
	it("are added up to the most a menu holds", () => {
		const draft = draftOf(null);
		for (let n = 0; n < MOST_COURSES; n += 1) expect(addCourse(draft)).toBe(true);
		expect(addCourse(draft)).toBe(false);
		expect(draft.courses).toHaveLength(MOST_COURSES);
	});

	it("are moved up and down, never off the ends", () => {
		const draft = draftOf(MENU);
		expect(moveCourse(draft, 0, -1)).toBe(false);
		expect(moveCourse(draft, 1, 1)).toBe(false);
		expect(moveCourse(draft, 1, -1)).toBe(true);
		expect(draft.courses.map((c) => c.course_name)).toEqual(["Plat", "Entrée"]);
	});

	it("are removed with their dishes", () => {
		const draft = draftOf(MENU);
		removeCourse(draft, 0);
		expect(draft.courses.map((c) => c.course_name)).toEqual(["Plat"]);
	});

	it("take a dish once, with no day, and give it back", () => {
		const draft = draftOf(MENU);
		const course = draft.courses[1];
		expect(addDish(course, { item: "CAKE", item_name: "Gâteau" })).toBe(true);
		expect(addDish(course, { item: "CAKE", item_name: "Gâteau" })).toBe(false);
		expect(course.items[1]).toEqual({ item: "CAKE", item_name: "Gâteau", days: [] });
		removeDish(course, 1);
		expect(course.items).toHaveLength(1);
	});
});

describe("what keeps a menu from being saved", () => {
	const problem = (change) => {
		const draft = draftOf(MENU);
		change(draft);
		return problemOf(draft);
	};

	it("is nothing for a menu that is whole", () => {
		expect(problemOf(draftOf(MENU))).toBeNull();
	});

	it("is a missing name, a price that is not above zero, and dates the wrong way round", () => {
		expect(problem((d) => (d.menu_name = "  "))).toBe("name");
		expect(problem((d) => (d.price = 0))).toBe("price");
		expect(problem((d) => (d.price = ""))).toBe("price");
		expect(problem((d) => (d.price = 100000.01))).toBe("price-high");
		expect(problem((d) => (d.price = "99999999999999999999"))).toBe("price-high");
		expect(problem((d) => (d.price = 100000))).toBeNull();
		expect(
			problem((d) => {
				d.available_from = "2026-12-18";
				d.available_to = "2026-12-14";
			})
		).toBe("dates");
	});

	it("is a course without a name, with the name of another, or with no dish", () => {
		expect(problem((d) => (d.courses[0].course_name = ""))).toBe("course-name");
		expect(problem((d) => (d.courses[1].course_name = "entrée"))).toBe("course-twice");
		expect(problem((d) => (d.courses[1].items = []))).toBe("course-empty");
	});

	it("is a menu that is on with no course; off, it may wait", () => {
		expect(problem((d) => (d.courses = []))).toBe("no-course");
		expect(
			problem((d) => {
				d.courses = [];
				d.is_active = false;
			})
		).toBeNull();
	});
});
