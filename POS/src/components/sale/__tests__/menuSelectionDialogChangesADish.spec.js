/**
 * //// Neoffice — added file (no upstream equivalent). The window of a menu when a guest wants another dish, or another amount (layer 3b, 14.12.2026):
 * //// the button of a course, the dishes of the card, the proposed amount that can be changed or offered, and what is handed to the cart.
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

const dish = (item, item_name, price, supplement = 0) => ({
	item,
	item_name,
	price,
	supplement,
	stock_uom: "Nos",
	item_uoms: [],
});
const MENU = {
	name: "GASTRO",
	menu_name: "Gastro",
	price: 45,
	is_card_menu: 1,
	dish_change: "At the difference",
	courses: [
		{
			course_name: "Plat",
			choose: 1,
			items: [dish("ROTI", "Rôti", 24), dish("POISSON", "Poisson", 31, 8.5)],
		},
		{ course_name: "Dessert", choose: 1, items: [dish("TARTE", "Tarte", 9)] },
	],
};
const CARD_DISHES = [
	{
		category: "Plats",
		item: "ROTI",
		item_name: "Rôti",
		price: 24,
		stock_uom: "Nos",
		item_uoms: [],
	},
	{
		category: "Plats",
		item: "ENTRECOTE",
		item_name: "Entrecôte",
		price: 30,
		stock_uom: "Nos",
		item_uoms: [],
	},
	{
		category: "Desserts",
		item: "GLACE",
		item_name: "Glace",
		price: 7,
		stock_uom: "Nos",
		item_uoms: [],
	},
];

async function opened(menu = MENU, props = {}) {
	const wrapper = mount(MenuSelectionDialog, {
		props: { cardDishes: CARD_DISHES, formatPrice: (n) => Number(n).toFixed(2), ...props },
		global: { mocks: { __: globalThis.__ } },
	});
	wrapper.vm.open(menu);
	await flushPromises();
	return wrapper;
}
const all = (wrapper, name) => wrapper.findAll(`[data-test="${name}"]`);
const field = (wrapper, name) => wrapper.get(`[data-test="${name}"]`);
const named = (wrapper, name, text) => all(wrapper, name).find((b) => b.text().startsWith(text));
const press = async (element) => {
	await element.trigger("click");
	await flushPromises();
};
const addButton = (wrapper) =>
	wrapper.findAll("button").find((b) => /^Add (Menu|\d+ menus)$/.test(b.text()));
const added = async (wrapper) => {
	await press(addButton(wrapper));
	return wrapper.emitted("menu-confirmed")[0][0];
};

async function withRoti(menu = MENU) {
	const wrapper = await opened(menu);
	await press(named(wrapper, "menu-dish", "Rôti"));
	return wrapper;
}

describe("another dish in the window of a menu", () => {
	it("is offered only where the menu allows it, on a course the guest has taken a dish of", async () => {
		const refused = await opened({ ...MENU, dish_change: "Not allowed" });
		expect(all(refused, "change-course-dish")).toHaveLength(0);
		const nothingToOffer = await opened(MENU, { cardDishes: [] });
		expect(all(nothingToOffer, "change-course-dish")).toHaveLength(0);

		const wrapper = await opened();
		const [plat, dessert] = all(wrapper, "change-course-dish");
		expect(plat.attributes("disabled")).toBeDefined();
		expect(dessert.attributes("disabled")).toBeUndefined();
	});

	it("is chosen on the cards, at the difference proposed, and reaches the cart with the note of the kitchen", async () => {
		const wrapper = await withRoti();
		await press(all(wrapper, "change-course-dish")[0]);
		expect(named(wrapper, "change-dish", "Entrecôte").text()).toContain("+ 6.00");
		expect(named(wrapper, "change-dish", "Glace").text()).toContain("no supplement");
		expect(named(wrapper, "change-dish", "Poisson")).toBeUndefined();
		expect(addButton(wrapper)).toBeUndefined();

		await press(named(wrapper, "change-dish", "Entrecôte"));
		expect(field(wrapper, "change-card-line").text()).toBe(
			"On the card: 30.00 instead of 24.00"
		);
		expect(field(wrapper, "change-amount").element.value).toBe("6.00");
		await field(wrapper, "change-note").setValue("  saignant ");
		await press(field(wrapper, "change-apply"));

		expect(field(wrapper, "menu-replacement").text()).toContain("Instead of Rôti");
		expect(named(wrapper, "menu-dish", "Rôti").attributes("aria-pressed")).toBe("false");
		expect(field(wrapper, "menu-total").text()).toBe("45.00 + 6.00 = 51.00");
		const lines = await added(wrapper);
		expect(lines[0]).toMatchObject({
			item_code: "ENTRECOTE",
			price_override: 51,
			replaces: "Rôti",
			kitchen_note: "saignant",
		});
	});

	it("can be offered, or given another amount, and the proposed one set again", async () => {
		const wrapper = await withRoti();
		await press(all(wrapper, "change-course-dish")[0]);
		await press(named(wrapper, "change-dish", "Entrecôte"));
		await press(field(wrapper, "change-offer"));
		expect(field(wrapper, "change-amount").element.value).toBe("0.00");
		await press(field(wrapper, "change-reset"));
		expect(field(wrapper, "change-amount").element.value).toBe("6.00");
		await field(wrapper, "change-amount").setValue("-2");
		expect(field(wrapper, "change-apply").attributes("disabled")).toBeDefined();
		await field(wrapper, "change-amount").setValue("4,50");
		await press(field(wrapper, "change-apply"));
		expect((await added(wrapper))[0].price_override).toBe(49.5);
	});

	it("asks nothing where the change is free", async () => {
		const wrapper = await withRoti({ ...MENU, dish_change: "Free" });
		await press(all(wrapper, "change-course-dish")[0]);
		await press(named(wrapper, "change-dish", "Entrecôte"));
		expect(field(wrapper, "change-amount").element.value).toBe("0.00");
	});

	it("is undone by the button of its line or by touching the dish of the menu again", async () => {
		const wrapper = await withRoti();
		const change = async () => {
			await press(all(wrapper, "change-course-dish")[0]);
			await press(named(wrapper, "change-dish", "Entrecôte"));
			await press(field(wrapper, "change-apply"));
		};
		await change();
		await press(field(wrapper, "change-undo"));
		expect(all(wrapper, "menu-replacement")).toHaveLength(0);
		await change();
		await press(named(wrapper, "menu-dish", "Rôti"));
		expect(all(wrapper, "menu-replacement")).toHaveLength(0);
		expect((await added(wrapper))[0]).toMatchObject({ item_code: "ROTI", price_override: 45 });
	});

	it("goes back to the dishes, then to the menu, without changing anything", async () => {
		const wrapper = await withRoti();
		await press(all(wrapper, "change-course-dish")[0]);
		await press(named(wrapper, "change-dish", "Entrecôte"));
		await press(field(wrapper, "change-back"));
		expect(all(wrapper, "change-dish").length).toBeGreaterThan(0);
		await press(field(wrapper, "change-back"));
		expect(all(wrapper, "menu-change")).toHaveLength(0);
		expect((await added(wrapper))[0]).toMatchObject({ item_code: "ROTI" });
	});
});

describe("the amount of a supplement of the menu", () => {
	it("is changed or offered on any menu, and the menu's own amount set again", async () => {
		// The menu refuses another dish: its supplements can still be offered
		const wrapper = await opened({ ...MENU, dish_change: "Not allowed" });
		await press(named(wrapper, "menu-dish", "Poisson"));
		expect(field(wrapper, "menu-supplement-row").text()).toContain("+ 8.50");
		await press(field(wrapper, "change-price"));
		expect(all(wrapper, "change-note")).toHaveLength(0);
		expect(field(wrapper, "change-amount").element.value).toBe("8.50");
		await press(field(wrapper, "change-offer"));
		await press(field(wrapper, "change-apply"));
		expect(field(wrapper, "menu-supplement-row").text()).toContain("offered");
		expect(named(wrapper, "menu-dish", "Poisson").text()).not.toContain("+");

		await press(field(wrapper, "change-price"));
		await press(field(wrapper, "change-reset"));
		await press(field(wrapper, "change-apply"));
		expect(all(wrapper, "change-undo")).toHaveLength(0);
		expect((await added(wrapper))[0]).toMatchObject({
			item_code: "POISSON",
			price_override: 53.5,
			menu_supplement: 8.5,
		});
	});
});
