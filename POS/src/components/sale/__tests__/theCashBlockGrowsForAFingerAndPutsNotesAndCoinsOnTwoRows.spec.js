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
		expect(tender).toContain("--cash-coin: 56px");
		expect(tender).toContain("--cash-key-h: 52px");
		expect(tender).toContain("--cash-switch-h: 44px");
		expect(tender).toContain(".till-cash--compact");
	});

	it("puts the notes on a row of their own and the coins on the next one", () => {
		expect(tender).toContain("grid-template-columns: repeat(42, 1fr)");
		// the notes fill the first row, so the coins start the next one: the spacer of the one-row tray is not needed
		expect(tender).toMatch(/\.till-cash__gap\s*{[^}]*display:\s*none/);
	});

	it("gives the « To collect » line the same row height as « Received »", () => {
		expect(collect).toContain("--collect-row-h: 52px");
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
		expect(touch).toMatchObject({ pointer: "coarse", row_height: 52, note_height: 56, coin_diameter: 56, tray_rows: 2 });
	});
});
