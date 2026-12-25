/**
 * //// Neoffice — added file (no upstream equivalent). Escape while a dish of a menu is changed goes back one step, and never closes the window
 * //// with the whole menu being composed (found by the screen test, 25.12.2026): the till's window closes itself on Escape, heard on the page.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s);
});
vi.mock("frappe-ui", () => ({
	Button: { template: "<button :disabled='$attrs.disabled'><slot /></button>" },
	// The window of frappe-ui (reka-ui): Escape is heard on the page, and closes it unless somebody has taken it
	Dialog: {
		props: ["modelValue"],
		emits: ["update:modelValue"],
		mounted() {
			this.heard = (event) => {
				if (event.key === "Escape" && !event.defaultPrevented)
					this.$emit("update:modelValue", false);
			};
			window.addEventListener("keydown", this.heard);
		},
		unmounted() {
			window.removeEventListener("keydown", this.heard);
		},
		template:
			"<div v-if='modelValue' data-test='window'><slot name='body-content' /><slot name='actions' /></div>",
	},
}));

const { default: MenuSelectionDialog } = await import("../MenuSelectionDialog.vue");

const dish = (item, item_name, price) => ({
	item,
	item_name,
	price,
	supplement: 0,
	stock_uom: "Nos",
	item_uoms: [],
});
const MENU = {
	name: "GASTRO",
	menu_name: "Gastro",
	price: 45,
	is_card_menu: 1,
	dish_change: "At the difference",
	courses: [
		{
			course_name: "Plat",
			choose: 1,
			items: [dish("ROTI", "Rôti", 24), dish("POISSON", "Poisson", 31)],
		},
	],
};
const CARD_DISHES = [{ category: "Plats", ...dish("ENTRECOTE", "Entrecôte", 30) }];

let wrapper;
afterEach(() => wrapper?.unmount());

const all = (name) => wrapper.findAll(`[data-test="${name}"]`);
const press = async (element) => {
	await element.trigger("click");
	await flushPromises();
};
// Pressed on the page itself: the button that opened the step went away with the menu, and the focus with it
const escape = async (target = document.body) => {
	target.dispatchEvent(
		new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
	);
	await flushPromises();
};

async function atTheChangeOfTheRoti() {
	wrapper = mount(MenuSelectionDialog, {
		attachTo: document.body,
		props: { cardDishes: CARD_DISHES, formatPrice: (n) => Number(n).toFixed(2) },
		global: { mocks: { __: globalThis.__ } },
	});
	wrapper.vm.open(MENU);
	await flushPromises();
	await press(all("menu-dish").find((b) => b.text().startsWith("Rôti")));
	await press(all("change-course-dish")[0]);
}

describe("Escape while a dish of a menu is changed", () => {
	it("goes back from the amount to the dishes, then to the menu, which keeps what was chosen", async () => {
		await atTheChangeOfTheRoti();
		await press(all("change-dish")[0]);
		expect(all("change-amount")).toHaveLength(1);

		await escape(all("change-amount")[0].element);
		expect(all("window")).toHaveLength(1);
		expect(all("change-amount")).toHaveLength(0);
		expect(all("change-dish")).toHaveLength(1);

		await escape();
		expect(all("window")).toHaveLength(1);
		expect(all("menu-change")).toHaveLength(0);
		const roti = all("menu-dish").find((b) => b.text().startsWith("Rôti"));
		expect(roti.attributes("aria-pressed")).toBe("true");
	});

	it("still closes the window once the menu itself is on screen", async () => {
		await atTheChangeOfTheRoti();
		await escape();
		await escape();
		expect(all("window")).toHaveLength(0);
	});
});
