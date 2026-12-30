/**
 * //// Neoffice — added file (no upstream equivalent). The item panel of the card editor saves what the user may
 * //// change, and only what changed (NeoResto lot 1, task 3). The card's price and availability, the badges and the
 * //// spice level the card prints, are the restaurant's; the dish's colour is the ERP's item, with its own rights. A restaurant manager without the ERP's item rights still saves the rest
 * //// of the panel: until then every save began with the item sheet, which the server now refuses him.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())
const restaurantStore = vi.hoisted(() => ({}))

vi.hoisted(() => {
	globalThis.__ = (text, args) => (args ? text.replace(/\{(\d+)\}/g, (_, at) => args[at]) : text)
})

vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<div />" },
}))
vi.mock("@/utils/apiWrapper", () => ({ call }))
const toast = vi.hoisted(() => ({ showSuccess: vi.fn(), showError: vi.fn(), handleError: vi.fn() }))
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }))
vi.mock("@/composables/useBadges", () => ({
	useBadges: () => ({
		loadMenuBadges: vi.fn(async () => {}),
		getBadgesByType: (type) =>
			type === "Allergen" ? [{ name: "Gluten", badge_name: "Gluten", icon: "", color: "#d68a59" }] : [],
		getBadgeIconUrl: () => "",
	}),
}))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => restaurantStore }))

const { default: ItemEditPanel } = await import("../ItemEditPanel.vue")

const ITEM_DATA = {
	item_code: "Pasta",
	description: "Fresh pasta",
	image: "",
	custom_color: "",
	price_list_rate: 10,
	standard_rate: 10,
	badges: [],
	spice_level: 0,
	linked_option_groups: [],
	all_option_groups: [{ name: "Sauces", group_name: "Sauces", required: 0 }],
	is_stock_item: 0,
	stock: [],
}

const RESTAURANT_MANAGER = {
	manage_cards: true,
	manage_options: true,
	edit_items: false,
	edit_prices: false,
}

async function panel(can, data = ITEM_DATA) {
	Object.assign(restaurantStore, { can })
	call.mockReset()
	call.mockImplementation(async (method) =>
		method === "pos_next.api.restaurant.get_item_edit_data" ? data : { status: "ok" },
	)
	const wrapper = mount(ItemEditPanel, {
		props: { itemCode: "Pasta", itemName: "Pasta", localPrice: 10, cardName: "Lunch" },
		global: { stubs: { ItemSaveConfirmDialog: true, ItemPortionsSection: true }, mocks: { __: globalThis.__ } },
	})
	await flushPromises()
	return wrapper
}

const saved = () =>
	call.mock.calls
		.map(([method]) => method.split(".").pop())
		.filter((method) => method !== "get_item_edit_data")

async function save(wrapper) {
	await wrapper.findAll("button").find((button) => button.text() === "Save").trigger("click")
	await flushPromises()
}

describe("the item panel saves what the user may change", () => {
	beforeEach(() => {
		call.mockReset()
	})

	it("shows a restaurant manager without the ERP's item rights the card's fields, and no way to change the article", async () => {
		const wrapper = await panel(RESTAURANT_MANAGER)

		expect(wrapper.find("[data-test=edit-article]").exists()).toBe(false)
		expect(wrapper.find("[data-dish-color]").exists()).toBe(false)
		expect(wrapper.text()).toContain("Card Price")
		expect(wrapper.text()).toContain("Product Options")
	})

	it("saves his card price and badges without touching the item sheet", async () => {
		const wrapper = await panel(RESTAURANT_MANAGER)
		wrapper.vm.editData.cardPrice = 12
		await wrapper.findAll("button").find((button) => button.text() === "Gluten").trigger("click")

		await save(wrapper)

		expect(saved()).toEqual(["update_item_badges", "update_item_price"])
		const badges = call.mock.calls.find(([method]) => method.endsWith("update_item_badges"))[1]
		expect(badges).toEqual({ item_code: "Pasta", badges: JSON.stringify(["Gluten"]), spice_level: 0 })
		const price = call.mock.calls.find(([method]) => method.endsWith("update_item_price"))[1]
		expect(price).toMatchObject({ item_code: "Pasta", price: 12, scope: "local", card_name: "Lunch" })
	})

	it("saves his option groups alone, through the item details, without the sheet's fields", async () => {
		const wrapper = await panel(RESTAURANT_MANAGER)
		await wrapper.findAll("button").find((button) => button.text().startsWith("Sauces")).trigger("click")

		await save(wrapper)

		expect(saved()).toEqual(["update_item_details"])
		expect(call.mock.calls.find(([method]) => method.endsWith("update_item_details"))[1]).toEqual({
			item_code: "Pasta",
			option_groups: JSON.stringify(["Sauces"]),
		})
	})

	//// Neoffice — the article's own fields are changed on its page since 23.12.2026: the sheet writes the colour of the dish and nothing else of the article
	it("saves the colour of the dish for whoever may edit items in the ERP, and nothing else of the article", async () => {
		const wrapper = await panel({ ...RESTAURANT_MANAGER, edit_items: true })
		wrapper.vm.editData.color = "#EF4444"
		await flushPromises()

		await save(wrapper)

		expect(saved()).toEqual(["update_item_details"])
		expect(call.mock.calls.find(([method]) => method.endsWith("update_item_details"))[1]).toEqual({ item_code: "Pasta", color: "#EF4444" })
	})
})

//// Neoffice — a dish sold on one card has one price: the sheet says that the article's changes too (asked on 30.12.2026)
describe("whose price the sheet changes", () => {
	const hint = (wrapper) => wrapper.find("[data-test=price-hint]")

	it("asks the server with the card the dish is on", async () => {
		await panel(RESTAURANT_MANAGER)
		expect(call.mock.calls.find(([method]) => method.endsWith("get_item_edit_data"))[1]).toMatchObject({ item_code: "Pasta", card_name: "Lunch" })
	})

	it("says the article's price changes too, when it is the article's", async () => {
		const wrapper = await panel(RESTAURANT_MANAGER, { ...ITEM_DATA, price_is_the_articles: true })
		expect(hint(wrapper).exists()).toBe(false)

		wrapper.vm.editData.cardPrice = 12
		await flushPromises()

		expect(hint(wrapper).text()).toBe("The price of the article changes too")
	})

	it("says it differs when the dish has a price for each card, or when a difference is only read", async () => {
		const several = await panel(RESTAURANT_MANAGER)
		several.vm.editData.cardPrice = 12
		await flushPromises()
		expect(hint(several).text()).toBe("Differs from the item price")

		const read = await panel(RESTAURANT_MANAGER, { ...ITEM_DATA, price_list_rate: 9, price_is_the_articles: true })
		expect(hint(read).text()).toBe("Differs from the item price")
	})
})

//// Neoffice — « qu'il soit bien enregistré » (asked on 23.12.2026)
describe("a save the server refuses", () => {
	it("says the server's reason, and leaves the sheet as it was", async () => {
		const wrapper = await panel({ ...RESTAURANT_MANAGER, edit_items: true })
		const refusal = new Error("The item is locked")
		call.mockImplementation(async (method) => {
			if (method.endsWith("update_item_details")) throw refusal
			return { status: "ok" }
		})
		await wrapper.get("[data-dish-color] [data-swatch]").trigger("click")

		expect(await wrapper.vm.save()).toBe(false)

		expect(toast.handleError).toHaveBeenCalledWith(refusal, "Failed to save item")
		expect(wrapper.vm.hasChanges).toBe(true)
		expect(wrapper.emitted("saved")).toBeUndefined()
	})
})

describe("the options of a dish", () => {
	const options = (wrapper) => wrapper.findAll("[data-option-group]")

	it("chosen on its sheet are sent", async () => {
		const wrapper = await panel(RESTAURANT_MANAGER)
		await options(wrapper)[0].trigger("click")

		expect(await wrapper.vm.save()).toBe(true)

		expect(call.mock.calls.find(([method]) => method.endsWith("update_item_details"))[1]).toEqual({ item_code: "Pasta", option_groups: '["Sauces"]' })
	})

	it("given to its whole item group are shown as given, by whom, and are not to touch here", async () => {
		const own = { ...ITEM_DATA, item_group: "Mains", all_option_groups: [{ name: "Sauces", group_name: "Sauces" }, { name: "Cooking", group_name: "Cooking" }], group_option_groups: ["Cooking"] }
		const wrapper = await panel(RESTAURANT_MANAGER, own)

		expect(options(wrapper).map((chip) => chip.attributes("aria-pressed"))).toEqual(["false", "true"])
		expect(options(wrapper)[1].text()).toContain("Mains")
		expect(options(wrapper)[1].attributes("disabled")).toBeDefined()
		expect(options(wrapper)[0].attributes("disabled")).toBeUndefined()
	})
})
