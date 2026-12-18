/**
 * //// Neoffice — added file (no upstream equivalent). The « Sheets » tab of the menu designer (18.12.2026): the card's groups lie on printed pages,
 * //// each with its fill gauge and its columns; a group moves by the arrows or by dragging, and « Suggest » hands the packing back to the server.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (text, replace) =>
		replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text;
});

const { default: MenuSheetsPanel } = await import("../MenuSheetsPanel.vue");

const SUMMARY = {
	saved: false,
	page_mm: 257,
	groups: [
		{ label: "Drinks", parent: null },
		{ label: "Wines", parent: "Drinks" },
		{ label: "Food", parent: null },
	],
	sheets: [
		{ position: 1, columns: 2, fill: 40, overflow: false, groups: ["Drinks", "Wines"] },
		{ position: 2, columns: 1, fill: 130, overflow: true, groups: ["Food"] },
	],
};

let wrapper;
function panel(summary = SUMMARY) {
	wrapper = mount(MenuSheetsPanel, { props: { summary }, global: { mocks: { __: globalThis.__ } } });
	return wrapper;
}
const last = () => wrapper.emitted("update:sheets").at(-1)[0];
const row = (label) => wrapper.get(`[data-group="${label}"]`);

afterEach(() => {
	wrapper?.unmount();
	wrapper = undefined;
});

describe("the sheets panel", () => {
	it("shows one card per sheet with its groups, its fill and its columns", () => {
		panel();
		expect(wrapper.findAll('[data-test="menu-sheet"]')).toHaveLength(2);
		expect(wrapper.findAll('[data-test="sheet-fill"]').map((n) => n.text())).toEqual([
			"40 %",
			expect.stringContaining("130 %"),
		]);
		expect(wrapper.findAll('[data-test="sheet-fill"]')[1].text()).toContain("Too full");
		expect(wrapper.get('[data-test="sheet-0-columns-2"]').classes()).toContain("bg-purple-100");
	});

	it("moves a group down onto the next sheet from the last place of its sheet", async () => {
		panel();
		await row("Wines").get('[data-test="group-down"]').trigger("click");
		expect(last()).toEqual([
			{ groups: ["Drinks"], columns: 2 },
			{ groups: ["Wines", "Food"], columns: 1 },
		]);
	});

	it("moves a group up onto the end of the sheet before it", async () => {
		panel();
		await row("Food").get('[data-test="group-up"]').trigger("click");
		expect(last()).toEqual([{ groups: ["Drinks", "Wines", "Food"], columns: 2 }]);
	});

	it("opens a new sheet when the last group of the last sheet's neighbours leaves it", async () => {
		panel({ ...SUMMARY, sheets: [{ position: 1, columns: 1, fill: 60, overflow: false, groups: ["Drinks", "Wines", "Food"] }] });
		await row("Food").get('[data-test="group-down"]').trigger("click");
		expect(last()).toEqual([
			{ groups: ["Drinks", "Wines"], columns: 1 },
			{ groups: ["Food"], columns: 1 },
		]);
	});

	it("moves a group one place down inside its sheet", async () => {
		panel({ ...SUMMARY, sheets: [{ position: 1, columns: 1, fill: 60, overflow: false, groups: ["Drinks", "Wines", "Food"] }] });
		await row("Drinks").get('[data-test="group-down"]').trigger("click");
		expect(last()).toEqual([{ groups: ["Wines", "Drinks", "Food"], columns: 1 }]);
	});

	it("changes the columns of one sheet only", async () => {
		panel();
		await wrapper.get('[data-test="sheet-1-columns-3"]').trigger("click");
		expect(last()).toEqual([
			{ groups: ["Drinks", "Wines"], columns: 2 },
			{ groups: ["Food"], columns: 3 },
		]);
	});

	it("moves a dragged group before the one it is dropped on", async () => {
		panel();
		await row("Food").trigger("dragstart");
		await row("Drinks").trigger("drop");
		expect(last()).toEqual([
			{ groups: ["Food", "Drinks", "Wines"], columns: 2 },
		]);
	});

	it("starts a new sheet from a group dropped under the last one", async () => {
		panel();
		await row("Wines").trigger("dragstart");
		await wrapper.get('[data-test="sheet-new"]').trigger("drop");
		expect(last()).toEqual([
			{ groups: ["Drinks"], columns: 2 },
			{ groups: ["Food"], columns: 1 },
			{ groups: ["Wines"], columns: 2 },
		]);
	});

	it("hands the packing back to the server with « Suggest »", async () => {
		panel();
		await wrapper.get('[data-test="sheets-propose"]').trigger("click");
		expect(last()).toEqual([]);
	});

	it("leaves a group off the printed card, and prints it again", async () => {
		panel();
		await row("Wines").get('[data-test="group-hide"]').trigger("click");
		expect(wrapper.emitted("update:hidden").at(-1)[0]).toEqual(["Wines"]);

		panel({ ...SUMMARY, hidden: ["Wines"] });
		expect(wrapper.get('[data-test="sheets-hidden"]').text()).toContain("Wines");
		await wrapper.get('[data-test="group-show"]').trigger("click");
		expect(wrapper.emitted("update:hidden").at(-1)[0]).toEqual([]);
	});
});
