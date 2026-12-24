/**
 * //// Neoffice — added file (no upstream equivalent). A customer with a discount of her own while the house offers something to everybody: at a till without the network, the one that leaves
 * //// each line cheaper counts, never both (24.12.2026). Upstream gives a line the first offer that comes, and keeps it when a better one joins.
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
const offer = (name, extra = {}) => ({
	name,
	title: name,
	auto: 1,
	offer: "Item Price",
	apply_on: "Item Code",
	eligible_items: ["CUT", "SHAMPOO"],
	discount_type: "Discount Percentage",
	...extra,
})
const HERS = offer("HERS", { customer: "CUST-1", discount_percentage: 10 })
const SHE = { name: "CUST-1", customer_name: "Mme Essai" }
const OTHER = { name: "CUST-2", customer_name: "Somebody else" }

describe("her discount, or the offer of the house, without the network", () => {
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
	const paid = () => cart.invoiceItems.map((item) => [item.item_code, item.amount])
	const applied = () => cart.appliedOffers.map((row) => row.code)

	it.each([
		["a stronger promotion", offer("AUTUMN", { discount_percentage: 20 }), 68, "AUTUMN", 68],
		["a weaker one", offer("AUTUMN", { discount_percentage: 5 }), 76.5, "HERS", 80.75],
		["one of the same strength", offer("AUTUMN", { discount_percentage: 10 }), 76.5, "HERS", 76.5],
		["an amount off", offer("AUTUMN", { discount_type: "Discount Amount", discount_amount: 20 }), 65, "AUTUMN", 65],
		["a fixed price below hers", offer("AUTUMN", { discount_type: "Rate", rate: 60 }), 60, "AUTUMN", 60],
		["a fixed price above hers", offer("AUTUMN", { discount_type: "Rate", rate: 80 }), 76.5, "HERS", 80],
		["a fixed price above the list price", offer("AUTUMN", { discount_type: "Rate", rate: 95 }), 76.5, "HERS", 85],
	])("takes one of the two, never both: %s", async (_what, autumn, hers, held, everybodys) => {
		for (const order of [[HERS, autumn], [autumn, HERS]]) {
			offers(...order)
			await cart.clearCart()
			await cart.setCustomer(SHE)
			cart.addItem(line("CUT", 85))
			await settle()
			expect([paid(), applied()]).toEqual([[["CUT", hers]], [held]])

			await cart.clearCart()
			await cart.setCustomer(OTHER)
			cart.addItem(line("CUT", 85))
			await settle()
			expect(paid()).toEqual([["CUT", everybodys]])
		}
	})

	it("chooses again once she is named after the articles, and line by line", async () => {
		offers(offer("SPRING", { discount_percentage: 5, eligible_items: ["CUT"] }), offer("CARE", { discount_percentage: 30, eligible_items: ["SHAMPOO"] }), HERS)
		cart.addItem(line("CUT", 85))
		cart.addItem(line("SHAMPOO", 20))
		await settle()
		expect(Object.fromEntries(paid())).toEqual({ CUT: 80.75, SHAMPOO: 14 })

		await cart.setCustomer(SHE)
		await settle()

		expect(Object.fromEntries(paid())).toEqual({ CUT: 76.5, SHAMPOO: 14 })
		expect(applied().sort()).toEqual(["CARE", "HERS"])
	})

	it("takes the promotion once its quantity is reached, in place of hers", async () => {
		offers(HERS, offer("THREE", { discount_percentage: 25, min_qty: 3 }))
		await cart.setCustomer(SHE)
		cart.addItem(line("CUT", 80), 2)
		await settle()
		expect([paid(), applied()]).toEqual([[["CUT", 144]], ["HERS"]])

		cart.addItem(line("CUT", 80), 1)
		await settle()

		expect([paid(), applied()]).toEqual([[["CUT", 180]], ["THREE"]])
	})

	it("does as upstream does for a customer without a discount of her own: the first offer that comes", async () => {
		offers(offer("ONE", { discount_percentage: 5 }), offer("TWO", { discount_percentage: 30 }))
		await cart.setCustomer(SHE)
		cart.addItem(line("CUT", 100))
		await settle()
		expect(paid()).toEqual([["CUT", 95]])
	})
})
