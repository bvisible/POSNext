/**
 * //// Neoffice — added file (no upstream equivalent). Two offers of the house on the same article: at a till without the network the one the ERP takes with it (27.12.2026), the stronger of two of
 * //// the same rank and never both. Upstream gives a line the first that comes, and an article beside a discount. The cases and the prices are those of the server
 * //// (neoffice_theme/tests/test_two_offers_of_the_same_rank.py).
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (text, args = []) => (args || []).reduce((out, arg, at) => out.replace(`{${at}}`, arg), text)
})
const site = vi.hoisted(() => ({ offers: [] }))
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}))
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(async () => []) }))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn() }),
}))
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
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ currentProfile: {}, profileName: "Till A" }) }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }) }))

const { usePOSCartStore } = await import("../posCart")
const { usePOSOffersStore } = await import("../posOffers")

const line = (code, price) => ({
	item_code: code,
	item_name: code,
	item_group: "Services",
	rate: price,
	price_list_rate: price,
	uom: "Nos",
	stock_uom: "Nos",
	conversion_factor: 1,
})
const offer = (name, percentage, extra = {}) => ({
	name,
	title: name,
	auto: 1,
	offer: "Item Price",
	apply_on: "Item Code",
	eligible_items: ["CUT"],
	discount_type: "Discount Percentage",
	discount_percentage: percentage,
	...extra,
})
const amount = (name, off) => offer(name, 0, { discount_type: "Discount Amount", discount_amount: off })
const fixed = (name, rate) => offer(name, 0, { discount_type: "Rate", rate })
const ofTheGroup = (name, percentage, extra = {}) => offer(name, percentage, { apply_on: "Item Group", eligible_items: [], eligible_item_groups: ["Services"], ...extra })
const gift = (name, extra = {}) => offer(name, 0, { offer: "Give Product", discount_type: null, free_qty: 1, ...extra })

describe("two offers of the house on one article, without the network", () => {
	let cart
	beforeEach(() => {
		vi.useFakeTimers()
		setActivePinia(createPinia())
		cart = usePOSCartStore()
		cart.setPosProfile("Till A")
	})
	const settle = () => vi.advanceTimersByTimeAsync(3000)
	const offers = (...list) => {
		site.offers = list
		usePOSOffersStore().setAvailableOffers(list)
	}
	const sold = async (list, quantity = 1) => {
		offers(...list)
		await cart.clearCart()
		await cart.setCustomer({ name: "CUST-2", customer_name: "Somebody" })
		cart.addItem(line("CUT", 85), quantity)
		await settle()
		return [cart.grandTotal, cart.appliedOffers.map((row) => row.code)]
	}

	it.each([
		["two percentages", [offer("A", 30), offer("B", 20)], 59.5, "A"],
		["the weaker one has a priority", [offer("A", 30), offer("B", 20, { priority: 5 })], 68, "B"],
		["two priorities", [offer("A", 30, { priority: 2 }), offer("B", 20, { priority: 12 })], 68, "B"],
		["the same priority", [offer("A", 30, { priority: 5 }), offer("B", 20, { priority: 5 })], 59.5, "A"],
		["the article before its group", [ofTheGroup("A", 30), offer("B", 20)], 68, "B"],
		["the group's has a priority, the article's too", [ofTheGroup("A", 30, { priority: 9 }), offer("B", 20, { priority: 5 })], 59.5, "A"],
		["the group's has a priority, the article's none", [ofTheGroup("A", 30, { priority: 9 }), offer("B", 20)], 68, "B"],
		["at the same price, the last by its name", [offer("A", 25), offer("C", 25), offer("B", 25)], 63.75, "C"],
		["an amount off", [offer("A", 20), amount("B", 20)], 65, "B"],
		["a fixed price", [offer("A", 20), amount("B", 20), fixed("C", 60)], 60, "C"],
		["one whose quantity is not there", [offer("A", 30, { min_qty: 3 }), offer("B", 20)], 68, "B"],
	])("takes the one the ERP takes: %s", async (_what, list, total, held) => {
		for (const order of [list, [...list].reverse()]) {
			expect(await sold(order)).toEqual([total, [held]])
			// asked again, the line keeps it
			cart.updateItemQuantity("CUT", 2)
			await settle()
			cart.updateItemQuantity("CUT", 1)
			await settle()
			expect([cart.grandTotal, cart.appliedOffers.map((row) => row.code)]).toEqual([total, [held]])
		}
	})

	it("takes the stronger one once its quantity is there, and leaves it when it is gone", async () => {
		const list = [offer("A", 30, { min_qty: 3 }), offer("B", 20)]
		expect(await sold(list, 2)).toEqual([136, ["B"]])
		cart.updateItemQuantity("CUT", 3)
		await settle()
		expect([cart.grandTotal, cart.appliedOffers.map((row) => row.code)]).toEqual([178.5, ["A"]])
		cart.updateItemQuantity("CUT", 2)
		await settle()
		expect([cart.grandTotal, cart.appliedOffers.map((row) => row.code)]).toEqual([136, ["B"]])
	})

	it("the offer the cashier takes off leaves the other", async () => {
		expect(await sold([offer("A", 30), offer("B", 20)])).toEqual([59.5, ["A"]])
		await cart.removeOffer({ name: "A", code: "A" })
		await settle()
		expect([cart.grandTotal, cart.appliedOffers.map((row) => row.code)]).toEqual([68, ["B"]])
	})

	// « One bought, one given » is worth the second one: never the article and a discount together
	const given = () => cart.invoiceItems.filter((item) => item.is_free_item).map((item) => [item.item_code, item.quantity])
	it("an article given counts for what it would have cost", async () => {
		const same = gift("A", { same_item: 1 })
		for (const order of [[same, offer("B", 50)], [offer("B", 50), same]]) {
			expect(await sold(order)).toEqual([85, ["A"]])
			expect(given()).toEqual([["CUT", 1]])
		}
		const second = gift("A", { same_item: 1, min_qty: 2 })
		expect(await sold([second, offer("B", 20)], 1)).toEqual([68, ["B"]])
		expect(given()).toEqual([])
		cart.updateItemQuantity("CUT", 2)
		await settle()
		expect([cart.grandTotal, given()]).toEqual([170, [["CUT", 1]]])
		// ten of them: 20 % off is worth two, and the article given leaves
		cart.updateItemQuantity("CUT", 10)
		await settle()
		expect([cart.grandTotal, given(), cart.appliedOffers.map((row) => row.code)]).toEqual([680, [], ["B"]])
	})

	it("an article the till cannot give without the network leaves the discount", async () => {
		const other = gift("A", { free_item: "CARE", free_item_price: 30 })
		expect(await sold([other, offer("B", 20)])).toEqual([68, ["B"]])
	})
})
