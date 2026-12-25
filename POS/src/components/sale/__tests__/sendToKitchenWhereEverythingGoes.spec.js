/**
 * //// Neoffice — added file (no upstream equivalent). Where the kitchen prepares ahead (« Prepared ahead »), the send dialog has no
 * //// boxes: everything leaves at once and the courses only order the ticket (asked on 22.12.2026, « tout part »). Where the room calls
 * //// the courses, the boxes stay as they were.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? s.replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
	Button: { template: "<button><slot /></button>" },
	Dialog: {
		template: "<div><slot name='body-content' /><slot name='actions' /></div>",
	},
}))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({
		showSuccess: vi.fn(),
		showError: vi.fn(),
		showWarning: vi.fn(),
		showInfo: vi.fn(),
	}),
}))
vi.mock("@/utils/offline", () => ({
	isOffline: () => false,
	getCachedItem: vi.fn(),
}))
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }),
}))
//// Neoffice — the restaurant's service rhythm is the store's (NeoResto lot 1, Daniel, 01.11); a test changes it
const restaurantStore = vi.hoisted(() => ({
	stationLabel: (station) => station,
	getStationForItem: () => null,
	serviceRhythm: "Called by the room",
}))
vi.mock("@/stores/restaurant", () => ({
	useRestaurantStore: () => restaurantStore,
}))

const { usePOSCartStore } = await import("@/stores/posCart")
const { setGroupFamilies } = await import("@/utils/serviceFamilies")
const { default: SendToKitchenDialog } = await import(
	"../SendToKitchenDialog.vue"
)

const dish = (code, group, more = {}) => ({
	item_code: code,
	item_name: code,
	item_group: group,
	rate: 10,
	uom: "Unit",
	stock_uom: "Unit",
	conversion_factor: 1,
	item_uoms: [],
	...more,
})


describe("the kitchen dialog, where everything goes", () => {
	let cart
	let dialog
	beforeEach(() => {
		restaurantStore.serviceRhythm = "Prepared ahead"
		setActivePinia(createPinia())
		setGroupFamilies({ Wine: "Drink", Soups: "Starter", Pasta: "Main", Cakes: "Dessert" })
		cart = usePOSCartStore()
		dialog = mount(SendToKitchenDialog, { global: { mocks: { __: globalThis.__ } } })
	})
	afterEach(() => setGroupFamilies({}))

	const fullOrder = () => {
		cart.setRestaurantTable({ name: "T1" })
		cart.addItem(dish("RED", "Wine"))
		cart.addItem(dish("SOUP", "Soups"))
		cart.addItem(dish("PENNE", "Pasta"))
		cart.addItem(dish("TART", "Cakes"))
	}

	it("ticks every line of a table, mains and desserts included", async () => {
		fullOrder()
		dialog.vm.open()
		await dialog.vm.$nextTick()
		expect(dialog.vm.dialogItems.map((line) => Boolean(line.selected))).toEqual([true, true, true, true])
	})

	it("draws no box and no select-all button, and says that everything goes", async () => {
		fullOrder()
		dialog.vm.open()
		await dialog.vm.$nextTick()
		expect(dialog.findAll("input[type=checkbox]")).toHaveLength(0)
		expect(dialog.text()).not.toContain("Select All")
		expect(dialog.find("[data-sends-everything]").exists()).toBe(true)
	})

	it("sends every line, so nothing is held back", async () => {
		fullOrder()
		dialog.vm.open()
		await dialog.vm.$nextTick()
		dialog.vm.sendSelected()
		const states = cart.invoiceItems.map((row) => row.kds_status)
		expect(states).toEqual(["Pending", "Pending", "Pending", "Pending"])
	})

	//// Neoffice — a dish a station prepares, but none of the flow this order takes, would leave with no ticket: it is said before the send (22.12.2026)
	it("names the ticked dishes the flow of the order sends nowhere, and only those", async () => {
		const asked = []
		restaurantStore.routeItem = (code, group, order) => {
			asked.push(order)
			return { station: null, status: code === "PENNE" ? "unrouted" : "no_station" }
		}
		fullOrder()
		cart.setRestaurantTable({ name: "T1", area: "terrace" })
		dialog.vm.open()
		await dialog.vm.$nextTick()
		expect(dialog.find("[data-sent-nowhere]").text()).toContain("PENNE")
		expect(dialog.find("[data-sent-nowhere]").text()).not.toContain("SOUP")
		expect(asked[0]).toEqual({ area: "terrace", takeaway: false, counter: false })

		dialog.vm.dialogItems.forEach((line) => {
			line.selected = line.item_code !== "PENNE"
		})
		await dialog.vm.$nextTick()
		expect(dialog.find("[data-sent-nowhere]").exists()).toBe(false)
		delete restaurantStore.routeItem
	})

	it("keeps the boxes where the room calls the courses", async () => {
		// The store of the test is a plain object: the rhythm is read when the dialog is mounted
		restaurantStore.serviceRhythm = "Called by the room"
		dialog = mount(SendToKitchenDialog, { global: { mocks: { __: globalThis.__ } } })
		fullOrder()
		dialog.vm.open()
		await dialog.vm.$nextTick()
		expect(dialog.findAll("input[type=checkbox]")).toHaveLength(4)
		expect(dialog.vm.dialogItems.map((line) => Boolean(line.selected))).toEqual([true, true, false, false])
	})
})
