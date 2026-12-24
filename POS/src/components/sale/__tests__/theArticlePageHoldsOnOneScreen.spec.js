/**
 * //// Neoffice — added file (no upstream equivalent). The article page holds on one screen (asked on 23.12.2026: « un prix qui prend la largeur de l'écran, on peut faire sur 2 colonnes, des prix l'un à
 * //// côté de l'autre […] optimiser la place […] qui fait qu'on n'a pas à scroller »): short values side by side, the explanations behind a bulb, no line that says nothing. Opened by the card editor it is
 * //// the same drawer as the sheet of a dish, and it asks before it drops what was typed.
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { flushPromises, mount } from "@vue/test-utils"
import { beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())
vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace("{0}", args[0]).replace("{1}", args[1]) : s)
})
vi.mock("frappe-ui", () => ({
	Badge: { template: "<span><slot /></span>" },
	Button: { template: "<button><slot /></button>" },
	Dialog: { props: ["modelValue"], template: '<div v-if="modelValue" data-question><slot name="body-content" /><slot name="actions" /></div>' },
	LoadingIndicator: { template: "<span />" },
	FeatherIcon: { template: "<span />" },
	FormControl: {
		props: ["modelValue", "label", "type"],
		emits: ["update:modelValue"],
		template: '<label>{{ label }}<slot name="prefix" /><input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" /></label>',
	},
}))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), handleError: vi.fn() }) }))
vi.mock("@/stores/itemSearch", () => ({ useItemSearchStore: () => ({ invalidateCache: vi.fn(), refreshItem: vi.fn(async () => {}) }) }))

const { default: ProductManagement } = await import("../ProductManagement.vue")
const source = (file) => readFileSync(path.resolve(__dirname, file), "utf8")

let units

beforeEach(() => {
	units = [{ uom: "Unit", conversion_factor: 1 }]
	call.mockReset()
	call.mockImplementation(async (method) => {
		if (method.endsWith("get_product")) return { name: "BEER", item_name: "Beer", item_group: "Beers", stock_uom: "Unit", price: 17.5, buying_price: 1.8, uom_conversions: units }
		if (method.endsWith("get_product_defaults")) return { stock_uom: "Unit", buying_prices: true }
		if (method.endsWith("get_product_texts")) return { description: "On tap" }
		if (method.endsWith("get_product_image_settings")) return { extensions: ["JPG", "PNG"], max_file_size: 5 * 1024 * 1024 }
		if (method.endsWith("save_product")) return { item_code: "BEER" }
		return []
	})
})

async function page(props = { article: "BEER" }) {
	const wrapper = mount(ProductManagement, {
		attachTo: document.body,
		props: { modelValue: true, posProfile: "Till", currency: "CHF", ...props },
		global: { stubs: { SelectInput: true, Transition: false, ImageSearchDialog: true }, mocks: { __: globalThis.__ } },
	})
	await flushPromises()
	return wrapper
}
const saved = () => JSON.parse(call.mock.calls.find(([name]) => name.endsWith("save_product"))[1].data)
const closed = (wrapper) => (wrapper.emitted("update:modelValue") || []).some(([open]) => open === false)
const escape = async () => {
	document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
	await flushPromises()
}

describe("short values side by side", () => {
	it("puts the two prices on one line, each to the centime with its currency", async () => {
		const wrapper = await page()
		const prices = wrapper.get("[data-test=product-prices]")

		expect(prices.findAll("input").map((input) => input.element.value)).toEqual(["17.50", "1.80"])
		expect(prices.text().match(/CHF/g)).toHaveLength(2)
		wrapper.unmount()
	})

	it("sends the prices as numbers, as they were typed", async () => {
		const wrapper = await page()
		const [price, bought] = wrapper.get("[data-test=product-prices]").findAll("input")
		await price.setValue("18.2")
		await bought.setValue("2")
		await wrapper.get("[data-test=drawer-save]").trigger("click")
		await flushPromises()

		expect([saved().price, saved().buying_price]).toEqual([18.2, 2])
		wrapper.unmount()
	})

	it("counts on the width of the form and not of the screen: the list may stand beside it", () => {
		const page = source("../ProductManagement.vue")
		expect(page).toContain("container-type: inline-size")
		expect(page).toMatch(/@container \(min-width: \d+px\) \{[^@]*\.product-form-head/)
	})
})

describe("nothing on the page that says nothing", () => {
	it("leaves out the unit the article is counted in: « Unit = 1 Unit »", async () => {
		units = [{ uom: "Unit", conversion_factor: 1 }, { uom: "Box", conversion_factor: 24 }]
		const wrapper = await page()

		expect(wrapper.findAll("[data-test=other-unit]")).toHaveLength(1)
		await wrapper.get("[data-test=drawer-save]").trigger("click")
		await flushPromises()
		// it is still sent: only its line is gone
		expect(saved().uom_conversions.map((row) => row.uom)).toEqual(["Unit", "Box"])
		wrapper.unmount()
	})

	it("removes the unit whose line was touched, and not its neighbour", async () => {
		units = [{ uom: "Unit", conversion_factor: 1 }, { uom: "Box", conversion_factor: 24 }, { uom: "Pack", conversion_factor: 6 }]
		const wrapper = await page()
		await wrapper.findAll("[data-test=other-unit]")[0].get("button").trigger("click")
		await wrapper.get("[data-test=drawer-save]").trigger("click")
		await flushPromises()

		expect(saved().uom_conversions.map((row) => row.uom)).toEqual(["Unit", "Pack"])
		wrapper.unmount()
	})

	it("keeps the explanations behind a bulb, and unfolds the one that is asked for", async () => {
		const wrapper = await page()
		expect(wrapper.text()).not.toContain("Allowed file types")
		expect(wrapper.text()).not.toContain("Define alternate selling units")
		expect(wrapper.text()).not.toContain("Track quantity on hand")

		await wrapper.get("[data-test=picture-help] .help-bulb").trigger("click")
		expect(wrapper.text()).toContain("Allowed file types")
		wrapper.unmount()
	})
})

describe("opened on one article", () => {
	it("is the drawer of the sheet of a dish: same width, docked at the right, one head and one foot", async () => {
		const wrapper = await page()
		const drawer = wrapper.get("[role=dialog]")
		const width = "clamp(860px, 67vw, 960px)"

		expect(source("../ProductManagement.vue")).toContain(width)
		expect(source("../../restaurant/CardEditor.vue")).toContain(width)
		expect(drawer.get("[data-test=drawer-head]").text()).toContain("Beer")
		expect(drawer.findAll("[data-test=drawer-save]")).toHaveLength(1)
		expect(wrapper.text()).not.toContain("Manage products for POS")
		wrapper.unmount()
	})

	it("closes with Esc when nothing was changed", async () => {
		const wrapper = await page()
		await escape()
		expect(closed(wrapper)).toBe(true)
		wrapper.unmount()
	})

	it("asks before it drops what was typed: stay, drop, or save", async () => {
		const wrapper = await page()
		await wrapper.get("[data-test=product-name] input").setValue("Beer 5 dl")
		await escape()
		expect(closed(wrapper)).toBe(false)

		await wrapper.get("[data-unsaved-stay]").trigger("click")
		expect(wrapper.find("[data-question]").exists()).toBe(false)
		expect(wrapper.get("[data-test=product-name] input").element.value).toBe("Beer 5 dl")

		await escape()
		await wrapper.get("[data-unsaved-drop]").trigger("click")
		expect(closed(wrapper)).toBe(true)
		wrapper.unmount()
	})

	it("does not ask about a value put back as it was", async () => {
		const wrapper = await page()
		const price = wrapper.get("[data-test=product-prices]").findAll("input")[0]
		await price.setValue("20")
		await price.setValue("17.50")
		await escape()
		expect(closed(wrapper)).toBe(true)
		wrapper.unmount()
	})

	it("no longer listens for Esc once it is closed", async () => {
		const wrapper = await page()
		wrapper.unmount()
		await escape()
		expect(wrapper.emitted("update:modelValue")).toBeUndefined()
	})
})

describe("in the management of the products", () => {
	it("keeps its window, its list and the actions above the form", async () => {
		const wrapper = await page({})
		expect(wrapper.find("[role=dialog]").exists()).toBe(false)
		expect(wrapper.find("[data-test=product-list]").exists()).toBe(true)
		expect(wrapper.text()).toContain("Manage products for POS")
		wrapper.unmount()
	})
})
