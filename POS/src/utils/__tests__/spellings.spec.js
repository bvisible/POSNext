//// Neoffice — added file (no upstream equivalent). A search finds a word in every spelling it is stored under (asked on 18.12.2026: « Rœsti » was not found by « roesti »),
//// while it is being typed and typed the short way too (asked on 25.12.2026: « roe » listed the aromas and the croûtes, « rosti » found no « Rœsti »).
// The table is the server's (`pos_next/tests/spelling_cases.json`): the server, its database and the browser must read a word the same way.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bestFirst, holdsEveryWord, lookingFor, patternOf } from "../spellings";

const CASES = JSON.parse(
	readFileSync(
		new URL("../../../../pos_next/tests/spelling_cases.json", import.meta.url),
		"utf8"
	)
);

describe("a search finds a word in every spelling it is stored under", () => {
	it.each(CASES.found)("« %s » finds « %s »", (typed, stored) => {
		expect(holdsEveryWord(stored, typed)).toBe(true);
	});

	it.each(CASES.left_out)("« %s » leaves « %s » out", (typed, stored) => {
		expect(holdsEveryWord(stored, typed)).toBe(false);
	});

	it.each(CASES.best_first)("$typed: what begins with the word comes first", (example) => {
		const { finds } = lookingFor(example.typed);
		expect(bestFirst(example.among.filter((name) => finds(name)), example.typed)).toEqual(example.found);
	});

	it("reads a text whose accents are written apart", () => {
		expect(holdsEveryWord("Ro\u0308sti", "roe")).toBe(true);
		expect(holdsEveryWord("Cafe\u0301", "café")).toBe(true);
	});

	it("reads a letter its table does not know as the database does", () => {
		expect(holdsEveryWord("Phở bò", "pho")).toBe(true);
		expect(holdsEveryWord("Борщ", "борщ")).toBe(true);
	});

	it("takes what a regular expression would read as its own for a character", () => {
		for (const typed of ["a.b", "(a", "a+", "[a", "a|b", "a\\b", "$5", "1/2"]) {
			expect(holdsEveryWord(`x ${typed} y`, typed)).toBe(true);
			expect(holdsEveryWord("acb", typed)).toBe(false);
		}
	});

	it("reads « œu » as a sound of its own, and « roe » never as « ro »", () => {
		expect(patternOf("roe")).toBe(patternOf("rœ"));
		expect(patternOf("roe")).not.toContain("|[o");
		expect(patternOf("bo")).toContain("(?!u)");
	});

	it("looks for the words in several texts, one of which may be missing", () => {
		expect(lookingFor("roesti plats").finds("Rœsti", "Plats")).toBe(true);
		expect(lookingFor("roesti plats").finds("Rœsti", null)).toBe(false);
	});

	it("holds nothing back for a blank search", () => {
		for (const blank of ["", "   ", null, undefined]) {
			expect(holdsEveryWord("Rœsti", blank)).toBe(true);
			expect(bestFirst(["Rœsti", "Pomme"], blank)).toEqual(["Rœsti", "Pomme"]);
		}
	});

	it("sorts rows by their name, then by their code, one found by something else last", () => {
		const rows = [
			{ item: "X", item_name: "Pomme" },
			{ item: "ROE-1", item_name: "Poire" },
			{ item: "A", item_name: "Tranche de rœsti" },
			{ item: "B", item_name: "Rœsti" },
		];
		const best = bestFirst(rows, "roe", (row) => row.item_name, (row) => row.item);
		expect(best.map((row) => row.item)).toEqual(["B", "ROE-1", "A", "X"]);
	});
});
