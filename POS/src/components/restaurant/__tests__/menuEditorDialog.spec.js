/**
 * //// Neoffice — added file (no upstream equivalent). The window of the menus at the till (13.12.2026): the menus are read, one is edited (price,
 * //// courses, the days of a dish), a dish is found and added, and the save sends what is on the screen. The server is mocked.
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
		return typeof answer === "function" ? answer(params) : answer;
	}),
}));
const toast = { showSuccess: vi.fn(), showError: vi.fn() };
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }));
const store = { ofTheRestaurant: () => ({}), fetchActiveMenus: vi.fn() };
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => store }));
vi.mock("@/utils/errorHandler", () => ({
	parseError: () => ({ message: "The menu is already there" }),
}));

const { default: MenuEditorDialog } = await import("../MenuEditorDialog.vue");

const WEEK_MENU = {
	name: "MENU-1",
	menu_name: "Menu de la semaine",
	price: 24.5,
	description: "",
	is_active: 1,
	available_from: null,
	available_to: null,
	courses: [
		{
			course_name: "Entrée",
			items: [
				{ item: "SOUP", item_name: "Soupe", days: [1] },
				{ item: "SALAD", item_name: "Salade", days: [] },
			],
		},
	],
};
const OFF_MENU = {
	...WEEK_MENU,
	name: "MENU-2",
	menu_name: "Menu des fêtes",
	is_active: 0,
	courses: [],
};

let wrapper;
async function open(props = {}) {
	wrapper = mount(MenuEditorDialog, {
		props,
		global: { mocks: { __: globalThis.__ } },
		attachTo: document.body,
	});
	await flushPromises();
	return wrapper;
}
const field = (name) => wrapper.get(`[data-test="${name}"]`);
const days = (dish, day) =>
	wrapper.findAll('[data-test="dish-row"]')[dish].get(`[data-test="dish-day-${day}"]`);

beforeEach(() => {
	calls.length = 0;
	answers["pos_next.api.restaurant.get_menus_to_edit"] = {
		menus: [WEEK_MENU, OFF_MENU],
		today: 3,
	};
	answers["pos_next.api.restaurant.save_menu"] = (params) => ({
		name: params.menu.name || "MENU-3",
		created: !params.menu.name,
		menu: {
			...WEEK_MENU,
			...params.menu,
			name: params.menu.name || "MENU-3",
			courses: WEEK_MENU.courses,
		},
	});
	answers["pos_next.api.restaurant.search_menu_dishes"] = [
		{ item: "CAKE", item_name: "Gâteau", item_group: "Desserts" },
	];
	toast.showSuccess.mockClear();
	toast.showError.mockClear();
	store.fetchActiveMenus.mockClear();
});
afterEach(() => {
	vi.useRealTimers();
	wrapper?.unmount();
	wrapper = undefined;
});

describe("the menus window", () => {
	it("reads the menus of the restaurant and opens the first, with today's weekday", async () => {
		await open();

		expect(wrapper.findAll('[data-test="menu-chip"]').map((chip) => chip.text())).toEqual([
			"Menu de la semaine",
			"Menu des fêtes",
		]);
		expect(field("menu-name").element.value).toBe("Menu de la semaine");
		expect(Number(field("menu-price").element.value)).toBe(24.5);
		expect(field("menu-today").text()).toBe("Today: Wed");
		expect(wrapper.findAll('[data-test="dish-row"]')).toHaveLength(2);
	});

	it("shows a dish that has days with those days lit, and one with none as every day", async () => {
		await open();

		expect(days(0, 1).attributes("aria-pressed")).toBe("true");
		expect(days(0, 2).attributes("aria-pressed")).toBe("false");
		expect(wrapper.findAll('[data-test="dish-days-label"]')[0].text()).toBe("Mon");
		expect(wrapper.findAll('[data-test="dish-days-label"]')[1].text()).toBe("Every day");
	});

	it("lights a day on a dish, and the save stays shut until something changed", async () => {
		await open();
		expect(field("menu-save").attributes("disabled")).toBeDefined();

		await days(1, 5).trigger("click");

		expect(days(1, 5).attributes("aria-pressed")).toBe("true");
		expect(field("menu-save").attributes("disabled")).toBeUndefined();
	});

	it("sends what is on the screen when it is saved, and has the till read the menus again", async () => {
		await open();
		await field("menu-price").setValue("26");
		await days(1, 5).trigger("click");
		await field("menu-save").trigger("click");
		await flushPromises();

		const sent = calls.find((c) => c.method === "pos_next.api.restaurant.save_menu").params
			.menu;
		expect(sent.name).toBe("MENU-1");
		expect(sent.price).toBe(26);
		expect(sent.courses[0].items).toEqual([
			{ item: "SOUP", days: [1], supplement: 0 },
			{ item: "SALAD", days: [5], supplement: 0 },
		]);
		expect(toast.showSuccess).toHaveBeenCalledWith("Menu saved");
		expect(store.fetchActiveMenus).toHaveBeenCalled();
	});

	it("says why a menu cannot be saved yet", async () => {
		await open();
		await field("menu-price").setValue("0");

		expect(field("menu-problem").text()).toBe("Give the menu a price.");
		expect(field("menu-save").attributes("disabled")).toBeDefined();
	});

	it("finds a dish by its name and puts it in the course, with no day", async () => {
		vi.useFakeTimers();
		await open();
		const search = field("dish-search");
		await search.setValue("gat");
		vi.advanceTimersByTime(300);
		await flushPromises();

		await field("dish-result").trigger("click");

		expect(wrapper.findAll('[data-test="dish-row"]')).toHaveLength(3);
		expect(wrapper.findAll('[data-test="dish-days-label"]')[2].text()).toBe("Every day");
		expect(field("dish-search").element.value).toBe("");
	});

	it("says when no article matches the dish typed, instead of staying silent", async () => {
		vi.useFakeTimers();
		answers["pos_next.api.restaurant.search_menu_dishes"] = [];
		await open();
		await field("dish-search").setValue("plat");
		expect(wrapper.find('[data-test="dish-no-match"]').exists()).toBe(false);
		vi.advanceTimersByTime(300);
		await flushPromises();

		expect(field("dish-no-match").text()).toContain("No article for sale matches");
		expect(wrapper.findAll('[data-test="dish-row"]')).toHaveLength(2);
	});

	it("offers the course names the menus already use while a course is named", async () => {
		await open();
		const names = wrapper.findAll("#menu-course-names option").map((o) => o.element.value);

		expect(names).toEqual(["Entrée"]);
		expect(field("course-name").attributes("list")).toBe("menu-course-names");
	});

	it("sets the portions of a dish under its row, where the card buttons have them", async () => {
		answers["pos_next.api.portions.get_portion_setting"] = {
			counted: 0,
			made: null,
			left: null,
			managed_by_stock: false,
		};
		answers["pos_next.api.portions.set_portions"] = {
			counted: 1,
			made: null,
			left: null,
			managed_by_stock: false,
		};
		await open();
		expect(wrapper.find('[data-test="dish-portions"]').exists()).toBe(false);

		await wrapper.findAll('[data-test="dish-portions-toggle"]')[0].trigger("click");
		await flushPromises();
		expect(wrapper.findAll('[data-test="dish-portions"]')).toHaveLength(1);

		await wrapper.get('[data-test="portions-counted"]').setValue(true);
		await flushPromises();
		const saved = calls.find((c) => c.method === "pos_next.api.portions.set_portions");
		expect(saved.params).toMatchObject({ item: "SOUP", counted: 1 });
	});

	it("keeps the name of a menu that exists, and lets a new one be named", async () => {
		await open();
		expect(field("menu-name").attributes("disabled")).toBeDefined();

		await field("menu-new").trigger("click");
		expect(field("menu-name").attributes("disabled")).toBeUndefined();
	});

	it("starts a new menu that is empty and on, and keeps the other tabs shut while it has changes", async () => {
		await open();
		await field("menu-new").trigger("click");

		expect(field("menu-name").element.value).toBe("");
		expect(field("menu-active").element.checked).toBe(true);

		await field("menu-name").setValue("Menu du chef");
		expect(wrapper.findAll('[data-test="menu-chip"]')[0].attributes("disabled")).toBeDefined();
	});

	it("shows no box for a card when no card is being edited", async () => {
		await open();
		expect(wrapper.find('[data-test="menu-on-card"]').exists()).toBe(false);
		expect(calls[0].params.card).toBeUndefined();
	});

	it("says which menus the card being edited holds, and lets each be put on it or taken off (asked on 24.12.2026)", async () => {
		answers["pos_next.api.restaurant.get_menus_to_edit"] = {
			menus: [
				{ ...WEEK_MENU, on_card: true },
				{ ...OFF_MENU, on_card: false },
			],
			today: 3,
		};
		await open({ card: "Carte du soir" });

		expect(calls[0].params.card).toBe("Carte du soir");
		expect(field("menu-on-card").element.checked).toBe(true);
		expect(field("menu-on-card").attributes("disabled")).toBeUndefined();

		await wrapper.findAll('[data-test="menu-chip"]')[1].trigger("click");
		expect(field("menu-on-card").element.checked).toBe(false);
		expect(field("menu-on-card").attributes("disabled")).toBeUndefined();
	});

	it("puts a new menu on the card being edited unless it is unticked, without that being a change", async () => {
		await open({ card: "Carte du soir" });
		await field("menu-new").trigger("click");

		expect(field("menu-on-card").element.checked).toBe(true);
		expect(
			wrapper.findAll('[data-test="menu-chip"]')[0].attributes("disabled")
		).toBeUndefined();

		await field("menu-on-card").setValue(false);
		expect(wrapper.findAll('[data-test="menu-chip"]')[0].attributes("disabled")).toBeDefined();
	});

	it("sends the card and the tick when a menu is put on the card", async () => {
		answers["pos_next.api.restaurant.get_menus_to_edit"] = {
			menus: [
				{ ...WEEK_MENU, on_card: true },
				{ ...OFF_MENU, on_card: false },
			],
			today: 3,
		};
		await open({ card: "Carte du soir" });
		await wrapper.findAll('[data-test="menu-chip"]')[1].trigger("click");
		await field("menu-on-card").setValue(true);
		await field("menu-save").trigger("click");
		await flushPromises();

		const sent = calls.find((c) => c.method === "pos_next.api.restaurant.save_menu").params;
		expect(sent.card).toBe("Carte du soir");
		expect(sent.menu.on_card).toBe(1);
	});

	it("takes a menu off the card when its box is unticked", async () => {
		answers["pos_next.api.restaurant.get_menus_to_edit"] = { menus: [{ ...WEEK_MENU, on_card: true }], today: 3 };
		await open({ card: "Carte du soir" });
		await field("menu-on-card").setValue(false);
		await field("menu-save").trigger("click");
		await flushPromises();

		const sent = calls.find((c) => c.method === "pos_next.api.restaurant.save_menu").params;
		expect(sent.card).toBe("Carte du soir");
		expect(sent.menu.on_card).toBe(0);
	});

	it("asks whether the menu is offered first of all: the switch stands before its name", async () => {
		await open();
		const order = field("menu-active").element.compareDocumentPosition(field("menu-name").element);
		expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
	});

	it("deletes a menu never sold, after a second press that says what it does", async () => {
		answers["pos_next.api.restaurant.get_menus_to_edit"] = { menus: [{ ...WEEK_MENU, sold: false }, OFF_MENU], today: 3 };
		answers["pos_next.api.restaurant.remove_menu"] = (params) => ({ name: params.menu, deleted: true, menu: null });
		await open({ card: "Carte du soir" });

		expect(field("menu-remove").text()).toBe("Delete this menu");
		await field("menu-remove").trigger("click");
		expect(calls.some((c) => c.method.endsWith("remove_menu"))).toBe(false);
		expect(field("menu-remove-sure").text()).toBe("Yes, delete");

		await field("menu-remove-sure").trigger("click");
		await flushPromises();

		expect(calls.find((c) => c.method.endsWith("remove_menu")).params.menu).toBe("MENU-1");
		expect(wrapper.findAll('[data-test="menu-chip"]').map((chip) => chip.text())).toEqual(["Menu des fêtes"]);
		expect(field("menu-name").element.value).toBe("Menu des fêtes");
		expect(store.fetchActiveMenus).toHaveBeenCalled();
		expect(wrapper.emitted("saved")).toHaveLength(1);
	});

	it("puts away a menu that was sold: it stays in the list, off and off the card", async () => {
		answers["pos_next.api.restaurant.get_menus_to_edit"] = { menus: [{ ...WEEK_MENU, sold: true, on_card: true }], today: 3 };
		answers["pos_next.api.restaurant.remove_menu"] = (params) => ({
			name: params.menu,
			deleted: false,
			menu: { ...WEEK_MENU, sold: true, is_active: 0, on_card: false },
		});
		await open({ card: "Carte du soir" });

		expect(field("menu-remove").text()).toBe("Put this menu away");
		await field("menu-remove").trigger("click");
		await field("menu-remove-sure").trigger("click");
		await flushPromises();

		expect(wrapper.findAll('[data-test="menu-chip"]')).toHaveLength(1);
		expect(field("menu-active").element.checked).toBe(false);
		expect(field("menu-on-card").element.checked).toBe(false);
		// Already away: nothing more to put away
		expect(wrapper.find('[data-test="menu-remove"]').exists()).toBe(false);
	});

	it("offers no removal on a menu still to write or being changed, and none is done when the person thinks better of it", async () => {
		await open();
		await field("menu-remove").trigger("click");
		await field("menu-remove-no").trigger("click");
		expect(wrapper.find('[data-test="menu-remove-sure"]').exists()).toBe(false);

		await field("menu-price").setValue(30);
		expect(wrapper.find('[data-test="menu-remove"]').exists()).toBe(false);
		await field("menu-cancel").trigger("click");
		await field("menu-new").trigger("click");
		expect(wrapper.find('[data-test="menu-remove"]').exists()).toBe(false);
		expect(calls.some((c) => c.method.endsWith("remove_menu"))).toBe(false);
	});

	it("tells the cashier when the server refuses the menu", async () => {
		answers["pos_next.api.restaurant.save_menu"] = () => {
			throw { _server_messages: '["x"]' };
		};
		await open();
		await field("menu-price").setValue("30");
		await field("menu-save").trigger("click");
		await flushPromises();

		expect(toast.showError).toHaveBeenCalledWith("The menu is already there");
		expect(toast.showSuccess).not.toHaveBeenCalled();
	});

	it("adds a course, up to the most a menu holds, and moves and removes it", async () => {
		await open();
		await field("course-add").trigger("click");
		expect(wrapper.findAll('[data-test="menu-course"]')).toHaveLength(2);

		await wrapper.findAll('[data-test="course-remove"]')[1].trigger("click");
		expect(wrapper.findAll('[data-test="menu-course"]')).toHaveLength(1);
	});

	it("makes a menu of the card or of the day, and sends the kind", async () => {
		await open();
		expect(field("menu-kind-day").attributes("aria-checked")).toBe("true");
		expect(field("menu-kind-card").attributes("aria-checked")).toBe("false");

		await field("menu-kind-card").trigger("click");
		expect(field("menu-kind-card").attributes("aria-checked")).toBe("true");
		expect(field("menu-save").attributes("disabled")).toBeUndefined();

		await field("menu-save").trigger("click");
		await flushPromises();
		const sent = calls.find((c) => c.method === "pos_next.api.restaurant.save_menu").params
			.menu;
		expect(sent.is_card_menu).toBe(1);
	});

	it("says a course with one dish is served to everyone, and lets a guest take several dishes of a course with more", async () => {
		await open();
		// The first course holds two dishes: the guest chooses, one by default
		expect(field("course-choose").text()).toBe("1");
		expect(wrapper.find('[data-test="course-served-to-all"]').exists()).toBe(false);
		expect(field("course-choose-less").attributes("disabled")).toBeDefined();

		await field("course-choose-more").trigger("click");
		expect(field("course-choose").text()).toBe("2");
		// Two dishes of two: no more
		expect(field("course-choose-more").attributes("disabled")).toBeDefined();

		await field("menu-save").trigger("click");
		await flushPromises();
		const sent = calls.find((c) => c.method === "pos_next.api.restaurant.save_menu").params
			.menu;
		expect(sent.courses[0].choose).toBe(2);
	});

	it("shows « served to everyone » on a course that has one dish, and no stepper", async () => {
		answers["pos_next.api.restaurant.get_menus_to_edit"] = {
			menus: [
				{
					...WEEK_MENU,
					courses: [
						{
							course_name: "Dessert",
							items: [{ item: "CAKE", item_name: "Gâteau", days: [] }],
						},
					],
				},
			],
			today: 3,
		};
		await open();
		expect(field("course-served-to-all").text()).toBe("Served to everyone");
		expect(wrapper.find('[data-test="course-choose"]').exists()).toBe(false);
	});

	it("serves a menu every day at every hour unless its days, hours and fewest guests are set, and sends them", async () => {
		await open();
		expect(field("menu-days-label").text()).toBe("Every day");
		expect(field("menu-served-from").element.value).toBe("");
		expect(field("menu-min-guests").element.value).toBe("");

		await field("menu-day-5").trigger("click");
		await field("menu-day-6").trigger("click");
		expect(field("menu-day-5").attributes("aria-pressed")).toBe("true");
		expect(field("menu-days-label").text()).toBe("Fri Sat");
		await field("menu-served-from").setValue("19:00");
		await field("menu-served-to").setValue("22:00");
		await field("menu-min-guests").setValue("2");
		expect(field("menu-save").attributes("disabled")).toBeUndefined();

		await field("menu-save").trigger("click");
		await flushPromises();
		const sent = calls.find((c) => c.method === "pos_next.api.restaurant.save_menu").params
			.menu;
		expect(sent.days).toEqual([5, 6]);
		expect(sent.served_from).toBe("19:00");
		expect(sent.served_to).toBe("22:00");
		expect(sent.min_guests).toBe(2);
	});

	it("reads the days, the hours and the fewest guests of a menu that is written", async () => {
		answers["pos_next.api.restaurant.get_menus_to_edit"] = {
			menus: [
				{
					...WEEK_MENU,
					days: [5, 6, 7],
					served_from: "19:00",
					served_to: "22:00",
					min_guests: 2,
				},
			],
			today: 1,
		};
		await open();
		expect(field("menu-day-6").attributes("aria-pressed")).toBe("true");
		expect(field("menu-day-1").attributes("aria-pressed")).toBe("false");
		expect(field("menu-served-from").element.value).toBe("19:00");
		expect(field("menu-served-to").element.value).toBe("22:00");
		expect(field("menu-min-guests").element.value).toBe("2");
	});

	it("says why a service that starts when it ends, or a minimum that is no number of guests, cannot be saved", async () => {
		await open();
		await field("menu-served-from").setValue("19:00");
		await field("menu-served-to").setValue("19:00");
		expect(field("menu-save").attributes("disabled")).toBeDefined();
		expect(field("menu-problem").text()).toContain("same hour");
		await field("menu-served-to").setValue("22:00");
		await field("menu-min-guests").setValue("500");
		expect(field("menu-save").attributes("disabled")).toBeDefined();
		expect(field("menu-problem").text()).toContain("99");
	});

	it("refuses text typed for the fewest guests instead of saving it as no minimum", async () => {
		await open();
		await field("menu-min-guests").setValue("E212");
		expect(field("menu-save").attributes("disabled")).toBeDefined();
		expect(field("menu-problem").text()).toContain("whole number");
		await field("menu-min-guests").setValue("4");
		expect(field("menu-save").attributes("disabled")).toBeUndefined();
	});

	it("lets a manager ask a supplement of a dish a guest may choose, and sends it", async () => {
		await open();
		const inputs = wrapper.findAll('[data-test="dish-supplement"]');
		// Two dishes in the course: both may carry one; the label says it is an amount
		expect(inputs).toHaveLength(2);
		expect(inputs[0].element.value).toBe("");
		await inputs[1].setValue("12.5");
		expect(field("menu-save").attributes("disabled")).toBeUndefined();
		await field("menu-save").trigger("click");
		await flushPromises();
		const sent = calls.find((c) => c.method === "pos_next.api.restaurant.save_menu").params
			.menu;
		expect(sent.courses[0].items.map((dish) => dish.supplement)).toEqual([0, 12.5]);
	});

	it("reads the supplement of a dish that is written", async () => {
		answers["pos_next.api.restaurant.get_menus_to_edit"] = {
			menus: [
				{
					...WEEK_MENU,
					courses: [
						{
							course_name: "Entrée",
							items: [
								{ item: "SOUP", item_name: "Soupe", days: [], supplement: 0 },
								{ item: "SALAD", item_name: "Salade", days: [], supplement: 7 },
							],
						},
					],
				},
			],
			today: 1,
		};
		await open();
		const inputs = wrapper.findAll('[data-test="dish-supplement"]');
		expect(inputs[0].element.value).toBe("");
		expect(Number(inputs[1].element.value)).toBe(7);
	});

	it("offers no supplement on a dish served to everyone, and says why a negative one cannot be saved", async () => {
		await open();
		await wrapper.findAll('[data-test="dish-supplement"]')[0].setValue("-3");
		expect(field("menu-save").attributes("disabled")).toBeDefined();
		expect(field("menu-problem").text()).toContain("zero or more");
		await wrapper.findAll('[data-test="dish-supplement"]')[0].setValue("");
		await wrapper.findAll('[data-test="dish-remove"]')[1].trigger("click");
		expect(wrapper.find('[data-test="dish-supplement"]').exists()).toBe(false);
	});

	//// Neoffice — the tester's two defects of 14.12.2026: « 1e » saved the supplement as none, and a value left on a dish that became alone locked the menu
	it("refuses a supplement that is no amount, names the dish, and takes a decimal comma", async () => {
		await open();
		const inputs = () => wrapper.findAll('[data-test="dish-supplement"]');
		await inputs()[1].setValue("1e");
		expect(field("menu-save").attributes("disabled")).toBeDefined();
		expect(field("menu-problem").text()).toContain("amount of zero or more");
		await inputs()[1].setValue("12,50");
		expect(field("menu-save").attributes("disabled")).toBeUndefined();
		await field("menu-save").trigger("click");
		await flushPromises();
		const sent = calls.find((c) => c.method === "pos_next.api.restaurant.save_menu").params.menu;
		expect(sent.courses[0].items.map((dish) => dish.supplement)).toEqual([0, 12.5]);
	});

	it("keeps the field of a value left on a dish that became alone, and says which dish to clear", async () => {
		await open();
		await wrapper.findAll('[data-test="dish-supplement"]')[0].setValue("12");
		await wrapper.findAll('[data-test="dish-remove"]')[1].trigger("click");
		expect(wrapper.findAll('[data-test="dish-supplement"]')).toHaveLength(1);
		expect(field("menu-problem").text()).toContain("served to everyone");
		await wrapper.findAll('[data-test="dish-supplement"]')[0].setValue("");
		expect(field("menu-save").attributes("disabled")).toBeUndefined();
	});

	it("says it is closed", async () => {
		await open();
		await field("menu-close").trigger("click");

		expect(wrapper.emitted("close")).toHaveLength(1);
	});

	// A tester saw the drawer in dark mode: the cream panel stayed, the white boxes turned dark and the dish names disappeared (13.12.2026).
	// Each light colour of the drawer has the design system's dark one beside it, as the other pieces of the till do.
	it("gives every light colour of the drawer its dark one", async () => {
		await open();
		const classOf = (element) => (element.getAttribute("class") || "").split(/\s+/);
		const lacking = [];
		const pairs = [
			["bg-[#FFFDF8]", "dark:bg-[#14161b]"],
			["text-[#524B41]", "dark:text-ds-sand-300"],
			["text-[#141414]", "dark:text-ds-paper"],
			["border-black/15", "dark:border-[rgba(255,251,245,0.14)]"],
			["border-black/10", "dark:border-[rgba(255,251,245,0.14)]"],
			["border-black/30", "dark:border-[rgba(255,251,245,0.24)]"],
			["bg-[#141414]", "dark:bg-ds-paper"],
			["text-[#FFFDF8]", "dark:text-ds-ink"],
			["text-red-700", "dark:text-ds-danger"],
			["hover:bg-black/5", "dark:hover:bg-[rgba(255,251,245,0.10)]"],
			["hover:bg-red-50", "dark:hover:bg-[rgba(255,99,105,0.14)]"],
		];
		for (const element of wrapper.element.querySelectorAll("[class]")) {
			const names = classOf(element);
			for (const [light, dark] of pairs) {
				if (names.includes(light) && !names.includes(dark))
					lacking.push(`${light} -> ${dark}`);
			}
		}
		expect(lacking).toEqual([]);

		// The text that has no colour of its own (a dish name) takes the panel's: ink on cream, paper on dark
		const panel = wrapper.find('[role="dialog"] > div').classes();
		expect(panel).toContain("text-[#141414]");
		expect(panel).toContain("dark:text-ds-paper");
	});
});
