/**
 * //// Neoffice — added file (no upstream equivalent). Every field of the till's screens where a dish, or a group of dishes, is typed finds it in every way it is written (asked on
 * //// 25.12.2026: « roe », typed on the way to « Rœsti », found nothing of it, « il faut que ça fonctionne un peu partout »). The fields that filter what they hold are typed in here;
 * //// those that ask the site are checked to ask its search, which reads a word the same way (`test_every_search_of_the_till_finds_a_dish_by_every_spelling.py`).
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

vi.hoisted(() => {
	globalThis.__ = (text, values) => (Array.isArray(values) ? text.replace(/\{(\d+)\}/g, (_, at) => values[at]) : text);
	window.matchMedia ||= () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
});

const stub = vi.hoisted(() => (template) => ({ inheritAttrs: false, template }));
const items = vi.hoisted(() => ({ allItems: [] }));
const restaurant = vi.hoisted(() => ({}));

vi.mock("frappe-ui", () => ({
	Badge: stub("<span><slot /></span>"),
	Button: stub("<button><slot /></button>"),
	Card: stub("<div><slot /></div>"),
	Dialog: { props: ["modelValue"], template: "<div v-if='modelValue'><slot name='body-content' /><slot name='actions' /></div>" },
	FeatherIcon: stub("<i />"),
	FormControl: stub("<span />"),
	Input: stub("<input />"),
	LoadingIndicator: stub("<i />"),
	call: vi.fn(async () => null),
	createResource: () => ({ reload() {}, submit() {}, fetch() {}, data: null, loading: false }),
}));
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn() }));
vi.mock("@/socket", () => ({ initSocket: () => null }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess() {}, showError() {}, showWarning() {} }) }));
vi.mock("@/composables/useAuthorization", () => ({ useAuthorization: () => ({ requireAuthorization: async () => ({ token: null }) }) }));
vi.mock("@/composables/usePermissions", () => ({
	usePOSPermissions: () => ({ canCreatePromotion: async () => true, canEditPromotion: async () => true, canDeletePromotion: async () => true }),
}));
vi.mock("@/composables/useDraggable", () => ({ useDraggable: () => ({ handleDragStart() {}, handleResizeStart() {}, destroy() {} }) }));
vi.mock("@/composables/useCanvasGestures", () => ({
	useCanvasGestures: () => ({
		zoomLevel: ref(1),
		panX: ref(0),
		panY: ref(0),
		transformStyle: ref({}),
		zoomIn() {},
		zoomOut() {},
		zoomReset() {},
		resetPan() {},
		cleanup() {},
	}),
}));
vi.mock("@/utils/promoApi", () => ({ isPromotionsAppInstalled: () => false, promoApi: new Proxy({}, { get: () => () => "a.method" }) }));
vi.mock("@/stores/itemSearch", () => ({ useItemSearchStore: () => ({ ...items, invalidateCache() {}, refreshItem: async () => {} }) }));
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => restaurant }));
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ settings: {} }) }));
vi.mock("@/stores/posCart", () => ({ usePOSCartStore: () => ({}) }));
vi.mock("@/stores/posDrafts", () => ({ usePOSDraftsStore: () => ({}) }));
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }));

const { call } = await import("@/utils/apiWrapper");
const { useGuestOrderStore } = await import("@/stores/guestOrder");

const DISHES = ["Croûte fromage", "Rœsti fromage", "Crème brûlée", "Rösti nature", "Roesti jambon"];
const EVERY_ROESTI = ["Rœsti fromage", "Rösti nature", "Roesti jambon"];
const TYPED = [
	["roe", EVERY_ROESTI],
	["rosti", EVERY_ROESTI],
	["fromage roe", ["Rœsti fromage"]],
	["creme", ["Crème brûlée"]],
	["pizza", []],
];
const sorted = (names) => [...names].sort();

let wrapper;
async function screen(path, props = {}, stubs = {}) {
	const { default: component } = await path;
	wrapper = mount(component, { props, global: { stubs, mocks: { __: globalThis.__ } }, attachTo: document.body });
	await flushPromises();
	return wrapper.vm;
}
/** What the page asked of the site by the method named, after the wait a search field makes for the next key. */
async function askedOf(method) {
	await vi.advanceTimersByTimeAsync(400);
	await flushPromises();
	return call.mock.calls.filter(([name]) => name === method).map(([, params]) => params);
}

beforeEach(() => {
	setActivePinia(createPinia());
	call.mockReset();
	call.mockResolvedValue([]);
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
	wrapper?.unmount();
	wrapper = undefined;
	vi.useRealTimers();
	document.body.innerHTML = "";
});

describe("the guest's menu", () => {
	it.each(TYPED)("is narrowed by « %s »", async (typed, dishes) => {
		useGuestOrderStore().menuCategories = [{ label: "Plats", menu_items: DISHES.map((item_name) => ({ item_code: item_name, item_name, price: 20 })) }];
		await screen(import("@/components/guest/GuestMenuView.vue"));
		await wrapper.get("input[placeholder='Search in menu...']").setValue(typed);
		expect(DISHES.filter((dish) => wrapper.text().includes(dish))).toEqual(dishes);
	});
});

