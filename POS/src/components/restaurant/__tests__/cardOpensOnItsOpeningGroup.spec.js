/**
 * //// Neoffice — added file (no upstream equivalent). A card names the group the till shows first when a table is opened (asked on
 * //// 18.12.2026: « un groupe par défaut d'entrée », the till took the whole list). The group is chosen in the card editor, one per card,
 * //// and kept on the card; the till reads it with `openingCategory`.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { openingCategory } from "@/utils/cardGroups";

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

// Starters: Soup | Mains: Burger, [Pasta: Penne] | Drinks: Cola
const rows = () => [
	category("Starters"),
	dish("Soup"),
	category("Mains"),
	dish("Burger"),
	sub("Pasta"),
	dish("Penne"),
	category("Drinks"),
	dish("Cola"),
];

describe("the group a card opens on", () => {
	const card = (default_category) => ({ default_category, items: rows() });

	it("is the one the card names", () => {
		expect(openingCategory(card("Drinks"))).toBe("Drinks");
	});

	it("is none when the card names none", () => {
		expect(openingCategory(card(""))).toBe(null);
		expect(openingCategory(card(undefined))).toBe(null);
		expect(openingCategory({ items: rows() })).toBe(null);
		expect(openingCategory(null)).toBe(null);
	});

	it("is none when the card no longer has that group", () => {
		expect(openingCategory(card("Desserts"))).toBe(null);
	});

	it("is never a sub-category: the chips of the till are the categories", () => {
		expect(openingCategory(card("Pasta"))).toBe(null);
	});

	it("is none when the group is named with other letters than the card writes it", () => {
		expect(openingCategory(card("drinks"))).toBe(null);
	});

	it("ignores the spaces around the name", () => {
		expect(openingCategory(card("  Mains "))).toBe("Mains");
	});
});

let saved;

async function editor(default_category, items = rows()) {
	saved = null;
	call.mockReset();
	call.mockImplementation(async (method, args) => {
		if (method === "pos_next.api.restaurant.get_restaurant_cards")
			return [{ name: "Lunch", card_name: "Lunch", is_active: 1, is_permanent: 0 }];
		if (method === "frappe.client.get" && args.doctype === "Restaurant Card")
			return { name: "Lunch", card_name: "Lunch", is_active: 1, default_category, items };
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
const pinOf = (wrapper, text) => rowOf(wrapper, text).find("[data-opening-group]");
const pinned = (wrapper) =>
	wrapper
		.findAll("[data-opening-group]")
		.filter((pin) => pin.attributes("aria-pressed") === "true")
		.map((pin) => pin.element.closest("[data-card-row]").textContent);

async function save(wrapper) {
	await wrapper.vm.saveCard();
	await flushPromises();
	return saved;
}

describe("the card editor", () => {
	it("offers to open on a category, and on no sub-category or dish", async () => {
		const wrapper = await editor("");
		expect(wrapper.findAll("[data-opening-group]")).toHaveLength(3);
		expect(rowOf(wrapper, "Pasta").find("[data-opening-group]").exists()).toBe(false);
		expect(rowOf(wrapper, "Burger").find("[data-opening-group]").exists()).toBe(false);
	});

	it("says in words what the button does", async () => {
		const wrapper = await editor("Mains");
		expect(pinOf(wrapper, "Starters").text()).toBe("Open on this group");
		expect(pinOf(wrapper, "Mains").text()).toBe("Opens here");
	});

	it("keeps the chosen group on the card when it is saved", async () => {
		const wrapper = await editor("");
		await pinOf(wrapper, "Drinks").trigger("click");
		expect((await save(wrapper)).default_category).toBe("Drinks");
	});

	it("opens on one group at a time", async () => {
		const wrapper = await editor("Drinks");
		await pinOf(wrapper, "Starters").trigger("click");
		expect(pinned(wrapper)).toHaveLength(1);
		expect(pinned(wrapper)[0]).toContain("Starters");
		expect((await save(wrapper)).default_category).toBe("Starters");
	});

	it("gives the group up with a second click on it", async () => {
		const wrapper = await editor("Mains");
		await pinOf(wrapper, "Mains").trigger("click");
		expect(pinned(wrapper)).toHaveLength(0);
		expect((await save(wrapper)).default_category).toBe("");
	});

	it("shows the group the card was saved with", async () => {
		const wrapper = await editor("Mains");
		expect(pinned(wrapper)).toHaveLength(1);
		expect(pinned(wrapper)[0]).toContain("Mains");
	});

	it("forgets a group that is no longer on the card when it is saved", async () => {
		const wrapper = await editor("Drinks");
		wrapper.vm.cardDetail.items = wrapper.vm.cardDetail.items.filter(
			(row) => row.label !== "Drinks" && row.label !== "Cola"
		);
		expect((await save(wrapper)).default_category).toBe("");
	});

	it("saves no group for a card that names a sub-category", async () => {
		const wrapper = await editor("Pasta");
		expect(pinned(wrapper)).toHaveLength(0);
		expect((await save(wrapper)).default_category).toBe("");
	});

	it("saves no group for a card that never named one", async () => {
		const wrapper = await editor(undefined);
		expect((await save(wrapper)).default_category).toBe("");
	});
});
