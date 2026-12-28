//// Neoffice — added file (no upstream equivalent). The Z of a session already closed is printed again from the history of the sessions, on a pad too (28.12.2026). Seen on osiris on a phone:
//// the cross of the window and « Print » were out of the screen, at the right of a table 860 px wide. jsdom lays nothing out: what the style promises is read here, what it gives is
//// measured by the screen trial till-x-and-z-on-a-pad.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const file = readFileSync(new URL("../ShiftHistoryDialog.vue", import.meta.url), "utf8");
const narrow = file.slice(file.indexOf("@media (max-width: 1023px)"), file.indexOf("@media (max-width: 639px)"));

describe("the history of the sessions on a narrow screen", () => {
	it("lays each session out as a card: the table keeps no width of its own", () => {
		expect(narrow).toMatch(/\.shift-history table \{[^}]*min-width: 0/);
		expect(narrow).toMatch(/\.shift-history tr \{[^}]*display: grid/);
		expect(file).toMatch(/class="shift-history /);
	});

	it("gives its buttons the height of a finger", () => {
		expect(narrow).toMatch(/td:nth-child\(8\) button \{[^}]*height: 2\.75rem/);
	});

	it("counts the columns the style names: the gap is the seventh, the buttons are the eighth", () => {
		const cells = file.slice(file.indexOf("<tbody"), file.indexOf("</tbody>")).split(/<td\b/).slice(1);
		expect(cells).toHaveLength(8);
		expect(cells[6]).toContain('data-label="__(\'Cash Difference\')"');
		expect(cells[7]).toContain("eodPrintShift = shift.closing_shift_name");
	});

	it("says its two tools by their picture alone on a phone, with their name for a screen reader", () => {
		for (const tool of ["Export", "Refresh"]) expect(file).toContain(`<span class="max-sm:sr-only">{{ __("${tool}") }}</span>`);
	});
});
