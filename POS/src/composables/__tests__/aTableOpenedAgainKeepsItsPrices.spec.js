/**
 * //// Neoffice — added file (no upstream equivalent). A table opened again costs what its order holds. The till took the net rate of a line for its list price, so an automatic offer was taken on it
 * //// once more each time the table was opened (a coffee at 4.00 with 10 % off: 3.60, then 3.24, then 2.92; 25.12.2026).
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const site = vi.hoisted(() => ({ order: null, offers: [] }))
vi.hoisted(() => {
	globalThis.__ = (s, args = []) => (args || []).reduce((text, arg, at) => text.replace(`{${at}}`, arg), s)
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}))
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method) => (method.endsWith("open_table") ? structuredClone(site.order) : [])),
}))
vi.mock("@/utils/offline/serviceStore", () => ({ ordersShelf: { ofTable: async () => [] }, toSendShelf: {} }))
// The offers of a cut: the till works them out itself
vi.mock("@/utils/offline", () => ({ isOffline: () => true, getCachedItem: vi.fn(async () => null) }))
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: { isOffline: true, subscribe: () => () => {} } }))
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: { getCachedOffers: vi.fn(async () => site.offers), cacheOffers: vi.fn(async () => undefined) },
}))
vi.mock("@/utils/offline/db", () => ({
	getOneTimeRedemptions: vi.fn(async () => []),
	setOneTimeRedemptions: vi.fn(async () => undefined),
	addOneTimeRedemptions: vi.fn(async () => undefined),
}))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ currentProfile: {}, profileName: "Till" }) }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ askCoversOnOpen: false }) }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }) }))

const { useOpenTable } = await import("../useOpenTable")
const { usePOSCartStore } = await import("@/stores/posCart")
const { usePOSOffersStore } = await import("@/stores/posOffers")

const TABLE = { name: "t1", table_name: "T1", status: "Occupied" }
const row = (values) => ({
	name: "row1",
	item_code: "coffee",
	item_name: "Coffee",
	item_group: "Drinks",
	qty: 1,
	uom: "Unit",
	stock_uom: "Unit",
	conversion_factor: 1,
	kds_status: "Pending",
	...values,
})
const REDUCED = { rate: 3.6, price_list_rate: 4, discount_percentage: 10 }

let cart
beforeEach(() => {
	vi.useFakeTimers()
	setActivePinia(createPinia())
	cart = usePOSCartStore()
	cart.setPosProfile("Till")
	site.offers = []
})
afterEach(() => vi.useRealTimers())

/** What the till does by itself after a change of the cart: the offers */
const settle = () => vi.advanceTimersByTimeAsync(3000)

const WAYS = [
	[
		"opened again",
		async (rows) => {
			site.order = { name: "SINV-1", customer: "Dupont", kds_status: "Pending", items: rows.map(row) }
			await useOpenTable().openTable(TABLE)
		},
	],
	// A guest orders from his phone while the waiter has the table in front of him: the page reads the order again
	["read again", async (rows) => cart.replaceAllItems(rows.map(row))],
]

