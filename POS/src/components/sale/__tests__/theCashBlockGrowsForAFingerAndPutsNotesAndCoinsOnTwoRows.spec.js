/**
 * //// Neoffice — added file (no upstream equivalent). Asked on 2026-12-21 after a try on a restaurant tablet: the pieces of the cash block
 * //// (48 × 40 px notes, 34 px coins) were small for a finger, and the window had 250 px to spare under the tray. On a device whose main
 * //// pointer is a finger (`pointer: coarse`) the rows are 52 px, the notes and the coins are 56 px and sit on two rows (the notes, then
 * //// the coins), and a tap on a piece lets go of the field so the tablet's keyboard closes. A mouse keeps the one-row tray.
 * @vitest-environment jsdom
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import CashTender from "../CashTender.vue";

const __ = (s) => s;
// the tests run from the POS folder (the vitest root)
const here = (name) => join(process.cwd(), "src/components/sale", name);

// the inside of the `@media (pointer: coarse)` rule of a component's stylesheet, braces counted
function coarse(text) {
	const start = text.indexOf("@media (pointer: coarse)");
	if (start < 0) return "";
	let depth = 0;
	for (let i = text.indexOf("{", start); i < text.length; i++) {
		if (text[i] === "{") depth++;
		if (text[i] === "}" && --depth === 0) return text.slice(text.indexOf("{", start) + 1, i);
	}
	return "";
}

describe("the cash block for a finger", () => {
	const tender = coarse(readFileSync(here("CashTender.vue"), "utf8"));
	const collect = coarse(readFileSync(here("CashPartChoice.vue"), "utf8"));

	it("has rows of 52 px and pieces of 56 px, in the normal and in the compact sizes", () => {
		expect(tender).toContain("--cash-row-h: 52px");
		expect(tender).toContain("--cash-note-h: 56px");
		expect(tender).toContain("--cash-coin: 64px");
		expect(tender).toContain("--cash-switch-h: 44px");
		expect(tender).toContain(".till-cash--compact");
	});

	// asked on 2026-12-21 (« c'est encore pas sur 2 lignes », seen on the web with a mouse): the notes on a row of their own and the coins on the
	// next one for EVERY pointer, so the grid is the base rule of the stylesheet, not a rule of the finger
	it("puts the notes on a row of their own and the coins on the next one, with a mouse as well", () => {
		const whole = readFileSync(here("CashTender.vue"), "utf8");
		const base = whole.slice(0, whole.indexOf("@media (pointer: coarse)"));
		expect(base).toMatch(/\.till-cash__pieces\s*{[^}]*grid-template-columns:\s*repeat\(42, 1fr\)/);
		// the notes fill the first row, so the coins start the next one: the spacer of the one-row tray is not needed
		expect(base).toMatch(/\.till-cash__gap\s*{[^}]*display:\s*none/);
		expect(base).toMatch(/\.till-cash__piece--note\s*{[^}]*grid-column:\s*span 7/);
		expect(base).toMatch(/\.till-cash__piece--coin\s*{[^}]*grid-column:\s*span 6/);
	});

	// seen on 2026-12-23 on a phone (390 px): 41 gaps of 8 px are 328 px before the first note is drawn, and the last note left the window
	it("keeps its 42 columns free of gaps, so the notes hold in the width of a phone", () => {
		const whole = readFileSync(here("CashTender.vue"), "utf8");
		const rules = [...whole.matchAll(/\.till-cash__pieces\s*{([^}]*)}/g)].map((one) => one[1]);
		expect(rules.length).toBeGreaterThan(0);
		for (const rule of rules) expect(rule).not.toMatch(/(^|[\s;])gap:/);
		expect(rules[0]).toMatch(/column-gap:\s*0/);
		// the space between two pieces is theirs, half on each side, and the row takes it back at its two ends
		expect(rules[0]).toMatch(/margin-inline:\s*calc\(var\(--cash-piece-gap\) \/ -2\)/);
		expect(whole).toMatch(/\.till-cash__piece\s*{[^}]*margin-inline:\s*calc\(var\(--cash-piece-gap\) \/ 2\)/);
		expect(tender).toContain("--cash-piece-gap: 8px");
	});

	it("gives the « To collect » line the same row height as « Received »", () => {
		expect(collect).toContain("--collect-row-h: 52px");
	});
});

// Asked on 2026-12-21: the tablet kept the one-row tray. A tablet with a mouse, a trackpad or a keyboard cover reports a FINE main pointer
// (`pointer: fine`) while it has a touchscreen: the finger sizes must answer to « any pointer is a finger » too.
describe("a tablet whose main pointer is a mouse but that has a touchscreen", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("asks for the finger sizes in the stylesheets of both blocks", () => {
		for (const name of ["CashTender.vue", "CashPartChoice.vue"]) {
			expect(readFileSync(here(name), "utf8")).toMatch(/@media \(pointer: coarse\), \(any-pointer: coarse\)/);
		}
	});

	it("still lets go of the field on a tap, so the keyboard closes", async () => {
		vi.stubGlobal("matchMedia", (query) => ({ matches: query.includes("any-pointer: coarse"), media: query }));
		const wrapper = mount(CashTender, { props: { due: 9610 }, attachTo: document.body, global: { mocks: { __ } } });
		const field = wrapper.find("[data-test=cash-received]").element;
		field.focus();
		await wrapper.find('[data-piece="10000"]').trigger("click");
		expect(document.activeElement).not.toBe(field);
		wrapper.unmount();
	});
});

describe("a tap on a piece, on a tablet", () => {
	afterEach(() => vi.unstubAllGlobals());
	const open = (isFinger) => {
		vi.stubGlobal("matchMedia", (query) => ({ matches: isFinger && query.includes("coarse"), media: query }));
		const wrapper = mount(CashTender, { props: { due: 9610 }, attachTo: document.body, global: { mocks: { __ } } });
		const field = wrapper.find("[data-test=cash-received]").element;
		field.focus();
		return { wrapper, field };
	};

	it("lets go of the field, so the keyboard of the tablet closes and the tray stays in sight", async () => {
		const { wrapper, field } = open(true);
		expect(document.activeElement).toBe(field);
		await wrapper.find('[data-piece="10000"]').trigger("click");
		expect(document.activeElement).not.toBe(field);
		wrapper.unmount();
	});

	it("keeps the field where it is with a mouse", async () => {
		const { wrapper, field } = open(false);
		await wrapper.find('[data-piece="10000"]').trigger("click");
		expect(document.activeElement).toBe(field);
		wrapper.unmount();
	});
});

// the design system's numbers, when its folder is on the machine
const contractPath = join(homedir(), "GitHub/neoffice-design-system/components/forms/cash-tender.contract.json");
describe.skipIf(!existsSync(contractPath))("the design system's contract", () => {
	const touch = existsSync(contractPath) ? JSON.parse(readFileSync(contractPath, "utf8")).sizes?.touch : null;

	it("names the same sizes for a finger", () => {
		expect(touch).toMatchObject({ pointer: "coarse", row_height: 52, note_height: 56, coin_diameter: 64, tray_rows: 2 });
	});
});
