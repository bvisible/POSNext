/**
 * //// Neoffice — added file (no upstream equivalent). Layer 2 of the visual card editor (asked on 18.12.2026: « déplacer les boutons »): in the
 * //// card view the tiles and the family buttons are dragged. A tile dropped on another tile takes its place (in its group, or in another one);
 * //// dropped on a group title or a family button it becomes the first of that group; a family button dropped on another moves the whole group.
 * //// The card is changed in the editor only: nothing is saved before « Save ».
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { moveInto } from "@/utils/cardGroupMoves";
import { decideMove, headingRowOf, rowsAsTheTillGetsThem } from "@/utils/cardPreview";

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
	price: 1,
	disabled: 0,
	...extra,
});

// Starters: Soup, Salad | Mains: Burger, Steak, [Pasta: Penne, Risotto] | Drinks: Cola
const rows = () => [
	category("Starters"),
	dish("Soup"),
	dish("Salad"),
	category("Mains"),
	dish("Burger"),
	dish("Steak"),
	sub("Pasta"),
	dish("Penne"),
	dish("Risotto"),
	category("Drinks"),
	dish("Cola"),
];
const labels = (list) => list.map((row) => row.label);

describe("moving a row to the top of a group", () => {
	it("puts a dish first under a heading below it", () => {
		const list = rows();
		expect(moveInto(list, 1, 9)).toBe(true);
		expect(labels(list).slice(-3)).toEqual(["Drinks", "Soup", "Cola"]);
	});

	it("puts a dish first under a heading above it", () => {
		const list = rows();
		expect(moveInto(list, 10, 3)).toBe(true);
		expect(labels(list).slice(3, 6)).toEqual(["Mains", "Cola", "Burger"]);
	});

	it("puts a dish first in a sub-category", () => {
		const list = rows();
		expect(moveInto(list, 4, 6)).toBe(true);
		expect(labels(list).slice(3, 8)).toEqual(["Mains", "Steak", "Pasta", "Burger", "Penne"]);
	});

	it("does nothing for a dish that is already the first", () => {
		const list = rows();
		expect(moveInto(list, 1, 0)).toBe(false);
		expect(labels(list)).toEqual(labels(rows()));
	});

	it("never moves a heading: it takes its group, which `moveGroup` does", () => {
		const list = rows();
		expect(moveInto(list, 3, 9)).toBe(false);
		expect(labels(list)).toEqual(labels(rows()));
	});
});

describe("the heading a name stands for", () => {
	const shown = rowsAsTheTillGetsThem(rows());

	it("is the category of that name", () => {
		expect(headingRowOf(shown, "Drinks", null)).toBe(9);
	});

	it("is the sub-category of that name under its category", () => {
		expect(headingRowOf(shown, "Mains", "Pasta")).toBe(6);
	});

	it("is none for a name the card does not have", () => {
		expect(headingRowOf(shown, "Wines", null)).toBe(-1);
		expect(headingRowOf(shown, "Starters", "Pasta")).toBe(-1);
	});
});

describe("what a drop does", () => {
	const tile = (row) => ({ kind: "tile", row });
	const top = (row) => ({ kind: "top", row });
	const subChip = (row) => ({ kind: "sub", row });
	const heading = (row) => ({ kind: "heading", row });

	it("moves a tile onto another tile", () => {
		expect(decideMove(tile(1), tile(5))).toEqual({ from: 1, to: 5, into: false });
	});

	it("puts a tile first in the group of a title, a family button or a sub-family button", () => {
		expect(decideMove(tile(1), heading(9))).toEqual({ from: 1, to: 9, into: true });
		expect(decideMove(tile(1), top(9))).toEqual({ from: 1, to: 9, into: true });
		expect(decideMove(tile(1), subChip(6))).toEqual({ from: 1, to: 6, into: true });
	});

	it("moves a family button onto another one, and a sub-family onto another", () => {
		expect(decideMove(top(0), top(9))).toEqual({ from: 0, to: 9, into: false });
		expect(decideMove(subChip(6), subChip(12))).toEqual({ from: 6, to: 12, into: false });
	});

	it("refuses what would break the card: a family onto a tile, a title or a sub-family; a drop on itself", () => {
		expect(decideMove(top(0), tile(5))).toBe(null);
		expect(decideMove(top(0), heading(9))).toBe(null);
		expect(decideMove(top(0), subChip(6))).toBe(null);
		expect(decideMove(subChip(6), top(0))).toBe(null);
		expect(decideMove(tile(1), tile(1))).toBe(null);
		expect(decideMove(top(0), top(0))).toBe(null);
		expect(decideMove(null, tile(1))).toBe(null);
	});
});

let saved;

async function editor(items = rows()) {
	saved = null;
	call.mockReset();
	call.mockImplementation(async (method, args) => {
		if (method === "pos_next.api.restaurant.get_restaurant_cards")
			return [{ name: "Lunch", card_name: "Lunch", is_active: 1, is_permanent: 0 }];
		if (method === "frappe.client.get" && args.doctype === "Restaurant Card")
			return { name: "Lunch", card_name: "Lunch", is_active: 1, items };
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
	await wrapper.find('[data-view-switch] [data-view="card"]').trigger("click");
	await flushPromises();
	return wrapper;
}

const tileOf = (wrapper, name) =>
	wrapper
		.findAll("[data-card-preview] [data-card-tile]")
		.find((tile) => tile.find("[data-tile-name]").text() === name);
const chipOf = (wrapper, label, level = "top") =>
	wrapper
		.findAll(`[data-card-preview] [data-card-chips="${level}"] [data-chip="family"]`)
		.find((chip) => chip.text() === label);
const titleOf = (wrapper, text) =>
	wrapper
		.findAll("[data-card-preview] [data-card-heading]")
		.find((title) => title.text() === text);
const order = (wrapper) => wrapper.vm.cardDetail.items.map((row) => row.label);

async function drag(wrapper, held, target) {
	await held.trigger("dragstart", { dataTransfer: { effectAllowed: "", setData: vi.fn() } });
	await target.trigger("dragover", { dataTransfer: { dropEffect: "" } });
	await target.trigger("drop");
	await held.trigger("dragend");
	await flushPromises();
}

describe("the card view of the editor, arranged by dragging", () => {
	it("makes the tiles and the family buttons draggable, as the list is", async () => {
		const wrapper = await editor();

		expect(tileOf(wrapper, "Soup").attributes("draggable")).toBe("true");
		expect(chipOf(wrapper, "Mains").attributes("draggable")).toBe("true");
	});

	it("moves a tile onto another one of its group: it takes its place", async () => {
		const wrapper = await editor();
		await drag(wrapper, tileOf(wrapper, "Burger"), tileOf(wrapper, "Steak"));

		expect(order(wrapper).slice(3, 6)).toEqual(["Mains", "Steak", "Burger"]);
	});

	it("moves a tile from below onto one above: it goes before it", async () => {
		const wrapper = await editor();
		await drag(wrapper, tileOf(wrapper, "Steak"), tileOf(wrapper, "Burger"));

		expect(order(wrapper).slice(3, 6)).toEqual(["Mains", "Steak", "Burger"]);
	});

	it("moves a tile into another group by dropping it on a tile of that group", async () => {
		const wrapper = await editor();
		await drag(wrapper, tileOf(wrapper, "Soup"), tileOf(wrapper, "Cola"));

		expect(order(wrapper).slice(-3)).toEqual(["Drinks", "Cola", "Soup"]);
	});

	it("moves a tile to the top of a group by dropping it on the title of the group", async () => {
		const wrapper = await editor();
		await drag(wrapper, tileOf(wrapper, "Soup"), titleOf(wrapper, "Drinks"));

		expect(order(wrapper).slice(-3)).toEqual(["Drinks", "Soup", "Cola"]);
	});

	it("moves a tile to the top of a group by dropping it on its family button", async () => {
		const wrapper = await editor();
		await drag(wrapper, tileOf(wrapper, "Cola"), chipOf(wrapper, "Starters"));

		expect(order(wrapper).slice(0, 3)).toEqual(["Starters", "Cola", "Soup"]);
	});

	it("moves a whole group by dropping its family button on another one", async () => {
		const wrapper = await editor();
		await drag(wrapper, chipOf(wrapper, "Drinks"), chipOf(wrapper, "Starters"));

		expect(order(wrapper)).toEqual([
			"Drinks",
			"Cola",
			"Starters",
			"Soup",
			"Salad",
			"Mains",
			"Burger",
			"Steak",
			"Pasta",
			"Penne",
			"Risotto",
		]);
	});

	it("moves a sub-family with its dishes by dropping its button on another sub-family's", async () => {
		const items = [
			category("Mains"),
			dish("Burger"),
			sub("Pasta"),
			dish("Penne"),
			sub("Pizza"),
			dish("Margherita"),
		];
		const wrapper = await editor(items);
		await chipOf(wrapper, "Mains").trigger("click");
		await drag(wrapper, chipOf(wrapper, "Pizza", "sub"), chipOf(wrapper, "Pasta", "sub"));

		expect(order(wrapper)).toEqual([
			"Mains",
			"Burger",
			"Pizza",
			"Margherita",
			"Pasta",
			"Penne",
		]);
	});

	it("shows the card as it now is, and the list too", async () => {
		const wrapper = await editor();
		await drag(wrapper, tileOf(wrapper, "Soup"), tileOf(wrapper, "Salad"));

		const names = wrapper
			.findAll("[data-card-preview] [data-tile-name]")
			.map((name) => name.text());
		expect(names.slice(0, 2)).toEqual(["Salad", "Soup"]);

		await wrapper.find('[data-view-switch] [data-view="list"]').trigger("click");
		await flushPromises();
		expect(wrapper.findAll("[data-card-row]")[1].text()).toContain("Salad");
	});

	it("saves nothing until « Save » is pressed, and then saves the new order", async () => {
		const wrapper = await editor();
		await drag(wrapper, tileOf(wrapper, "Burger"), tileOf(wrapper, "Steak"));
		expect(saved).toBe(null);

		await wrapper.vm.saveCard();
		await flushPromises();
		expect(saved.items.map((row) => row.label).slice(3, 6)).toEqual([
			"Mains",
			"Steak",
			"Burger",
		]);
	});

	it("leaves the card alone when a tile is dropped on itself", async () => {
		const wrapper = await editor();
		await drag(wrapper, tileOf(wrapper, "Soup"), tileOf(wrapper, "Soup"));

		expect(order(wrapper)).toEqual(labels(rows()));
	});

	it("leaves the card alone when a family button is dropped on a tile", async () => {
		const wrapper = await editor();
		await drag(wrapper, chipOf(wrapper, "Drinks"), tileOf(wrapper, "Soup"));

		expect(order(wrapper)).toEqual(labels(rows()));
	});

	it("moves the right dish when another one is switched off above it", async () => {
		const items = rows();
		items[1].disabled = 1; // Soup: not on the card the till sells
		const wrapper = await editor(items);
		await drag(wrapper, tileOf(wrapper, "Cola"), tileOf(wrapper, "Salad"));

		expect(order(wrapper).slice(0, 4)).toEqual(["Starters", "Soup", "Cola", "Salad"]);
	});
});
