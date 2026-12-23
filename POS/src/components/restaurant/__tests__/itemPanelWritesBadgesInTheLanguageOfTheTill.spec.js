/**
 * //// Neoffice — added file (no upstream equivalent). The allergens, diets and qualities of the item panel are written in the language of the till, not in the English they are seeded in
 * //// (product owner, 13.12.2026: « allergènes… à traduire »): « Celery » reads « Céleri », a badge the restaurant made itself stays as typed, and the badge still saves under its own name.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

const call = vi.hoisted(() => vi.fn());
const restaurantStore = vi.hoisted(() => ({
	can: { edit_items: true, manage_cards: true, manage_options: true, edit_prices: true },
}));
const BADGES = vi.hoisted(() => [
	{
		name: "Celery",
		badge_name: "Celery",
		badge_type: "Allergen",
		color: "#84CC16",
		icon: "celery.svg",
	},
	{
		name: "Gluten-free bun",
		badge_name: "Gluten-free bun",
		badge_type: "Dietary",
		color: "#10b981",
		icon: "",
	},
]);

vi.hoisted(() => {
	const FRENCH = { "Celery:Menu Badge": "Céleri" };
	globalThis.__ = (msgid, args, ctx) => FRENCH[ctx ? `${msgid}:${ctx}` : msgid] || msgid;
});

vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<div />" },
}));
vi.mock("@/utils/apiWrapper", () => ({ call }));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), handleError: vi.fn() }),
}));
vi.mock("@/composables/useBadges", () => ({
	useBadges: () => ({
		loadMenuBadges: vi.fn(async () => {}),
		getBadgesByType: (type) => BADGES.filter((badge) => badge.badge_type === type),
		getBadgeIconUrl: (icon) => `/icons/${icon}`,
	}),
}));
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }));
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => restaurantStore }));

const { default: ItemEditPanel } = await import("../ItemEditPanel.vue");

const BASE = {
	item_code: "Soup",
	description: "",
	image: "",
	custom_color: "",
	item_group: "Starters",
	service_color: "",
	price_list_rate: 10,
	standard_rate: 10,
	badges: [],
	spice_level: 0,
	linked_option_groups: [],
	all_option_groups: [],
	is_stock_item: 0,
	stock: [],
};

async function panel() {
	call.mockReset();
	call.mockImplementation(async (method) =>
		method === "pos_next.api.restaurant.get_item_edit_data" ? BASE : { status: "ok" }
	);
	const wrapper = mount(ItemEditPanel, {
		props: { itemCode: "Soup", itemName: "Soup", localPrice: 10, cardName: "Lunch" },
		global: {
			stubs: {
				ImageSearchDialog: true,
				ItemSaveConfirmDialog: true,
				ItemPortionsSection: true,
			},
			mocks: { __: globalThis.__ },
		},
	});
	await flushPromises();
	return wrapper;
}

describe("the badges of a dish in the item panel", () => {
	it("are written in the language of the till, and as typed when the restaurant made them", async () => {
		const wrapper = await panel();

		const names = wrapper.findAll("button span.truncate").map((span) => span.text());
		expect(names).toContain("Céleri");
		expect(names).not.toContain("Celery");
		expect(names).toContain("Gluten-free bun");
	});

	it("keep the name the dish is saved with, whatever the language", async () => {
		const wrapper = await panel();
		const celery = wrapper.findAll("button").find((button) => button.text() === "Céleri");

		await celery.trigger("click");

		expect(wrapper.vm.editData.badges.has("Celery")).toBe(true);
	});
});
