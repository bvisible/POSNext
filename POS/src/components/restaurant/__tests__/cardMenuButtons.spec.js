/**
 * //// Neoffice — added file (no upstream equivalent). The menus of the open card are buttons at the left of its families (product owner, 13.12.2026: « ça prend une ligne pour 1 article,
 * //// peut-être le bouton pour choisir le menu, tout à gauche, qui disparaît s'il n'y a pas de menu actif »): one button per menu with its name and price, picked by a click, nothing when there
 * //// is no menu to sell, and standing before « All » in the row of the families.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s) => s;
});

const { default: CardMenuButtons } = await import("../CardMenuButtons.vue");
const { default: CardFamilyChips } = await import("../CardFamilyChips.vue");

const LUNCH = { item_type: "Menu", menu: "Lunch", menu_name: "Menu du Jour", default_price: 36 };
const KIDS = {
	item_type: "Menu",
	menu: "Kids",
	menu_name: "Menu enfant",
	default_price: 14,
	price: 12.5,
};
const money = (value) => `CHF ${Number(value).toFixed(2)}`;

let wrapper;
afterEach(() => wrapper?.unmount());

describe("the menu buttons", () => {
	it("say the name and the price of each menu when there are several, the card's own price first", () => {
		wrapper = mount(CardMenuButtons, { props: { menus: [LUNCH, KIDS], formatPrice: money } });

		const buttons = wrapper.findAll('[data-test="card-menu-button"]');
		expect(buttons.map((b) => b.get('[data-test="card-menu-name"]').text())).toEqual([
			"Menu du Jour",
			"Menu enfant",
		]);
		expect(buttons.map((b) => b.get('[data-test="card-menu-price"]').text())).toEqual([
			"CHF 36.00",
			"CHF 12.50",
		]);
	});

	it("write « Menu » alone when there is a single menu, and keep its name as the tooltip", () => {
		wrapper = mount(CardMenuButtons, {
			props: { menus: [LUNCH], formatPrice: money },
			global: { mocks: { __: globalThis.__ } },
		});

		const button = wrapper.get('[data-test="card-menu-button"]');
		expect(button.get('[data-test="card-menu-name"]').text()).toBe("Menu");
		expect(button.attributes("title")).toBe("Menu du Jour");
		expect(button.get('[data-test="card-menu-price"]').text()).toBe("CHF 36.00");
	});

	it("say which menu was picked", async () => {
		wrapper = mount(CardMenuButtons, { props: { menus: [LUNCH, KIDS], formatPrice: money } });

		await wrapper.findAll('[data-test="card-menu-button"]')[1].trigger("click");

		expect(wrapper.emitted("pick")).toEqual([[KIDS]]);
	});

	it("draw nothing, not even a separator, when there is no menu to sell", () => {
		wrapper = mount(CardMenuButtons, { props: { menus: [], formatPrice: money } });

		expect(wrapper.find('[data-test="card-menu-button"]').exists()).toBe(false);
		expect(wrapper.find('[data-test="card-menu-separator"]').exists()).toBe(false);
	});

	it("stand before « All » at the left of the families, and keep the row when the card has no family", () => {
		wrapper = mount(CardFamilyChips, {
			props: { families: ["Starters", "Mains"], selected: null },
			slots: {
				before: {
					components: { CardMenuButtons },
					template:
						"<CardMenuButtons :menus=\"[{ item_type: 'Menu', menu: 'Lunch', menu_name: 'Lunch', default_price: 36 }]\" />",
				},
			},
			global: { mocks: { __: globalThis.__ } },
		});

		const labels = wrapper
			.findAll("button")
			.map((b) => b.attributes("data-test") || b.attributes("data-chip"));
		expect(labels).toEqual(["card-menu-button", "all", "family", "family"]);
		wrapper.unmount();

		wrapper = mount(CardFamilyChips, {
			props: { families: [], selected: null },
			slots: {
				before: {
					components: { CardMenuButtons },
					template:
						"<CardMenuButtons :menus=\"[{ item_type: 'Menu', menu: 'Lunch', menu_name: 'Lunch', default_price: 36 }]\" />",
				},
			},
			global: { mocks: { __: globalThis.__ } },
		});
		expect(
			wrapper
				.findAll("button")
				.map((b) => b.attributes("data-test") || b.attributes("data-chip"))
		).toEqual(["card-menu-button"]);
	});
});