describe.each(WAYS)("the order of a table, %s", (_way, read) => {
	const opened = async (...rows) => {
		await read(rows)
		await settle()
	}

	it.each([
		["a discount in percent", REDUCED, 3.6],
		["an amount off, whose percentage the order holds at two decimals", { rate: 28, price_list_rate: 29, discount_percentage: 3.45 }, 28],
		["a rate set by hand", { rate: 25, price_list_rate: 29, discount_percentage: 0 }, 25],
		["twelve units with an amount off each", { qty: 12, rate: 28, price_list_rate: 29, discount_percentage: 3.45 }, 336],
		["a rate set by hand and a discount on it", { rate: 7.2, price_list_rate: 10, discount_percentage: 10 }, 7.2],
		["a rate set by hand above the list price", { rate: 12, price_list_rate: 10 }, 12],
		["a dish given for nothing", { rate: 0, price_list_rate: 10, discount_percentage: 100 }, 0],
		["a dish of a menu, which costs nothing by itself", { rate: 0, price_list_rate: 0, menu_group: "m1" }, 0],
		["three units, billed to the cent of one", { qty: 3, rate: 10.05, price_list_rate: 10.81, discount_percentage: 7 }, 30.15],
		["an order this device kept without its percentage", { rate: 3.6, price_list_rate: 4 }, 3.6],
		["an order of before, without its list price", { rate: 3.6 }, 3.6],
	])("costs what its order holds: %s", async (_what, values, price) => {
		await opened(values)

		expect(cart.grandTotal).toBeCloseTo(price, 6)
	})

	const offer = (values) => ({
		name: "HAPPY",
		title: "Happy hour",
		auto: 1,
		offer: "Item Price",
		apply_on: "Item Code",
		eligible_items: ["coffee"],
		discount_type: "Discount Percentage",
		discount_percentage: 10,
		...values,
	})
	it.each([
		["in percent", {}, REDUCED],
		["on its whole group", { apply_on: "Item Group", eligible_item_groups: ["Drinks"], eligible_items: [] }, REDUCED],
		["an amount off", { discount_type: "Discount Amount", discount_percentage: 0, discount_amount: 1 }, { rate: 3, price_list_rate: 4, discount_percentage: 25 }],
		["a fixed price", { discount_type: "Rate", discount_percentage: 0, rate: 3.5 }, { rate: 3.5, price_list_rate: 4, discount_percentage: 0 }],
	])("is not given its automatic offer a second time, and a dish typed now is given it: %s", async (_what, values, stored) => {
		site.offers = [offer(values)]
		usePOSOffersStore().setAvailableOffers(site.offers)

		await opened(stored)
		expect(cart.grandTotal).toBe(stored.rate)

		cart.addItem({ item_code: "coffee", item_name: "Coffee", item_group: "Drinks", rate: 4, price_list_rate: 4, uom: "Unit" }, 1)
		await settle()
		expect([cart.grandTotal, cart.appliedOffers.map(({ code }) => code)]).toEqual([2 * stored.rate, ["HAPPY"]])
	})

	it("keeps the offer off a price typed by hand once, on that price", async () => {
		site.offers = [offer()]
		usePOSOffersStore().setAvailableOffers(site.offers)

		await opened({ rate: 3.15, price_list_rate: 4, discount_percentage: 10 })

		expect(cart.grandTotal).toBe(3.15)
	})

	it("keeps the discount the cashier gave, whatever offers the site has", async () => {
		site.offers = [offer({ eligible_items: ["tea"] })]
		usePOSOffersStore().setAvailableOffers(site.offers)

		await opened(REDUCED)
		expect(cart.grandTotal).toBe(3.6)

		cart.addItem({ item_code: "tea", item_name: "Tea", item_group: "Drinks", rate: 5, price_list_rate: 5, uom: "Unit" }, 1)
		await settle()
		expect([cart.grandTotal, cart.appliedOffers.map(({ code }) => code)]).toEqual([8.1, ["HAPPY"]])
	})

	it("has its offers worked out by the site from the list price of its lines", async () => {
		await opened(REDUCED)

		const [asked] = cart.buildOfferEvaluationPayload({ name: "Till", customer: "Walk-in" }).items
		expect(asked).toMatchObject({ price_list_rate: 4, discount_percentage: 10, item_group: "Drinks" })
	})

	it("keeps two lines of a dish that do not cost the same apart", async () => {
		await opened({ name: "r1", kds_status: "Waiting", ...REDUCED }, { name: "r2", kds_status: "Waiting", rate: 4, price_list_rate: 4 })

		expect(cart.invoiceItems.map(({ quantity, order_rows }) => [quantity, order_rows])).toEqual([
			[1, ["r1"]],
			[1, ["r2"]],
		])
		expect(cart.grandTotal).toBeCloseTo(7.6, 6)
	})
})
