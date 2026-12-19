/**
 * //// Neoffice — added file (no upstream equivalent). The item panel can be asked to save by the card editor, and answers whether it did
 * //// (asked on 18.12.2026: the edits of a dish were lost when another dish was opened).
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

const call = vi.hoisted(() => vi.fn());
const restaurantStore = vi.hoisted(() => ({
	can: { edit_items: true, manage_cards: true, manage_options: true, edit_prices: true },
}));

vi.hoisted(() => {
	globalThis.__ = (msgid, args) =>
		Array.isArray(args) ? msgid.replace(/\{(\d+)\}/g, (_m, i) => args[Number(i)]) : msgid;
});

vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<div />" },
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

const { default: ItemEditPanel } = await import("../ItemEditPanel.vue");

const BASE = {
	item_code: "Soup",
	description: "",
	image: "",
	custom_color: "",
	item_group: "Starters",
	service_color: "",
	price_list_rate: 10,
	standard_rate: 10,
	badges: [],
	spice_level: 0,
	linked_option_groups: [],
	all_option_groups: [],
	is_stock_item: 0,
	stock: [],
};
const COUNTED = { counted: true, made: 20, left: 16, managed_by_stock: false };

async function panel(portions = COUNTED) {
	call.mockReset();
	let current = portions;
	call.mockImplementation(async (method, args) => {
		if (method === "pos_next.api.restaurant.get_item_edit_data") return BASE;
		if (method === "pos_next.api.portions.get_portion_setting") return current;
		if (method === "pos_next.api.portions.set_portions") {
			current = { ...current, counted: args.counted === 1 };
			return current;
		}
		return { status: "ok" };
	});
	const wrapper = mount(ItemEditPanel, {
		props: { itemCode: "Soup", itemName: "Soup", localPrice: 10, cardName: "Lunch" },
		global: {
			stubs: { ImageSearchDialog: true, ItemSaveConfirmDialog: true },
			mocks: { __: globalThis.__ },
		},
	});
	await flushPromises();
	return wrapper;
}

const updateCalls = (method) => call.mock.calls.filter(([name]) => name === method);

describe("the item panel, asked to save by the card editor", () => {
	it("answers yes at once when nothing was changed, and calls nothing", async () => {
		const wrapper = await panel();
		call.mockClear();

		expect(await wrapper.vm.save()).toBe(true);
		expect(call).not.toHaveBeenCalled();
	});

	it("tells what it holds: nothing, then a change", async () => {
		const wrapper = await panel();
		expect(wrapper.vm.hasChanges).toBe(false);

		await wrapper.get("[data-test=portions-counted]").setValue(false);
		expect(wrapper.vm.hasChanges).toBe(true);
	});

	it("saves what was changed, answers yes, and says it is saved", async () => {
		const wrapper = await panel();
		await wrapper.get("[data-test=portions-counted]").setValue(false);

		expect(await wrapper.vm.save()).toBe(true);
		expect(updateCalls("pos_next.api.portions.set_portions")).toHaveLength(1);
		expect(wrapper.emitted("saved")).toHaveLength(1);
	});

	it("answers no when the save fails, and keeps what was typed", async () => {
		const wrapper = await panel();
		wrapper.vm.editData.description = "A new description";
		await flushPromises();
		call.mockImplementation(async (method) => {
			if (method === "pos_next.api.restaurant.update_item_details")
				throw new Error("refused");
			return { status: "ok" };
		});

		expect(await wrapper.vm.save()).toBe(false);
		expect(wrapper.emitted("saved")).toBeUndefined();
		expect(wrapper.vm.hasChanges).toBe(true);
	});

	it("saves a changed price at once, without a question: the buttons that followed the old price follow it", async () => {
		const wrapper = await panel();
		wrapper.vm.editData.globalPrice = 12;
		await flushPromises();

		expect(await wrapper.vm.save()).toBe(true);

		const sent = updateCalls("pos_next.api.restaurant.update_item_price");
		expect(sent).toHaveLength(1);
		expect(sent[0][1]).toMatchObject({ item_code: "Soup", price: 12, scope: "global" });
		expect(wrapper.findComponent({ name: "ItemSaveConfirmDialog" }).props("modelValue")).toBe(
			false
		);
		expect(wrapper.emitted("saved")).toHaveLength(1);
	});

	it("answers no, and saves nothing, when the availability question is closed without an answer", async () => {
		const wrapper = await panel();
		wrapper.vm.editData.disabled = true;
		await flushPromises();

		const answer = wrapper.vm.save();
		await flushPromises();
		wrapper
			.findComponent({ name: "ItemSaveConfirmDialog" })
			.vm.$emit("update:modelValue", false);
		await flushPromises();

		expect(await answer).toBe(false);
		expect(wrapper.emitted("saved")).toBeUndefined();
		expect(
			call.mock.calls.filter(([name]) => /update_item|set_portions/.test(name))
		).toHaveLength(0);
		expect(wrapper.vm.hasChanges).toBe(true);
	});
});
