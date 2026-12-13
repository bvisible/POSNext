/**
 * //// Neoffice — added file (no upstream equivalent). The window of a menu at the till (13.12.2026, layer 1 of the gastro menus): the guests of the
 * //// table, a course served to everyone filled for them, two dishes of a course, one tab per guest, the total, and the lines handed to the cart.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s);
});
vi.mock("frappe-ui", () => ({
	Button: { template: "<button :disabled='$attrs.disabled'><slot /></button>" },
	Dialog: {
		template: "<div><slot name='body-content' /><slot name='actions' /></div>",
	},
}));

const { default: MenuSelectionDialog } = await import("../MenuSelectionDialog.vue");

const dish = (item, item_name) => ({ item, item_name, stock_uom: "Nos", item_uoms: [] });
const CARD_MENU = {
	name: "CHASSE",
	menu_name: "Menu Chasse",
	price: 98,
	is_card_menu: 1,
	courses: [
		{ course_name: "Amuse-bouche", choose: 1, items: [dish("TERRINE", "Terrine de gibier")] },
		{
			course_name: "Plat",
			choose: 1,
			items: [dish("SELLE", "Selle de chevreuil"), dish("CIVET", "Civet de cerf")],
		},
		{
			course_name: "Dessert",
			choose: 2,
			items: [
				dish("VACHERIN", "Vacherin"),
				dish("POIRE", "Poire pochée"),
				dish("TARTE", "Tarte"),
			],
		},
	],
};
const DAY_MENU = { ...CARD_MENU, name: "JOUR", menu_name: "Menu du jour", is_card_menu: 0 };

async function opened(menu, props = {}) {
	const wrapper = mount(MenuSelectionDialog, {
		props,
		global: { mocks: { __: globalThis.__ } },
	});
	wrapper.vm.open(menu);
	await flushPromises();
	return wrapper;
}
const field = (wrapper, name) => wrapper.get(`[data-test="${name}"]`);
const dishButton = (wrapper, text) =>
	wrapper.findAll('[data-test="menu-dish"]').find((b) => b.text().startsWith(text));
const addButton = (wrapper) =>
	wrapper.findAll("button").find((b) => /^Add (Menu|\d+ menus)$/.test(b.text()));

describe("the window of a menu", () => {
	it("serves a one-dish course to everyone without a touch, and waits for the other courses", async () => {
		const wrapper = await opened(CARD_MENU);
		expect(field(wrapper, "served-to-all").text()).toBe("Served to everyone");
		expect(dishButton(wrapper, "Terrine").attributes("disabled")).toBeDefined();
		expect(dishButton(wrapper, "Terrine").attributes("aria-pressed")).toBe("true");
		expect(addButton(wrapper).attributes("disabled")).toBeDefined();

		await dishButton(wrapper, "Selle").trigger("click");
		await dishButton(wrapper, "Vacherin").trigger("click");
		expect(addButton(wrapper).attributes("disabled")).toBeDefined();
		await dishButton(wrapper, "Poire").trigger("click");
		expect(addButton(wrapper).attributes("disabled")).toBeUndefined();
	});

	it("hands one group of lines to the cart for one guest, the first dish carrying the price", async () => {
		const wrapper = await opened(CARD_MENU);
		await dishButton(wrapper, "Civet").trigger("click");
		await dishButton(wrapper, "Vacherin").trigger("click");
		await dishButton(wrapper, "Tarte").trigger("click");
		await addButton(wrapper).trigger("click");

		const [lines] = wrapper.emitted("menu-confirmed")[0];
		expect(lines.map((l) => [l.item_code, l.price_override])).toEqual([
			["TERRINE", 98],
			["CIVET", 0],
			["VACHERIN", 0],
			["TARTE", 0],
		]);
		expect(new Set(lines.map((l) => l.menu_group)).size).toBe(1);
		expect(lines[0].menu_group).toMatch(/^CHASSE:/);
	});

	it("starts a menu of the card with the guests of the table, and prices every guest", async () => {
		const wrapper = await opened(CARD_MENU, { covers: 2, formatPrice: (n) => n.toFixed(2) });
		expect(field(wrapper, "guests-count").text()).toBe("2");
		expect(field(wrapper, "menu-total").text()).toBe("2 × 98.00 = 196.00");
		expect(addButton(wrapper).text()).toBe("Add 2 menus");
	});

	it("starts a menu of the day with one guest, as it always did, whatever the table holds", async () => {
		const wrapper = await opened(DAY_MENU, { covers: 4 });
		expect(field(wrapper, "guests-count").text()).toBe("1");
		expect(wrapper.find('[data-test="menu-total"]').exists()).toBe(false);
		expect(addButton(wrapper).text()).toBe("Add Menu");
	});

	it("gives every guest his lines when they take the same: two groups, each with the price once", async () => {
		const wrapper = await opened(CARD_MENU, { covers: 2 });
		await dishButton(wrapper, "Selle").trigger("click");
		await dishButton(wrapper, "Vacherin").trigger("click");
		await dishButton(wrapper, "Poire").trigger("click");
		await addButton(wrapper).trigger("click");

		const [lines] = wrapper.emitted("menu-confirmed")[0];
		expect(lines).toHaveLength(8);
		const groups = [...new Set(lines.map((l) => l.menu_group))];
		expect(groups).toHaveLength(2);
		for (const group of groups) {
			const mine = lines.filter((l) => l.menu_group === group);
			expect(mine.map((l) => l.price_override)).toEqual([98, 0, 0, 0]);
		}
	});

	it("lets each guest choose his own when they do not take the same, one tab each, and marks the tab that lacks a choice", async () => {
		const wrapper = await opened(CARD_MENU, { covers: 2 });
		expect(wrapper.findAll('[data-test="guest-tab"]')).toHaveLength(0);
		await field(wrapper, "same-for-all").setValue(false);
		const tabs = wrapper.findAll('[data-test="guest-tab"]');
		expect(tabs.map((t) => t.text().replace(/\s+/g, " ").trim())).toEqual([
			"Guest 1 •",
			"Guest 2 •",
		]);

		await dishButton(wrapper, "Selle").trigger("click");
		await dishButton(wrapper, "Vacherin").trigger("click");
		await dishButton(wrapper, "Poire").trigger("click");
		await tabs[1].trigger("click");
		expect(dishButton(wrapper, "Selle").attributes("aria-pressed")).toBe("false");
		expect(addButton(wrapper).attributes("disabled")).toBeDefined();
		await dishButton(wrapper, "Civet").trigger("click");
		await dishButton(wrapper, "Tarte").trigger("click");
		await dishButton(wrapper, "Poire").trigger("click");
		expect(addButton(wrapper).attributes("disabled")).toBeUndefined();
		await addButton(wrapper).trigger("click");

		const [lines] = wrapper.emitted("menu-confirmed")[0];
		const codes = (n) =>
			lines.filter((l) => l.menu_group.endsWith(`:${n}`)).map((l) => l.item_code);
		expect(codes(1)).toEqual(["TERRINE", "SELLE", "VACHERIN", "POIRE"]);
		expect(codes(2)).toEqual(["TERRINE", "CIVET", "POIRE", "TARTE"]);
	});

	it("refuses a menu whose only dish served to everyone is sold out", async () => {
		const wrapper = await opened(CARD_MENU, {
			leftOf: (code) => (code === "TERRINE" ? 0 : null),
		});
		await dishButton(wrapper, "Selle").trigger("click");
		await dishButton(wrapper, "Vacherin").trigger("click");
		await dishButton(wrapper, "Poire").trigger("click");
		expect(addButton(wrapper).attributes("disabled")).toBeDefined();
	});
});
