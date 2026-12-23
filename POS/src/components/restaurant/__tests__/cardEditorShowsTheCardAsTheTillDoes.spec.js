/**
 * //// Neoffice — added file (no upstream equivalent). The card editor may show the card as the till shows it (asked on 18.12.2026: « un côté
 * //// visuel, voir la carte affichée comme elle est dans la caisse pour pouvoir peut-être déplacer les boutons et éditer un bouton »). Layer 1
 * //// of that editor: seeing only. A switch « List / Card » at the top of the card; « Card » draws the families, the sub-families and the
 * //// tiles with the same components as the till, from what the editor holds (so an edit not saved yet shows). Moving and editing come later.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { rowsAsTheTillGetsThem } from "@/utils/cardPreview";

const call = vi.hoisted(() => vi.fn());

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
vi.mock("@/utils/apiWrapper", () => ({ call }));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }),
}));
vi.mock("@/composables/useStock", () => ({
	useStock: () => ({
		getStockStatus: () => ({ color: "bg-green-500", textColor: "text-white" }),
	}),
}));
//// Neoffice — the editor reads the till's profile for the price of a dish (asked on 20.12.2026)
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }))
vi.mock("@/stores/restaurant", () => ({
	useRestaurantStore: () => ({
		tillRestaurant: "The Bistro",
		ofTheRestaurant: () => ({ restaurant: "The Bistro" }),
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

const category = (label) => ({ item_type: "Category", label });
const sub = (label) => ({ item_type: "Category", label, is_subcategory: 1 });
const dish = (label, extra = {}) => ({
	item_type: "Item",
	label,
	item: label.toUpperCase(),
	price: 0,
	disabled: 0,
	...extra,
});

// Starters: Soup, Salad (off) | Mains: Burger, [Pasta: Penne] | Drinks: Cola
const rows = () => [
	category("Starters"),
	dish("Soup", { price: 6 }),
	dish("Salad", { disabled: 1 }),
	category("Mains"),
	dish("Burger"),
	sub("Pasta"),
	dish("Penne"),
	category("Drinks"),
	dish("Cola"),
];

const EXTRA = {
	SOUP: {
		item_name: "Soup of the day",
		image: "",
		custom_color: "",
		service_color: "#6BAF6B",
		default_price: 5,
	},
	BURGER: {
		item_name: "Burger",
		image: "",
		custom_color: "#EF4444",
		service_color: "#E39A4A",
		default_price: 18,
	},
	COLA: {
		item_name: "Cola",
		image: "",
		custom_color: "",
		service_color: "#5B9BD5",
		default_price: 4,
	},
};

async function editor(items = rows(), extra = EXTRA) {
	let saves = 0;
	call.mockReset();
	call.mockImplementation(async (method, args) => {
		if (method === "pos_next.api.restaurant.get_restaurant_cards")
			return [{ name: "Lunch", card_name: "Lunch", is_active: 1, is_permanent: 0 }];
		if (method === "frappe.client.get" && args.doctype === "Restaurant Card")
			return { name: "Lunch", card_name: "Lunch", is_active: 1, items };
		if (method === "pos_next.api.restaurant.get_card_items_extra") return extra;
		if (method === "pos_next.api.restaurant.get_card_items_stock") return {};
		if (method === "frappe.client.save") saves += 1;
		return null;
	});
	const wrapper = mount(CardEditor, {
		props: { modelValue: true },
		global: {
			stubs: { ProductManagement: true, ItemEditPanel: true, MenuDesignerDialog: true },
			mocks: { __: globalThis.__ },
		},
	});
	await flushPromises();
	await wrapper.vm.loadCardDetail("Lunch");
	await flushPromises();
	wrapper.saves = () => saves;
	return wrapper;
}

const viewButton = (wrapper, view) => wrapper.find(`[data-view="${view}"]`);
async function show(wrapper, view) {
	await viewButton(wrapper, view).trigger("click");
	await flushPromises();
}
const tiles = (wrapper) => wrapper.findAll("[data-card-tile]");
const tileNames = (wrapper) => tiles(wrapper).map((tile) => tile.find("[data-tile-name]").text());
const chips = (wrapper) => wrapper.findAll('[data-chip="family"]').map((chip) => chip.text());

describe("the rows of a card as the till gets them", () => {
	const extraOf = (row) => EXTRA[row.item];

	it("leave out the disabled dishes: the till sells none", () => {
		const names = rowsAsTheTillGetsThem(rows(), extraOf).map((row) => row.label);

		expect(names).not.toContain("Salad");
		expect(names).toContain("Soup");
	});

	it("give each dish the name, the colours and the price the till draws", () => {
		const burger = rowsAsTheTillGetsThem(rows(), extraOf).find(
			(row) => row.label === "Burger"
		);

		expect(burger).toMatchObject({
			item_name: "Burger",
			custom_color: "#EF4444",
			service_color: "#E39A4A",
			default_price: 18,
		});
	});

	it("keep the price of the card, and the global one beside it", () => {
		const soup = rowsAsTheTillGetsThem(rows(), extraOf).find((row) => row.label === "Soup");

		expect(soup.price).toBe(6);
		expect(soup.default_price).toBe(5);
	});

	it("say a menu by its name", () => {
		const menu = { item_type: "Menu", label: "Set", menu: "SET", price: 0 };
		const [row] = rowsAsTheTillGetsThem([menu], () => ({
			item_name: "Set menu",
			default_price: 24,
		}));

		expect(row.menu_name).toBe("Set menu");
		expect(row.default_price).toBe(24);
	});

	it("leave the rows it is given as they are", () => {
		const given = rows();
		const before = JSON.stringify(given);
		rowsAsTheTillGetsThem(given, extraOf);

		expect(JSON.stringify(given)).toBe(before);
	});

	it("do not fail on a dish the editor knows nothing about yet", () => {
		const [row] = rowsAsTheTillGetsThem([dish("Mystery")], () => undefined);

		expect(row.item_name).toBe("Mystery");
	});
});

describe("the switch List / Card of the card editor", () => {
	it("opens on the list, as before", async () => {
		const wrapper = await editor();

		expect(viewButton(wrapper, "list").attributes("aria-pressed")).toBe("true");
		expect(viewButton(wrapper, "card").attributes("aria-pressed")).toBe("false");
		expect(wrapper.findAll("[data-card-row]").length).toBeGreaterThan(0);
		expect(wrapper.find("[data-card-preview]").exists()).toBe(false);
	});

	it("shows the card as the till does: the families, then the tiles of every dish", async () => {
		const wrapper = await editor();
		await show(wrapper, "card");

		expect(wrapper.find("[data-card-preview]").exists()).toBe(true);
		expect(wrapper.findAll("[data-card-row]")).toHaveLength(0);
		expect(chips(wrapper)).toEqual(["Starters", "Mains", "Drinks"]);
		expect(tileNames(wrapper)).toEqual(["Soup of the day", "Burger", "Penne", "Cola"]);
	});

	it("draws the tile of a dish in its colour, its own before its group's", async () => {
		const wrapper = await editor();
		await show(wrapper, "card");
		const [soup, burger] = tiles(wrapper);

		expect(soup.attributes("style")).toContain("--tile-edge: #6BAF6B");
		expect(burger.attributes("style")).toContain("--tile-edge: #EF4444");
	});

	it("writes the price of the card, else the global one", async () => {
		const wrapper = await editor();
		await show(wrapper, "card");
		const prices = tiles(wrapper).map((tile) => tile.find("[data-tile-price]").text());

		expect(prices).toEqual(["6.00", "18.00", "0.00", "4.00"]);
	});

	it("shows one family when its chip is chosen, and every family again with « All »", async () => {
		const wrapper = await editor();
		await show(wrapper, "card");
		await wrapper.findAll('[data-chip="family"]')[1].trigger("click");

		expect(tileNames(wrapper)).toEqual(["Burger", "Penne"]);

		await wrapper.find('[data-chip="all"]').trigger("click");

		expect(tileNames(wrapper)).toHaveLength(4);
	});

	it("shows the sub-families of the family chosen, as the till does", async () => {
		const wrapper = await editor();
		await show(wrapper, "card");
		await wrapper.findAll('[data-chip="family"]')[1].trigger("click");

		expect(wrapper.find("[data-card-subchips]").text()).toContain("Pasta");
	});

	it("shows what is not saved yet", async () => {
		const wrapper = await editor();
		wrapper.vm.cardDetail.items.find((row) => row.label === "Soup").price = 7.5;
		await show(wrapper, "card");

		expect(tiles(wrapper)[0].find("[data-tile-price]").text()).toBe("7.50");
	});

	it("goes back to the list with its edits, and saves nothing by itself", async () => {
		const wrapper = await editor();
		wrapper.vm.cardDetail.items.find((row) => row.label === "Soup").price = 7.5;
		await show(wrapper, "card");
		await show(wrapper, "list");

		expect(wrapper.find("[data-card-preview]").exists()).toBe(false);
		expect(wrapper.findAll("[data-card-row]").length).toBeGreaterThan(0);
		expect(wrapper.vm.cardDetail.items.find((row) => row.label === "Soup").price).toBe(7.5);
		expect(wrapper.saves()).toBe(0);
	});

	it("keeps the view the manager chose when a card is loaded again", async () => {
		const wrapper = await editor();
		await show(wrapper, "card");
		await wrapper.vm.loadCardDetail("Lunch");
		await flushPromises();

		expect(wrapper.find("[data-card-preview]").exists()).toBe(true);
	});
});
