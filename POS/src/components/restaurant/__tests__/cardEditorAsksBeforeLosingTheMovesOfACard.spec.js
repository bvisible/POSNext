/**
 * //// Neoffice — added file (no upstream equivalent). The moves of a card are not lost without a word (asked on 18.12.2026: the card view makes
 * //// moving so easy that a card chosen on the left, or a page reloaded, dropped the moves). The card editor asks, as it does for a dish: save and
 * //// go on, discard and go on, or stay; and the browser asks before the page is left.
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

// What the dish panel says about itself
const panel = vi.hoisted(() => ({ touch: null }));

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
				hasChanges.value = false;
				emit("saved", { cardPrice: 5 });
				return true;
			},
		});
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
const rows = () => [
	category("Starters"),
	dish("Soup"),
	dish("Salad"),
	category("Mains"),
	dish("Burger"),
];

let closed;
const server = { saveFails: false };

async function editor() {
	closed = false;
	server.saveFails = false;
	call.mockReset();
	call.mockImplementation(async (method, args) => {
		if (method === "pos_next.api.restaurant.get_restaurant_cards")
			return [
				{ name: "Lunch", card_name: "Lunch", is_active: 1, is_permanent: 0 },
				{ name: "Dinner", card_name: "Dinner", is_active: 1, is_permanent: 0 },
			];
		if (method === "frappe.client.get" && args.doctype === "Restaurant Card")
			return { name: args.name, card_name: args.name, is_active: 1, items: rows() };
		if (method === "frappe.client.save") {
			if (server.saveFails) throw new Error("refused");
			return args.doc;
		}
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
		attachTo: document.body,
	});
	await flushPromises();
	await wrapper.vm.loadCardDetail("Lunch");
	await flushPromises();
	return wrapper;
}

const question = (wrapper) => wrapper.find("[data-unsaved-question]");
const labels = (wrapper) => wrapper.vm.cardDetail.items.map((row) => row.label);
const readsOf = (name) =>
	call.mock.calls.filter(([m, a]) => m === "frappe.client.get" && a.name === name).length;
const saves = () => call.mock.calls.filter(([m]) => m === "frappe.client.save");

// A dish dragged from the Mains to the Starters, as the card view does it
const moveBurger = async (wrapper) => {
	wrapper.vm.moveInCardView({ from: 4, to: 1 });
	await flushPromises();
};
const WITH_THE_MOVE = ["Starters", "Burger", "Soup", "Salad", "Mains"];
const AS_SAVED = ["Starters", "Soup", "Salad", "Mains", "Burger"];

async function chooseDinner(wrapper) {
	const dinner = wrapper
		.findAll("div")
		.find((el) => el.text() === "Dinner" && el.classes().includes("cursor-pointer"));
	await dinner.trigger("click");
	await flushPromises();
}

const leaving = () => {
	const event = new Event("beforeunload", { cancelable: true });
	window.dispatchEvent(event);
	return event.defaultPrevented;
};

describe("the card editor, when the card holds moves that are not saved", () => {
	it("moves the dish, as the card view does", async () => {
		const wrapper = await editor();
		await moveBurger(wrapper);

		expect(labels(wrapper)).toEqual(WITH_THE_MOVE);
		wrapper.unmount();
	});

	it("opens another card at once when nothing was moved", async () => {
		const wrapper = await editor();
		await chooseDinner(wrapper);

		expect(question(wrapper).exists()).toBe(false);
		expect(readsOf("Dinner")).toBe(1);
		wrapper.unmount();
	});

	it("asks before another card is chosen, and keeps the card with its moves", async () => {
		const wrapper = await editor();
		await moveBurger(wrapper);
		await chooseDinner(wrapper);

		expect(question(wrapper).exists()).toBe(true);
		expect(question(wrapper).text()).toContain("This card has changes that are not saved");
		expect(readsOf("Dinner")).toBe(0);
		expect(labels(wrapper)).toEqual(WITH_THE_MOVE);
		wrapper.unmount();
	});

	it("saves the card in its new order, then opens the other card", async () => {
		const wrapper = await editor();
		await moveBurger(wrapper);
		await chooseDinner(wrapper);
		await wrapper.get("[data-unsaved-save]").trigger("click");
		await flushPromises();

		expect(saves()).toHaveLength(1);
		expect(saves()[0][1].doc.items.map((row) => row.label)).toEqual(WITH_THE_MOVE);
		expect(question(wrapper).exists()).toBe(false);
		expect(readsOf("Dinner")).toBe(1);
		wrapper.unmount();
	});

	it("drops the moves when asked to, and opens the other card", async () => {
		const wrapper = await editor();
		await moveBurger(wrapper);
		await chooseDinner(wrapper);
		await wrapper.get("[data-unsaved-drop]").trigger("click");
		await flushPromises();

		expect(saves()).toHaveLength(0);
		expect(question(wrapper).exists()).toBe(false);
		expect(readsOf("Dinner")).toBe(1);
		wrapper.unmount();
	});

	it("stays on the card when asked to, moves kept and nothing saved", async () => {
		const wrapper = await editor();
		await moveBurger(wrapper);
		await chooseDinner(wrapper);
		await wrapper.get("[data-unsaved-stay]").trigger("click");
		await flushPromises();

		expect(question(wrapper).exists()).toBe(false);
		expect(readsOf("Dinner")).toBe(0);
		expect(saves()).toHaveLength(0);
		expect(labels(wrapper)).toEqual(WITH_THE_MOVE);
		wrapper.unmount();
	});

	it("stays on the card, moves kept, when its save is refused", async () => {
		const wrapper = await editor();
		await moveBurger(wrapper);
		await chooseDinner(wrapper);
		server.saveFails = true;
		await wrapper.get("[data-unsaved-save]").trigger("click");
		await flushPromises();

		expect(saves()).toHaveLength(1);
		expect(readsOf("Dinner")).toBe(0);
		expect(labels(wrapper)).toEqual(WITH_THE_MOVE);
		wrapper.unmount();
	});

	it("asks no more once the card was saved with its Save button", async () => {
		const wrapper = await editor();
		await moveBurger(wrapper);
		await wrapper.vm.saveCard();
		await flushPromises();
		await chooseDinner(wrapper);

		expect(question(wrapper).exists()).toBe(false);
		expect(readsOf("Dinner")).toBe(1);
		wrapper.unmount();
	});

	it("asks no more when the dish is put back where it was", async () => {
		const wrapper = await editor();
		await moveBurger(wrapper);
		wrapper.vm.moveInCardView({ from: 1, to: 4 });
		await flushPromises();
		expect(labels(wrapper)).toEqual(AS_SAVED);
		await chooseDinner(wrapper);

		expect(question(wrapper).exists()).toBe(false);
		expect(readsOf("Dinner")).toBe(1);
		wrapper.unmount();
	});

	it("asks too when the same card is chosen again, which would read it again over the moves", async () => {
		const wrapper = await editor();
		await moveBurger(wrapper);
		const lunch = wrapper
			.findAll("div")
			.find((el) => el.text() === "Lunch" && el.classes().includes("cursor-pointer"));
		await lunch.trigger("click");
		await flushPromises();

		expect(question(wrapper).exists()).toBe(true);
		expect(labels(wrapper)).toEqual(WITH_THE_MOVE);
		wrapper.unmount();
	});

	it("asks too when the editor itself is closed", async () => {
		const wrapper = await editor();
		await moveBurger(wrapper);
		wrapper.vm.show = false;
		await flushPromises();

		expect(closed).toBe(false);
		expect(question(wrapper).text()).toContain("This card has changes that are not saved");
		await wrapper.get("[data-unsaved-drop]").trigger("click");
		await flushPromises();
		expect(closed).toBe(true);
		wrapper.unmount();
	});

	it("saves the card, then closes the editor, when asked to", async () => {
		const wrapper = await editor();
		await moveBurger(wrapper);
		wrapper.vm.show = false;
		await flushPromises();
		await wrapper.get("[data-unsaved-save]").trigger("click");
		await flushPromises();

		expect(saves()).toHaveLength(1);
		expect(closed).toBe(true);
		wrapper.unmount();
	});

	it("asks about the dish first, then about the card, when both hold changes", async () => {
		const wrapper = await editor();
		await wrapper
			.findAll("[data-card-row]")
			.find((row) => row.text().includes("Soup"))
			.trigger("click");
		await flushPromises();
		panel.touch();
		await moveBurger(wrapper);
		await chooseDinner(wrapper);

		expect(question(wrapper).text()).toContain("This item has changes");
		await wrapper.get("[data-unsaved-drop]").trigger("click");
		await flushPromises();
		expect(question(wrapper).text()).toContain("This card has changes");
		expect(readsOf("Dinner")).toBe(0);
		await wrapper.get("[data-unsaved-drop]").trigger("click");
		await flushPromises();
		expect(question(wrapper).exists()).toBe(false);
		expect(readsOf("Dinner")).toBe(1);
		wrapper.unmount();
	});
});

describe("the page, when the card holds moves that are not saved", () => {
	it("is left without the browser asking when nothing was moved", async () => {
		const wrapper = await editor();

		expect(leaving()).toBe(false);
		wrapper.unmount();
	});

	it("is not left without the browser asking when a dish was moved", async () => {
		const wrapper = await editor();
		await moveBurger(wrapper);

		expect(leaving()).toBe(true);
		wrapper.unmount();
	});

	it("is left without the browser asking once the card was saved", async () => {
		const wrapper = await editor();
		await moveBurger(wrapper);
		await wrapper.vm.saveCard();
		await flushPromises();

		expect(leaving()).toBe(false);
		wrapper.unmount();
	});

	it("is left without the browser asking once the editor is gone", async () => {
		const wrapper = await editor();
		await moveBurger(wrapper);
		wrapper.unmount();

		expect(leaving()).toBe(false);
	});
});
