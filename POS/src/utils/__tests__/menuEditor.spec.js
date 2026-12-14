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
	setChoose,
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
		expect(sent.courses[1].items[0]).toEqual({ item: "ROAST", days: [], supplement: 0 });
		expect(sent.courses[0].items[1]).toEqual({ item: "SALAD", days: [2], supplement: 0 });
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
		expect(course.items[1]).toEqual({
			item: "CAKE",
			item_name: "Gâteau",
			days: [],
			supplement: "",
		});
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

describe("a menu of the card and the dishes a guest takes in a course", () => {
	it("is a menu of the day unless it says otherwise, and the kind goes to the server as 1 or 0", () => {
		expect(draftOf(MENU).is_card_menu).toBe(false);
		expect(draftOf(null).is_card_menu).toBe(false);
		const draft = draftOf({ ...MENU, is_card_menu: 1 });
		expect(draft.is_card_menu).toBe(true);
		expect(payloadOf(draft).is_card_menu).toBe(1);
		draft.is_card_menu = false;
		expect(payloadOf(draft).is_card_menu).toBe(0);
	});

	it("takes one dish in each course unless the menu says more, and says it to the server", () => {
		const draft = draftOf({
			...MENU,
			courses: [{ ...MENU.courses[0], choose: 2 }, MENU.courses[1]],
		});
		expect(draft.courses.map((course) => course.choose)).toEqual([2, 1]);
		expect(payloadOf(draft).courses.map((course) => course.choose)).toEqual([2, 1]);
		expect(addCourse(draft)).toBe(true);
		expect(draft.courses[2].choose).toBe(1);
	});

	it("is changed when the kind or the dishes to choose are", () => {
		const draft = draftOf(MENU);
		draft.is_card_menu = true;
		expect(isChanged(draft, MENU)).toBe(true);
		const other = draftOf(MENU);
		setChoose(other.courses[0], 2);
		expect(isChanged(other, MENU)).toBe(true);
	});

	it("keeps the dishes to choose between one and the dishes the course holds", () => {
		const course = draftOf(MENU).courses[0];
		expect(setChoose(course, 2)).toBe(2);
		expect(setChoose(course, 3)).toBe(2);
		expect(setChoose(course, 0)).toBe(1);
		expect(setChoose(course, "x")).toBe(1);
		expect(setChoose(course, "2")).toBe(2);
	});

	it("follows the dishes: taking one away never leaves a guest more to choose than the course holds", () => {
		const course = draftOf(MENU).courses[0];
		setChoose(course, 2);
		removeDish(course, 1);
		expect(course.choose).toBe(1);
	});

	it("is refused when a course asks for more dishes than it holds", () => {
		const draft = draftOf(MENU);
		draft.courses[1].choose = 2;
		expect(problemOf(draft)).toBe("choose-high");
	});
});

describe("when a menu is served and by how many guests at least", () => {
	it("is every day, at every hour, to any number of guests unless the menu says otherwise", () => {
		const draft = draftOf(MENU);
		expect(draft.days).toEqual([]);
		expect(draft.served_from).toBe("");
		expect(draft.served_to).toBe("");
		expect(draft.min_guests).toBe("");
		const sent = payloadOf(draft);
		expect(sent.days).toEqual([]);
		expect(sent.served_from).toBe("");
		expect(sent.served_to).toBe("");
		expect(sent.min_guests).toBe(0);
	});

	it("is read from the menu and sent as the server takes it", () => {
		const draft = draftOf({
			...MENU,
			days: [7, 5, 6],
			served_from: "19:00",
			served_to: "22:00",
			min_guests: 2,
		});
		expect(draft.days).toEqual([7, 5, 6]);
		const sent = payloadOf(draft);
		expect(sent.days).toEqual([5, 6, 7]);
		expect(sent.served_from).toBe("19:00");
		expect(sent.served_to).toBe("22:00");
		expect(sent.min_guests).toBe(2);
	});

	it("sends seven days as none, and a minimum typed as text as a number", () => {
		const draft = draftOf(MENU);
		draft.days = [1, 2, 3, 4, 5, 6, 7];
		draft.min_guests = "3";
		const sent = payloadOf(draft);
		expect(sent.days).toEqual([]);
		expect(sent.min_guests).toBe(3);
	});

	it("is changed when a day, an hour or the minimum is", () => {
		const day = draftOf(MENU);
		day.days = toggleDay(day.days, 5);
		expect(isChanged(day, MENU)).toBe(true);
		const hour = draftOf(MENU);
		hour.served_from = "19:00";
		expect(isChanged(hour, MENU)).toBe(true);
		const guests = draftOf(MENU);
		guests.min_guests = 2;
		expect(isChanged(guests, MENU)).toBe(true);
		expect(isChanged(draftOf(MENU), MENU)).toBe(false);
	});

	it("is refused when the service starts when it ends, or the minimum is no number of guests", () => {
		const same = draftOf(MENU);
		same.served_from = "19:00";
		same.served_to = "19:00";
		expect(problemOf(same)).toBe("hours-same");
		const late = draftOf(MENU);
		late.served_from = "20:00";
		late.served_to = "02:00";
		expect(problemOf(late)).toBeNull();
		for (const bad of ["many", 2.5, -1, 100]) {
			const draft = draftOf(MENU);
			draft.min_guests = bad;
			expect(problemOf(draft), String(bad)).toBe("guests");
		}
		for (const fine of ["", 0, 1, 2, "3", 99]) {
			const draft = draftOf(MENU);
			draft.min_guests = fine;
			expect(problemOf(draft), String(fine)).toBeNull();
		}
	});
});

