/**
 * //// Neoffice — added file (no upstream equivalent). The « Gestion des articles » screen shows and changes the description of the item
 * //// (asked on 19.12.2026: a dish renamed or described there must read the same everywhere; the description, the text under the dish
 * //// on the card, could not be edited from there). It reads it from the item, and sends it only when the person changed it, so that
 * //// saving a price never rewrites it.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const call = vi.hoisted(() => vi.fn());

vi.hoisted(() => {
	globalThis.__ = (s) => s;
});

vi.mock("frappe-ui", () => ({
	Badge: { template: "<span><slot /></span>" },
	Button: { template: "<button><slot /></button>" },
	LoadingIndicator: { template: "<span />" },
	FeatherIcon: { template: "<span />" },
	FormControl: {
		props: ["modelValue", "label", "type"],
		emits: ["update:modelValue"],
		template:
			'<label>{{ label }}<textarea :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" /></label>',
	},
}));
vi.mock("@/utils/apiWrapper", () => ({ call }));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), handleError: vi.fn() }),
}));
vi.mock("@/stores/itemSearch", () => ({
	useItemSearchStore: () => ({ invalidateCache: vi.fn(), refreshItem: vi.fn(async () => {}) }),
}));

const { default: ProductManagement } = await import("../ProductManagement.vue");

const PRODUCT = {
	name: "Soup",
	item_name: "Soup",
	item_group: "Starters",
	stock_uom: "Nos",
	price: 10,
	image: "",
	disabled: 0,
	is_stock_item: 0,
	uom_conversions: [],
};
const TEXTS = { description: "A hearty soup" };

let texts;

function answers() {
	call.mockReset();
	call.mockImplementation(async (method) => {
		if (method === "pos_next.api.product_management.get_products") return [PRODUCT];
		if (method === "pos_next.api.product_management.get_product_texts") return texts;
		if (method === "pos_next.api.product_management.save_product")
			return { item_code: "Soup" };
		return [];
	});
}

async function screen() {
	const wrapper = mount(ProductManagement, {
		props: { modelValue: false, posProfile: "Till", currency: "CHF" },
		global: { stubs: { SelectInput: true, Transition: false }, mocks: { __: globalThis.__ } },
	});
	await wrapper.setProps({ modelValue: true });
	await flushPromises();
	await wrapper
		.findAll("button")
		.find((button) => button.text().includes("Soup"))
		.trigger("click");
	await flushPromises();
	return wrapper;
}

const saved = () => {
	const sent = call.mock.calls.find(
		([name]) => name === "pos_next.api.product_management.save_product"
	);
	return sent ? JSON.parse(sent[1].data) : null;
};

beforeEach(() => {
	texts = TEXTS;
	answers();
});

describe("the description of a product, in « Gestion des articles »", () => {
	it("reads it from the item when a product is opened", async () => {
		const wrapper = await screen();
		expect(call).toHaveBeenCalledWith("pos_next.api.product_management.get_product_texts", {
			item_code: "Soup",
		});
		expect(wrapper.get("[data-test=product-description] textarea").element.value).toBe(
			"A hearty soup"
		);
	});

	it("sends no text when only something else was changed", async () => {
		const wrapper = await screen();
		wrapper.vm.form.price = 12;
		await wrapper.vm.saveProduct();

		const sent = saved();
		expect(sent.price).toBe(12);
		expect(sent).not.toHaveProperty("description");
	});

	it("sends the description when it was changed, and an emptied one too", async () => {
		const wrapper = await screen();
		await wrapper.get("[data-test=product-description] textarea").setValue("A thick soup");
		await wrapper.vm.saveProduct();
		expect(saved().description).toBe("A thick soup");

		call.mockClear();
		answers();
		await wrapper.get("[data-test=product-description] textarea").setValue("");
		await wrapper.vm.saveProduct();
		expect(saved().description).toBe("");
	});

	it("does not resend a text it just saved", async () => {
		const wrapper = await screen();
		await wrapper.get("[data-test=product-description] textarea").setValue("A thick soup");
		await wrapper.vm.saveProduct();
		call.mockClear();
		answers();
		wrapper.vm.form.price = 13;
		await wrapper.vm.saveProduct();

		expect(saved()).not.toHaveProperty("description");
	});
});
