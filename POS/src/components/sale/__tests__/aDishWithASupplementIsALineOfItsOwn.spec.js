/**
 * //// Neoffice — added file (no upstream equivalent). A supplement belongs to one dish, and one dish only (asked on 18.12.2026:
 * //// with a plain « Rösti jambon » already ordered, a « Rösti jambon » with an egg became « 2× Rösti jambon » with the egg, and the
 * //// other way round the options dialog sometimes opened on the wrong line). A dish that is given its options is a line of its own, with its
 * //// supplement under it, never merged into another line, even an identical one; a dish given nothing joins the plain line of that dish.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s);
});
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
	Button: {
		emits: ["click"],
		template:
			"<button :disabled='$attrs.disabled' @click=\"$emit('click')\"><slot /></button>",
	},
	Dialog: { template: "<div><slot name='body-content' /><slot name='actions' /></div>" },
}));
const toast = vi.hoisted(() => ({
	showSuccess: vi.fn(),
	showError: vi.fn(),
	showWarning: vi.fn(),
	showInfo: vi.fn(),
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }));
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }));
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }),
}));
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileCurrency: "CHF" }) }));

const EXTRAS = {
	name: "Extras",
	group_name: "Extras",
	selection_type: "Multiple",
	max_selections: 3,
	required: 0,
	options: [
		{ option_name: "Egg", price_adjustment: 2 },
		{ option_name: "Bacon", price_adjustment: 3 },
	],
};
vi.mock("@/stores/restaurant", () => ({
	useRestaurantStore: () => ({
		getModifiersForItem: (code) => (code === "rosti" ? [EXTRAS] : []),
	}),
}));

const { usePOSCartStore } = await import("@/stores/posCart");
const { default: ItemModifiersDialog } = await import("../ItemModifiersDialog.vue");

const dish = (code) => ({
	item_code: code,
	item_name: code,
	item_group: "Mains",
	rate: 20,
	price_list_rate: 20,
	uom: "Unit",
	stock_uom: "Unit",
	conversion_factor: 1,
	item_uoms: [],
	is_stock_item: 0,
});

// The dialog closed without a choice: nothing is written on the line
const PLAIN = { cancels: true };

describe("a dish given a supplement at the till", () => {
	let cart;
	let dialog;

	beforeEach(() => {
		setActivePinia(createPinia());
		cart = usePOSCartStore();
		dialog = mount(ItemModifiersDialog, { global: { mocks: { __: globalThis.__ } } });
	});

	const button = (text) => dialog.findAll("button").find((one) => one.text().startsWith(text));

	// What the waiter does: taps the dish (the till adds its line and asks its options), chooses, confirms or cancels
	async function order(code, { chooses = [], cancels = false } = {}) {
		const item = dish(code);
		const asks = code === "rosti";
		cart.addItem(item, 1, false, null, { asksOptions: asks });
		if (!asks) return;
		const row = cart.invoiceItems.findLast((line) => line.item_code === code);
		dialog.vm.open(row);
		await flushPromises();
		for (const name of chooses) await button(name).trigger("click");
		await button(cancels ? "Cancel" : "Confirm").trigger("click");
		await flushPromises();
	}

	const lines = () =>
		cart.invoiceItems
			.filter((line) => line.item_code === "rosti")
			.map((line) => {
				const chosen = line.posa_item_modifiers
					? JSON.parse(line.posa_item_modifiers)
					: [];
				const names = chosen.flatMap((group) =>
					group.options.map((option) => option.name)
				);
				return `${line.quantity}× ${names.length ? names.join("+") : "plain"} @${
					line.rate
				}`;
			});

	it("goes on a line of its own when a plain dish is already there, and the plain line keeps its one dish", async () => {
		await order("rosti", PLAIN);
		await order("rosti", { chooses: ["Egg"] });

		expect(lines()).toEqual(["1× plain @20", "1× Egg @22"]);
	});

	it("goes on a line of its own the other way round too, and a plain dish after it is a plain line", async () => {
		await order("rosti", { chooses: ["Egg"] });
		await order("rosti", PLAIN);

		expect(lines()).toEqual(["1× Egg @22", "1× plain @20"]);
	});

	it("never takes a second dish onto the line of the first: two with an egg are two lines, one egg each", async () => {
		await order("rosti", { chooses: ["Egg"] });
		await order("rosti", { chooses: ["Egg"] });

		expect(lines()).toEqual(["1× Egg @22", "1× Egg @22"]);
	});

	it("keeps each supplement on its own dish in a longer order", async () => {
		await order("rosti", PLAIN);
		await order("rosti", { chooses: ["Egg"] });
		await order("rosti", PLAIN);
		await order("rosti", { chooses: ["Egg", "Bacon"] });
		await order("rosti", { chooses: ["Egg"] });

		expect(lines()).toEqual(["2× plain @20", "1× Egg @22", "1× Egg+Bacon @25", "1× Egg @22"]);
	});

	it("joins the plain line when the dialog is closed with nothing chosen", async () => {
		await order("rosti", PLAIN);
		await order("rosti", PLAIN);
		await order("rosti"); // confirmed with nothing chosen: « [] » is no option

		expect(lines()).toEqual(["3× plain @20"]);
	});

	it("is the only plain line when nothing else is there, whether the dialog is confirmed or cancelled", async () => {
		await order("rosti", PLAIN);
		expect(lines()).toEqual(["1× plain @20"]);

		await order("rosti");
		expect(lines()).toEqual(["2× plain @20"]);
	});

	it("leaves a line alone when its options are opened again later", async () => {
		await order("rosti", PLAIN);
		await order("rosti", { chooses: ["Egg"] });
		const egg = cart.invoiceItems.find(
			(line) => line.posa_item_modifiers && line.posa_item_modifiers !== "[]"
		);

		dialog.vm.open(egg);
		await flushPromises();
		await button("Confirm").trigger("click");
		await flushPromises();

		expect(lines()).toHaveLength(2);
		expect(cart.invoiceItems.indexOf(egg)).toBeGreaterThanOrEqual(0);
	});

	it("is not asked about for a dish that has no options: two taps are one line of two, as ever", async () => {
		await order("soup");
		await order("soup");

		const soups = cart.invoiceItems.filter((line) => line.item_code === "soup");
		expect(soups.map((line) => line.quantity)).toEqual([2]);
	});

	it("keeps its line, whatever the options, while its price is still to be typed", async () => {
		await order("rosti", PLAIN);
		const open = { ...dish("rosti"), rate: 0, price_list_rate: 0 };
		cart.addItem(open, 1, false, null, { asksOptions: true });
		const row = cart.invoiceItems.findLast((line) => line.item_code === "rosti");

		expect(cart.settleOptionsLine(row)).toBe(false);
		expect(cart.invoiceItems.filter((line) => line.item_code === "rosti")).toHaveLength(2);
	});
});
