/**
 * //// Neoffice — added file (no upstream equivalent). « Order from the card » in the card editor (22.12.2026).
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

const call = vi.hoisted(() => vi.fn());

vi.hoisted(() => {
	globalThis.__ = (msgid, args) =>
		Array.isArray(args)
			? msgid.replace(/\{(\d+)\}/g, (_match, index) => args[Number(index)])
			: msgid;
});

vi.mock("frappe-ui", () => ({
	Button: { props: ["loading"], template: "<button><slot /></button>" },
	Dialog: {
		props: ["modelValue", "options"],
		template:
			'<div v-if="modelValue" :data-dialog="options && options.title"><slot name="body-content" /><slot name="actions" /></div>',
	},
	Input: { template: "<input />" },
}));
vi.mock("@/utils/apiWrapper", () => ({ call }));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }),
}));
vi.mock("@/composables/useStock", () => ({
	useStock: () => ({
		getStockStatus: () => ({ color: "bg-green-500", textColor: "text-white" }),
	}),
}));
const restaurantStore = vi.hoisted(() => ({ can: {} }));
//// Neoffice — the editor reads the till's profile for the price of a dish (asked on 20.12.2026)
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }))
vi.mock("@/stores/restaurant", () => ({
	useRestaurantStore: () => ({
		can: restaurantStore.can,
		tillRestaurant: "The Bistro",
		ofTheRestaurant: () => ({ restaurant: "The Bistro" }),
		fetchActiveMenus: vi.fn(),
	}),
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

const { default: CardEditor } = await import("../CardEditor.vue");

async function editor() {
	call.mockReset();
	call.mockImplementation(async (method, args) => {
		if (method === "pos_next.api.restaurant.get_restaurant_cards")
			return [{ name: "Lunch card", card_name: "Lunch card", is_active: 1, is_permanent: 0 }];
		if (method === "frappe.client.get" && args.doctype === "Restaurant Card")
			return { name: "Lunch card", card_name: "Lunch card", is_active: 1, items: [] };
		if (method.endsWith("get_card_items_extra") || method.endsWith("get_card_items_stock")) return {};
		return null;
	});
	const wrapper = mount(CardEditor, {
		props: { modelValue: true },
		global: {
			stubs: { CreateItemDialog: true, ItemEditPanel: true, MenuDesignerDialog: true, CardOrderDialog: true },
			mocks: { __: globalThis.__ },
		},
	});
	await flushPromises();
	await wrapper.vm.loadCardDetail("Lunch card");
	await flushPromises();
	return wrapper;
}

describe("« Order from the card »", () => {
	it("opens the ordering window on the card that is selected, for whoever may write the shopping list", async () => {
		const without = await editor();
		expect(without.find("[data-order-from-card]").exists()).toBe(false);
		restaurantStore.can = { manage_shopping: true };
		const wrapper = await editor();
		await wrapper.find("[data-order-from-card]").trigger("click");
		restaurantStore.can = {};
		const order = wrapper.findComponent({ name: "CardOrderDialog" });
		expect(order.exists()).toBe(true);
		expect(order.props("card")).toBe("Lunch card");
	});
});
