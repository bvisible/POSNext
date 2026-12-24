/**
 * //// Neoffice — added file (no upstream equivalent). The card editor shows where a dragged row or tile will land (asked on 20.12.2026: « on voit pas visuellement assez bien là où on va le poser […]
 * //// je sais pas si tu arrives à écarter pour montrer où ça va être posé, que c'est sur la carte ou dans la liste »). A bar stands at the place and the two rows (or tiles) beside it draw apart; the place is
 * //// the one the drop really gives, and the marks go as soon as the drag ends or leaves.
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
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }));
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
const dish = (label) => ({ item_type: "Item", label, item: label.toUpperCase(), item_name: label, price: 1, disabled: 0 });

// Starters: Soup, Salad | Mains: Burger, Pasta | Drinks: Cola, Beer
const rows = () => [
	category("Starters"),
	dish("Soup"),
	dish("Salad"),
	category("Mains"),
	dish("Burger"),
	dish("Pasta"),
	category("Drinks"),
	dish("Cola"),
	dish("Beer"),
];

let saved;
async function editor(view = "list") {
	saved = null;
	call.mockReset();
	call.mockImplementation(async (method, args) => {
		if (method === "pos_next.api.restaurant.get_restaurant_cards")
			return [{ name: "Lunch", card_name: "Lunch", is_active: 1, is_permanent: 0 }];
		if (method === "frappe.client.get" && args.doctype === "Restaurant Card")
			return { name: "Lunch", card_name: "Lunch", is_active: 1, items: rows() };
		if (method === "pos_next.api.restaurant.get_card_items_extra") return {};
		if (method === "pos_next.api.restaurant.get_card_items_stock") return {};
		if (method === "frappe.client.save") saved = args.doc;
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
	if (view === "card") {
		await wrapper.find('[data-view-switch] [data-view="card"]').trigger("click");
		await flushPromises();
	}
	return wrapper;
}

const held = { dataTransfer: { effectAllowed: "", dropEffect: "", setData: vi.fn() } };

describe("the list shows where a drop lands", () => {
	const rowOf = (wrapper, text) => wrapper.findAll("[data-card-row]").find((row) => row.text().includes(text));
	// The rows that wear a mark: the label of each (read from the card's own list, the row's text holds more), its bar and its spread
	const marked = (wrapper) =>
		wrapper
			.findAll("[data-card-row]")
			.map((row, at) => [wrapper.vm.cardDetail.items[at].label, row.attributes("data-landing") ?? "", row.attributes("data-spread") ?? ""])
			.filter(([, landing, spread]) => landing || spread);

	it("puts a bar before the row a dish from below is aimed at, and draws that row and the one above apart", async () => {
		const wrapper = await editor();
		await rowOf(wrapper, "Cola").trigger("dragstart", held);
		await rowOf(wrapper, "Salad").trigger("dragover", held);

		expect(marked(wrapper)).toEqual([
			["Soup", "", "up"],
			["Salad", "before", "down"],
		]);
	});

	it("puts the bar after the row a dish from above is aimed at: that is where it lands", async () => {
		const wrapper = await editor();
		await rowOf(wrapper, "Soup").trigger("dragstart", held);
		await rowOf(wrapper, "Burger").trigger("dragover", held);

		// It lands between Burger and Pasta: the bar is before Pasta
		expect(marked(wrapper)).toEqual([
			["Burger", "", "up"],
			["Pasta", "before", "down"],
		]);
	});

	it("puts the bar after the last row when the group goes last", async () => {
		const wrapper = await editor();
		await rowOf(wrapper, "Soup").trigger("dragstart", held);
		await rowOf(wrapper, "Beer").trigger("dragover", held);

		expect(marked(wrapper)).toEqual([["Beer", "after", "up"]]);
	});

	it("shows where a whole category lands: before the category it goes up to", async () => {
		const wrapper = await editor();
		await rowOf(wrapper, "Drinks").trigger("dragstart", held);
		await rowOf(wrapper, "Burger").trigger("dragover", held);

		expect(marked(wrapper)).toEqual([
			["Salad", "", "up"],
			["Mains", "before", "down"],
		]);
	});

	it("marks nothing when the drop would change nothing, before a drag, and once it is over", async () => {
		const wrapper = await editor();
		expect(marked(wrapper)).toEqual([]);

		await rowOf(wrapper, "Mains").trigger("dragstart", held);
		await rowOf(wrapper, "Pasta").trigger("dragover", held);
		// A group aimed at one of its own rows stays where it is
		expect(marked(wrapper)).toEqual([]);

		await rowOf(wrapper, "Cola").trigger("dragover", held);
		expect(marked(wrapper).length).toBeGreaterThan(0);
		await rowOf(wrapper, "Mains").trigger("dragend", held);
		expect(marked(wrapper)).toEqual([]);
	});

	it("keeps the place when the pointer is in the gap between two rows, and drops there", async () => {
		const wrapper = await editor();
		await rowOf(wrapper, "Cola").trigger("dragstart", held);
		await rowOf(wrapper, "Salad").trigger("dragover", held);

		const list = wrapper.find("[data-card-list]");
		await list.trigger("dragover", held);
		expect(marked(wrapper).length).toBe(2);
		await list.trigger("drop", held);
		await flushPromises();
		await wrapper.vm.saveCard();

		expect(saved.items.map((row) => row.label).slice(0, 4)).toEqual(["Starters", "Soup", "Cola", "Salad"]);
		expect(marked(wrapper)).toEqual([]);
	});

	it("clears the marks when the pointer leaves the list", async () => {
		const wrapper = await editor();
		await rowOf(wrapper, "Cola").trigger("dragstart", held);
		await rowOf(wrapper, "Salad").trigger("dragover", held);
		expect(marked(wrapper).length).toBe(2);

		await wrapper.find("[data-card-list]").trigger("dragleave", { relatedTarget: null });

		expect(marked(wrapper)).toEqual([]);
	});

	it("puts the bar on the next row that is shown when the place is inside a folded group", async () => {
		const wrapper = await editor();
		// Fold « Starters »: Soup and Salad are hidden
		await rowOf(wrapper, "Starters").find("[data-group-toggle]").trigger("click");
		await rowOf(wrapper, "Cola").trigger("dragstart", held);
		await rowOf(wrapper, "Starters").trigger("dragover", held);

		// A dish dropped on a heading from below goes before it: the bar is before « Starters »
		expect(marked(wrapper)).toEqual([["Starters", "before", "down"]]);
	});
});

describe("the card view shows where a tile lands", () => {
	const tileOf = (wrapper, name) =>
		wrapper
			.findAll("[data-card-preview] [data-card-tile]")
			.find((tile) => tile.find("[data-tile-name]").text() === name);
	const titleOf = (wrapper, text) =>
		wrapper.findAll("[data-card-preview] [data-card-heading]").find((title) => title.text() === text);
	const chipOf = (wrapper, label) =>
		wrapper.findAll('[data-card-preview] [data-card-chips="top"] [data-chip="family"]').find((chip) => chip.text() === label);
	const marked = (wrapper) =>
		wrapper
			.findAll("[data-card-preview] [data-card-tile]")
			.filter((tile) => tile.attributes("data-landing") || tile.attributes("data-spread"))
			.map((tile) => [tile.find("[data-tile-name]").text(), tile.attributes("data-landing") ?? "", tile.attributes("data-spread") ?? ""]);

	it("puts a bar before the tile aimed at when the one held comes from another group", async () => {
		const wrapper = await editor("card");
		await tileOf(wrapper, "Cola").trigger("dragstart", held);
		await tileOf(wrapper, "Salad").trigger("dragover", held);

		// It lands between Soup and Salad
		expect(marked(wrapper)).toEqual([
			["Soup", "", "prev"],
			["Salad", "before", "next"],
		]);
	});

	it("puts the bar after the last tile of its group when the one held goes last", async () => {
		const wrapper = await editor("card");
		await tileOf(wrapper, "Soup").trigger("dragstart", held);
		await tileOf(wrapper, "Salad").trigger("dragover", held);

		expect(marked(wrapper)).toEqual([["Salad", "after", "prev"]]);
	});

	it("puts the bar before the first tile of a group when the tile is dropped on its title", async () => {
		const wrapper = await editor("card");
		await tileOf(wrapper, "Cola").trigger("dragstart", held);
		await titleOf(wrapper, "Mains").trigger("dragover", held);

		expect(marked(wrapper)).toEqual([["Burger", "before", "next"]]);
	});

	it("marks no tile when a family button is held, and none once the drag is over", async () => {
		const wrapper = await editor("card");
		await chipOf(wrapper, "Drinks").trigger("dragstart", held);
		await chipOf(wrapper, "Starters").trigger("dragover", held);
		expect(marked(wrapper)).toEqual([]);
		await chipOf(wrapper, "Drinks").trigger("dragend", held);

		await tileOf(wrapper, "Cola").trigger("dragstart", held);
		await tileOf(wrapper, "Salad").trigger("dragover", held);
		expect(marked(wrapper).length).toBe(2);
		await tileOf(wrapper, "Cola").trigger("dragend", held);
		expect(marked(wrapper)).toEqual([]);
	});

	it("marks nothing for a tile aimed at itself", async () => {
		const wrapper = await editor("card");
		await tileOf(wrapper, "Soup").trigger("dragstart", held);
		await tileOf(wrapper, "Soup").trigger("dragover", held);

		expect(marked(wrapper)).toEqual([]);
	});
});
