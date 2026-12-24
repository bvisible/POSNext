/**
 * //// Neoffice — added file (no upstream equivalent). The menu buttons of the card editor's card view (asked on 18.12.2026: « quand on clique dessus, peut-être qu'on peut le
 * //// régler […] la position, elle est fixe du menu »): a menu button stands where the till puts it, so there is nothing to move; what can be set is what is in the menu, and a click
 * //// opens the menus window on that menu. And what a menu saved there does to the card must not drop the moves the manager has not saved yet.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";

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
const restaurantStore = vi.hoisted(() => ({ can: { manage_menus: true } }));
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
const { default: CardMenuButtons } = await import("../CardMenuButtons.vue");
const { default: MenuEditorDialog } = await import("../MenuEditorDialog.vue");

// The menus window, stood in for: it says which menu it was asked to open, and is told when a menu is saved
const MenusStub = defineComponent({
	name: "MenuEditorDialog",
	props: ["card", "openMenu", "startNew"],
	emits: ["close", "saved"],
	template: "<div data-menus-window />",
});

const category = (label) => ({ item_type: "Category", label });
const dish = (label) => ({
	item_type: "Item",
	label,
	item: label.toUpperCase(),
	price: 1,
	disabled: 0,
});
// The card sets no price of its own for a menu: the till shows the one the menu has
const menu = (name) => ({ item_type: "Menu", menu: name, label: name, price: 0 });
// Menus first, then Starters: Soup, Salad | Mains: Burger
const rows = () => [
	menu("LUNCH"),
	menu("KIDS"),
	category("Starters"),
	dish("Soup"),
	dish("Salad"),
	category("Mains"),
	dish("Burger"),
];

let cardReads;
let extraReads;

async function editor() {
	cardReads = 0;
	extraReads = 0;
	call.mockReset();
	call.mockImplementation(async (method, args) => {
		if (method === "pos_next.api.restaurant.get_restaurant_cards")
			return [
				{ name: "Lunch card", card_name: "Lunch card", is_active: 1, is_permanent: 0 },
			];
		if (method === "frappe.client.get" && args.doctype === "Restaurant Card") {
			cardReads += 1;
			return { name: "Lunch card", card_name: "Lunch card", is_active: 1, items: rows() };
		}
		if (method === "pos_next.api.restaurant.get_card_items_extra") {
			extraReads += 1;
			return {
				LUNCH: { item_name: "Menu du Jour", default_price: 36 },
				KIDS: { item_name: "Menu enfant", default_price: 14 },
			};
		}
		if (method === "pos_next.api.restaurant.get_card_items_stock") return {};
		return null;
	});
	const wrapper = mount(CardEditor, {
		props: { modelValue: true },
		global: {
			stubs: {
				ProductManagement: true,
				ItemEditPanel: true,
				MenuDesignerDialog: true,
				MenuEditorDialog: MenusStub,
				CardOrderDialog: true,
			},
			mocks: { __: globalThis.__ },
		},
	});
	await flushPromises();
	await wrapper.vm.loadCardDetail("Lunch card");
	await flushPromises();
	await wrapper.find('[data-view-switch] [data-view="card"]').trigger("click");
	await flushPromises();
	return wrapper;
}

const menuButton = (wrapper, index) =>
	wrapper.findAll('[data-card-preview] [data-test="card-menu-button"]')[index];
const menusWindow = (wrapper) => wrapper.findComponent(MenusStub);
const tileOf = (wrapper, name) =>
	wrapper
		.findAll("[data-card-preview] [data-card-tile]")
		.find((tile) => tile.find("[data-tile-name]").text() === name);
const order = (wrapper) => wrapper.vm.cardDetail.items.map((row) => row.label);

async function dragOnto(held, target) {
	await held.trigger("dragstart", { dataTransfer: { effectAllowed: "", setData: vi.fn() } });
	await target.trigger("dragover", { dataTransfer: { dropEffect: "" } });
	await target.trigger("drop");
	await held.trigger("dragend");
	await flushPromises();
}

describe("the menu buttons, alone", () => {
	const row = { item_type: "Menu", menu: "LUNCH", menu_name: "Menu du Jour", default_price: 36 };

	it("pick the menu when a click is for ordering, as the till has them", async () => {
		const wrapper = mount(CardMenuButtons, {
			props: { menus: [row] },
			global: { mocks: { __: globalThis.__ } },
		});
		await wrapper.get('[data-test="card-menu-button"]').trigger("click");

		expect(wrapper.emitted("pick")[0][0]).toEqual(row);
		expect(wrapper.emitted("edit")).toBeUndefined();
	});

	it("ask for the menu to be set when the card view makes them editable, and pick nothing", async () => {
		const wrapper = mount(CardMenuButtons, {
			props: { menus: [row], editable: true },
			global: { mocks: { __: globalThis.__ } },
		});
		await wrapper.get('[data-test="card-menu-button"]').trigger("click");

		expect(wrapper.emitted("edit")[0][0]).toEqual(row);
		expect(wrapper.emitted("pick")).toBeUndefined();
	});

	it("say what a click does when it sets the menu", () => {
		const wrapper = mount(CardMenuButtons, {
			props: { menus: [row], editable: true },
			global: { mocks: { __: globalThis.__ } },
		});

		expect(wrapper.get('[data-test="card-menu-button"]').attributes("title")).toContain(
			"Menu du Jour"
		);
		expect(wrapper.get('[data-test="card-menu-button"]').attributes("title")).toContain(
			"Edit"
		);
	});
});

describe("a menu button of the card view", () => {
	it("opens the menus window on that menu", async () => {
		const wrapper = await editor();
		expect(menusWindow(wrapper).exists()).toBe(false);
		await menuButton(wrapper, 1).trigger("click");
		await flushPromises();

		expect(menusWindow(wrapper).exists()).toBe(true);
		expect(menusWindow(wrapper).props("openMenu")).toBe("KIDS");
		expect(menusWindow(wrapper).props("card")).toBe("Lunch card");
	});

	it("opens the window on the first menu when it is the list's button that asks", async () => {
		const wrapper = await editor();
		await menuButton(wrapper, 1).trigger("click");
		await flushPromises();
		menusWindow(wrapper).vm.$emit("close");
		await flushPromises();
		await wrapper.get('[data-test="open-menu-editor"]').trigger("click");
		await flushPromises();

		expect(menusWindow(wrapper).props("openMenu")).toBe("");
	});

	//// Neoffice — « + Menu » next to « Item »: the drawer opens on a menu to write (21.12.2026)
	it("opens the drawer on a blank menu from the toolbar's « + Menu »", async () => {
		const wrapper = await editor();
		await wrapper.get("[data-add-menu]").trigger("click");
		await flushPromises();

		expect(menusWindow(wrapper).props("startNew")).toBe(true);
		expect(menusWindow(wrapper).props("openMenu")).toBe("");
	});

	it("opens the drawer on a menu when its row is clicked in the list", async () => {
		const wrapper = await editor();
		await wrapper.get("[data-view=list]").trigger("click");
		await flushPromises();
		const rows = wrapper.findAll("[data-card-row]");
		await rows[1].trigger("click");
		await flushPromises();

		expect(menusWindow(wrapper).props("openMenu")).toBe("KIDS");
		expect(menusWindow(wrapper).props("startNew")).toBe(false);
	});

	it("does nothing for a person who may not write the menus", async () => {
		restaurantStore.can = { manage_menus: false };
		const wrapper = await editor();
		await menuButton(wrapper, 0).trigger("click");
		await flushPromises();
		restaurantStore.can = { manage_menus: true };

		expect(menusWindow(wrapper).exists()).toBe(false);
	});

	it("can not be dragged: its place is the till's, at the left of the families", async () => {
		const wrapper = await editor();

		expect(menuButton(wrapper, 0).attributes("draggable")).toBeUndefined();
	});
});

describe("a menu saved from the menus window", () => {
	it("keeps the moves not saved yet, and reads what the card says of its menus again", async () => {
		const wrapper = await editor();
		await dragOnto(tileOf(wrapper, "Soup"), tileOf(wrapper, "Salad"));
		await menuButton(wrapper, 0).trigger("click");
		await flushPromises();
		const reads = cardReads;
		const extras = extraReads;
		menusWindow(wrapper).vm.$emit("saved", { name: "LUNCH" });
		await flushPromises();

		expect(order(wrapper).slice(2, 5)).toEqual(["Starters", "Salad", "Soup"]);
		expect(cardReads).toBe(reads);
		expect(extraReads).toBe(extras + 1);
	});

	it("reads the card again when no move is waiting, as it always did", async () => {
		const wrapper = await editor();
		await menuButton(wrapper, 0).trigger("click");
		await flushPromises();
		const reads = cardReads;
		menusWindow(wrapper).vm.$emit("saved", { name: "LUNCH" });
		await flushPromises();

		expect(cardReads).toBe(reads + 1);
	});

	it("shows the new price on the button", async () => {
		const wrapper = await editor();
		call.mockImplementation(async (method, args) => {
			if (method === "pos_next.api.restaurant.get_card_items_extra")
				return {
					LUNCH: { item_name: "Menu du Jour", default_price: 40 },
					KIDS: { item_name: "Menu enfant", default_price: 14 },
				};
			if (method === "frappe.client.get" && args.doctype === "Restaurant Card")
				return {
					name: "Lunch card",
					card_name: "Lunch card",
					is_active: 1,
					items: rows(),
				};
			return {};
		});
		expect(menuButton(wrapper, 0).find('[data-test="card-menu-price"]').text()).toContain(
			"36"
		);
		await menuButton(wrapper, 0).trigger("click");
		await flushPromises();
		menusWindow(wrapper).vm.$emit("saved", { name: "LUNCH" });
		await flushPromises();

		expect(menuButton(wrapper, 0).find('[data-test="card-menu-price"]').text()).toContain(
			"40"
		);
	});
});

describe("the menus window asked for a menu", () => {
	const WEEK = {
		name: "MENU-1",
		menu_name: "Menu de la semaine",
		price: 24.5,
		description: "",
		is_active: 1,
		courses: [],
	};
	const FETES = { ...WEEK, name: "MENU-2", menu_name: "Menu des fêtes" };

	async function open(props) {
		call.mockReset();
		call.mockImplementation(async (method) =>
			method === "pos_next.api.restaurant.get_menus_to_edit"
				? { menus: [WEEK, FETES], today: 3 }
				: null
		);
		const wrapper = mount(MenuEditorDialog, {
			props,
			global: { mocks: { __: globalThis.__ } },
			attachTo: document.body,
		});
		await flushPromises();
		return wrapper;
	}

	it("opens that menu instead of the first", async () => {
		const wrapper = await open({ card: "Lunch card", openMenu: "MENU-2" });

		expect(wrapper.get('[data-test="menu-name"]').element.value).toBe("Menu des fêtes");
		wrapper.unmount();
	});

	it("opens the first menu when none is asked for, or the one asked for is not there", async () => {
		const first = await open({ card: "Lunch card" });
		expect(first.get('[data-test="menu-name"]').element.value).toBe("Menu de la semaine");
		first.unmount();

		const missing = await open({ card: "Lunch card", openMenu: "MENU-9" });
		expect(missing.get('[data-test="menu-name"]').element.value).toBe("Menu de la semaine");
		missing.unmount();
	});
});

describe("« Order from the card »", () => {
	it("opens the ordering window on the card that is selected, for whoever may write the shopping list", async () => {
		const without = await editor();
		expect(without.find("[data-order-from-card]").exists()).toBe(false);
		restaurantStore.can = { manage_menus: true, manage_shopping: true };
		const wrapper = await editor();
		await wrapper.find("[data-order-from-card]").trigger("click");
		restaurantStore.can = { manage_menus: true };
		const order = wrapper.findComponent({ name: "CardOrderDialog" });
		expect(order.exists()).toBe(true);
		expect(order.props("card")).toBe("Lunch card");
	});
});
