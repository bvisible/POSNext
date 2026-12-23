/**
 * //// Neoffice — added file (no upstream equivalent). A group of a card moves whole (asked on 18.12.2026: dragging « Drinks » took the title and left the dishes behind), and a chevron
 * //// folds a group away while the card is put in order.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { moveGroup } from "@/utils/cardGroupMoves";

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
//// Neoffice — the editor reads the till's profile for the price of a dish (asked on 20.12.2026)
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }))
vi.mock("@/stores/restaurant", () => ({
	useRestaurantStore: () => ({
		tillRestaurant: "The Bistro",
		ofTheRestaurant: () => ({ restaurant: "The Bistro" }),
	}),
}));

const { default: CardEditor } = await import("../CardEditor.vue");

const category = (label) => ({ item_type: "Category", label });
const sub = (label) => ({ item_type: "Category", label, is_subcategory: 1 });
const dish = (label) => ({
	item_type: "Item",
	label,
	item: label.toUpperCase(),
	price: 1,
	disabled: 0,
});

// Starters: Soup, Salad | Mains: Burger, [Pasta: Penne, Linguine], [Fish: Trout] | Drinks: Cola, Beer
const rows = () => [
	category("Starters"),
	dish("Soup"),
	dish("Salad"),
	category("Mains"),
	dish("Burger"),
	sub("Pasta"),
	dish("Penne"),
	dish("Linguine"),
	sub("Fish"),
	dish("Trout"),
	category("Drinks"),
	dish("Cola"),
	dish("Beer"),
];
const labels = (list) => list.map((row) => row.label);
const indexOf = (list, label) => list.findIndex((row) => row.label === label);

describe("moving a group of a card", () => {
	it("takes a category with its dishes to the very beginning", () => {
		const list = rows();
		expect(moveGroup(list, indexOf(list, "Drinks"), 0)).toBe(true);
		expect(labels(list)).toEqual([
			"Drinks",
			"Cola",
			"Beer",
			"Starters",
			"Soup",
			"Salad",
			"Mains",
			"Burger",
			"Pasta",
			"Penne",
			"Linguine",
			"Fish",
			"Trout",
		]);
	});

	it("takes a category with its sub-categories and their dishes", () => {
		const list = rows();
		moveGroup(list, indexOf(list, "Mains"), 0);
		expect(labels(list)).toEqual([
			"Mains",
			"Burger",
			"Pasta",
			"Penne",
			"Linguine",
			"Fish",
			"Trout",
			"Starters",
			"Soup",
			"Salad",
			"Drinks",
			"Cola",
			"Beer",
		]);
	});

	it("puts a category down after the category it is dropped on, never inside it", () => {
		const list = rows();
		moveGroup(list, indexOf(list, "Starters"), indexOf(list, "Burger"));
		expect(labels(list)).toEqual([
			"Mains",
			"Burger",
			"Pasta",
			"Penne",
			"Linguine",
			"Fish",
			"Trout",
			"Starters",
			"Soup",
			"Salad",
			"Drinks",
			"Cola",
			"Beer",
		]);
	});

	it("puts a category up before the category it is dropped on, even on one of its dishes", () => {
		const list = rows();
		moveGroup(list, indexOf(list, "Drinks"), indexOf(list, "Penne"));
		expect(labels(list)).toEqual([
			"Starters",
			"Soup",
			"Salad",
			"Drinks",
			"Cola",
			"Beer",
			"Mains",
			"Burger",
			"Pasta",
			"Penne",
			"Linguine",
			"Fish",
			"Trout",
		]);
	});

	it("takes a sub-category with its dishes only", () => {
		const list = rows();
		moveGroup(list, indexOf(list, "Pasta"), indexOf(list, "Trout"));
		expect(labels(list).slice(3, 13)).toEqual([
			"Mains",
			"Burger",
			"Fish",
			"Trout",
			"Pasta",
			"Penne",
			"Linguine",
			"Drinks",
			"Cola",
			"Beer",
		]);
	});

	it("still moves a dish alone, where it is dropped", () => {
		const list = rows();
		moveGroup(list, indexOf(list, "Cola"), 0);
		expect(labels(list).slice(0, 3)).toEqual(["Cola", "Starters", "Soup"]);
		moveGroup(list, 0, 2);
		expect(labels(list).slice(0, 3)).toEqual(["Starters", "Soup", "Cola"]);
	});

	it("does not move a group dropped on itself or on a row it holds", () => {
		const list = rows();
		expect(moveGroup(list, indexOf(list, "Mains"), indexOf(list, "Mains"))).toBe(false);
		expect(moveGroup(list, indexOf(list, "Mains"), indexOf(list, "Linguine"))).toBe(false);
		expect(labels(list)).toEqual(labels(rows()));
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
	return wrapper;
}

const rowOf = (wrapper, text) =>
	wrapper.findAll("[data-card-row]").find((row) => row.text().includes(text));
const isHidden = (row) => /display:\s*none/.test(row.attributes("style") || "");

async function drag(wrapper, from, onto) {
	const held = rowOf(wrapper, from);
	await held.trigger("dragstart", { dataTransfer: { effectAllowed: "" } });
	const target = rowOf(wrapper, onto);
	await target.trigger("dragover", { dataTransfer: { dropEffect: "" } });
	await target.trigger("drop");
	await held.trigger("dragend");
}

async function savedOrder(wrapper) {
	await wrapper.vm.saveCard();
	return saved.items.map((row) => row.label);
}

describe("the card editor", () => {
	it("moves the whole group when its heading is dragged to the first row", async () => {
		const wrapper = await editor();
		await drag(wrapper, "Drinks", "Starters");

		expect((await savedOrder(wrapper)).slice(0, 6)).toEqual([
			"Drinks",
			"Cola",
			"Beer",
			"Starters",
			"Soup",
			"Salad",
		]);
	});

	it("shows the groups unfolded, each heading with its chevron", async () => {
		const wrapper = await editor();
		const chevrons = wrapper.findAll("[data-group-toggle]");

		expect(chevrons).toHaveLength(5);
		expect(chevrons.every((button) => button.attributes("aria-expanded") === "true")).toBe(
			true
		);
		expect(isHidden(rowOf(wrapper, "Cola"))).toBe(false);
	});

	it("folds a group away with its chevron and opens it again", async () => {
		const wrapper = await editor();
		const chevron = () => rowOf(wrapper, "Drinks").get("[data-group-toggle]");

		await chevron().trigger("click");
		expect(isHidden(rowOf(wrapper, "Cola"))).toBe(true);
		expect(isHidden(rowOf(wrapper, "Beer"))).toBe(true);
		expect(isHidden(rowOf(wrapper, "Drinks"))).toBe(false);
		expect(isHidden(rowOf(wrapper, "Soup"))).toBe(false);
		expect(chevron().attributes("aria-expanded")).toBe("false");
		expect(rowOf(wrapper, "Drinks").get("[data-group-count]").text()).toBe("2 items");

		await chevron().trigger("click");
		expect(isHidden(rowOf(wrapper, "Cola"))).toBe(false);
		expect(rowOf(wrapper, "Drinks").find("[data-group-count]").exists()).toBe(false);
	});

	it("hides the sub-categories of a folded category and counts all its dishes", async () => {
		const wrapper = await editor();
		await rowOf(wrapper, "Mains").get("[data-group-toggle]").trigger("click");

		for (const label of ["Burger", "Pasta", "Penne", "Linguine", "Fish", "Trout"])
			expect(isHidden(rowOf(wrapper, label))).toBe(true);
		expect(isHidden(rowOf(wrapper, "Drinks"))).toBe(false);
		expect(rowOf(wrapper, "Mains").get("[data-group-count]").text()).toBe("4 items");
	});

	it("moves a folded group whole, and keeps it folded where it lands", async () => {
		const wrapper = await editor();
		await rowOf(wrapper, "Drinks").get("[data-group-toggle]").trigger("click");
		await drag(wrapper, "Drinks", "Starters");

		expect((await savedOrder(wrapper)).slice(0, 6)).toEqual([
			"Drinks",
			"Cola",
			"Beer",
			"Starters",
			"Soup",
			"Salad",
		]);
		expect(isHidden(rowOf(wrapper, "Cola"))).toBe(true);
		expect(isHidden(rowOf(wrapper, "Soup"))).toBe(false);
		expect(wrapper.findAll("[data-card-row]")[0].text()).toContain("Drinks");
	});

	it("opens every card with its groups unfolded", async () => {
		const wrapper = await editor();
		await rowOf(wrapper, "Drinks").get("[data-group-toggle]").trigger("click");
		await wrapper.vm.loadCardDetail("Lunch");
		await flushPromises();

		expect(isHidden(rowOf(wrapper, "Cola"))).toBe(false);
	});
});
