/**
 * //// Neoffice — added file (no upstream equivalent). The menus the kitchen makes in a service (asked on 21.12.2026: « quand il ne reste plus
 * //// beaucoup de menus, pouvoir en rajouter +1, +2, +3 depuis la fenêtre de choix »): the window says what is left, the « + » adds some,
 * //// and more guests than menus left is not taken.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s);
});
vi.mock("frappe-ui", () => ({
	Button: { template: "<button :disabled='$attrs.disabled'><slot /></button>" },
	Dialog: { template: "<div><slot name='body-content' /><slot name='actions' /></div>" },
}));
const call = vi.fn();
vi.mock("@/utils/apiWrapper", () => ({ call: (...args) => call(...args) }));

const { default: MenuSelectionDialog } = await import("../MenuSelectionDialog.vue");

const dish = (item, item_name) => ({
	item,
	item_name,
	price: 0,
	supplement: 0,
	stock_uom: "Nos",
	item_uoms: [],
});
const MENU = {
	name: "DAY",
	menu_name: "Menu du jour",
	price: 20,
	is_card_menu: 1,
	courses: [
		{
			course_name: "Plat",
			choose: 1,
			items: [dish("ROTI", "Rôti"), dish("POISSON", "Poisson")],
		},
	],
};

let portion;
beforeEach(() => {
	portion = null;
	call.mockReset();
	call.mockImplementation(async (method, args) => {
		if (method.endsWith("get_menu_portions"))
			return { message: portion ? { DAY: portion } : {} };
		if (method.endsWith("add_menu_portions")) {
			portion = {
				limit: (portion?.limit || 0) + args.quantity,
				sold: portion?.sold || 0,
				left: (portion?.left || 0) + args.quantity,
			};
			return { message: portion };
		}
		return {};
	});
});

async function opened(props = {}) {
	const wrapper = mount(MenuSelectionDialog, {
		props: { formatPrice: (n) => Number(n).toFixed(2), covers: 2, ...props },
		global: { mocks: { __: globalThis.__ } },
	});
	wrapper.vm.open(MENU);
	await flushPromises();
	return wrapper;
}
const banner = (wrapper) => wrapper.get('[data-test="menu-portions"]');
const adds = (wrapper) => wrapper.findAll('[data-test="menu-portions-add"]');
const pickAll = async (wrapper) => {
	await wrapper.findAll('[data-test="menu-dish"]')[0].trigger("click");
	await flushPromises();
};

describe("the menus of a service, in the choice window", () => {
	it("says there is no number yet and offers to start one", async () => {
		const wrapper = await opened();

		expect(banner(wrapper).attributes("data-kind")).toBe("free");
		expect(banner(wrapper).text()).toContain("No number of menus for this service");
		expect(adds(wrapper).map((b) => b.text())).toEqual(["+5", "+10", "+20"]);
	});

	it("starts the service with a « + », with no trip to the menu's drawer", async () => {
		const wrapper = await opened();
		await adds(wrapper)[1].trigger("click");
		await flushPromises();

		expect(call).toHaveBeenCalledWith("pos_next.api.portions.add_menu_portions", {
			menu: "DAY",
			quantity: 10,
		});
		expect(banner(wrapper).attributes("data-kind")).toBe("plenty");
		expect(banner(wrapper).text()).toContain("10 menus left");
		expect(adds(wrapper).map((b) => b.text())).toEqual(["+1", "+3", "+5"]);
	});

	it("warns in amber when few are left, and says the last one", async () => {
		portion = { limit: 10, sold: 7, left: 3 };
		const wrapper = await opened();
		expect(banner(wrapper).attributes("data-kind")).toBe("few");
		expect(banner(wrapper).text()).toContain("3 menus left");

		portion = { limit: 10, sold: 9, left: 1 };
		const last = await opened();
		expect(banner(last).text()).toContain("Last menu");
	});

	it("takes what the cart holds off what the server says is left", async () => {
		portion = { limit: 10, sold: 7, left: 3 };
		const wrapper = await opened({ menusInCart: (name) => (name === "DAY" ? 2 : 0) });

		expect(banner(wrapper).text()).toContain("Last menu");
	});

	it("refuses more guests than menus left, and adds the menus when the kitchen can make more", async () => {
		portion = { limit: 10, sold: 9, left: 1 };
		const wrapper = await opened({ greyOut: true });
		await pickAll(wrapper);

		expect(wrapper.find('[data-test="menu-portions-over"]').exists()).toBe(true);
		expect(wrapper.get('[data-test="guests-more"]').attributes("disabled")).toBeDefined();
		const confirm = wrapper.findAll("button").find((b) => b.text().startsWith("Add"));
		expect(confirm.attributes("disabled")).toBeDefined();

		await adds(wrapper)[0].trigger("click");
		await flushPromises();

		expect(wrapper.find('[data-test="menu-portions-over"]').exists()).toBe(false);
		expect(confirm.attributes("disabled")).toBeUndefined();
	});

	it("still takes the order where the restaurant does not grey sold-out things out", async () => {
		portion = { limit: 10, sold: 10, left: 0 };
		const wrapper = await opened({ greyOut: false });
		await pickAll(wrapper);

		expect(banner(wrapper).attributes("data-kind")).toBe("none");
		const confirm = wrapper.findAll("button").find((b) => b.text().startsWith("Add"));
		expect(confirm.attributes("disabled")).toBeUndefined();
	});

	it("follows the kitchen: a window left open reads the new number when the server says it changed", async () => {
		const handlers = {};
		globalThis.window.frappe = {
			realtime: { on: (event, fn) => (handlers[event] = fn), off: () => {} },
		};
		portion = { limit: 10, sold: 0, left: 10 };
		const wrapper = await opened();
		expect(banner(wrapper).text()).toContain("10 menus left");

		portion = { limit: 2, sold: 0, left: 2 };
		handlers["pos_menu_portions_updated"]({ menus: ["DAY"] });
		await flushPromises();
		expect(banner(wrapper).text()).toContain("2 menus left");

		// Another menu's number does not touch this window
		portion = { limit: 8, sold: 0, left: 8 };
		handlers["pos_menu_portions_updated"]({ menus: ["OTHER"] });
		await flushPromises();
		expect(banner(wrapper).text()).toContain("2 menus left");
		delete globalThis.window.frappe;
	});

	it("counts again just before the menu is taken: a number lowered since the window opened refuses it", async () => {
		portion = { limit: 10, sold: 0, left: 10 };
		const wrapper = await opened({ greyOut: true });
		await pickAll(wrapper);

		portion = { limit: 10, sold: 10, left: 0 };
		const confirm = wrapper.findAll("button").find((b) => b.text().startsWith("Add"));
		await confirm.trigger("click");
		await flushPromises();

		expect(wrapper.emitted("menu-confirmed")).toBeUndefined();
		expect(banner(wrapper).attributes("data-kind")).toBe("none");
	});
});
