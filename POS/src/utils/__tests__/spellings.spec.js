//// Neoffice — added file (no upstream equivalent). A search finds a word in every spelling it is stored under (asked on 18.12.2026: « Rœsti » was not found by « roesti »).
// The table is the one of `pos_next/tests/test_a_search_finds_a_word_in_every_spelling.py`: the server and the browser must read a word the same way.
import { describe, expect, it } from "vitest";
import { holdsEveryWord, holdsWord, spellingsOf } from "../spellings";

// [typed, the item it must find]
const FOUND = [
	["roesti", "Rœsti"],
	["Roesti", "Rœsti"],
	["ROESTI", "Rösti"],
	["rœsti", "Roesti"],
	["Rœsti", "Rösti"],
	["rösti", "Roesti"],
	["rösti", "Rœsti"],
	["rosti", "Rösti"],
	["roeschti", "Röschti"],
	["Röschti", "Roeschti"],
	["boeuf", "Bœuf bourguignon"],
	["bœuf", "Boeuf bourguignon"],
	["coeur", "Cœur de filet"],
	["oeuf", "Œuf dur"],
	["Mueller", "Müller Thurgau"],
	["Müller", "Mueller Thurgau"],
	["kaese", "Käse"],
	["Käse", "Kaese"],
	["Strasse", "Straße"],
	["Straße", "Strasse"],
	["caesar", "Cæsar"],
	["creme", "Crème brûlée"],
	["Crème", "creme brulee"],
	["cafe", "Café"],
	["ecole", "École"],
];

describe("a search finds a word in every spelling it is stored under", () => {
	it.each(FOUND)("« %s » finds « %s »", (typed, stored) => {
		expect(holdsWord(stored, typed)).toBe(true);
	});

	it("keeps the word as typed first, so that nothing found before is lost", () => {
		for (const word of ["roesti", "Rœsti", "café", "Coca-Cola", "pomme"])
			expect(spellingsOf(word)[0]).toBe(word);
		expect(holdsWord("Coca-Cola Zero", "coca")).toBe(true);
	});

	it("does not find a text that does not hold the word", () => {
		expect(holdsWord("Pomme", "roesti")).toBe(false);
		expect(holdsWord("Rösti", "pizza")).toBe(false);
	});

	it("does not take a letter dropped for a ligature", () => {
		expect(holdsWord("Rösti", "rosti")).toBe(true);
		expect(holdsWord("Rœsti", "rosti")).toBe(false);
	});

	it("gives a plain word no other spelling than its own", () => {
		expect(spellingsOf("pomme")).toEqual(["pomme"]);
		expect(spellingsOf("Crème")).toEqual(["Crème", "creme"]);
	});

	it("gives a blank search no spelling", () => {
		expect(spellingsOf("")).toEqual([]);
		expect(spellingsOf("   ")).toEqual([]);
		expect(spellingsOf(null)).toEqual([]);
	});

	it("asks for the words in any order", () => {
		expect(holdsEveryWord("Rœsti au fromage", "fromage roesti")).toBe(true);
		expect(holdsEveryWord("Rœsti au fromage", "fromage pizza")).toBe(false);
		expect(holdsEveryWord("Rœsti au fromage", "   ")).toBe(true);
	});

	it("gives the same forms as the server for the word of the first complaint", () => {
		expect(spellingsOf("roesti")).toEqual(["roesti", "rosti", "rœsti"]);
		expect(spellingsOf("Rœsti")).toEqual(["Rœsti", "roesti", "rosti", "rœsti"]);
	});
});
