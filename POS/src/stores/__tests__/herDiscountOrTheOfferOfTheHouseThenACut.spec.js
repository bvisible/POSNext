/**
 * //// Neoffice — added file (no upstream equivalent). With the network the server weighs a customer's own discount against what the house takes off the whole sale (her_discount_or_the_houses.py,
 * //// 25.12.2026): the till has to ask it about both, even when her discount has made the sale too small for the house's, and goes on as it answered when the network goes.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (text, args = []) => (args || []).reduce((out, arg, at) => out.replace(`{${at}}`, arg), text)
})
const server = vi.hoisted(() => ({ asked: [], answer: () => ({}) }))
const network = vi.hoisted(() => {
	const listeners = new Set()
	return { listeners, state: { isOffline: false, subscribe: (told) => (listeners.add(told), () => listeners.delete(told)) } }
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: (options) => ({
		submit: vi.fn(async ({ invoice_data: cart, selected_offers: names }) => {
			if (!String(options.url).includes("apply_offers")) return {}
			server.asked.push([...names].sort())
			const { hers = [], off = 0, applied = [] } = server.answer(cart.items, names)
			return {
				items: cart.items.map((item) => {
					const has = hers.includes(item.item_code)
					return { ...item, discount_percentage: has ? 10 : 0, discount_amount: has ? (item.price_list_rate * item.qty) / 10 : 0, pricing_rules: has ? "HERS" : "" }
				}),
				applied_pricing_rules: applied,
				free_items: [],
				discount_amount: off,
			}
		}),
		reload: vi.fn(),
		fetch: vi.fn(),
	}),
}))
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(async () => []) }))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn() }),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => network.state.isOffline, getCachedItem: vi.fn(async () => null) }))
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: network.state }))
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: { getCachedOffers: vi.fn(async () => []), cacheOffers: vi.fn(async () => undefined) },
}))
vi.mock("@/utils/offline/db", () => ({
	getOneTimeRedemptions: vi.fn(async () => []),
	setOneTimeRedemptions: vi.fn(async () => undefined),
	addOneTimeRedemptions: vi.fn(async () => undefined),
}))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ currentProfile: { customer: "WALK-IN" }, profileName: "Till A" }) }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }) }))

const { usePOSCartStore } = await import("../posCart")
const { usePOSOffersStore } = await import("../posOffers")

const offer = (name, extra) => ({ name, title: name, auto: 1, offer: "Item Price", discount_type: "Discount Percentage", ...extra })
const HERS = (...codes) => offer("HERS", { customer: "CUST-1", apply_on: "Item Code", eligible_items: codes, discount_percentage: 10 })
const SALE = (percentage, extra) => offer("SALE", { apply_on: "Transaction", eligible_items: [], discount_percentage: percentage, ...extra })

describe("her discount, or the offer of the house: the server decides, and the network goes", () => {
	let cart
	const settle = () => vi.advanceTimersByTimeAsync(3000)
	const add = async (code, price) => {
		cart.addItem({ item_code: code, item_name: code, item_group: "Services", rate: price, price_list_rate: price, uom: "Nos", stock_uom: "Nos", conversion_factor: 1 })
		await settle()
	}
	const cut = () => {
		network.state.isOffline = true
		for (const told of network.listeners) told({ isOffline: true, transition: "went-offline" })
	}
	beforeEach(async () => {
		vi.useFakeTimers()
		setActivePinia(createPinia())
		network.listeners.clear()
		network.state.isOffline = false
		server.asked = []
		cart = usePOSCartStore()
		cart.setPosProfile("Till A")
	})
	const applied = () => cart.appliedOffers.map((row) => row.code).sort()

	it("asks about an offer her own discount made the sale too small for", async () => {
		usePOSOffersStore().setAvailableOffers([HERS("CUT", "CARE"), SALE(20, { min_amt: 100 })])
		server.answer = (items, names) => (names.includes("SALE") && items.length > 1 ? { off: 20, applied: ["SALE"] } : { hers: ["CUT", "CARE"], applied: ["HERS"] })
		await cart.setCustomer({ name: "CUST-1", customer_name: "Mme Essai" })
		await add("CUT", 50)
		expect([cart.grandTotal, applied()]).toEqual([45, ["HERS"]])
		// 45.00 and 50.00: everybody has 20.00 off the 100.00 these two cost
		await add("CARE", 50)
		expect(server.asked.at(-1)).toEqual(["HERS", "SALE"])
		expect([cart.grandTotal, applied()]).toEqual([80, ["SALE"]])
		const asked = server.asked.length
		await vi.advanceTimersByTimeAsync(60000)
		expect(server.asked.length).toBe(asked)
	})

	it("asks nothing more for a customer without a discount of hers", async () => {
		usePOSOffersStore().setAvailableOffers([HERS("CUT"), SALE(20, { min_amt: 100 })])
		await cart.setCustomer({ name: "CUST-2", customer_name: "Somebody else" })
		await add("CUT", 50)
		expect(server.asked.flat()).not.toContain("SALE")
	})

	it("keeps the two apart when the network goes after the server's answer", async () => {
		usePOSOffersStore().setAvailableOffers([HERS("CUT"), SALE(10)])
		server.answer = (items) => ({ hers: ["CUT"], off: items.length > 1 ? 8 : 0, applied: items.length > 1 ? ["HERS", "SALE"] : ["HERS"] })
		await cart.setCustomer({ name: "CUST-1", customer_name: "Mme Essai" })
		await add("CUT", 50)
		await add("CARE", 80)
		expect([cart.grandTotal, applied()]).toEqual([117, ["HERS", "SALE"]])
		cut()
		cart.updateItemQuantity("CARE", 2)
		await settle()
		// 45.00 with hers, and 160.00 less the 10 % of the house
		expect([cart.grandTotal, applied()]).toEqual([189, ["HERS", "SALE"]])
	})
})
