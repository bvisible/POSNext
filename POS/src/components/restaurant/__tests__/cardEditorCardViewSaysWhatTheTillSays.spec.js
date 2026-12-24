/**
 * //// Neoffice — added file (no upstream equivalent). What the card view of the card editor says as the till does (found by the independent test of 18.12.2026): an
 * //// empty card says so instead of drawing a blank strip.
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

const category = (label) => ({ item_type: "Category", label });
const dish = (label) => ({
	item_type: "Item",
	label,
	item: label.toUpperCase(),
	price: 0,
	disabled: 0,
});

const shown = (rows) => rowsAsTheTillGetsThem(rows);
const mountPreview = (rows, props = {}) =>
	mount(CardPreview, {
		props: { rows, formatPrice: (value) => String(value), ...props },
		global: { mocks: { __: globalThis.__ } },
	});

describe("an empty card says so", () => {
	const hint = (wrapper) => wrapper.find("[data-card-preview-empty]");

	it("a card with no row says it holds no dish yet", () => {
		const wrapper = mountPreview([]);
		expect(hint(wrapper).text()).toBe("No dish on this card yet");
	});

	it("a card with headings only says it too, since nothing would be sold from it", () => {
		const wrapper = mountPreview(shown([category("Mains")]));
		expect(hint(wrapper).exists()).toBe(true);
	});

	it("a card holding a dish says nothing", () => {
		expect(
			hint(mountPreview(shown([category("Mains"), dish("Burger")]))).exists()
		).toBe(false);
	});

	it("a card whose only dish is off is empty for the till, and says so", () => {
		const off = { ...dish("Burger"), disabled: 1 };
		expect(hint(mountPreview(shown([category("Mains"), off]))).exists()).toBe(true);
	});
});
