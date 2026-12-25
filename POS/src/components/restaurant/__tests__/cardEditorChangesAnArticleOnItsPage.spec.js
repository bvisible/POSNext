/**
 * //// Neoffice — added file (no upstream equivalent). The card editor makes and changes an article on the article page, the one of « Product Management » (asked on 23.12.2026: « on a une page exprès pour
 * //// la création de l'article, on reprend cette présentation »), and shows what the article says: its name, its description and its group come from the article, on a row not saved yet too.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())
const readArticle = vi.hoisted(() => vi.fn())
const store = vi.hoisted(() => ({ can: { create_items: true, edit_items: true, edit_prices: true, manage_cards: true } }))

vi.hoisted(() => {
	globalThis.__ = (msgid, args) => (Array.isArray(args) ? msgid.replace(/\{(\d+)\}/g, (_match, index) => args[Number(index)]) : msgid)
})

vi.mock("frappe-ui", () => ({ Button: { template: "<button><slot /></button>" }, Dialog: { template: "<div />" }, Input: { template: "<input />" } }))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }) }))
const shift = vi.hoisted(() => ({ profileName: "Till", profileCompany: "The Bistro Ltd", profileCurrency: "CHF" }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => shift }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ ...store, tillRestaurant: "The Bistro", ofTheRestaurant: () => ({ restaurant: "The Bistro" }) }) }))

const { default: CardEditor } = await import("../CardEditor.vue")

const Page = { name: "ProductManagement", props: ["modelValue", "article", "draft", "posProfile", "company", "currency"], emits: ["saved", "update:modelValue"], template: "<div data-article-page />" }
const Sheet = {
	name: "ItemEditPanel",
	props: ["itemCode", "itemName", "localPrice", "headingColor", "headingName", "posProfile"],
	emits: ["edit-article", "saved", "close", "move-to"],
	setup: (_props, { expose }) => expose({ hasChanges: false, readArticle }),
	template: "<div data-sheet>{{ itemName }}</div>",
}

const ROWS = [
	{ item_type: "Category", label: "Drinks", color: "#3B82F6" },
	{ item_type: "Item", item: "WATER", label: "A name the card kept", price: 4 },
	{ item_type: "Category", label: "Beers", is_subcategory: 1 },
	{ item_type: "Item", item: "LAGER", price: 7 },
	{ item_type: "Item", item: "IPA", price: 9 },
]
const dish = (item_name, more = {}) => ({ item_name, item_group: "Draught", default_price: 7, description: "", badges: [], custom_color: "", service_color: "", ...more })
let known

beforeEach(() => {
	readArticle.mockReset()
	known = { WATER: dish("Water", { item_group: "Soft drinks", default_price: 4, service_color: "#6BAF6B" }), LAGER: dish("Lager", { custom_color: "#EF4444" }), IPA: dish("Ipa") }
	call.mockReset()
	call.mockImplementation(async (method, args) => {
		if (method === "pos_next.api.restaurant.get_restaurant_cards") return [{ name: "Lunch", card_name: "Lunch", is_active: 1, is_permanent: 0 }]
		if (method === "frappe.client.get") return { name: "Lunch", card_name: "Lunch", is_active: 1, items: ROWS }
		if (method === "pos_next.api.restaurant.get_card_items_extra") return Object.fromEntries((args.items ? JSON.parse(args.items) : Object.keys(known)).filter((code) => known[code]).map((code) => [code, { ...known[code] }]))
		if (method === "pos_next.api.product_management.get_item_groups") return [{ name: "Beers" }, { name: "Soft drinks" }, { name: "Products" }]
		if (method === "pos_next.api.product_management.get_product_defaults") return { stock_uom: "Unit", item_group: "Products" }
		return null
	})
})

async function editor(props = {}) {
	const wrapper = mount(CardEditor, {
		props: { modelValue: true, ...props },
		global: { stubs: { ProductManagement: Page, ItemEditPanel: Sheet, MenuDesignerDialog: true }, mocks: { __: globalThis.__ } },
	})
	await flushPromises()
	await wrapper.vm.loadCardDetail("Lunch")
	await flushPromises()
	return wrapper
}

const page = (wrapper) => wrapper.findComponent({ name: "ProductManagement" })
const sheet = (wrapper) => wrapper.findComponent({ name: "ItemEditPanel" })
const row = (wrapper, name) => wrapper.findAll("[data-card-row]").find((line) => line.find("[data-row-name]").exists() && line.get("[data-row-name]").text() === name)
const create = async (wrapper, name, heading) => {
	wrapper.vm.openItemSearch(heading)
	wrapper.vm.itemSearchQuery = name
	await wrapper.vm.openCreateItemFromSearch()
	await flushPromises()
}
//// Neoffice — a description of its own: one that repeats the name is not written on the row (asked on 25.12.2026, cardEditorRowsSayOptionsAndStation.spec.js)
const MADE = { name: "POS-1", item_name: "Beer and lemonade 2 dl", description: "Half beer, half lemonade", item_group: "Beers", price: 4.5, created: true }

describe("an article made from the card", () => {
	it("is made on the article page, started with the name searched and the group its category suggests", async () => {
		const wrapper = await editor()
		expect(page(wrapper).exists()).toBe(false)
		await create(wrapper, "Beer and lemonade 2 dl", 2)

		expect(page(wrapper).props()).toMatchObject({
			modelValue: true,
			article: "",
			draft: { item_name: "Beer and lemonade 2 dl", item_group: "Beers", is_stock_item: false },
			posProfile: "Till",
			company: "The Bistro Ltd",
			currency: "CHF",
		})
	})

	it("goes into the category chosen, at its price, and its sheet opens", async () => {
		const wrapper = await editor()
		await create(wrapper, "Beer and lemonade 2 dl", 0)
		known["POS-1"] = dish(MADE.item_name, { description: MADE.description, item_group: "Beers" })
		page(wrapper).vm.$emit("saved", MADE)
		page(wrapper).vm.$emit("update:modelValue", false)
		await flushPromises()

		expect(page(wrapper).exists()).toBe(false)
		expect(wrapper.vm.cardDetail.items[2]).toMatchObject({ item_type: "Item", item: "POS-1", price: 4.5 })
		expect(sheet(wrapper).props("itemCode")).toBe("POS-1")
	})

	it("says its description and its group in the list before the card is saved", async () => {
		const wrapper = await editor()
		await create(wrapper, "Beer and lemonade 2 dl", 2)
		known["POS-1"] = dish(MADE.item_name, { description: MADE.description, item_group: "Beers" })
		page(wrapper).vm.$emit("saved", MADE)
		await flushPromises()

		const line = row(wrapper, MADE.item_name)
		expect(line.get("[data-row-group]").text()).toBe("Beers")
		expect(line.get("[data-row-description]").text()).toBe(MADE.description)
		expect(line.find("[data-test=add-description]").exists()).toBe(false)
	})

	it("changes nothing on the card when the page is closed without a save", async () => {
		const wrapper = await editor()
		await create(wrapper, "Beer", 2)
		page(wrapper).vm.$emit("update:modelValue", false)
		await flushPromises()

		expect(page(wrapper).exists()).toBe(false)
		expect(wrapper.vm.cardDetail.items).toHaveLength(ROWS.length)
	})
})

describe("an article changed from the card", () => {
	it("opens on its page from its sheet, and the sheet reads it again", async () => {
		const wrapper = await editor()
		await row(wrapper, "Lager").trigger("click")
		sheet(wrapper).vm.$emit("edit-article", "LAGER")
		await flushPromises()
		expect(page(wrapper).props()).toMatchObject({ article: "LAGER", draft: null })

		known.LAGER = dish("Lager 5 dl", { default_price: 7.5 })
		page(wrapper).vm.$emit("saved", { name: "LAGER", item_name: "Lager 5 dl", price: 7.5, created: false })
		page(wrapper).vm.$emit("update:modelValue", false)
		await flushPromises()

		expect(row(wrapper, "Lager 5 dl")).toBeTruthy()
		expect(readArticle).toHaveBeenCalledTimes(1)
		expect(sheet(wrapper).exists()).toBe(true)
	})

	it("takes along the prices of the card that were the article's, and leaves one set on purpose", async () => {
		const wrapper = await editor()
		wrapper.vm.openArticle("LAGER")
		await flushPromises()
		page(wrapper).vm.$emit("saved", { name: "LAGER", item_name: "Lager", price: 7.5, created: false })
		await flushPromises()
		expect(wrapper.vm.cardDetail.items[3].price).toBe(7.5)

		wrapper.vm.openArticle("IPA")
		await flushPromises()
		page(wrapper).vm.$emit("saved", { name: "IPA", item_name: "Ipa", price: 8, created: false })
		await flushPromises()
		expect(wrapper.vm.cardDetail.items[4].price).toBe(9)
	})

	it("opens from « Add a description » too", async () => {
		const wrapper = await editor()
		await row(wrapper, "Ipa").get("[data-test=add-description]").trigger("click")
		await flushPromises()

		expect(page(wrapper).props("article")).toBe("IPA")
	})
})

describe("what a row of the card says", () => {
	it("is the name of the article, never one the card kept", async () => {
		const wrapper = await editor()

		expect(row(wrapper, "Water")).toBeTruthy()
		expect(wrapper.text()).not.toContain("A name the card kept")
		await row(wrapper, "Water").trigger("click")
		expect(sheet(wrapper).props("itemName")).toBe("Water")
	})

	it("is, for its colour, the dish's own, else its category's, else its item group's", async () => {
		const wrapper = await editor()

		expect(row(wrapper, "Lager").attributes("style")).toContain("rgb(239, 68, 68)")
		expect(row(wrapper, "Water").attributes("style")).toContain("rgb(59, 130, 246)")
		expect(row(wrapper, "Ipa").attributes("style")).toContain("rgb(59, 130, 246)")
	})

	it("tells the sheet the colour the category gives, with its name", async () => {
		const wrapper = await editor()
		await row(wrapper, "Ipa").trigger("click")

		expect(sheet(wrapper).props()).toMatchObject({ headingColor: "#3B82F6", headingName: "Drinks" })
	})
})

describe("the card editor of the management screen, opened from the desk with no till open", () => {
	it("works for the till that screen names: its articles, its prices, its article page", async () => {
		Object.assign(shift, { profileName: undefined, profileCompany: undefined })
		try {
			const wrapper = await editor({ posProfile: "Terrace", company: "The Bistro Ltd", currency: "CHF" })
			await row(wrapper, "Ipa").trigger("click")
			expect(sheet(wrapper).props("posProfile")).toBe("Terrace")
			await create(wrapper, "Beer", 2)

			expect(page(wrapper).props()).toMatchObject({ posProfile: "Terrace", company: "The Bistro Ltd", currency: "CHF" })
			expect(call).toHaveBeenCalledWith("pos_next.api.product_management.get_item_groups", { pos_profile: "Terrace" })
		} finally {
			Object.assign(shift, { profileName: "Till", profileCompany: "The Bistro Ltd" })
		}
	})
})
