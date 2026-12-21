//// Neoffice — added file (no upstream equivalent). The menus of a service as the till reasons about them (21.12.2026).
import { describe, expect, it } from "vitest";
import { kindOf, menuOfGroup, menusInLines, menusLeft } from "../menuPortions";

describe("the group of a guest's menu", () => {
	it("names its menu, which may hold a colon of its own", () => {
		expect(menuOfGroup("Menu du jour:lq3x9ab:1")).toBe("Menu du jour");
		expect(menuOfGroup("Menu: midi:lq3x9ab:2")).toBe("Menu: midi");
		expect(menuOfGroup("")).toBe("");
		expect(menuOfGroup("nogroup")).toBe("");
	});

	it("counts one menu per guest, whatever the number of its lines", () => {
		const lines = [
			{ menu_group: "DAY:a1:1" },
			{ menu_group: "DAY:a1:1" },
			{ menu_group: "DAY:a1:2" },
			{ menu_group: "OTHER:a1:1" },
			{},
		];
		expect(menusInLines(lines, "DAY")).toBe(2);
		expect(menusInLines(lines, "OTHER")).toBe(1);
		expect(menusInLines(null, "DAY")).toBe(0);
	});
});

describe("what is left of a menu", () => {
	it("is none when nothing limits it, else the server's number less the cart", () => {
		expect(menusLeft(null)).toBeNull();
		expect(menusLeft({ left: null })).toBeNull();
		expect(menusLeft({ left: 5 }, 2)).toBe(3);
		expect(menusLeft({ left: 1 }, 3)).toBe(-2);
	});

	it("is said as free, plenty, few, last or none", () => {
		expect(kindOf(null)).toBe("free");
		expect(kindOf(12)).toBe("plenty");
		expect(kindOf(3)).toBe("few");
		expect(kindOf(1)).toBe("last");
		expect(kindOf(0)).toBe("none");
		expect(kindOf(-2)).toBe("none");
	});
});
