// //// Neoffice — added file (no upstream equivalent). The closing dialog's average ticket and tips (13.12.2026).
import { describe, expect, it } from "vitest";
import { closingFiguresLines } from "@/utils/closingFigures";

const chf = (value) => `CHF ${value.toFixed(2)}`;

describe("the closing's lines « ticket moyen » and « pourboires »", () => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s;

	it("says the average ticket without the tips and the tips to hand out", () => {
		expect(
			closingFiguresLines({ tickets: 3, average_ticket: 17.5, tips_total: 7 }, chf)
		).toEqual([
			"Average ticket (without tips): CHF 17.50",
			"Tips in the total, to hand out: CHF 7.00",
		]);
	});

	it("says the part of each mode of payment: in the drawer, or gone to the bank", () => {
		const closing = {
			tickets: 3,
			average_ticket: 17.5,
			tips_total: 7,
			tips_by_mode: { Cash: 2, "Credit Card": 5, Twint: 0 },
		};
		expect(closingFiguresLines(closing, chf)[1]).toBe(
			"Tips in the total, to hand out: CHF 7.00 (Cash CHF 2.00 · Credit Card CHF 5.00)"
		);
	});

	it("never asks to hand out again the tips the manager gave during the session", () => {
		const line = (closing) => closingFiguresLines({ tips_total: 15, ...closing }, chf)[0];
		expect(line({ tips_handed_out: 15 })).toBe(
			"Tips in the total, already handed out: CHF 15.00"
		);
		expect(line({ tips_handed_out: 10.95 })).toBe(
			"Tips in the total: CHF 15.00, still to hand out: CHF 4.05"
		);
		expect(line({ tips_handed_out: 0 })).toBe("Tips in the total, to hand out: CHF 15.00");
	});

	it("leaves out the tips when the shift holds none, and everything when it had no sale", () => {
		expect(
			closingFiguresLines({ tickets: 2, average_ticket: 12, tips_total: 0 }, chf)
		).toEqual(["Average ticket (without tips): CHF 12.00"]);
		expect(closingFiguresLines({ tickets: 0, average_ticket: 0 }, chf)).toEqual([]);
		expect(closingFiguresLines({}, chf)).toEqual([]);
	});

	it("is shown by the closing dialog", async () => {
		const { readFileSync } = await import("node:fs");
		const path = await import("node:path");
		const dialog = readFileSync(
			path.resolve(__dirname, "../../components/ShiftClosingDialog.vue"),
			"utf8"
		);
		expect(dialog).toMatch(/closingFiguresLines\(closingData/);
		expect(dialog).toContain('data-test="closing-figures"');
	});
});
