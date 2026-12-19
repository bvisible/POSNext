/**
 * //// Neoffice — added file (no upstream equivalent). The item panel of the card editor shows and changes the texts of the item:
 * //// its description, and the web shop's short and long ones on the sites that have them (asked on 19.12.2026: the texts of a dish
 * //// are the item's, changed from the till as from the desk). Only the manager who may edit items sees them, and only what changed is sent.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

const call = vi.hoisted(() => vi.fn());
const restaurantStore = vi.hoisted(() => ({ can: {} }));

vi.hoisted(() => {
	globalThis.__ = (s) => s;
});

vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<div />" },
}));
vi.mock("@/utils/apiWrapper", () => ({ call }));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }),
}));
vi.mock("@/composables/useBadges", () => ({
	useBadges: () => ({
		loadMenuBadges: vi.fn(async () => {}),
		getBadgesByType: () => [],
		getBadgeIconUrl: () => "",
	}),
}));
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }));
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => restaurantStore }));

const { default: ItemEditPanel } = await import("../ItemEditPanel.vue");

const ITEM = {
	item_code: "Soup",
	description: "A hearty soup",
	has_webshop_texts: true,
	short_description: "Soup of the day",
	long_description: "Made every morning.\n\nWith bread.",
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
const MANAGER = { edit_items: true, edit_prices: true, manage_cards: true, manage_options: true };
const CARD_MANAGER = {
	edit_items: false,
	edit_prices: false,
	manage_cards: true,
	manage_options: true,
};

async function panel(can, data = ITEM) {
	call.mockReset();
	restaurantStore.can = can;
	call.mockImplementation(async (method) => {
		if (method === "pos_next.api.restaurant.get_item_edit_data") return data;
		if (method === "pos_next.api.portions.get_portion_setting") return { counted: false };
		return { status: "ok" };
	});
	const wrapper = mount(ItemEditPanel, {
		props: { itemCode: "Soup", itemName: "Soup", localPrice: 10, cardName: "Lunch" },
		global: {
			stubs: { ImageSearchDialog: true, ItemSaveConfirmDialog: true },
			mocks: { __: globalThis.__ },
		},
	});
	await flushPromises();
	return wrapper;
}

const detailsSent = () => {
	const sent = call.mock.calls.find(
		([name]) => name === "pos_next.api.restaurant.update_item_details"
	);
	return sent ? sent[1] : null;
};

describe("the texts of an item, in the item panel", () => {
	it("shows the description and the web shop's two, as the item says them", async () => {
		const wrapper = await panel(MANAGER);
		expect(wrapper.get("[data-test=item-description]").element.value).toBe("A hearty soup");
		expect(wrapper.get("[data-test=item-short-description]").element.value).toBe(
			"Soup of the day"
		);
		expect(wrapper.get("[data-test=item-long-description]").element.value).toBe(
			"Made every morning.\n\nWith bread."
		);
	});

	it("shows no web shop text on a site that has none", async () => {
		const wrapper = await panel(MANAGER, { ...ITEM, has_webshop_texts: false });
		expect(wrapper.find("[data-test=item-description]").exists()).toBe(true);
		expect(wrapper.find("[data-test=item-short-description]").exists()).toBe(false);
		expect(wrapper.find("[data-test=item-long-description]").exists()).toBe(false);
	});

	it("shows none of the three to a manager who may not edit items", async () => {
		const wrapper = await panel(CARD_MANAGER);
		expect(wrapper.find("[data-test=item-description]").exists()).toBe(false);
		expect(wrapper.find("[data-test=item-short-description]").exists()).toBe(false);
		expect(wrapper.find("[data-test=item-long-description]").exists()).toBe(false);
	});

	it("counts a change of a web shop text as a change to save", async () => {
		const wrapper = await panel(MANAGER);
		expect(wrapper.vm.hasChanges).toBe(false);
		await wrapper.get("[data-test=item-long-description]").setValue("New long text");
		expect(wrapper.vm.hasChanges).toBe(true);
	});

	it("sends only the text that was changed", async () => {
		const wrapper = await panel(MANAGER);
		await wrapper.get("[data-test=item-short-description]").setValue("Soup of the evening");
		expect(await wrapper.vm.save()).toBe(true);

		const sent = detailsSent();
		expect(sent.short_description).toBe("Soup of the evening");
		expect(sent).not.toHaveProperty("long_description");
	});

	it("sends no web shop text on a site that has none, even for a changed description", async () => {
		const wrapper = await panel(MANAGER, { ...ITEM, has_webshop_texts: false });
		await wrapper.get("[data-test=item-description]").setValue("A thick soup");
		expect(await wrapper.vm.save()).toBe(true);

		const sent = detailsSent();
		expect(sent.description).toBe("A thick soup");
		expect(sent).not.toHaveProperty("short_description");
		expect(sent).not.toHaveProperty("long_description");
	});

	it("sends nothing of the texts when something else was changed", async () => {
		const wrapper = await panel(MANAGER);
		wrapper.vm.editData.color = "#EF4444";
		await flushPromises();
		expect(await wrapper.vm.save()).toBe(true);

		const sent = detailsSent();
		expect(sent.color).toBe("#EF4444");
		expect(sent).not.toHaveProperty("short_description");
		expect(sent).not.toHaveProperty("long_description");
	});
});
