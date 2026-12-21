/**
 * //// Neoffice — added file (no upstream equivalent). Asked on 2026-12-21 on a restaurant tablet: « si on met en mode pavé numérique, on remet
 * //// les billets à côté du montant reçu ». The cash block has two ways to say what was handed over, one at a time and kept per device: the
 * //// tray of notes and coins (the default) or a keypad. The pills never say twice what the screen already offers: with the tray they leave
 * //// out the round amounts that are a note, with the keypad (no tray) the notes come back as pills.
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it } from "vitest";
import { cashQuickAmounts } from "@/utils/cashTender";
import CashTender from "../CashTender.vue";

const __ = (s) => s;
const KEY = "pos_next_cash_entry";
const block = (due = 5560) => mount(CashTender, { props: { due }, global: { mocks: { __ } } });
const field = (wrapper) => wrapper.find("[data-test=cash-received]");
const pills = (wrapper) => wrapper.findAll(".till-cash__quick button").map((b) => b.text());
const press = async (wrapper, ...keys) => {
	for (const k of keys) await wrapper.find(`[data-key="${k}"]`).trigger("click");
};
const hasPad = (wrapper) => wrapper.find("[data-test=cash-pad]").exists();
const hasTray = (wrapper) => wrapper.find('[data-piece="2000"]').exists();

beforeEach(() => localStorage.clear());

describe("the pills of the cash block", () => {
	it("leave out the notes of the tray, and give them back when there is no tray", () => {
		expect(cashQuickAmounts(1560)).toEqual([1560]);
		expect(cashQuickAmounts(1560, { withNotes: true })).toEqual([1560, 2000, 5000, 10000]);
		expect(cashQuickAmounts(9610, { withNotes: true })).toEqual([9610, 10000, 20000]);
	});
});

describe("the cash block opens on the tray", () => {
	it("shows the notes and the coins, no keypad, and a switch that offers the keypad", () => {
		const wrapper = block(1560);
		expect(hasTray(wrapper)).toBe(true);
		expect(hasPad(wrapper)).toBe(false);
		expect(wrapper.find("[data-test=cash-entry-switch]").text()).toBe("Keypad");
		expect(field(wrapper).attributes("inputmode")).toBe("decimal");
		expect(pills(wrapper)).toEqual(["Exact"]);
	});
});

describe("the keypad", () => {
	it("takes the place of the tray, brings the notes back as pills, and is kept for this device", async () => {
		const wrapper = block(1560);
		await wrapper.find("[data-test=cash-entry-switch]").trigger("click");
		expect(hasPad(wrapper)).toBe(true);
		expect(hasTray(wrapper)).toBe(false);
		expect(pills(wrapper)).toEqual(["Exact", "20", "50", "100"]);
		expect(wrapper.find("[data-test=cash-entry-switch]").text()).toBe("Notes and coins");
		expect(field(wrapper).attributes("inputmode")).toBe("none");
		expect(localStorage.getItem(KEY)).toBe("pad");

		await wrapper.find("[data-test=cash-entry-switch]").trigger("click");
		expect(hasTray(wrapper)).toBe(true);
		expect(hasPad(wrapper)).toBe(false);
		expect(localStorage.getItem(KEY)).toBe("notes");
	});

	it("opens on the keypad when this device was left on it", () => {
		localStorage.setItem(KEY, "pad");
		const wrapper = block(1560);
		expect(hasPad(wrapper)).toBe(true);
		expect(hasTray(wrapper)).toBe(false);
	});

	it("starts over on the first key, then adds digits, with one point and two decimals at most", async () => {
		localStorage.setItem(KEY, "pad");
		const wrapper = block(5560);
		await press(wrapper, "1", "0", "0");
		expect(field(wrapper).element.value).toBe("100");
		expect(wrapper.vm.received()).toBe(10000);
		expect(wrapper.find("[data-test=cash-change]").text()).toBe("44.40");

		await press(wrapper, "back", "back", "back", "7");
		expect(field(wrapper).element.value).toBe("7");
		await press(wrapper, ".", ".", "5", "5", "5");
		expect(field(wrapper).element.value).toBe("7.55");
		expect(wrapper.vm.received()).toBe(755);
	});

	it("deletes the last digit, down to nothing received", async () => {
		localStorage.setItem(KEY, "pad");
		const wrapper = block(5560);
		await press(wrapper, "1", "2", "back");
		expect(field(wrapper).element.value).toBe("1");
		await press(wrapper, "back");
		expect(field(wrapper).element.value).toBe("");
		expect(wrapper.vm.received()).toBe(0);
		expect(wrapper.vm.enough()).toBe(false);
	});

	it("takes a pill after keys, and keys again start over", async () => {
		localStorage.setItem(KEY, "pad");
		const wrapper = block(1560);
		await press(wrapper, "9");
		await wrapper.findAll(".till-cash__quick button")[3].trigger("click");
		expect(field(wrapper).element.value).toBe("100.00");
		await press(wrapper, "5");
		expect(field(wrapper).element.value).toBe("5");
	});
});

// Asked on 2026-12-21 (« un peu décalé sur la droite », « on peut faire un tout petit peu plus petit le pavé numérique, […] à peu près les mêmes »
// touches que les billets), then « 3 lignes validées »: the keypad is four columns on three rows, as wide as the tray, its keys as tall as a note.
describe("the keypad has the size and the grid of the tray", () => {
	const text = readFileSync(join(process.cwd(), "src/components/sale/CashTender.vue"), "utf8");
	const base = text.slice(0, text.indexOf("@media (pointer: coarse)"));

	it("has twelve keys on three rows of four: 7 8 9 delete / 4 5 6 point / 1 2 3 0", () => {
		localStorage.setItem(KEY, "pad");
		const wrapper = block(1560);
		expect(wrapper.findAll("[data-test=cash-pad] [data-key]").map((k) => k.attributes("data-key"))).toEqual([
			"7", "8", "9", "back", "4", "5", "6", ".", "1", "2", "3", "0",
		]);
	});

	it("is four columns wide as the tray, from the left edge, with keys as tall as a note", () => {
		expect(base).toMatch(/\.till-cash__pad\s*{[^}]*grid-template-columns:\s*repeat\(4, 1fr\)/);
		expect(base).not.toMatch(/\.till-cash__pad\s*{[^}]*margin-inline-start/);
		expect(base).not.toMatch(/\.till-cash__key\s*{[^}]*grid-column/);
		expect(base).toMatch(/\.till-cash__key\s*{[^}]*height:\s*var\(--cash-note-h\)/);
	});
});
