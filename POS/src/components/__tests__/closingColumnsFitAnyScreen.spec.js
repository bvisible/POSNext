/**
 * //// Neoffice — added file (no upstream equivalent). The columns of the closing must never be wider than the screen they sit on, and the
 * //// count fields never carry spin arrows (20.12.2026). Measured on osiris at 390 px: a column that asks for 26 rem in a 350 px body
 * //// pushed the table and the count 66 px out of the screen and cut their text. A source test, because jsdom has no layout to measure.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("../ShiftClosingDialog.vue", import.meta.url), "utf8");

describe("the closing of a session on a narrow screen", () => {
	it("asks a column no more than the width it has", () => {
		const grid = source.match(/class="grid grid-cols-\[[^"]*"/)?.[0] ?? "";
		expect(grid).toContain("minmax(min(26rem,100%),1fr)");
		expect(grid).not.toContain("minmax(26rem,1fr)");
	});

	it("draws no spin arrows on either count field (entry and review)", () => {
		// An input holds arrow functions, so cut the source at each <input and keep the pieces that name a count field
		const fields = source
			.split("<input")
			.slice(1)
			.map((piece) => piece.slice(0, piece.indexOf("/>")))
			.filter((piece) => piece.includes("Enter actual amount"));
		expect(fields.length).toBe(2);
		for (const field of fields) {
			expect(field).toContain("[&::-webkit-inner-spin-button]:appearance-none");
			expect(field).toContain("[appearance:textfield]");
		}
	});

	it("shows the details of the session at once, behind no chevron and no fold", () => {
		const details = source.match(/<div\s+class="[^"]*"\s+data-closing-details\s*>/)?.[0] ?? "";
		expect(details).not.toBe("");
		expect(details).not.toContain("v-show");
		expect(source).not.toContain("data-details-toggle");
		expect(source).not.toContain("detailsOpen");
	});

	it("lets the line « Opening · Expected » wrap, not cut « Expected » off", () => {
		const line = source.match(/<p\s+class="text-start text-xs text-gray-500[^"]*"\s*>\s*\{\{ __\("Opening"\) \}\}/)?.[0] ?? "";
		expect(line).not.toBe("");
		expect(line).not.toContain("truncate");
	});
});
