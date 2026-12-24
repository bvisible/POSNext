/**
 * //// Neoffice — added file (no upstream equivalent). Layer 3 of the visual card editor (asked on 18.12.2026: « si on fait un double clic […] un petit crayon »): a
 * //// double-click on a tile of the card view, or the pencil at its corner, opens that dish's panel at the right of the editor, the one the list opens. And what the card
 * //// view lets one do must not be lost by it: a dish saved in the panel no longer reads the card again over the moves not saved yet.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent, ref } from "vue";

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
const { tilesThatFit } = await import("@/utils/cardPreview");

// The panel: what it says about itself is set by the test through `panel.touch`
const panel = vi.hoisted(() => ({ touch: () => {} }));
const PanelStub = defineComponent({
	name: "ItemEditPanel",
	props: ["itemCode"],
	emits: ["saved", "close"],
	setup(props, { expose }) {
		const hasChanges = ref(false);
		expose({ hasChanges, saving: ref(false), save: async () => true });
		panel.touch = () => {
			hasChanges.value = true;
		};
		return () => null;
	},
	template: "<div data-panel />",
});

const category = (label) => ({ item_type: "Category", label });
const dish = (label) => ({
	item_type: "Item",
	label,
	item: label.toUpperCase(),
	price: 1,
	disabled: 0,
});
// Starters: Soup, Salad | Mains: Burger
const rows = () => [
	category("Starters"),
	dish("Soup"),
	dish("Salad"),
	category("Mains"),
	dish("Burger"),
];

let cardReads;

async function editor() {
	cardReads = 0;
	call.mockReset();
	call.mockImplementation(async (method, args) => {
		if (method === "pos_next.api.restaurant.get_restaurant_cards")
			return [{ name: "Lunch", card_name: "Lunch", is_active: 1, is_permanent: 0 }];
		if (method === "frappe.client.get" && args.doctype === "Restaurant Card") {
			cardReads += 1;
			return { name: "Lunch", card_name: "Lunch", is_active: 1, items: rows().map((row, at) => ({ name: `row-${at}`, ...row })) };
		}
		if (method === "pos_next.api.restaurant.get_card_items_extra") return {};
		if (method === "pos_next.api.restaurant.get_card_items_stock") return {};
		return null;
	});
	const wrapper = mount(CardEditor, {
		props: { modelValue: true },
		global: {
			stubs: { ProductManagement: true, ItemEditPanel: PanelStub, MenuDesignerDialog: true },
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
const opened = (wrapper) => wrapper.findComponent(PanelStub).props("itemCode");
const panelShown = (wrapper) => wrapper.findComponent(PanelStub).exists();
const order = (wrapper) => wrapper.vm.cardDetail.items.map((row) => row.label);

async function dragOnto(held, target) {
	await held.trigger("dragstart", { dataTransfer: { effectAllowed: "", setData: vi.fn() } });
	await target.trigger("dragover", { dataTransfer: { dropEffect: "" } });
	await target.trigger("drop");
	await held.trigger("dragend");
	await flushPromises();
}

describe("opening a dish from the card view", () => {
	it("opens its panel with a double-click on its tile", async () => {
		const wrapper = await editor();
		expect(panelShown(wrapper)).toBe(false);
		await tileOf(wrapper, "Salad").trigger("dblclick");
		await flushPromises();

		expect(opened(wrapper)).toBe("SALAD");
	});

	it("opens its panel with the pencil at the corner of its tile", async () => {
		const wrapper = await editor();
		await tileOf(wrapper, "Burger").get("[data-edit-tile]").trigger("click");
		await flushPromises();

		expect(opened(wrapper)).toBe("BURGER");
	});

	it("gives every tile a pencil that says what it does", async () => {
		const wrapper = await editor();
		const pencils = wrapper.findAll("[data-card-preview] [data-edit-tile]");

		expect(pencils).toHaveLength(3);
		expect(pencils[0].attributes("aria-label")).toBe("Edit");
	});

	it("marks the tile whose panel is open, and no other", async () => {
		const wrapper = await editor();
		await tileOf(wrapper, "Salad").trigger("dblclick");
		await flushPromises();

		expect(tileOf(wrapper, "Salad").attributes("data-open")).toBeDefined();
		expect(tileOf(wrapper, "Soup").attributes("data-open")).toBeUndefined();
	});

	it("keeps the dish open when its tile is double-clicked again", async () => {
		const wrapper = await editor();
		await tileOf(wrapper, "Salad").trigger("dblclick");
		await tileOf(wrapper, "Salad").trigger("dblclick");
		await flushPromises();

		expect(opened(wrapper)).toBe("SALAD");
	});

	it("opens another dish at once when nothing was changed in the first", async () => {
		const wrapper = await editor();
		await tileOf(wrapper, "Soup").trigger("dblclick");
		await tileOf(wrapper, "Burger").trigger("dblclick");
		await flushPromises();

		expect(opened(wrapper)).toBe("BURGER");
	});

	it("asks before it leaves a dish whose edits are not saved", async () => {
		const wrapper = await editor();
		await tileOf(wrapper, "Soup").trigger("dblclick");
		await flushPromises();
		panel.touch();
		await tileOf(wrapper, "Burger").trigger("dblclick");
		await flushPromises();

		expect(wrapper.find("[data-unsaved-question]").exists()).toBe(true);
		expect(opened(wrapper)).toBe("SOUP");
	});

	it("keeps the tile of the open dish marked when a move changes its place", async () => {
		const wrapper = await editor();
		await tileOf(wrapper, "Salad").trigger("dblclick");
		await flushPromises();
		await dragOnto(tileOf(wrapper, "Soup"), tileOf(wrapper, "Salad"));

		expect(order(wrapper).slice(0, 3)).toEqual(["Starters", "Salad", "Soup"]);
		expect(opened(wrapper)).toBe("SALAD");
		expect(tileOf(wrapper, "Salad").attributes("data-open")).toBeDefined();
		expect(tileOf(wrapper, "Soup").attributes("data-open")).toBeUndefined();
	});
});

describe("a dish saved in its panel, with moves not saved yet", () => {
	async function movedAndOpened() {
		const wrapper = await editor();
		await dragOnto(tileOf(wrapper, "Soup"), tileOf(wrapper, "Salad"));
		await tileOf(wrapper, "Burger").trigger("dblclick");
		await flushPromises();
		return wrapper;
	}

	it("keeps the moves, and reads the card no more", async () => {
		const wrapper = await movedAndOpened();
		const reads = cardReads;
		wrapper.findComponent(PanelStub).vm.$emit("saved", { cardPrice: 7 });
		await flushPromises();

		expect(order(wrapper).slice(0, 3)).toEqual(["Starters", "Salad", "Soup"]);
		expect(cardReads).toBe(reads);
	});

	it("shows the new price on the tile", async () => {
		const wrapper = await movedAndOpened();
		wrapper.findComponent(PanelStub).vm.$emit("saved", { cardPrice: 7 });
		await flushPromises();

		expect(tileOf(wrapper, "Burger").find("[data-tile-price]").text()).toBe("7.00");
	});

	it("takes the dish off the card view when it was switched off", async () => {
		const wrapper = await movedAndOpened();
		wrapper.findComponent(PanelStub).vm.$emit("saved", { disabled: true });
		await flushPromises();

		expect(tileOf(wrapper, "Burger")).toBeUndefined();
		expect(order(wrapper).slice(0, 3)).toEqual(["Starters", "Salad", "Soup"]);
	});

	it("reads the card again when no move is waiting, as it always did", async () => {
		const wrapper = await editor();
		await tileOf(wrapper, "Burger").trigger("dblclick");
		await flushPromises();
		const reads = cardReads;
		wrapper.findComponent(PanelStub).vm.$emit("saved", { cardPrice: 7 });
		await flushPromises();

		expect(cardReads).toBe(reads + 1);
	});

	it("reads the card again once the moves are saved", async () => {
		const wrapper = await movedAndOpened();
		await wrapper.vm.saveCard();
		await flushPromises();
		const reads = cardReads;
		wrapper.findComponent(PanelStub).vm.$emit("saved", { cardPrice: 7 });
		await flushPromises();

		expect(cardReads).toBe(reads + 1);
	});
});

describe("the tiles of the card view when its room is small (the dish panel open)", () => {
	it("keeps the till's setting when the room holds that many tiles", () => {
		expect(tilesThatFit(6, 700)).toBe(6);
		expect(tilesThatFit("6", 700)).toBe("6");
		expect(tilesThatFit("Automatic", 700)).toBe("Automatic");
	});

	it("takes fewer tiles per row when the room is small, never fewer than three", () => {
		expect(tilesThatFit(6, 300)).toBe(3);
		expect(tilesThatFit(6, 400)).toBe(4);
		expect(tilesThatFit(8, 200)).toBe(3);
	});

	it("also keeps the automatic grid from squeezing its tiles", () => {
		expect(tilesThatFit("Automatic", 300)).toBe(3);
		expect(tilesThatFit("Automatic", 420)).toBe(4);
	});

	it("keeps the setting while the room is not known (no width yet)", () => {
		expect(tilesThatFit(6, 0)).toBe(6);
		expect(tilesThatFit("Automatic", 0)).toBe("Automatic");
	});

	it("never asks for more tiles than the setting does", () => {
		expect(tilesThatFit(4, 1200)).toBe(4);
	});
});