describe("the articles of a promotion", () => {
	const window = () => screen(import("@/components/sale/PromotionManagement.vue"), { modelValue: true, company: "Company" }, { SelectInput: true, CouponManagement: true, TranslatedHTML: true });

	it.each(TYPED)("are found by « %s », the bought one and the free one", async (typed, dishes) => {
		items.allItems = DISHES.map((item_name) => ({ item_code: `C-${item_name.length}`, item_name }));
		const page = await window();
		page.itemSearch = typed;
		page.freeItemSearch = typed;
		expect(sorted(page.searchResults.map((item) => item.item_name))).toEqual(sorted(dishes));
		expect(sorted(page.freeItemSearchResults.map((item) => item.item_name))).toEqual(sorted(dishes));
	});

	it("are cut to twenty after the best are put first", async () => {
		const others = Array.from({ length: 25 }, (_, at) => ({ item_code: `A-${at}`, item_name: `Assiette rœsti ${at}` }));
		items.allItems = [...others, { item_code: "R", item_name: "Rœsti fromage" }];
		const page = await window();
		page.itemSearch = "rosti";
		page.freeItemSearch = "rosti";
		for (const list of [page.searchResults, page.freeItemSearchResults]) {
			expect(list).toHaveLength(20);
			expect(list[0].item_name).toBe("Rœsti fromage");
		}
	});

	it("are found by their code and their bar code", async () => {
		items.allItems = [{ item_code: "COLA-33", item_name: "Cola", barcode: "7610100" }];
		const page = await window();
		for (const typed of ["cola-33", "76101"]) {
			page.itemSearch = typed;
			expect(page.searchResults.map((item) => item.item_code)).toEqual(["COLA-33"]);
		}
	});
});

describe("the lines of a sale to refund", () => {
	it.each(TYPED)("are narrowed by « %s »", async (typed, dishes) => {
		const page = await screen(import("@/components/sale/ReturnInvoiceDialog.vue"), { modelValue: false, posProfile: "Till", currency: "CHF" });
		page.returnItems = DISHES.map((item_name) => ({ item_name, item_code: "C" }));
		page.itemSearchFilter = typed;
		expect(page.filteredReturnItems.map((item) => item.item_name)).toEqual(dishes);
	});
});

describe("the list of the products, after one of them is saved", () => {
	it.each(TYPED)("keeps it when « %s » still finds it", async (typed, dishes) => {
		const page = await screen(import("@/components/sale/ProductManagement.vue"), { modelValue: false, posProfile: "Till", currency: "CHF" }, { SelectInput: true });
		page.searchQuery = typed;
		expect(DISHES.filter((item_name) => page.productMatchesCurrentFilters({ name: "C", item_name, item_group: "Plats" }))).toEqual(dishes);
	});
});

describe("a list one chooses from", () => {
	const options = DISHES.map((label, index) => ({ label, value: `V-${index}`, subtitle: index ? "" : "Käse" }));

	it.each([...TYPED, ["kaese", ["Croûte fromage"]]])("is narrowed by « %s » in the field with a search", async (typed, dishes) => {
		await screen(import("@/components/common/SelectInput.vue"), { options, searchable: true });
		await wrapper.get("button").trigger("click");
		const field = document.body.querySelector("[role=listbox] input");
		field.value = typed;
		field.dispatchEvent(new Event("input"));
		await flushPromises();
		const listed = [...document.body.querySelectorAll("[role=option]")].map((row) => row.textContent);
		expect(DISHES.filter((dish) => listed.some((row) => row.includes(dish)))).toEqual(dishes);
		expect(listed).toHaveLength(dishes.length);
	});

	it.each([...TYPED, ["kaese", ["Croûte fromage"]]])("is narrowed by « %s » in the field one types in", async (typed, dishes) => {
		const page = await screen(import("@/components/common/AutocompleteSelect.vue"), { options });
		await wrapper.get("input").setValue(typed);
		expect(page.filteredOptions.map((option) => option.label)).toEqual(dishes);
	});

	it("is found by its value, a number too", async () => {
		await screen(import("@/components/common/SelectInput.vue"), { options: [{ label: "Eight", value: 8 }, { label: "None", value: 0 }], searchable: true });
		await wrapper.get("button").trigger("click");
		for (const [typed, label] of [["8", "Eight"], ["0", "None"]]) {
			const field = document.body.querySelector("[role=listbox] input");
			field.value = typed;
			field.dispatchEvent(new Event("input"));
			await flushPromises();
			expect([...document.body.querySelectorAll("[role=option]")].map((row) => row.textContent.trim())).toEqual([label]);
		}
	});
});

