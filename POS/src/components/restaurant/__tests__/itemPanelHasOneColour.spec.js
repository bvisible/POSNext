/**
 * //// Neoffice — added file (no upstream equivalent). The sheet of a dish has ONE colour to choose (asked on 23.12.2026: « pourquoi on a deux couleurs à choisir ? »). It had two groups of swatches, the
 * //// dish's and its item group's. The dish takes the colour of the category it stands in on the card, else its item group's, until it is given one of its own; the category's colour is set on the
 * //// category.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())
const restaurantStore = vi.hoisted(() => ({ can: { edit_items: true, manage_cards: true, manage_options: true, edit_prices: true } }))

vi.hoisted(() => {
	globalThis.__ = (msgid, args) => (Array.isArray(args) ? msgid.replace(/\{(\d+)\}/g, (_match, index) => args[Number(index)]) : msgid)
})

vi.mock("frappe-ui", () => ({ Button: { template: "<button><slot /></button>" }, Dialog: { template: "<div />" } }))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), handleError: vi.fn() }) }))
vi.mock("@/composables/useBadges", () => ({
	useBadges: () => ({ loadMenuBadges: vi.fn(async () => {}), getBadgesByType: () => [], getBadgeIconUrl: () => "" }),
}))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => restaurantStore }))

const { default: ItemEditPanel } = await import("../ItemEditPanel.vue")

const BASE = {
	item_code: "Soup",
	item_name: "Soup",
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

async function sheet(data = {}, props = {}) {
	call.mockReset()
	call.mockImplementation(async (method) => (method === "pos_next.api.restaurant.get_item_edit_data" ? { ...BASE, ...data } : { status: "ok" }))
	const wrapper = mount(ItemEditPanel, {
		props: { itemCode: "Soup", itemName: "Soup", localPrice: 10, cardName: "Lunch", ...props },
		global: { stubs: { ItemSaveConfirmDialog: true, ItemPortionsSection: true }, mocks: { __: globalThis.__ } },
	})
	await flushPromises()
	return wrapper
}

const same = (wrapper) => wrapper.find("[data-same-color]")
const chosen = (button) => button.attributes("aria-pressed") === "true"
const swatch = (wrapper, hex) => wrapper.findAll("[data-swatch]").find((button) => button.attributes("data-color") === hex)
const save = async (wrapper) => {
	await wrapper.get("[data-test='drawer-save']").trigger("click")
	await flushPromises()
}
const sent = () => call.mock.calls.filter(([method]) => method !== "pos_next.api.restaurant.get_item_edit_data")

describe("the colour of a dish on its sheet", () => {
	it("is chosen in one place", async () => {
		const wrapper = await sheet()

		expect(wrapper.findAll("[data-color-swatches]")).toHaveLength(1)
		expect(wrapper.find("[data-family-color-editor]").exists()).toBe(false)
	})

	it("starts with the colour of its category on the card, named, while it has none of its own", async () => {
		const wrapper = await sheet({}, { headingColor: "#3B82F6", headingName: "Hot starters" })

		expect(same(wrapper).text()).toBe("Same as Hot starters")
		expect(same(wrapper).html()).toContain("background-color: rgb(59, 130, 246)")
		expect(chosen(same(wrapper))).toBe(true)
	})

	it("starts with the one of its item group when the category has none", async () => {
		const wrapper = await sheet({}, { headingColor: "", headingName: "Hot starters" })

		expect(same(wrapper).text()).toBe("Same as Starters")
		expect(same(wrapper).html()).toContain("background-color: rgb(107, 175, 107)")
	})

	it("offers no such choice when neither has a colour", async () => {
		expect(same(await sheet({ service_color: "" })).exists()).toBe(false)
	})

	it("is its own once a swatch is touched, and is the only thing sent", async () => {
		const wrapper = await sheet()
		await swatch(wrapper, "#EF4444").trigger("click")
		expect(chosen(same(wrapper))).toBe(false)

		await save(wrapper)

		expect(sent()).toEqual([["pos_next.api.restaurant.update_item_details", { item_code: "Soup", color: "#EF4444" }]])
	})

	//// Neoffice — a second touch gave the colour up without a word: a double touch saved nothing (asked on 23.12.2026: « ça n'enregistrait pas toujours »)
	it("stays the one touched when the same swatch is touched again", async () => {
		const wrapper = await sheet()
		await swatch(wrapper, "#EF4444").trigger("click")
		await swatch(wrapper, "#EF4444").trigger("click")

		await save(wrapper)

		expect(sent()).toEqual([["pos_next.api.restaurant.update_item_details", { item_code: "Soup", color: "#EF4444" }]])
	})

	it("is given up by a touch on « Same as »", async () => {
		const wrapper = await sheet({ custom_color: "#EF4444" })
		await same(wrapper).trigger("click")
		expect(chosen(same(wrapper))).toBe(true)

		await save(wrapper)

		expect(sent()[0][1]).toEqual({ item_code: "Soup", color: "" })
	})

	it("may be one that is not among the swatches, written as the strict colour the till keeps", async () => {
		const wrapper = await sheet()
		await wrapper.get("[data-dish-color] input[type='color']").setValue("#12ab34")

		expect(wrapper.get("[data-color-hex]").text()).toBe("#12AB34")
	})
})

describe("the category of a dish on its sheet", () => {
	it("is chosen among the categories of the card, and asks the card editor to move the dish", async () => {
		const wrapper = await sheet()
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

	//// Neoffice — « Save » stayed grey when the category was the only thing changed (23.12.2026)
	it("can be saved when it is the only thing changed: the card editor is told, and nothing of the dish is sent", async () => {
		const wrapper = await sheet()
		const button = () => wrapper.get("[data-test='drawer-save']")
		expect(button().attributes("disabled")).toBeDefined()

		await wrapper.setProps({ placeChanged: true })
		expect(button().attributes("disabled")).toBeUndefined()
		await save(wrapper)

		expect(sent()).toEqual([])
		expect(wrapper.emitted("saved")).toHaveLength(1)
	})

	it("is not offered on a card that has no category", async () => {
		expect((await sheet()).find("[data-item-category]").exists()).toBe(false)
	})
})
