/**
 * //// Neoffice — added file (no upstream equivalent). The pencil of a cart line opens its options. It was drawn at a table only; an option that waits to be asked for
 * //// (asked on 23.12.2026: a grenadine in a beer) could then not be added at the counter nor on a takeaway order. It is drawn there too, for a dish that has options.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const till = vi.hoisted(() => ({ restaurant: 1 }))
vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s)
	globalThis.CSS = { ...globalThis.CSS, escape: (value) => value }
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
	FeatherIcon: { template: "<i />" },
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<div><slot name='body-content' /><slot name='actions' /></div>" },
}))
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: new Proxy({}, { get: () => vi.fn(async () => null) }),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn() }),
}))
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({
		shouldEnforceStockValidation: () => false,
		get settings() {
			return { enable_restaurant_mode: till.restaurant }
		},
	}),
}))

const { usePOSCartStore } = await import("@/stores/posCart")
const { useRestaurantStore } = await import("@/stores/restaurant")
const { default: InvoiceCart } = await import("../InvoiceCart.vue")

const dish = (code) => ({
	item_code: code,
	item_name: code,
	item_group: "Drinks",
	rate: 6,
	price_list_rate: 6,
	uom: "Unit",
	stock_uom: "Unit",
	conversion_factor: 1,
	item_uoms: [],
	is_stock_item: 0,
})
const SYRUP = {
	name: "Syrup",
	group_name: "Syrup",
	selection_type: "Single",
	required: 0,
	ask_when_ordering: 0,
	options: [{ option_name: "Grenadine" }],
	applicable_items: ["BEER"],
	applicable_item_groups: [],
}

let cart
let restaurant
let wrapper
beforeEach(() => {
	till.restaurant = 1
	setActivePinia(createPinia())
	cart = usePOSCartStore()
	restaurant = useRestaurantStore()
	restaurant.modifierGroups = [SYRUP]
	for (const code of ["BEER", "WATER"]) cart.addItem(dish(code))
})
afterEach(() => wrapper?.unmount())

const mountCart = () => {
	wrapper = mount(InvoiceCart, {
		attachTo: document.body,
		props: { items: cart.invoiceItems },
		global: { mocks: { __: globalThis.__ }, stubs: { EditItemDialog: true } },
	})
}
const lineOf = (code) => wrapper.findAll("[data-line-key]").find((line) => line.find("h4").text() === code)
const pencil = (code) => lineOf(code).find("[data-cart-notes]")

describe("the pencil of a line that sits at no table", () => {
	it("is drawn for a dish that has options, and opens the row of the cart", async () => {
		mountCart()

		expect(pencil("BEER").exists()).toBe(true)
		await pencil("BEER").trigger("click")
		expect(wrapper.emitted("open-modifiers")).toEqual([[cart.invoiceItems[0]]])
	})

	it("is not drawn for a dish without options, whose bin keeps its place at the end of the line", () => {
		mountCart()

		expect(pencil("WATER").exists()).toBe(false)
		expect(lineOf("WATER").find("[data-cart-remove]").classes()).toContain("ms-auto")
		expect(lineOf("BEER").find("[data-cart-remove]").classes()).not.toContain("ms-auto")
	})

	it("is drawn on a takeaway order too", () => {
		cart.isTakeaway = true
		mountCart()

		expect(pencil("BEER").exists()).toBe(true)
	})

	it("is drawn on every line at a table, options or not, as before", () => {
		cart.setRestaurantTable({ name: "T1" })
		mountCart()

		expect(pencil("BEER").exists()).toBe(true)
		expect(pencil("WATER").exists()).toBe(true)
	})

	it("is never drawn at a till that is no restaurant's", () => {
		till.restaurant = 0
		mountCart()

		expect(pencil("BEER").exists()).toBe(false)
	})
})
