/**
 * //// Neoffice — added file (no upstream equivalent). What the card view of the card editor says as the till does (found by the independent test of 18.12.2026): a menu
 * //// button says the fewest guests of its menu on its face and its days and hours in its tooltip, an empty card says so instead of drawing a blank strip, and a menu
 * //// button the person may not set is not drawn as one that can be clicked.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { rowsAsTheTillGetsThem } from "@/utils/cardPreview";

vi.hoisted(() => {
	globalThis.__ = (msgid, args) =>
		Array.isArray(args)
			? msgid.replace(/\{(\d+)\}/g, (_match, index) => args[Number(index)])
			: msgid;
});

vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<div />" },
	Input: { template: "<input />" },
}));
vi.mock("@/composables/useStock", () => ({
	useStock: () => ({
		getStockStatus: () => ({ color: "bg-green-500", textColor: "text-white" }),
	}),
}));
vi.mock("@/stores/restaurant", () => ({
	useRestaurantStore: () => ({ tillRestaurant: "The Bistro" }),
}));
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({
		settings: {
			tiles_per_row: "Automatic",
			tile_height: "Standard",
			till_card_pictures: 1,
			tile_colors: 1,
		},
	}),
}));

const { default: CardPreview } = await import("../CardPreview.vue");
const { default: CardMenuButtons } = await import("../CardMenuButtons.vue");

const category = (label) => ({ item_type: "Category", label });
const dish = (label) => ({
	item_type: "Item",
	label,
	item: label.toUpperCase(),
	price: 0,
	disabled: 0,
});
const menuRow = () => ({
	item_type: "Menu",
	label: "Menu du jour",
	menu: "MENU-1",
	price: 0,
	disabled: 0,
});

// What the server says of the menu of a row (see get_card_items_extra)
const SERVED = {
	item_name: "Menu du jour",
	default_price: 36,
	days: [5, 6, 7],
	served_from: "19:00",
	served_to: "22:00",
	min_guests: 4,
};
const PLAIN = {
	item_name: "Menu du jour",
	default_price: 36,
	days: [],
	served_from: "",
	served_to: "",
	min_guests: 0,
};

const shown = (rows, extra) =>
	rowsAsTheTillGetsThem(rows, (row) => (row.item_type === "Menu" ? extra : undefined));
const mountPreview = (rows, props = {}) =>
	mount(CardPreview, {
		props: { rows, formatPrice: (value) => String(value), canEditMenus: true, ...props },
		global: { mocks: { __: globalThis.__ } },
	});
const menuButton = (wrapper) => wrapper.find('[data-test="card-menu-button"]');

describe("the card view's menu button says what the till's says", () => {
	it("a menu row takes the days, hours and fewest guests of its menu, and a dish row takes none", () => {
		const [menu, soup] = shown([menuRow(), dish("Soup")], SERVED);
		expect(menu.days).toEqual([5, 6, 7]);
		expect(menu.served_from).toBe("19:00");
		expect(menu.served_to).toBe("22:00");
		expect(menu.min_guests).toBe(4);
		expect(soup.min_guests).toBeUndefined();
		expect(soup.days).toBeUndefined();
	});

	it("the fewest guests are on the button, as at the till", () => {
		const wrapper = mountPreview(
			shown([menuRow(), category("Mains"), dish("Burger")], SERVED)
		);
		expect(menuButton(wrapper).find('[data-test="card-menu-guests"]').text()).toBe(
			"from 4 guests"
		);
	});

	it("its days, hours and fewest guests are in its tooltip, with what a click does", () => {
		const wrapper = mountPreview(
			shown([menuRow(), category("Mains"), dish("Burger")], SERVED)
		);
		expect(menuButton(wrapper).attributes("title")).toBe(
			"Menu du jour — Fri, Sat, Sun · 19:00–22:00 · from 4 guests — Edit this menu"
		);
	});

	it("a menu with no days, no hours and no fewest guests says nothing more than its name", () => {
		const wrapper = mountPreview(shown([menuRow(), category("Mains"), dish("Burger")], PLAIN));
		expect(menuButton(wrapper).find('[data-test="card-menu-guests"]').exists()).toBe(false);
		expect(menuButton(wrapper).attributes("title")).toBe("Menu du jour — Edit this menu");
	});
});

describe("an empty card says so", () => {
	const hint = (wrapper) => wrapper.find("[data-card-preview-empty]");

	it("a card with no row says it holds no dish yet", () => {
		const wrapper = mountPreview([]);
		expect(hint(wrapper).text()).toBe("No dish on this card yet");
	});

	it("a card with headings only says it too, since nothing would be sold from it", () => {
		const wrapper = mountPreview(shown([category("Mains")], PLAIN));
		expect(hint(wrapper).exists()).toBe(true);
	});

	it("a card holding a dish, or only a menu, says nothing", () => {
		expect(
			hint(mountPreview(shown([category("Mains"), dish("Burger")], PLAIN))).exists()
		).toBe(false);
		expect(hint(mountPreview(shown([menuRow()], PLAIN))).exists()).toBe(false);
	});

	it("a card whose only dish is off is empty for the till, and says so", () => {
		const off = { ...dish("Burger"), disabled: 1 };
		expect(hint(mountPreview(shown([category("Mains"), off], PLAIN))).exists()).toBe(true);
	});
});

describe("a menu button the person may not set is not drawn as one to click", () => {
	it("without the right to write the menus it has the plain cursor and no hover colour, and a click does nothing", async () => {
		const wrapper = mountPreview(shown([menuRow(), dish("Burger")], PLAIN), {
			canEditMenus: false,
		});
		const button = menuButton(wrapper);
		expect(button.classes()).toContain("cursor-default");
		expect(button.classes()).not.toContain("hover:bg-amber-50");
		expect(button.attributes("title")).toBe("Menu du jour");
		await button.trigger("click");
		expect(wrapper.emitted("edit-menu")).toBeUndefined();
	});

	it("with the right it keeps its hover colour and a click sets its menu", async () => {
		const wrapper = mountPreview(shown([menuRow(), dish("Burger")], PLAIN));
		const button = menuButton(wrapper);
		expect(button.classes()).not.toContain("cursor-default");
		expect(button.classes()).toContain("hover:bg-amber-50");
		await button.trigger("click");
		expect(wrapper.emitted("edit-menu")).toEqual([["MENU-1"]]);
	});

	it("at the till (the buttons alone) a click still picks the menu, with the hover colour", async () => {
		const wrapper = mount(CardMenuButtons, {
			props: {
				menus: [{ ...menuRow(), item_name: "Menu du jour", default_price: 36 }],
				formatPrice: String,
			},
			global: { mocks: { __: globalThis.__ } },
		});
		const button = menuButton(wrapper);
		expect(button.classes()).toContain("hover:bg-amber-50");
		expect(button.classes()).not.toContain("cursor-default");
		await button.trigger("click");
		expect(wrapper.emitted("pick")).toHaveLength(1);
	});

	it("buttons that are neither set nor picked do nothing and are drawn so", async () => {
		const wrapper = mount(CardMenuButtons, {
			props: { menus: [menuRow()], formatPrice: String, pickable: false },
			global: { mocks: { __: globalThis.__ } },
		});
		await menuButton(wrapper).trigger("click");
		expect(wrapper.emitted("pick")).toBeUndefined();
		expect(wrapper.emitted("edit")).toBeUndefined();
	});
});
