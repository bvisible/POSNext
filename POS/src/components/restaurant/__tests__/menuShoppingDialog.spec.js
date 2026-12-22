/**
 * //// Neoffice — added file (no upstream equivalent). What a menu needs from the shops, at the till (22.12.2026): the guests, the portions of each dish (typed ones replace the
 * //// server's share), the lines the list would get, the dishes left out, and the one write that happens when the ink button is pressed. The server is mocked.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (text, replace) =>
		replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text;
});

const calls = [];
const answers = {};
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, params) => {
		calls.push({ method, params });
		const answer = answers[method];
		if (answer instanceof Error) throw answer;
		return typeof answer === "function" ? answer(params) : answer;
	}),
}));
const toast = { showSuccess: vi.fn(), showError: vi.fn() };
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }));
vi.mock("@/utils/errorHandler", () => ({ parseError: (error) => ({ message: error.message }) }));

const { default: MenuShoppingDialog } = await import("../MenuShoppingDialog.vue");

const worked = (more = {}) => ({
	menu: "MENU-1",
	menu_name: "Menu de la semaine",
	covers: 10,
	currency: "CHF",
	dishes: [
		{ item: "SOUP", item_name: "Soupe", course_name: "Entrée", portions: 5, has_recipe: true },
		{ item: "SALAD", item_name: "Salade", course_name: "Entrée", portions: 5, has_recipe: false },
	],
	without_recipe: ["Salade"],
	plan: {
		lines: [
			{ item: "COURGE", item_name: "Courge", text: "Courge", qty: 3, unit: "kg", from: ["Soupe"], estimated: 9.5 },
			{ item: "CREME", item_name: "Crème", text: "Crème", qty: 1, unit: "l", from: ["Soupe"], estimated: 3.2 },
		],
		left_out: [{ dish: "Soupe", ingredient: "Sel", why: "no_quantity" }],
		estimated_total: 12.7,
	},
	...more,
});

let wrapper;
async function open(props = {}) {
	wrapper = mount(MenuShoppingDialog, {
		props: { menu: "MENU-1", menuName: "Menu de la semaine", guests: 10, ...props },
		global: { mocks: { __: globalThis.__ } },
		attachTo: document.body,
	});
	await flushPromises();
	return wrapper;
}
const get = (name) => wrapper.get(`[data-test="${name}"]`);
const all = (name) => wrapper.findAll(`[data-test="${name}"]`);
const called = (method) => calls.filter((entry) => entry.method === method);
const later = () => new Promise((resolve) => setTimeout(resolve, 300));

beforeEach(() => {
	calls.length = 0;
	for (const key of Object.keys(answers)) delete answers[key];
	toast.showSuccess.mockClear();
	toast.showError.mockClear();
	answers["pos_next.api.menu_sheet.get_menu_shopping"] = () => worked();
});
afterEach(() => wrapper?.unmount());

describe("the shopping of a menu", () => {
	it("is worked out for the guests of the service as soon as it opens", async () => {
		await open({ guests: 12 });
		await later();
		await flushPromises();
		expect(called("pos_next.api.menu_sheet.get_menu_shopping")[0].params).toEqual({
			menu: "MENU-1",
			covers: 12,
			portions: {},
		});
	});

	it("shows the portions of each dish, the lines the list would get and what they cost", async () => {
		await open();
		expect(all("shopping-dish")).toHaveLength(2);
		expect(all("shopping-line")).toHaveLength(2);
		expect(all("shopping-line")[0].text()).toContain("Courge");
		expect(all("shopping-line")[0].text()).toContain("3 kg");
		expect(get("shopping-total").text()).toContain("12");
	});

	it("says the dish without a recipe is left out, and leaves its portions closed", async () => {
		await open();
		expect(get("shopping-no-recipe").text()).toBe("No recipe");
		expect(get("shopping-left-out").text()).toBe("Without a recipe, left out: Salade.");
		expect(all("shopping-portions")[1].attributes("disabled")).toBeDefined();
	});

	it("says how many ingredients cannot be worked out yet", async () => {
		await open();
		expect(get("shopping-open").text()).toContain("1 ingredients cannot be worked out yet");
	});

	it("works the shopping out again with the guests typed", async () => {
		await open();
		await get("shopping-covers").setValue("20");
		await later();
		await flushPromises();
		const asked = called("pos_next.api.menu_sheet.get_menu_shopping");
		expect(asked.at(-1).params.covers).toBe(20);
	});

	it("sends the portions typed for a dish and none the manager left as the server shared them", async () => {
		await open();
		await all("shopping-portions")[0].setValue("8");
		await later();
		await flushPromises();
		expect(called("pos_next.api.menu_sheet.get_menu_shopping").at(-1).params.portions).toEqual({ SOUP: 8 });
	});

	it("says nothing is to be bought, and writes nothing, when no dish has a recipe", async () => {
		answers["pos_next.api.menu_sheet.get_menu_shopping"] = () =>
			worked({ plan: null, without_recipe: ["Soupe", "Salade"] });
		await open();
		expect(get("shopping-empty").text()).toBe("Nothing to buy yet.");
		expect(get("shopping-add").attributes("disabled")).toBeDefined();
	});

	it("says the shopping could not be worked out when the server refuses", async () => {
		answers["pos_next.api.menu_sheet.get_menu_shopping"] = new Error("The number of guests is between 1 and 500.");
		await open();
		expect(get("shopping-failed").text()).toBe("The number of guests is between 1 and 500.");
	});
});

describe("putting it on the shopping list", () => {
	it("writes once, with what is on the screen, and says how many lines the list got", async () => {
		answers["pos_next.api.menu_sheet.add_menu_to_shopping_list"] = { list: "L-1", articles: 2, free: 0 };
		await open();
		await all("shopping-portions")[0].setValue("8");
		await later();
		await flushPromises();
		await get("shopping-add").trigger("click");
		await flushPromises();
		const writes = called("pos_next.api.menu_sheet.add_menu_to_shopping_list");
		expect(writes).toHaveLength(1);
		expect(writes[0].params).toEqual({ menu: "MENU-1", covers: 10, portions: { SOUP: 8 } });
		expect(toast.showSuccess).toHaveBeenCalledWith("2 lines are on the shopping list.");
		expect(wrapper.emitted("added")).toHaveLength(1);
		expect(wrapper.emitted("close")).toHaveLength(1);
	});

	it("keeps the window open and says why when the write is refused", async () => {
		answers["pos_next.api.menu_sheet.add_menu_to_shopping_list"] = new Error("Not permitted");
		await open();
		await get("shopping-add").trigger("click");
		await flushPromises();
		expect(toast.showError).toHaveBeenCalledWith("Not permitted");
		expect(wrapper.emitted("close")).toBeUndefined();
	});
});
