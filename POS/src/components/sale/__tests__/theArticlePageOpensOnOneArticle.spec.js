/**
 * //// Neoffice — added file (no upstream equivalent). The « Product Management » page opens on one article, or on a new one, from another screen (asked on 23.12.2026: « on a une page exprès pour la
 * //// création de l'article, on reprend cette présentation »): the card editor made articles in a window of its own, with other fields in other places. The page is the same, without its list; it says
 * //// what it saved to the screen that opened it. A new article's description fills itself with its name until somebody writes one, and it has its purchase price.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace("{0}", args[0]) : s)
})

vi.mock("frappe-ui", () => ({
	Badge: { template: "<span><slot /></span>" },
	Button: { template: "<button><slot /></button>" },
	LoadingIndicator: { template: "<span />" },
	FeatherIcon: { template: "<span />" },
	FormControl: {
		props: ["modelValue", "label", "type"],
		emits: ["update:modelValue"],
		template: '<label>{{ label }}<textarea :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" /></label>',
	},
}))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), handleError: vi.fn() }) }))
vi.mock("@/stores/itemSearch", () => ({ useItemSearchStore: () => ({ invalidateCache: vi.fn(), refreshItem: vi.fn(async () => {}) }) }))

const { default: ProductManagement } = await import("../ProductManagement.vue")

const API = "pos_next.api.product_management."
const BEER = {
	name: "BEER-5",
	item_name: "Draught beer 5 dl",
	item_group: "Beers",
	stock_uom: "Unit",
	price: 7,
	buying_price: 2.5,
	image: "",
	disabled: 0,
	is_stock_item: 0,
	uom_conversions: [],
}

let defaults

beforeEach(() => {
	defaults = { stock_uom: "Unit", buying_prices: true }
	call.mockReset()
	call.mockImplementation(async (method) => {
		if (method === `${API}get_product`) return BEER
		if (method === `${API}get_product_defaults`) return defaults
		if (method === `${API}get_product_texts`) return { description: "On tap" }
		if (method === `${API}get_item_groups`) return [{ name: "Aperitifs" }, { name: "Beers" }]
		if (method === `${API}save_product`) return { item_code: "BEER-5" }
		return []
	})
})

const PictureSearch = { name: "ImageSearchDialog", props: ["modelValue", "initialQuery"], emits: ["update:modelValue", "image-selected"], template: "<div data-picture-search />" }

async function page(props) {
	const wrapper = mount(ProductManagement, {
		props: { modelValue: true, posProfile: "Till", currency: "CHF", ...props },
		global: { stubs: { SelectInput: true, Transition: false, ImageSearchDialog: PictureSearch }, mocks: { __: globalThis.__ } },
	})
	await flushPromises()
	return wrapper
}

const saved = () => {
	const sent = call.mock.calls.find(([name]) => name === `${API}save_product`)
	return sent ? JSON.parse(sent[1].data) : null
}
const field = (wrapper, test) => wrapper.get(`[data-test=${test}] textarea`)

describe("the article page opened on one article", () => {
	it("shows that article alone, without the list of the others", async () => {
		const wrapper = await page({ article: "BEER-5" })

		expect(call).toHaveBeenCalledWith(`${API}get_product`, { pos_profile: "Till", item_code: "BEER-5" })
		expect(call.mock.calls.some(([name]) => name === `${API}get_products`)).toBe(false)
		expect(wrapper.find("[data-test=product-list]").exists()).toBe(false)
		expect(field(wrapper, "product-name").element.value).toBe("Draught beer 5 dl")
		expect(field(wrapper, "product-description").element.value).toBe("On tap")
		expect(field(wrapper, "product-buying-price").element.value).toBe("2.50")
	})

	it("says what it saved, and closes", async () => {
		const wrapper = await page({ article: "BEER-5" })
		wrapper.vm.form.item_group = "Aperitifs"
		await wrapper.vm.saveProduct()
		await flushPromises()

		expect(wrapper.emitted("saved")).toEqual([[expect.objectContaining({ name: "BEER-5", item_name: "Draught beer 5 dl", item_group: "Aperitifs", price: 7, created: false })]])
		expect(wrapper.emitted("update:modelValue").at(-1)).toEqual([false])
	})

	it("closes with « Cancel », saving nothing", async () => {
		const wrapper = await page({ article: "BEER-5" })
		await wrapper.findAll("button").find((button) => button.text().startsWith("Cancel")).trigger("click")

		expect(wrapper.emitted("update:modelValue").at(-1)).toEqual([false])
		expect(wrapper.emitted("saved")).toBeUndefined()
		expect(saved()).toBeNull()
	})

	it("keeps its list when it is opened from the menu", async () => {
		const wrapper = await page({})

		expect(wrapper.find("[data-test=product-list]").exists()).toBe(true)
		expect(call.mock.calls.some(([name]) => name === `${API}get_products`)).toBe(true)
	})
})

describe("the article page opened on a new article", () => {
	const DRAFT = { item_name: "Beer and lemonade", item_group: "Beers", is_stock_item: false }

	it("starts from what the other screen knows: the name, the group, no stock, and the unit of the site", async () => {
		const wrapper = await page({ draft: DRAFT })

		expect(wrapper.vm.isCreating).toBe(true)
		expect(wrapper.vm.form).toMatchObject({ item_name: "Beer and lemonade", description: "Beer and lemonade", item_group: "Beers", is_stock_item: false, stock_uom: "Unit" })
	})

	it("asks for the group when the other screen knows none, instead of taking the first of the list", async () => {
		const wrapper = await page({ draft: { ...DRAFT, item_group: "" } })
		expect(wrapper.vm.form.item_group).toBe("")

		await wrapper.vm.saveProduct()
		expect(wrapper.text()).toContain("Item Group is required")
		expect(saved()).toBeNull()
	})

	it("names its action « Create », and says the article it made", async () => {
		const wrapper = await page({ draft: DRAFT })
		const create = wrapper.findAll("button").find((button) => button.text() === "Create")
		await create.trigger("click")
		await flushPromises()
		// Its price is asked for: an article is not made at 0.00 because nobody typed one (24.12.2026)
		expect(saved()).toBeNull()
		await field(wrapper, "product-price").setValue("4.5")
		await create.trigger("click")
		await flushPromises()

		expect(saved()).toMatchObject({ item_name: "Beer and lemonade", description: "Beer and lemonade", item_group: "Beers", is_stock_item: false })
		expect(wrapper.emitted("saved")[0][0]).toMatchObject({ name: "BEER-5", created: true })
	})
})

describe("the description of a new article", () => {
	it("follows the name as it is typed, until somebody writes one", async () => {
		const wrapper = await page({ draft: { item_name: "", item_group: "Beers" } })

		await field(wrapper, "product-name").setValue("Beer")
		expect(field(wrapper, "product-description").element.value).toBe("Beer")
		await field(wrapper, "product-description").setValue("Brewed here")
		await field(wrapper, "product-name").setValue("Beer 3 dl")
		expect(field(wrapper, "product-description").element.value).toBe("Brewed here")
	})

	it("stays as it was written when an article is renamed, and follows when it only repeated the name", async () => {
		const wrapper = await page({ article: "BEER-5" })
		await field(wrapper, "product-name").setValue("Beer 5 dl")
		expect(field(wrapper, "product-description").element.value).toBe("On tap")

		await field(wrapper, "product-description").setValue("Beer 5 dl")
		await field(wrapper, "product-name").setValue("Large beer")
		expect(field(wrapper, "product-description").element.value).toBe("Large beer")
	})
})

describe("the purchase price of an article", () => {
	it("is sent when it was changed, and only then", async () => {
		const wrapper = await page({ article: "BEER-5" })
		await wrapper.vm.saveProduct()
		expect(saved()).not.toHaveProperty("buying_price")

		call.mockClear()
		const again = await page({ article: "BEER-5" })
		await field(again, "product-buying-price").setValue("3")
		await again.vm.saveProduct()
		expect(saved().buying_price).toBe(3)
	})

	it("is not asked on a site that has no purchase price list", async () => {
		defaults = { stock_uom: "Unit", buying_prices: false }
		const wrapper = await page({ article: "BEER-5" })

		expect(wrapper.find("[data-test=product-buying-price]").exists()).toBe(false)
	})
})

describe("what else the article page says and offers", () => {
	it("shows the reference of the article, which nobody types, and none for a new one", async () => {
		expect((await page({ article: "BEER-5" })).get("[data-test=product-reference]").text()).toContain("BEER-5")
		expect((await page({ draft: { item_name: "Cider" } })).find("[data-test=product-reference]").exists()).toBe(false)
	})

	// The window that made a dish could look for its picture: the page that replaces it can too
	it("looks for a picture by the name of the article, where the site can, and saves the one chosen", async () => {
		expect((await page({ article: "BEER-5" })).find("[data-test=search-picture]").exists()).toBe(false)

		defaults.image_search = true
		const wrapper = await page({ article: "BEER-5" })
		await wrapper.get("[data-test=search-picture]").trigger("click")
		const search = wrapper.getComponent({ name: "ImageSearchDialog" })
		expect(search.props()).toMatchObject({ modelValue: true, initialQuery: "Draught beer 5 dl" })

		search.vm.$emit("image-selected", "/files/beer.jpg")
		await wrapper.vm.saveProduct()
		await flushPromises()
		expect(saved().image).toBe("/files/beer.jpg")
	})
})

describe("the article page while its article is read", () => {
	const reading = (answer) => call.mockImplementation(async (method) => (method === `${API}get_product` ? answer() : method === `${API}get_product_defaults` ? defaults : []))

	it("says it is loading, and does not ask to choose a product in a list that is not there", async () => {
		reading(() => new Promise(() => {}))
		const wrapper = await page({ article: "BEER-5" })

		expect(wrapper.find("[data-test=product-loading]").exists()).toBe(true)
		expect(wrapper.text()).not.toContain("Select a Product")
	})

	it("closes when the article cannot be read", async () => {
		reading(() => {
			throw new Error("gone")
		})
		const wrapper = await page({ article: "BEER-5" })

		expect(wrapper.emitted("update:modelValue").at(-1)).toEqual([false])
	})
})
