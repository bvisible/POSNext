/**
 * //// Neoffice — added file (no upstream equivalent). The row of a dish says its options and where it goes (asked on 25.12.2026: « il n'y a pas les options affichées, puis on a une grande
 * //// ligne vide où on peut afficher pas mal d'infos […] où ça part, peut-être en cuisine »): one chip per group of options with what each choice adds to the price, the station that
 * //// prepares the dish with its colour, and in amber the dish that no station prepares.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())
const till = vi.hoisted(() => ({}))

vi.hoisted(() => {
	globalThis.__ = (msgid, args) =>
		Array.isArray(args) ? msgid.replace(/\{(\d+)\}/g, (_match, index) => args[Number(index)]) : msgid
})

vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: { props: ["modelValue"], template: '<div v-if="modelValue"><slot name="body-content" /></div>' },
	Input: { template: "<input />" },
}))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }) }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => till }))

const { default: CardEditor } = await import("../CardEditor.vue")

const EGG = { name: "Egg", group_name: "Egg", required: 1, ask_when_ordering: 1, options: [{ option_name: "1 egg", price_adjustment: 2 }, { option_name: "2 eggs", price_adjustment: 4 }] }
const SYRUP = { name: "Syrup", group_name: "Syrup", required: 0, ask_when_ordering: 0, options: [{ option_name: "Grenadine", price_adjustment: 0.5 }, { option_name: "None", price_adjustment: 0 }] }
const SIZE = { name: "Size", group_name: "Size", required: 0, ask_when_ordering: 1, options: [{ option_name: "Small", price_adjustment: -1.5 }, { option_name: "Large", price_adjustment: 0 }] }
const COOKING = { name: "Cooking", group_name: "Cooking", required: 0, ask_when_ordering: 1, options: [{ option_name: "Rare" }] }
const KITCHEN = { station: "k1", station_name: "Kitchen", color: "#F55D1A" }
const BAR = { station: "b1", station_name: "Bar", color: "#2C4FA8" }

const DISHES = { rosti: "Rosti with cheese", soup: "Soup", beer: "Beer", cake: "Cake" }
const GROUPS = { rosti: [EGG], beer: [SYRUP], cake: [SIZE, COOKING, EGG] }
let places

function theTill(more = {}) {
	for (const key of Object.keys(till)) delete till[key]
	Object.assign(till, {
		can: { manage_cards: true, edit_items: true, edit_prices: true },
		tillRestaurant: "The Bistro",
		ofTheRestaurant: () => ({ restaurant: "The Bistro" }),
		modifierGroups: [EGG, SYRUP, SIZE, COOKING],
		stationInfos: { k1: KITCHEN, b1: BAR },
		getModifiersForItem: (item) => GROUPS[item] || [],
		placesOfADish: (item) => places[item] || [{ flow: "Service", station: null }],
		...more,
	})
}

async function editor(descriptions = {}) {
	call.mockReset()
	call.mockImplementation(async (method, args) => {
		if (method === "pos_next.api.restaurant.get_restaurant_cards") return [{ name: "Lunch", card_name: "Lunch", is_active: 1, is_permanent: 0 }]
		if (method === "frappe.client.get" && args.doctype === "Restaurant Card")
			return { name: "Lunch", card_name: "Lunch", is_active: 1, items: [{ name: "h", item_type: "Category", label: "Dishes" }, ...Object.keys(DISHES).map((item) => ({ name: item, item_type: "Item", item, price: 10 }))] }
		if (method === "pos_next.api.restaurant.get_card_items_extra")
			return Object.fromEntries(Object.entries(DISHES).map(([item, item_name]) => [item, { item_name, item_group: "Dishes", badges: [], description: descriptions[item] || "" }]))
		if (method === "pos_next.api.restaurant.get_card_items_stock") return {}
		return null
	})
	const wrapper = mount(CardEditor, {
		props: { modelValue: true },
		global: { stubs: { ProductManagement: true, ItemEditPanel: true, MenuDesignerDialog: true }, mocks: { __: globalThis.__ } },
	})
	await flushPromises()
	await wrapper.vm.loadCardDetail("Lunch")
	await flushPromises()
	return wrapper
}

const words = (part) => part.text().replace(/\s+/g, " ").trim()
const rowOf = (wrapper, name) => wrapper.findAll("[data-card-row]").find((row) => row.find("[data-row-name]").exists() && row.get("[data-row-name]").text() === name)
const optionsOf = (wrapper, name) => rowOf(wrapper, name).findAll("[data-row-option-group]")
const stationsOf = (wrapper, name) => rowOf(wrapper, name).findAll("[data-row-station-name]")

beforeEach(() => {
	places = {
		rosti: [{ flow: "Service", station: KITCHEN }],
		soup: [{ flow: "Service", station: KITCHEN }],
		beer: [{ flow: "Service", station: BAR }],
	}
	theTill()
})

describe("the options of a dish on its row", () => {
	it("one chip per group: its name, its choices and what each adds to the price", async () => {
		const wrapper = await editor()

		expect(optionsOf(wrapper, "Rosti with cheese").map(words)).toEqual(["Egg 1 egg +2.00 · 2 eggs +4.00"])
		expect(optionsOf(wrapper, "Soup")).toHaveLength(0)
	})

	it("a choice that costs nothing more says its name alone, and one that costs less says it", async () => {
		const wrapper = await editor()

		expect(optionsOf(wrapper, "Beer").map(words)).toEqual(["Syrup Grenadine +0.50 · None"])
		expect(words(optionsOf(wrapper, "Cake")[0])).toBe("Size Small −1.50 · Large")
	})

	it("a pencil marks the group the till does not ask for, and the hover says it", async () => {
		const wrapper = await editor()

		expect(optionsOf(wrapper, "Beer")[0].find("[data-added-afterwards]").exists()).toBe(true)
		expect(optionsOf(wrapper, "Beer")[0].attributes("title")).toBe("Syrup: Grenadine +0.50 · None\nAdded afterwards")
		expect(optionsOf(wrapper, "Rosti with cheese")[0].find("[data-added-afterwards]").exists()).toBe(false)
		expect(optionsOf(wrapper, "Rosti with cheese")[0].attributes("title")).toBe("Egg: 1 egg +2.00 · 2 eggs +4.00\nRequired")
	})

	it("two groups are drawn, the others are counted and named by the hover", async () => {
		const wrapper = await editor()

		expect(optionsOf(wrapper, "Cake").map(words)).toEqual(["Size Small −1.50 · Large", "Cooking Rare"])
		const more = rowOf(wrapper, "Cake").get("[data-row-more-options]")
		expect(more.text()).toBe("+1")
		expect(more.attributes("title")).toContain("Egg: 1 egg +2.00")
	})
})

describe("where a dish goes, on its row", () => {
	it("the station that prepares it, with its colour", async () => {
		const wrapper = await editor()

		expect(stationsOf(wrapper, "Rosti with cheese").map(words)).toEqual(["Kitchen"])
		expect(stationsOf(wrapper, "Beer")[0].get("[data-station-dot]").attributes("style")).toContain("rgb(44, 79, 168)")
	})

	it("in amber, the dish no station prepares, and the hover says what it means", async () => {
		const wrapper = await editor()

		expect(stationsOf(wrapper, "Cake")).toHaveLength(0)
		const nobody = rowOf(wrapper, "Cake").get("[data-row-no-station]")
		expect(nobody.text()).toBe("No station")
		expect(nobody.attributes("title")).toBe("No station prepares Cake: it is served as it is, with no ticket.")
	})

	it("every station that another flow sends it to, and the flows by the hover", async () => {
		places.beer = [{ flow: "Service", station: BAR }, { flow: "Terrace", station: KITCHEN }, { flow: "Garden", station: BAR }, { flow: "Takeaway", station: null }]
		const wrapper = await editor()

		expect(stationsOf(wrapper, "Beer").map(words)).toEqual(["Bar", "Kitchen"])
		expect(stationsOf(wrapper, "Beer").map((station) => station.attributes("title"))).toEqual(["Bar: Service, Garden", "Kitchen: Terrace"])
		expect(rowOf(wrapper, "Beer").find("[data-row-no-station]").exists()).toBe(false)
	})
})

describe("the columns of a card", () => {
	const heads = (wrapper) => wrapper.findAll("[data-card-heads] [data-head]").map(words)

	it("are said once, above the rows", async () => {
		expect(heads(await editor())).toEqual(["Options", "Station", "Price"])
	})

	it("hold neither options nor stations where the restaurant has none", async () => {
		theTill({ modifierGroups: [], stationInfos: {} })
		const wrapper = await editor()

		expect(heads(wrapper)).toEqual(["Price"])
		expect(wrapper.find("[data-row-no-station]").exists()).toBe(false)
	})

	it("a heading of the card carries none", async () => {
		const heading = (await editor()).findAll("[data-card-row]")[0]

		expect(heading.find("[data-row-options], [data-row-stations]").exists()).toBe(false)
	})
})

describe("the description of a dish on its row", () => {
	it("that repeats its name is not written a second time", async () => {
		const wrapper = await editor({ rosti: " Rosti with cheese ", soup: "Leek and potato" })

		expect(rowOf(wrapper, "Rosti with cheese").find("[data-row-description]").exists()).toBe(false)
		expect(rowOf(wrapper, "Rosti with cheese").find("[data-test='add-description']").exists()).toBe(false)
		expect(rowOf(wrapper, "Soup").get("[data-row-description]").text()).toBe("Leek and potato")
	})
})
