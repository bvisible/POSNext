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

	// ------------------------- what the house takes off the whole sale: the cases of the server (test_a_discount_of_ones_own_and_an_offer_on_the_whole_sale_are_never_added_up.py), at its prices
	const hers = (percentage, code = "CUT") => offer(`HERS ${code}`, { customer: "CUST-1", discount_percentage: percentage, eligible_items: [code] })
	const sale = (percentage, extra = {}) => offer("SALE", { apply_on: "Transaction", eligible_items: [], discount_percentage: percentage, ...extra })
	const amount = (off) => sale(0, { discount_type: "Discount Amount", discount_amount: off })
	const sells = async (list, who, codes) => {
		offers(...list)
		await cart.clearCart()
		await cart.setCustomer(who)
		for (const code of codes) cart.addItem(line(code, code === "CUT" ? 50 : 80))
		await settle()
		return [cart.grandTotal, applied().sort()]
	}

	it.each([
		["the same", [hers(10), sale(10)], ["CUT"], 45, ["HERS CUT"], 45],
		["a weaker one", [hers(10), sale(5)], ["CUT"], 45, ["HERS CUT"], 47.5],
		["a stronger one", [hers(10), sale(20)], ["CUT"], 40, ["SALE"], 40],
		["for the lines without a discount of hers", [hers(10), sale(10)], ["CUT", "CARE"], 117, ["HERS CUT", "SALE"], 117],
		["line by line", [hers(15), hers(5, "CARE"), sale(10)], ["CUT", "CARE"], 114.5, ["HERS CUT", "SALE"], 117],
		["with what the house takes off the line", [hers(10), offer("THE DAY'S", { eligible_items: ["CUT"], discount_percentage: 5 }), sale(6)], ["CUT"], 44.65, ["SALE", "THE DAY'S"], 44.65],
		["earned without her discount only", [hers(10), sale(20, { min_amt: 50 })], ["CUT"], 40, ["SALE"], 40],
		["the same, for the line of another article", [hers(15), sale(10, { min_amt: 130 })], ["CUT", "CARE"], 117, ["SALE"], 117],
		["not earned", [hers(10), sale(20, { min_amt: 60 })], ["CUT"], 45, ["HERS CUT"], 50],
		["an amount, weaker", [hers(10), amount(3)], ["CUT"], 45, ["HERS CUT"], 47],
		["an amount, stronger", [hers(10), amount(8)], ["CUT"], 42, ["SALE"], 42],
	])("the two are never added up, and she never pays more than everybody: %s", async (_what, list, codes, total, held, everybodys) => {
		for (const order of [list, [...list].reverse()]) {
			expect(await sells(order, SHE, codes)).toEqual([total, held])
			// asked again, a cart keeps its price
			cart.updateItemQuantity(codes[0], 2)
			await settle()
			cart.updateItemQuantity(codes[0], 1)
			await settle()
			expect([cart.grandTotal, applied().sort()]).toEqual([total, held])
			expect((await sells(order, OTHER, codes))[0]).toBe(everybodys)
		}
	})

	it("the offer the cashier takes off the sale is not weighed any more, and hers is back", async () => {
		expect(await sells([hers(10), sale(20)], SHE, ["CUT"])).toEqual([40, ["SALE"]])
		await cart.removeOffer({ name: "SALE", code: "SALE" })
		await settle()
		expect([cart.grandTotal, applied()]).toEqual([45, ["HERS CUT"]])
	})

	it("does as upstream does for a customer without a discount of her own: the first offer that comes", async () => {
		offers(offer("ONE", { discount_percentage: 5 }), offer("TWO", { discount_percentage: 30 }))
		await cart.setCustomer(SHE)
		cart.addItem(line("CUT", 100))
		await settle()
		expect(paid()).toEqual([["CUT", 95]])
	})
})
