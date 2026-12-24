/**
 * //// Neoffice — added file (no upstream equivalent). The edits of a dish are not lost when another dish is opened (asked on 18.12.2026:
 * //// « on modifie un article, on va dans un autre, et on perd ce qu'on a fait dans le premier »). The card editor asks: save and go on,
 * //// discard and go on, or stay.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent, ref } from "vue";

const call = vi.hoisted(() => vi.fn());
const restaurantStore = vi.hoisted(() => ({
	can: { edit_items: true, manage_cards: true, manage_options: true, edit_prices: true },
	tillRestaurant: "The Bistro",
	ofTheRestaurant: () => ({ restaurant: "The Bistro" }),
}));

vi.hoisted(() => {
	globalThis.__ = (msgid, args) =>
		Array.isArray(args) ? msgid.replace(/\{(\d+)\}/g, (_m, i) => args[Number(i)]) : msgid;
});

vi.mock("frappe-ui", () => ({
	Button: { props: ["loading"], template: "<button><slot /></button>" },
	// The questions are shown while they are open, with their two slots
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
vi.mock("@/composables/useBadges", () => ({
	useBadges: () => ({
		loadMenuBadges: vi.fn(async () => {}),
		getBadgesByType: () => [],
		getBadgeIconUrl: () => "",
	}),
}));
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }));
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => restaurantStore }));

const { default: CardEditor } = await import("../CardEditor.vue");

// What the panel says about itself, and what happens when the editor asks it to save
const panel = vi.hoisted(() => ({ changed: false, saveResult: true, saves: 0 }));

const PanelStub = defineComponent({
	name: "ItemEditPanel",
	props: ["itemCode"],
	emits: ["saved", "close"],
	setup(props, { emit, expose }) {
		const hasChanges = ref(false);
		expose({
			hasChanges,
			saving: ref(false),
			async save() {
				panel.saves += 1;
				if (!panel.saveResult) return false;
				hasChanges.value = false;
				panel.changed = false;
				emit("saved", { cardPrice: 5 });
				return true;
			},
		});
		// The test types in the panel by setting `panel.changed` then calling `touch`
		panel.touch = () => {
			hasChanges.value = true;
			panel.changed = true;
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
const rows = () => [
	category("Starters"),
	dish("Soup"),
	dish("Salad"),
	category("Mains"),
	dish("Burger"),
];

let closed;

async function editor() {
	panel.changed = false;
	panel.saveResult = true;
	panel.saves = 0;
	closed = false;
	call.mockReset();
	call.mockImplementation(async (method, args) => {
		if (method === "pos_next.api.restaurant.get_restaurant_cards")
			return [
				{ name: "Lunch", card_name: "Lunch", is_active: 1, is_permanent: 0 },
				{ name: "Dinner", card_name: "Dinner", is_active: 1, is_permanent: 0 },
			];
		if (method === "frappe.client.get" && args.doctype === "Restaurant Card")
			return { name: args.name, card_name: args.name, is_active: 1, items: rows() };
		if (method === "pos_next.api.restaurant.get_card_items_extra") return {};
		if (method === "pos_next.api.restaurant.get_card_items_stock") return {};
		return null;
	});
	const wrapper = mount(CardEditor, {
		props: {
			modelValue: true,
			"onUpdate:modelValue": (open) => {
				if (!open) closed = true;
			},
		},
		global: {
			stubs: { ProductManagement: true, ItemEditPanel: PanelStub, MenuDesignerDialog: true },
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
const opened = (wrapper) => wrapper.findComponent(PanelStub).props("itemCode");
const question = (wrapper) => wrapper.find("[data-unsaved-question]");

async function open(wrapper, label) {
	await rowOf(wrapper, label).trigger("click");
	await flushPromises();
}

describe("the card editor, when a dish panel holds edits that are not saved", () => {
	it("opens another dish at once when nothing was changed", async () => {
		const wrapper = await editor();
		await open(wrapper, "Soup");
		await open(wrapper, "Salad");

		expect(opened(wrapper)).toBe("SALAD");
		expect(question(wrapper).exists()).toBe(false);
	});

	it("asks before it leaves a changed dish for another one, and keeps the first one open", async () => {
		const wrapper = await editor();
		await open(wrapper, "Soup");
		panel.touch();
		await open(wrapper, "Salad");

		expect(question(wrapper).exists()).toBe(true);
		expect(question(wrapper).text()).toContain("changes that are not saved");
		expect(opened(wrapper)).toBe("SOUP");
	});

	it("saves the dish, then opens the other one", async () => {
		const wrapper = await editor();
		await open(wrapper, "Soup");
		panel.touch();
		await open(wrapper, "Salad");
		await wrapper.get("[data-unsaved-save]").trigger("click");
		await flushPromises();

		expect(panel.saves).toBe(1);
		expect(question(wrapper).exists()).toBe(false);
		expect(opened(wrapper)).toBe("SALAD");
	});

	it("drops the edits when asked to, and opens the other dish", async () => {
		const wrapper = await editor();
		await open(wrapper, "Soup");
		panel.touch();
		await open(wrapper, "Salad");
		await wrapper.get("[data-unsaved-drop]").trigger("click");
		await flushPromises();

		expect(panel.saves).toBe(0);
		expect(question(wrapper).exists()).toBe(false);
		expect(opened(wrapper)).toBe("SALAD");
	});

	it("stays on the dish when asked to", async () => {
		const wrapper = await editor();
		await open(wrapper, "Soup");
		panel.touch();
		await open(wrapper, "Salad");
		await wrapper.get("[data-unsaved-stay]").trigger("click");
		await flushPromises();

		expect(question(wrapper).exists()).toBe(false);
		expect(opened(wrapper)).toBe("SOUP");
		expect(panel.saves).toBe(0);
	});

	it("keeps the first dish open, with its edits, when its save is refused", async () => {
		const wrapper = await editor();
		await open(wrapper, "Soup");
		panel.touch();
		panel.saveResult = false;
		await open(wrapper, "Salad");
		await wrapper.get("[data-unsaved-save]").trigger("click");
		await flushPromises();

		expect(panel.saves).toBe(1);
		expect(opened(wrapper)).toBe("SOUP");
	});

	it("asks too when the panel is closed with its cross", async () => {
		const wrapper = await editor();
		await open(wrapper, "Soup");
		panel.touch();
		wrapper.findComponent(PanelStub).vm.$emit("close");
		await flushPromises();

		expect(question(wrapper).exists()).toBe(true);
		expect(wrapper.findComponent(PanelStub).exists()).toBe(true);

		await wrapper.get("[data-unsaved-drop]").trigger("click");
		await flushPromises();
		expect(wrapper.findComponent(PanelStub).exists()).toBe(false);
	});

	it("asks too when another card is chosen", async () => {
		const wrapper = await editor();
		await open(wrapper, "Soup");
		panel.touch();
		const dinner = wrapper
			.findAll("div")
			.find((el) => el.text() === "Dinner" && el.classes().includes("cursor-pointer"));
		await dinner.trigger("click");
		await flushPromises();

		expect(question(wrapper).exists()).toBe(true);
		await wrapper.get("[data-unsaved-drop]").trigger("click");
		await flushPromises();
		expect(
			call.mock.calls.some(([m, a]) => m === "frappe.client.get" && a.name === "Dinner")
		).toBe(true);
	});

	it("asks too when the editor itself is closed", async () => {
		const wrapper = await editor();
		await open(wrapper, "Soup");
		panel.touch();
		wrapper.vm.show = false;
		await flushPromises();

		expect(closed).toBe(false);
		expect(question(wrapper).exists()).toBe(true);
		await wrapper.get("[data-unsaved-drop]").trigger("click");
		await flushPromises();
		expect(closed).toBe(true);
	});
});
