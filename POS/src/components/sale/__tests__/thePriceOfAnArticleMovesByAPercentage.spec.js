/**
 * //// Neoffice — added file (no upstream equivalent). The price of an article goes up or down by a percentage on its page (asked on 23.12.2026: « une notion 5, 10, 15 % qu'on peut garder dans la gestion
 * //// de l'article pour modifier son prix »): the buttons stood beside the price of ONE card. They reckon from the price saved, so that two touches do not add up, and round as the till is paid.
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
	FormControl: { props: ["modelValue", "label"], template: "<label>{{ label }}</label>" },
}))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), handleError: vi.fn() }) }))
vi.mock("@/stores/itemSearch", () => ({ useItemSearchStore: () => ({ invalidateCache: vi.fn(), refreshItem: vi.fn(async () => {}) }) }))

const { default: ProductManagement } = await import("../ProductManagement.vue")
const { PRICE_STEPS, priceWithStep } = await import("@/utils/priceSteps")

let price

beforeEach(() => {
	price = 7
	call.mockReset()
	call.mockImplementation(async (method) => {
		if (method.endsWith("get_product")) return { name: "BEER", item_name: "Beer", item_group: "Beers", stock_uom: "Unit", price, uom_conversions: [] }
		if (method.endsWith("save_product")) return { item_code: "BEER" }
		return method.endsWith("get_product_texts") ? {} : []
	})
})

async function page(props = { article: "BEER" }) {
	const wrapper = mount(ProductManagement, {
		props: { modelValue: true, posProfile: "Till", currency: "CHF", ...props },
		global: { stubs: { SelectInput: true, Transition: false }, mocks: { __: globalThis.__ } },
	})
	await flushPromises()
	return wrapper
}
const step = (wrapper, text) => wrapper.get("[data-test=price-steps]").findAll("button").find((button) => button.text() === text)

describe("a price moved by a percentage", () => {
	it("is rounded to what the till is paid in: five centimes in Swiss francs, a cent elsewhere", () => {
		expect(priceWithStep(4.5, 5, "CHF")).toBe(4.75)
		expect(priceWithStep(7, 5, "CHF")).toBe(7.35)
		expect(priceWithStep(4.5, 5, "EUR")).toBe(4.73)
		expect(priceWithStep(10, -15, "CHF")).toBe(8.5)
	})

	it("goes down or up by 5, 10 or 15 %", () => {
		expect(PRICE_STEPS).toEqual([-15, -10, -5, 5, 10, 15])
	})
})

describe("the buttons under the price of an article", () => {
	it("reckon from the price saved: two touches do not add up", async () => {
		const wrapper = await page()
		await step(wrapper, "+5%").trigger("click")
		expect(wrapper.vm.form.price).toBe(7.35)
		expect(step(wrapper, "+5%").attributes("aria-pressed")).toBe("true")
		expect(wrapper.get("[data-test=price-steps]").text()).toContain("7.00")

		await step(wrapper, "+10%").trigger("click")
		expect(wrapper.vm.form.price).toBe(7.7)
	})

	it("give the price back when the one chosen is touched again", async () => {
		const wrapper = await page()
		await step(wrapper, "+5%").trigger("click")
		await step(wrapper, "+5%").trigger("click")

		expect(wrapper.vm.form.price).toBe(7)
		expect(step(wrapper, "+5%").attributes("aria-pressed")).toBe("false")
	})

	it("are not there for a new article, nor for one that has no price", async () => {
		expect((await page({ article: "", draft: { item_name: "Cider", item_group: "Beers" } })).find("[data-test=price-steps]").exists()).toBe(false)
		price = 0
		expect((await page()).find("[data-test=price-steps]").exists()).toBe(false)
	})
})