// //// Neoffice — layer 3 of the gastro menus (13.12.2026): what a dish costs more than the menu.
describe("what a dish costs more than the menu", () => {
	const dear = (supplement, alone = false) => {
		const draft = draftOf(MENU);
		draft.courses[0].items[1].supplement = supplement;
		if (alone) draft.courses[0].items.splice(1, 1);
		return draft;
	};

	it("is none unless the menu says so: shown empty, sent as zero", () => {
		const draft = draftOf(MENU);
		expect(draft.courses[0].items[0].supplement).toBe("");
		expect(payloadOf(draft).courses[0].items.map((dish) => dish.supplement)).toEqual([0, 0]);
	});

	it("is read from the menu and sent as a number, typed as text or not", () => {
		const read = draftOf({
			...MENU,
			courses: [
				{
					course_name: "Plat",
					items: [
						{ item: "A", item_name: "A", supplement: 12.5 },
						{ item: "B", item_name: "B", supplement: 0 },
					],
				},
			],
		});
		expect(read.courses[0].items[0].supplement).toBe(12.5);
		expect(read.courses[0].items[1].supplement).toBe("");
		expect(payloadOf(dear("8.5")).courses[0].items[1].supplement).toBe(8.5);
		expect(payloadOf(dear(15)).courses[0].items[1].supplement).toBe(15);
	});

	it("starts empty on a dish just added", () => {
		const course = { course_name: "Plat", items: [] };
		addDish(course, { item: "X", item_name: "X" });
		expect(course.items[0].supplement).toBe("");
	});

	it("keeps a menu from being saved when it is negative, no number, or more than a price can be", () => {
		expect(problemOf(dear(-1))).toBe("supplement");
		expect(problemOf(dear("many"))).toBe("supplement");
		expect(problemOf(dear(Number.NaN))).toBe("supplement");
		expect(problemOf(dear(100001))).toBe("supplement-high");
		expect(problemOf(dear(12))).toBeNull();
		expect(problemOf(dear(""))).toBeNull();
		expect(problemOf(dear(0))).toBeNull();
	});

	it("keeps a menu from being saved when a dish served to everyone carries one", () => {
		expect(problemOf(dear(12, true))).toBeNull();
		const draft = draftOf(MENU);
		draft.courses[1].items[0].supplement = 5;
		expect(problemOf(draft)).toBe("supplement-alone");
	});

	it("is a change when it changes", () => {
		expect(isChanged(draftOf(MENU), MENU)).toBe(false);
		expect(isChanged(dear(9), MENU)).toBe(true);
	});
});

// //// Neoffice — tester, 13.12.2026: text typed for the fewest guests read as « no minimum », so the draft looked unchanged and its problem was never said.
describe("a wrong text for the fewest guests", () => {
	it("is a change, and a problem, whatever the payload makes of it", () => {
		const saved = { menu_name: "Menu", price: 30, courses: [] };
		const draft = { ...draftOf(saved), min_guests: "E212" };
		expect(isChanged(draft, saved)).toBe(true);
		expect(problemOf(draft)).toBe("guests");
		expect(isChanged({ ...draftOf(saved), min_guests: "" }, saved)).toBe(false);
	});
});
