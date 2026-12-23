/**
 * //// Neoffice — added file (no upstream equivalent). Ticking or unticking « Count the portions the kitchen makes » in the item panel is a change like the others: the panel's « Save » lights up and
 * //// saves it (product owner, 13.12.2026: « quand on décoche la gestion de quantité, ça ne propose pas d'enregistrer »). It used to be saved at once, silently, with « Save » still grey.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

const call = vi.hoisted(() => vi.fn());
const restaurantStore = vi.hoisted(() => ({
	can: { edit_items: true, manage_cards: true, manage_options: true, edit_prices: true },
}));

vi.hoisted(() => {
	globalThis.__ = (msgid, args) =>
		Array.isArray(args) ? msgid.replace(/\{(\d+)\}/g, (_m, i) => args[Number(i)]) : msgid;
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
		getBadgesByType: () => [],
		getBadgeIconUrl: () => "",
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
const COUNTED = { counted: true, made: 20, left: 16, managed_by_stock: false };

async function panel(portions = COUNTED) {
	call.mockReset();
	let current = portions;
	call.mockImplementation(async (method, args) => {
		if (method === "pos_next.api.restaurant.get_item_edit_data") return BASE;
		if (method === "pos_next.api.portions.get_portion_setting") return current;
		if (method === "pos_next.api.portions.set_portions") {
			current = { ...current, counted: args.counted === 1 };
			return current;
		}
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

const saveButton = (wrapper) =>
	wrapper.findAll("button").find((button) => button.text() === "Save");
const portionCalls = () =>
	call.mock.calls.filter(([method]) => method === "pos_next.api.portions.set_portions");

describe("the portions box of the item panel", () => {
	it("leaves « Save » grey until the box is touched", async () => {
		const wrapper = await panel();

		expect(saveButton(wrapper).attributes("disabled")).toBeDefined();
	});

	it("lights « Save » up when the box is unticked, and saves it only when « Save » is pressed", async () => {
		const wrapper = await panel();

		await wrapper.get("[data-test=portions-counted]").setValue(false);

		expect(saveButton(wrapper).attributes("disabled")).toBeUndefined();
		expect(portionCalls()).toHaveLength(0);

		await saveButton(wrapper).trigger("click");
		await flushPromises();

		expect(portionCalls()).toEqual([
			["pos_next.api.portions.set_portions", { item: "Soup", counted: 0, made: undefined }],
		]);
	});

	it("lights « Save » up when the box is ticked", async () => {
		const wrapper = await panel({
			counted: false,
			made: null,
			left: null,
			managed_by_stock: false,
		});

		await wrapper.get("[data-test=portions-counted]").setValue(true);

		expect(saveButton(wrapper).attributes("disabled")).toBeUndefined();
	});

	it("goes grey again when the box goes back to where it was", async () => {
		const wrapper = await panel();

		await wrapper.get("[data-test=portions-counted]").setValue(false);
		await wrapper.get("[data-test=portions-counted]").setValue(true);

		expect(saveButton(wrapper).attributes("disabled")).toBeDefined();
	});
});
