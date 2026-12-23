/**
 * //// Neoffice — added file (no upstream equivalent). The sheet of a dish on a card shows its article and changes only what is the card's (asked on 23.12.2026: « on n'a qu'un seul endroit où on
 * //// modifie […] on fait que réafficher les champs qui sont dans l'article »). The name, the description, the picture, the group, the unit and the price are the article's: they are read here, and
 * //// « Edit the article » opens the article page. An edit made on the card's side is still there when the article comes back changed.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())
const restaurantStore = vi.hoisted(() => ({ can: {} }))

vi.hoisted(() => {
	globalThis.__ = (msgid, args) => (Array.isArray(args) ? msgid.replace(/\{(\d+)\}/g, (_m, i) => args[Number(i)]) : msgid)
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

const ARTICLE = {
	item_code: "BEER-5",
	item_name: "Draught beer 5 dl",
	description: "Brewed in the valley",
	image: "/files/beer.png",
	custom_color: "",
	item_group: "Beers",
	stock_uom: "Glass",
	service_color: "",
	price_list_rate: 7,
	standard_rate: 7,
	badges: [],
	spice_level: 0,
	linked_option_groups: [],
	all_option_groups: [],
	is_stock_item: 0,
	stock: [],
}
const MANAGER = { edit_items: true, edit_prices: true, manage_cards: true, manage_options: true }
const CARD_MANAGER = { ...MANAGER, edit_items: false, edit_prices: false }

let article

beforeEach(() => {
	article = { ...ARTICLE }
	restaurantStore.can = MANAGER
	call.mockReset()
	call.mockImplementation(async (method) => (method === "pos_next.api.restaurant.get_item_edit_data" ? { ...article } : { status: "ok" }))
})

async function sheet(props = {}) {
	const wrapper = mount(ItemEditPanel, {
		props: { itemCode: "BEER-5", itemName: "Draught beer 5 dl", localPrice: 7, cardName: "Lunch", ...props },
		global: { stubs: { ItemSaveConfirmDialog: true, ItemPortionsSection: true }, mocks: { __: globalThis.__ } },
	})
	await flushPromises()
	return wrapper
}

const recap = (wrapper) => wrapper.get("[data-test=article]")
const editButton = (wrapper) => wrapper.find("[data-test=edit-article]")

describe("the article, on the sheet of a dish", () => {
	it("is shown: its name, description, picture, reference, group, unit and price", async () => {
		const wrapper = await sheet()

		for (const text of ["Draught beer 5 dl", "Brewed in the valley", "BEER-5", "Beers", "Glass", "7.00"]) expect(recap(wrapper).text()).toContain(text)
		expect(recap(wrapper).get("img").attributes("src")).toBe("/files/beer.png")
	})

	it("is not changed there: no field of it is on the sheet", async () => {
		const wrapper = await sheet()

		expect(recap(wrapper).findAll("input, textarea, select")).toHaveLength(0)
		for (const test of ["item-name", "item-description", "item-global-price"]) expect(wrapper.find(`[data-test=${test}]`).exists()).toBe(false)
		expect(wrapper.find("input[type=file]").exists()).toBe(false)
	})

	it("is opened by « Edit the article »", async () => {
		const wrapper = await sheet()
		await editButton(wrapper).trigger("click")

		expect(wrapper.emitted("edit-article")).toEqual([["BEER-5"]])
	})

	it("is only shown to who may not change articles", async () => {
		restaurantStore.can = CARD_MANAGER
		const wrapper = await sheet()

		expect(recap(wrapper).text()).toContain("Draught beer 5 dl")
		expect(editButton(wrapper).exists()).toBe(false)
	})

	it("does not say twice a description that only repeats the name", async () => {
		article.description = "Draught beer 5 dl"
		const wrapper = await sheet()

		expect(recap(wrapper).text().split("Draught beer 5 dl")).toHaveLength(2)
	})
})

describe("the article changed on its page", () => {
	it("is read again, and what was changed for the card and not saved stays", async () => {
		const wrapper = await sheet({ localPrice: 8 })
		wrapper.vm.editData.spice_level = 2
		Object.assign(article, { item_name: "Large beer", item_group: "Draught", price_list_rate: 7.5 })

		await wrapper.vm.readArticle()

		for (const text of ["Large beer", "Draught", "7.50"]) expect(recap(wrapper).text()).toContain(text)
		expect(wrapper.get("[data-test=drawer-head]").text()).toContain("Large beer")
		expect(wrapper.vm.editData).toMatchObject({ spice_level: 2, cardPrice: 8 })
		expect(wrapper.vm.hasChanges).toBe(true)
	})

	it("takes the price of the card along when the card had the article's, and that is no change to save", async () => {
		const wrapper = await sheet()
		article.price_list_rate = 7.5

		await wrapper.vm.readArticle()

		expect(wrapper.vm.editData.cardPrice).toBe(7.5)
		expect(wrapper.vm.hasChanges).toBe(false)
	})
})

describe("the price of the dish on this card", () => {
	it("is typed, or given back to the article's: the percentages are on the article page", async () => {
		const wrapper = await sheet({ localPrice: 9 })
		expect(wrapper.text()).not.toMatch(/[+-]\d+%/)

		await wrapper.findAll("button").find((button) => button.text() === "= Item price").trigger("click")
		expect(wrapper.vm.editData.cardPrice).toBe(7)
	})
})
