/**
 * //// Neoffice — added file (no upstream equivalent). The item panel of the card editor shows the colour the dish takes from its family and lets one change it for this item only
 * //// (NeoResto lot 1, product owner, 03.11.2026: « reprendre celle de la catégorie quand on en a mis une, mais qu'on puisse la modifier par article »): the family's colour is the « Same as the family »
 * //// choice, taken while the item has none of its own; a swatch of the palette is the item's own colour; the family's choice gives the family's colour back. Since 20.12.2026 the colour of the family
 * //// has its own swatches for whoever may write an item group (« il y a un endroit où il y a 2 couleurs »: the two are told apart and named).
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())
const restaurantStore = vi.hoisted(() => ({ can: { edit_items: true, edit_families: true, manage_cards: true, manage_options: true, edit_prices: true } }))

vi.hoisted(() => {
	globalThis.__ = (msgid, args) =>
		Array.isArray(args) ? msgid.replace(/\{(\d+)\}/g, (_match, index) => args[Number(index)]) : msgid
})

vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<div />" },
}))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }) }))
vi.mock("@/composables/useBadges", () => ({
	useBadges: () => ({ loadMenuBadges: vi.fn(async () => {}), getBadgesByType: () => [], getBadgeIconUrl: () => "" }),
}))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => restaurantStore }))

const { default: ItemEditPanel } = await import("../ItemEditPanel.vue")

const BASE = {
	item_code: "Soup",
	description: "",
	image: "",
	custom_color: "",
	item_group: "Starters",
	service_color: "#6BAF6B",
	price_list_rate: 10,
	standard_rate: 10,
	badges: [],
	spice_level: 0,
	linked_option_groups: [],
	all_option_groups: [],
	is_stock_item: 0,
	stock: [],
}

async function panel(data = {}) {
	call.mockReset()
	call.mockImplementation(async (method) =>
		method === "pos_next.api.restaurant.get_item_edit_data" ? { ...BASE, ...data } : { status: "ok" },
	)
	const wrapper = mount(ItemEditPanel, {
		props: { itemCode: "Soup", itemName: "Soup", localPrice: 10, cardName: "Lunch" },
		global: { stubs: { ImageSearchDialog: true, ItemSaveConfirmDialog: true, ItemPortionsSection: true }, mocks: { __: globalThis.__ } },
	})
	await flushPromises()
	return wrapper
}

const familyChoice = (wrapper) => wrapper.find("[data-family-color]")
const chosen = (button) => button.attributes("aria-pressed") === "true"
const dishSwatches = (wrapper) => wrapper.get("[data-dish-color]").findAll("[data-swatch]")
const familySwatches = (wrapper) => wrapper.get("[data-family-color-editor]").findAll("[data-swatch]")
const swatch = (list, hex) => list.find((button) => button.attributes("data-color") === hex)

describe("the colour of a dish in the item panel", () => {
	it("starts with « Same as the family », chosen, while the dish has none of its own", async () => {
		const wrapper = await panel()

		expect(familyChoice(wrapper).exists()).toBe(true)
		expect(familyChoice(wrapper).html()).toContain("background-color: rgb(107, 175, 107)")
		expect(chosen(familyChoice(wrapper))).toBe(true)
		expect(familyChoice(wrapper).text()).toBe("Same as the family Starters")
		expect(familyChoice(wrapper).attributes("title")).toBe("Colour of the family Starters")
	})

	it("takes a colour of its own when a swatch is touched, and the family's choice is no longer the chosen one", async () => {
		const wrapper = await panel()

		await swatch(dishSwatches(wrapper), "#EF4444").trigger("click")

		expect(chosen(familyChoice(wrapper))).toBe(false)
		expect(chosen(swatch(dishSwatches(wrapper), "#EF4444"))).toBe(true)
	})

	it("gives the family's colour back when its choice is touched", async () => {
		const wrapper = await panel({ custom_color: "#EF4444" })

		expect(chosen(familyChoice(wrapper))).toBe(false)
		await familyChoice(wrapper).trigger("click")

		expect(chosen(familyChoice(wrapper))).toBe(true)
	})

	it("gives it back with the « Back to the family » button too", async () => {
		const wrapper = await panel({ custom_color: "#EF4444" })
		const back = wrapper.get("[data-dish-color] [data-color-clear]")

		expect(back.text()).toBe("Back to the family")
		await back.trigger("click")

		expect(chosen(familyChoice(wrapper))).toBe(true)
	})

	it("offers no « Same as the family » to a dish whose family has no colour", async () => {
		const wrapper = await panel({ service_color: "" })

		expect(familyChoice(wrapper).exists()).toBe(false)
	})

	it("offers a colour of one's own beside the swatches, written as the strict colour the till keeps", async () => {
		const wrapper = await panel()
		const input = wrapper.get("[data-dish-color] input[type='color']")

		await input.setValue("#12ab34")

		expect(chosen(wrapper.get("[data-dish-color] [data-color-custom]")) || wrapper.get("[data-dish-color] [data-color-hex]").text()).toBeTruthy()
		expect(wrapper.get("[data-dish-color] [data-color-hex]").text()).toBe("#12AB34")
	})
})

describe("the colour of the family in the item panel", () => {
	it("has its own swatches, named by the family, for whoever may write an item group", async () => {
		const wrapper = await panel()

		expect(wrapper.get("[data-family-color-editor] label").text()).toBe("Colour of the family Starters")
		expect(chosen(swatch(familySwatches(wrapper), "#EF4444"))).toBe(false)
	})

	it("is not offered to a manager who may not write an item group, who still sees the family's colour on the dish", async () => {
		restaurantStore.can.edit_families = false
		try {
			const wrapper = await panel()
			expect(wrapper.find("[data-family-color-editor]").exists()).toBe(false)
			expect(familyChoice(wrapper).exists()).toBe(true)
		} finally {
			restaurantStore.can.edit_families = true
		}
	})

	it("is written on the item group when it is changed and the panel is saved, before the dish", async () => {
		const wrapper = await panel()

		await swatch(familySwatches(wrapper), "#3B82F6").trigger("click")
		await wrapper.get("[data-test='drawer-save']").trigger("click")
		await flushPromises()

		const methods = call.mock.calls.map(([method]) => method)
		expect(methods).toContain("pos_next.api.restaurant.set_family_color")
		const written = call.mock.calls.find(([method]) => method === "pos_next.api.restaurant.set_family_color")[1]
		expect(written).toEqual({ item_group: "Starters", color: "#3B82F6" })
		// the dish's own colour was not touched
		expect(methods).not.toContain("pos_next.api.restaurant.update_item_details")
	})

	it("is not written when only the dish's colour changed", async () => {
		const wrapper = await panel()

		await swatch(dishSwatches(wrapper), "#EF4444").trigger("click")
		await wrapper.get("[data-test='drawer-save']").trigger("click")
		await flushPromises()

		const methods = call.mock.calls.map(([method]) => method)
		expect(methods).not.toContain("pos_next.api.restaurant.set_family_color")
		expect(methods).toContain("pos_next.api.restaurant.update_item_details")
	})
})

describe("the category of a dish in the item panel", () => {
	it("is chosen among the categories of the card, and asks the card editor to move the dish", async () => {
		const wrapper = await panel()
		await wrapper.setProps({
			categories: [
				{ at: 0, label: "Drinks", isSub: false, parent: "", text: "Drinks" },
				{ at: 3, label: "Wines", isSub: true, parent: "Drinks", text: "Drinks › Wines" },
			],
			categoryAt: 0,
		})

		const select = wrapper.get("[data-test='item-category']")
		expect(select.findAll("option").map((option) => option.text().trim())).toEqual(["Drinks", "Drinks › Wines"])
		await select.setValue(3)

		expect(wrapper.emitted("move-to")).toEqual([[3]])
	})

	it("is not offered on a card that has no category", async () => {
		const wrapper = await panel()

		expect(wrapper.find("[data-item-category]").exists()).toBe(false)
	})
})
