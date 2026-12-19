/**
 * //// Neoffice — added file (no upstream equivalent). The « Gestion des articles » screen shows and changes the texts of the item
 * //// (asked on 19.12.2026: a dish renamed or described there must read the same everywhere; the long description could not be
 * //// edited from there). It reads them from the item, and sends only those the person changed, so that saving a price never
 * //// rewrites a text.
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
const TEXTS = {
	description: "A hearty soup",
	has_webshop_texts: true,
	short_description: "Soup of the day",
	long_description: "Made every morning.\n\nWith bread.",
};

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

describe("the texts of a product, in « Gestion des articles »", () => {
	it("reads them from the item when a product is opened", async () => {
		const wrapper = await screen();
		expect(call).toHaveBeenCalledWith("pos_next.api.product_management.get_product_texts", {
			item_code: "Soup",
		});
		expect(wrapper.get("[data-test=product-description] textarea").element.value).toBe(
			"A hearty soup"
		);
		expect(wrapper.get("[data-test=product-short-description] textarea").element.value).toBe(
			"Soup of the day"
		);
		expect(wrapper.get("[data-test=product-long-description] textarea").element.value).toBe(
			"Made every morning.\n\nWith bread."
		);
	});

	it("shows no web shop text on a site that has none", async () => {
		texts = {
			description: "A hearty soup",
			has_webshop_texts: false,
			short_description: "",
			long_description: "",
		};
		const wrapper = await screen();
		expect(wrapper.find("[data-test=product-description]").exists()).toBe(true);
		expect(wrapper.find("[data-test=product-short-description]").exists()).toBe(false);
		expect(wrapper.find("[data-test=product-long-description]").exists()).toBe(false);
	});

	it("sends no text when only something else was changed", async () => {
		const wrapper = await screen();
		wrapper.vm.form.price = 12;
		await wrapper.vm.saveProduct();

		const sent = saved();
		expect(sent.price).toBe(12);
		expect(sent).not.toHaveProperty("description");
		expect(sent).not.toHaveProperty("short_description");
		expect(sent).not.toHaveProperty("long_description");
	});

	it("sends only the text that was changed", async () => {
		const wrapper = await screen();
		await wrapper
			.get("[data-test=product-long-description] textarea")
			.setValue("A new long text");
		await wrapper.vm.saveProduct();

		const sent = saved();
		expect(sent.long_description).toBe("A new long text");
		expect(sent).not.toHaveProperty("description");
		expect(sent).not.toHaveProperty("short_description");
	});

	it("sends an emptied text, so that it can be emptied", async () => {
		const wrapper = await screen();
		await wrapper.get("[data-test=product-short-description] textarea").setValue("");
		await wrapper.vm.saveProduct();

		expect(saved().short_description).toBe("");
	});

	it("sends no web shop text on a site that has none", async () => {
		texts = {
			description: "A hearty soup",
			has_webshop_texts: false,
			short_description: "",
			long_description: "",
		};
		const wrapper = await screen();
		await wrapper.get("[data-test=product-description] textarea").setValue("A thick soup");
		await wrapper.vm.saveProduct();

		const sent = saved();
		expect(sent.description).toBe("A thick soup");
		expect(sent).not.toHaveProperty("short_description");
		expect(sent).not.toHaveProperty("long_description");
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
