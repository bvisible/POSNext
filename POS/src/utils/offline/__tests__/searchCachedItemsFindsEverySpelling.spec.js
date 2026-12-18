//// Neoffice — added file (no upstream equivalent). The till's offline search finds a word in every spelling (asked on 18.12.2026: « Rœsti » was not found by « roesti »).
import { describe, expect, it, vi } from "vitest";

const ROWS = vi.hoisted(() => [
	{ item_code: "RO-1", item_name: "Rœsti au fromage", description: "" },
	{ item_code: "RO-2", item_name: "Rösti nature", description: "" },
	{ item_code: "RO-3", item_name: "Roesti jambon", description: "" },
	{ item_code: "CO-1", item_name: "Coca-Cola", description: "" },
	{ item_code: "CR-1", item_name: "Crème brûlée", description: "" },
]);

vi.mock("../db", () => ({
	db: { items: { limit: () => ({ toArray: async () => ROWS }) } },
	getSetting: vi.fn(),
	setSetting: vi.fn(),
}));
vi.mock("../vatMaps", () => ({ withVatMapsByTill: (value) => value }));

const { searchCachedItems } = await import("../items");

const codes = async (search) =>
	(await searchCachedItems(search, 20)).map((item) => item.item_code).sort();

describe("the offline search of the till", () => {
	it("finds the three ways of writing a dish with the word typed with two letters", async () => {
		expect(await codes("roesti")).toEqual(["RO-1", "RO-2", "RO-3"]);
	});

	it("finds them typed with the ligature", async () => {
		expect(await codes("Rœsti")).toEqual(["RO-1", "RO-2", "RO-3"]);
	});

	it("ignores the accents and the case", async () => {
		expect(await codes("CREME")).toEqual(["CR-1"]);
		expect(await codes("crème brulee")).toEqual(["CR-1"]);
	});

	it("still finds by the words in any order, and nothing for a word that is not there", async () => {
		expect(await codes("fromage roesti")).toEqual(["RO-1"]);
		expect(await codes("pizza")).toEqual([]);
	});
});