describe("the recipes one may start from", () => {
	const library = (recipes) => async (method) => {
		if (method === "pos_next.api.recipes.get_library") return { recipes };
		return method.endsWith("get_dish_sheet") ? { dish: "DISH", dish_name: "A dish", recipe: null, badges: [], catalogue: [], start: {}, can: {} } : {};
	};

	it.each(TYPED)("are found by « %s », by title, family or subtitle", async (typed, dishes) => {
		call.mockImplementation(library(DISHES.map((title) => ({ id: title, title }))));
		const page = await screen(import("@/components/restaurant/RecipeSheetDialog.vue"), { dish: "DISH", menuName: "Menu" });
		page.libraryText = typed;
		page.searchLibrary();
		await askedOf("pos_next.api.recipes.get_library");
		expect(sorted(page.fiches.map((recipe) => recipe.title))).toEqual(sorted(dishes));
	});

	it("are cut to eight after the best are put first", async () => {
		const others = Array.from({ length: 12 }, (_, at) => ({ id: `${at}`, title: `Galette de rœsti ${at}` }));
		call.mockImplementation(library([...others, { id: "R", title: "Rœsti bernois" }]));
		const page = await screen(import("@/components/restaurant/RecipeSheetDialog.vue"), { dish: "DISH", menuName: "Menu" });
		page.libraryText = "rosti";
		page.searchLibrary();
		await askedOf("pos_next.api.recipes.get_library");
		expect(page.fiches).toHaveLength(8);
		expect(page.fiches[0].title).toBe("Rœsti bernois");
	});
});

describe("the fields that ask the site", () => {
	it("send the card's window what is typed, as it is typed", async () => {
		Object.assign(restaurant, { can: { manage_cards: true }, ofTheRestaurant: () => ({}) });
		const page = await screen(import("@/components/restaurant/CardEditor.vue"), { modelValue: true }, { ProductManagement: true, ItemEditPanel: true, MenuDesignerDialog: true });
		page.showItemSearchDialog = true;
		await flushPromises();
		await wrapper.get("input[placeholder='Search items by name...']").setValue("roe");
		expect(await askedOf("pos_next.api.restaurant.search_items_for_card")).toEqual([{ forms: '["roe"]', pos_profile: "Till" }]);
	});

	it("ask its searches of the articles and of their groups for the options", async () => {
		const answers = { get_all_product_option_groups: [], search_items_for_options: [{ name: "R-1", item_name: "Rœsti fromage", item_group: "Plats" }], find_item_groups: [{ name: "Rœstis" }] };
		call.mockImplementation(async (method) => answers[method.split(".").pop()] || []);
		await screen(import("@/components/restaurant/ProductOptionsEditor.vue"), { modelValue: true });
		await wrapper.get("[data-new-group]").trigger("click");
		await wrapper.get("[data-dish-search]").setValue("roe");
		expect(await askedOf("pos_next.api.items.find_item_groups")).toEqual([{ search: "roe" }]);
		expect(await askedOf("pos_next.api.restaurant.search_items_for_options")).toEqual([{ query: "roe" }]);
		await flushPromises();
		expect(wrapper.findAll("[data-family]").map((family) => family.attributes("data-family"))).toEqual(["Plats", "Rœstis"]);
		expect(wrapper.get("[data-dish]").text()).toBe("Rœsti fromage");
	});

	it("ask its search of the articles and of the groups for a station, less those it has", async () => {
		Object.assign(restaurant, {
			areas: [{ name: "room", area_name: "Room" }],
			tables: [],
			floorStations: [],
			takeawayOrders: [],
			occupiedCountByArea: {},
			restaurantStatus: { warning: null },
			ofTheRestaurant: () => ({}),
			fetchFromNetwork: async () => {},
			fetchTakeawayOrders: async () => {},
			startStatusPolling() {},
			stopStatusPolling() {},
			getFloorPlanWalls: () => ({ walls: [], doors: [], windows: [] }),
			getFloorPlanBg: () => "",
		});
		call.mockImplementation(async (method) => {
			if (method.endsWith("find_items")) return [{ name: "R-1", item_name: "Rœsti fromage" }, { name: "R-2", item_name: "Rösti nature" }];
			return method.endsWith("find_item_groups") ? [{ name: "Rœstis" }, { name: "Rösti-Teller" }] : [];
		});
		const page = await screen(import("@/components/pos/FloorPlanEditor.vue"), {}, { FloorPlanWalls: true });
		page.editStation = { items: [{ item: "R-1" }], item_groups: [{ item_group: "Rœstis" }] };
		page.itemSearchInput = " roe ";
		page.groupSearchInput = "roe";
		page.searchItems();
		page.searchItemGroups();
		expect(await askedOf("pos_next.api.items.find_items")).toEqual([{ search: "roe" }]);
		expect(await askedOf("pos_next.api.items.find_item_groups")).toEqual([{ search: "roe" }]);
		expect(page.itemSearchResults.map((item) => item.name)).toEqual(["R-2"]);
		expect(page.groupSearchResults.map((group) => group.name)).toEqual(["Rösti-Teller"]);
	});
});
