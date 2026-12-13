/**
 * //// Neoffice — added file (no upstream equivalent). When a menu is served (gastro menus, layer 2, 13.12.2026): the days of the week and the hours
 * //// that belong to the menu itself, and the fewest guests it is taken by. Outside its days and hours a menu is not shown at the till; with fewer
 * //// guests than its minimum the till warns and never blocks.
 */
import { describe, expect, it } from "vitest";
import { fewGuestsFor, isServedAt, servedWords } from "../menuServed";

// 2026-12-14 is a Monday
const at = (day, time) => new Date(`2026-12-${String(day).padStart(2, "0")}T${time}:00`);
const MON = 14;
const SUN = 20;

describe("a menu with no days and no hours", () => {
	it("is served every day, at every hour", () => {
		expect(isServedAt({}, at(MON, "03:00"))).toBe(true);
		expect(isServedAt({ days: [], served_from: "", served_to: "" }, at(SUN, "23:59"))).toBe(
			true
		);
		expect(isServedAt(null, at(MON, "12:00"))).toBe(true);
	});
});

describe("the days of a menu", () => {
	it("serves it on its days only, Monday being 1 and Sunday 7", () => {
		const menu = { days: [5, 6, 7] };
		expect(isServedAt(menu, at(MON, "12:00"))).toBe(false);
		expect(isServedAt(menu, at(SUN, "12:00"))).toBe(true);
		expect(isServedAt(menu, at(19, "12:00"))).toBe(true); // Saturday
	});

	it("reads the days as the document stores them (« 5,6,7 ») too", () => {
		expect(isServedAt({ days: "5,6,7" }, at(MON, "12:00"))).toBe(false);
		expect(isServedAt({ days: "1" }, at(MON, "12:00"))).toBe(true);
	});
});

describe("the hours of a menu", () => {
	const lunch = { served_from: "11:30:00", served_to: "14:00:00" };

	it("serves it inside its hours, borders included, and not outside", () => {
		expect(isServedAt(lunch, at(MON, "11:29"))).toBe(false);
		expect(isServedAt(lunch, at(MON, "11:30"))).toBe(true);
		expect(isServedAt(lunch, at(MON, "13:00"))).toBe(true);
		expect(isServedAt(lunch, at(MON, "14:00"))).toBe(true);
		expect(isServedAt(lunch, at(MON, "14:01"))).toBe(false);
	});

	it("serves a menu with only a start from then on, and with only an end until then", () => {
		expect(isServedAt({ served_from: "18:00:00" }, at(MON, "17:59"))).toBe(false);
		expect(isServedAt({ served_from: "18:00:00" }, at(MON, "23:00"))).toBe(true);
		expect(isServedAt({ served_to: "15:00:00" }, at(MON, "09:00"))).toBe(true);
		expect(isServedAt({ served_to: "15:00:00" }, at(MON, "15:01"))).toBe(false);
	});

	it("holds a window past midnight: the after-midnight part belongs to the day the service began", () => {
		const night = { served_from: "20:00:00", served_to: "02:00:00", days: [5] }; // Friday night
		expect(isServedAt(night, at(18, "21:00"))).toBe(true); // Friday 21:00
		expect(isServedAt(night, at(19, "01:00"))).toBe(true); // Saturday 01:00 is still Friday's service
		expect(isServedAt(night, at(19, "02:01"))).toBe(false); // after its end
		expect(isServedAt(night, at(19, "21:00"))).toBe(false); // Saturday 21:00: Saturday is not a day of it
		expect(isServedAt(night, at(18, "01:00"))).toBe(false); // Friday 01:00 is Thursday's service, not a day of it
		expect(isServedAt(night, at(17, "21:00"))).toBe(false); // Thursday 21:00
		expect(
			isServedAt({ served_from: "20:00:00", served_to: "02:00:00" }, at(MON, "01:00"))
		).toBe(true); // no days: any night
		expect(
			isServedAt({ served_from: "20:00:00", served_to: "02:00:00" }, at(MON, "12:00"))
		).toBe(false);
	});

	it("serves on the days AND the hours together", () => {
		const menu = { days: [1], served_from: "12:00:00", served_to: "14:00:00" };
		expect(isServedAt(menu, at(MON, "13:00"))).toBe(true);
		expect(isServedAt(menu, at(MON, "15:00"))).toBe(false);
		expect(isServedAt(menu, at(15, "13:00"))).toBe(false);
	});
});

describe("the fewest guests of a menu", () => {
	it("warns when fewer guests take it, with the minimum, and says nothing otherwise", () => {
		expect(fewGuestsFor({ min_guests: 2 }, 1)).toEqual({ min: 2, guests: 1 });
		expect(fewGuestsFor({ min_guests: 2 }, 2)).toBeNull();
		expect(fewGuestsFor({ min_guests: 2 }, 5)).toBeNull();
	});

	it("has no minimum when none is set, or only one", () => {
		expect(fewGuestsFor({}, 1)).toBeNull();
		expect(fewGuestsFor({ min_guests: 0 }, 1)).toBeNull();
		expect(fewGuestsFor({ min_guests: 1 }, 1)).toBeNull();
		expect(fewGuestsFor({ min_guests: "x" }, 1)).toBeNull();
		expect(fewGuestsFor(null, 1)).toBeNull();
	});
});

describe("the words a tile or a card says about when a menu is served", () => {
	it("gives the days and the hours of a menu, in the order of the week", () => {
		expect(
			servedWords({ days: [7, 5, 6], served_from: "19:00:00", served_to: "22:00:00" }, [
				"Mon",
				"Tue",
				"Wed",
				"Thu",
				"Fri",
				"Sat",
				"Sun",
			])
		).toEqual({
			days: "Fri, Sat, Sun",
			hours: "19:00–22:00",
		});
	});

	it("says nothing for every day and every hour, and one of the two when only one is set", () => {
		const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
		expect(servedWords({}, names)).toEqual({ days: "", hours: "" });
		expect(servedWords({ days: [1, 2, 3, 4, 5, 6, 7] }, names)).toEqual({
			days: "",
			hours: "",
		});
		expect(servedWords({ served_from: "18:30:00" }, names)).toEqual({
			days: "",
			hours: "18:30–",
		});
		expect(servedWords({ served_to: "14:00:00" }, names)).toEqual({
			days: "",
			hours: "–14:00",
		});
	});
});
