/**
 * //// Neoffice — added file (no upstream equivalent). A dish of a menu the kitchen has no portion left of is touched to add portions,
 * //// as a sold-out tile of a card is (asked at the till, 18.12.2026: « quand on arrive à la fin de la quantité, qu'on puisse rajouter »).
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s);
});
vi.mock("frappe-ui", () => ({
	Button: { template: "<button :disabled='$attrs.disabled'><slot /></button>" },
	Dialog: { template: "<div><slot name='body-content' /><slot name='actions' /></div>" },
}));

const { default: MenuSelectionDialog } = await import("../MenuSelectionDialog.vue");

const dish = (item, item_name, price) => ({ item, item_name, price, supplement: 0, stock_uom: "Nos", item_uoms: [] });
const MENU = {
	name: "DAY",
	menu_name: "Menu du jour",
	price: 20,
	courses: [{ course_name: "Plat", choose: 1, items: [dish("ROTI", "Rôti", 24), dish("POISSON", "Poisson", 31)] }],
};

async function opened(props) {
	const wrapper = mount(MenuSelectionDialog, {
		props: { formatPrice: (n) => Number(n).toFixed(2), ...props },
		global: { mocks: { __: globalThis.__ } },
	});
	wrapper.vm.open(MENU);
	await flushPromises();
	return wrapper;
}
const tile = (wrapper, text) => wrapper.findAll('[data-test="menu-dish"]').find((b) => b.text().startsWith(text));

describe("a dish with no portion left in a menu", () => {
	const left = (code) => (code === "ROTI" ? 0 : null);

	it("is touched to add portions, and is not taken", async () => {
		const wrapper = await opened({ leftOf: left, greyOut: true });
		expect(tile(wrapper, "Rôti").attributes("disabled")).toBeUndefined();
		expect(tile(wrapper, "Rôti").text()).toContain("Add portions");

		await tile(wrapper, "Rôti").trigger("click");

		expect(wrapper.emitted("add-portions")[0][0].item).toBe("ROTI");
		expect(tile(wrapper, "Rôti").attributes("aria-pressed")).toBe("false");
	});

	it("leaves a dish that has portions to be taken as before", async () => {
		const wrapper = await opened({ leftOf: left, greyOut: true });
		await tile(wrapper, "Poisson").trigger("click");

		expect(wrapper.emitted("add-portions")).toBeUndefined();
		expect(tile(wrapper, "Poisson").attributes("aria-pressed")).toBe("true");
	});
});
