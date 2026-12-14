/**
 * //// Neoffice — added file (no upstream equivalent). The lines of one guest's menu are shown as ONE line on the note (gastro menus,
 * //// layer 1, 13.12.2026): the menu's name, its price, the dishes beneath without a price.
 */
import { describe, expect, it } from "vitest";
import { foldMenuLines, menuTitleOf } from "../menuGroups";

const dish = (code, name, extra = {}) => ({
	item_code: code,
	item_name: name,
	quantity: 1,
	rate: 0,
	price_list_rate: 0,
	posa_special_instructions: "[Menu Chasse] Plat",
	menu_group: "CHASSE:a1:1",
	...extra,
});
const first = (code, name, extra = {}) =>
	dish(code, name, { rate: 98, price_list_rate: 98, ...extra });
const coffee = { item_code: "CAFE", item_name: "Café", quantity: 2, rate: 4, price_list_rate: 4 };

describe("the name of a menu", () => {
	it("is read from the instruction the line carries, then from the menu name, then said plainly", () => {
		expect(menuTitleOf(dish("A", "A"))).toBe("Menu Chasse");
		expect(menuTitleOf({ menu_name: "Menu du jour" })).toBe("Menu du jour");
		expect(menuTitleOf({})).toBe("Menu");
	});
});

describe("the note", () => {
	it("shows a guest's menu as one line carrying the price, the dishes beneath", () => {
		const lines = [
			coffee,
			first("TERRINE", "Terrine"),
			dish("SELLE", "Selle"),
			dish("VACH", "Vacherin"),
		];
		const shown = foldMenuLines(lines);
		expect(shown).toHaveLength(2);
		expect(shown[0]).toBe(coffee);
		expect(shown[1]).toMatchObject({
			item_name: "Menu Chasse",
			quantity: 1,
			rate: 98,
			price_list_rate: 98,
			dishes: ["Terrine", "Selle", "Vacherin"],
		});
	});

	it("keeps each guest's menu apart: two guests are two lines", () => {
		const lines = [
			first("TERRINE", "Terrine", { menu_group: "CHASSE:a1:1" }),
			dish("SELLE", "Selle", { menu_group: "CHASSE:a1:1" }),
			first("TERRINE", "Terrine", { menu_group: "CHASSE:a1:2" }),
			dish("CIVET", "Civet", { menu_group: "CHASSE:a1:2" }),
		];
		const shown = foldMenuLines(lines);
		expect(shown.map((l) => [l.item_name, l.rate, l.dishes])).toEqual([
			["Menu Chasse", 98, ["Terrine", "Selle"]],
			["Menu Chasse", 98, ["Terrine", "Civet"]],
		]);
	});

	it("takes the sum of the group, and its discounts, so the note totals as the invoice does", () => {
		const lines = [
			first("TERRINE", "Terrine", { discount_amount: 5 }),
			dish("SELLE", "Selle", { rate: 12, price_list_rate: 12, discount_amount: 1 }),
		];
		const [one] = foldMenuLines(lines);
		expect(one.rate).toBe(110);
		expect(one.price_list_rate).toBe(110);
		expect(one.discount_amount).toBe(6);
	});

	it("leaves a line with no group, and a menu of the day (no group), exactly as it is", () => {
		const lines = [
			coffee,
			{ ...first("A", "A"), menu_group: "" },
			{ ...dish("B", "B"), menu_group: undefined },
		];
		expect(foldMenuLines(lines)).toEqual(lines);
		expect(foldMenuLines(lines)[0]).toBe(coffee);
	});

	it("is the same list when there is no menu, and survives no lines at all", () => {
		const lines = [coffee];
		expect(foldMenuLines(lines)).toEqual(lines);
		expect(foldMenuLines(undefined)).toEqual([]);
		expect(foldMenuLines([])).toEqual([]);
	});
});

// //// Neoffice — layer 3 of the gastro menus (13.12.2026): a dish that costs more than the menu says so beside its name.
describe("the supplements on the note", () => {
	const line = (code, name, rate, supplement) => ({
		item_code: code,
		item_name: name,
		qty: 1,
		rate,
		price_list_rate: rate,
		discount_amount: 0,
		posa_special_instructions: "[Menu Chasse] Plat",
		menu_group: "G1",
		...(supplement ? { menu_supplement: supplement } : {}),
	});

	it("names what each dish costs more, in the order of the dishes, zero for a dish that costs none", () => {
		const [menu] = foldMenuLines([
			line("TERRINE", "Terrine", 98),
			line("SELLE", "Selle", 12, 12),
			line("VACH", "Vacherin", 0),
			line("POIRE", "Poire", 3.5, 3.5),
		]);
		expect(menu.dishes).toEqual(["Terrine", "Selle", "Vacherin", "Poire"]);
		expect(menu.dish_supplements).toEqual([0, 12, 0, 3.5]);
	});

	it("takes the supplements into the price of the line: the note totals as the invoice does", () => {
		const [menu] = foldMenuLines([
			line("TERRINE", "Terrine", 110, 12),
			line("VACH", "Vacherin", 0),
		]);
		expect(menu.rate).toBe(110);
		expect(menu.dish_supplements).toEqual([12, 0]);
	});

	it("says nothing more for a menu with no supplement than it always said", () => {
		const [menu] = foldMenuLines([
			line("TERRINE", "Terrine", 98),
			line("VACH", "Vacherin", 0),
		]);
		expect(menu.dish_supplements.every((amount) => amount === 0)).toBe(true);
	});
});
