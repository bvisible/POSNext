/**
 * //// Neoffice — added file (no upstream equivalent). At a counter, what its station does not see is served on the spot (asked on 25.12.2026: « ne passe pas par la tablette bar »): the send window
 * //// says so, and names only the stations that have something to prepare.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s)
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
	Button: { template: "<button><slot /></button>" },
	Dialog: { props: ["modelValue", "options"], template: "<div v-if='modelValue'><h2>{{ options.title }}</h2><slot name='body-content' /><slot name='actions' /></div>" },
}))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn() }) }))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }) }))
const store = vi.hoisted(() => ({
	stationLabel: (station) => ({ k1: "Kitchen", b1: "Bar" })[station],
	getStationForItem: (code, group, { counter }) => (group === "Plats" ? { station: "k1", station_name: "Kitchen" } : counter ? null : { station: "b1", station_name: "Bar" }),
	isServedOnTheSpot: ({ item_group }, { counter }) => Boolean(counter) && item_group === "Boissons",
	serviceRhythm: "Called by the room",
}))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => store }))

const { usePOSCartStore } = await import("@/stores/posCart")
const { default: SendToKitchenDialog } = await import("../SendToKitchenDialog.vue")

const dish = (item_code, item_group) => ({ item_code, item_name: item_code, item_group, rate: 10, uom: "Unit", stock_uom: "Unit", conversion_factor: 1, item_uoms: [] })
const COUNTER = { name: "c1", area: "hall", direct_service: 1 }

let cart
let dialog
async function open(table, ...dishes) {
	cart.setRestaurantTable(table)
	for (const one of dishes) cart.addItem(one)
	dialog.vm.open()
	await dialog.vm.$nextTick()
}
const button = () => dialog.findAll("button").at(-1).text()
const rows = () => cart.invoiceItems.map((row) => [row.item_code, row.kds_status, row.preparation_station || null])

beforeEach(() => {
	setActivePinia(createPinia())
	cart = usePOSCartStore()
	dialog = mount(SendToKitchenDialog, { global: { mocks: { __: globalThis.__ } } })
})
afterEach(() => dialog.unmount())

describe("the send window at a counter", () => {
	it("says of a drink that it is served on the spot, and names the kitchen alone", async () => {
		await open(COUNTER, dish("coffee", "Boissons"), dish("burger", "Plats"))

		expect(dialog.findAll("[data-served-there]").map((tag) => tag.text())).toEqual(["Served on the spot"])
		expect(dialog.find("h2").text()).toBe("Send to Kitchen")
		expect(button()).toBe("Send to Kitchen (1)")
	})

	it("does not open for drinks alone: there is nothing to choose, the ticket is validated at once", async () => {
		await open(COUNTER, dish("coffee", "Boissons"), dish("tea", "Boissons"))

		expect(dialog.find("h2").exists()).toBe(false)
		expect(dialog.emitted("items-sent")).toHaveLength(1)
		expect(rows()).toEqual([["coffee", "Pending", null], ["tea", "Pending", null]])
	})

	it("opens where there is something to choose: a dish to hold back, a drink held back before, a change the kitchen is to be told", async () => {
		await open(COUNTER, dish("coffee", "Boissons"), dish("burger", "Plats"))
		await dialog.findAll("input[type=checkbox]")[1].setValue(false)
		expect(dialog.find("h2").text()).toBe("Served on the spot")
		expect(button()).toBe("Validate (1)")

		await cart.clearCart()
		cart.setRestaurantTable(COUNTER)
		cart.addItem(dish("coffee", "Boissons"))
		cart.invoiceItems[0].kds_status = "Waiting"
		dialog.vm.open()
		await dialog.vm.$nextTick()
		expect(dialog.find("h2").exists()).toBe(true)
		expect(dialog.emitted("items-sent")).toBeUndefined()
	})

	it("gives the bar to no line: the site writes them served", async () => {
		await open(COUNTER, dish("coffee", "Boissons"), dish("burger", "Plats"))
		dialog.vm.sendSelected()

		expect(rows()).toEqual([["coffee", "Pending", null], ["burger", "Pending", "k1"]])
	})

	it("says nothing of a drink the bar has already, nor of one of a table", async () => {
		cart.setRestaurantTable(COUNTER)
		cart.addItem(dish("coffee", "Boissons"))
		Object.assign(cart.invoiceItems[0], { kds_status: "Preparing", preparation_station: "b1" })
		dialog.vm.open()
		await dialog.vm.$nextTick()
		expect(dialog.find("[data-served-there]").exists()).toBe(false)

		await cart.clearCart()
		await open({ name: "t4", area: "hall", direct_service: 0 }, dish("coffee", "Boissons"))
		expect(dialog.find("[data-served-there]").exists()).toBe(false)
		expect(dialog.find("h2").text()).toBe("Send to Bar")
	})
})
