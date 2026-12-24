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

	it("draws no spin arrows on the count field, the one row both closings share", () => {
		const row = readFileSync(new URL("../CountRow.vue", import.meta.url), "utf8");
		const field = row.slice(row.indexOf("<input"), row.indexOf("/>", row.indexOf("<input")));
		expect(field).toContain("[&::-webkit-inner-spin-button]:appearance-none");
		expect(field).toContain("[appearance:textfield]");
		// The closing of one session and of every session draw that row, and no count field of their own (22.12.2026)
		for (const file of ["../ShiftClosingDialog.vue", "../AllShiftsClosingBody.vue"]) {
			const closing = readFileSync(new URL(file, import.meta.url), "utf8");
			expect(closing).toContain("<CountRow");
			expect(
				closing
					.split("<input")
					.slice(1)
					.some((piece) => piece.includes('placeholder="0.00"'))
			).toBe(false);
		}
	});

	// Seen at 390 px on 24.12.2026: the first coin touched moved the tray by 296 px, the height of the question of the gap
	it("never holds the page still on the facts, written before the count and shown under it", () => {
		const facts = source.match(/<div class="[^"]*" data-closing-facts>/)?.[0] ?? "";
		expect(facts).toContain("order-2");
		expect(facts).toContain("[overflow-anchor:none]");
	});

	it("shows the details of the session at once, behind no chevron and no fold", () => {
		const details = source.match(/<div\s+class="[^"]*"\s+data-closing-details\s*>/)?.[0] ?? "";
		expect(details).not.toBe("");
		expect(details).not.toContain("v-show");
		expect(source).not.toContain("data-details-toggle");
		expect(source).not.toContain("detailsOpen");
	});
});
