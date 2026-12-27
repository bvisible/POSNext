/**
 * //// Neoffice — added file (no upstream equivalent). The window of a line says that the cashier typed its discount, and the cart keeps it as far as the server (27.12.2026): the cart lost it,
 * //// so « Max Discount Percentage Allowed » was held by the window alone. An offer that takes the place of a typed discount takes « typed » away with it.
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
const { lineBeyondTheLimit } = await import("@/utils/lineBeyondTheLimit")
const { mergeServerLine } = await import("@/utils/friendsAndFamily")
const { storedRowTerms } = await import("@/utils/linePriceTerms")

const cut = { item_code: "CUT", item_name: "Cut", item_group: "Services", rate: 100, price_list_rate: 100, uom: "Nos", stock_uom: "Nos", conversion_factor: 1 }

describe("who gave the discount of a line", () => {
	let cart
	beforeEach(() => {
		vi.useFakeTimers()
		setActivePinia(createPinia())
		cart = usePOSCartStore()
		cart.setPosProfile("Till A")
		site.offers = []
		usePOSOffersStore().setAvailableOffers([])
	})
	const settle = () => vi.advanceTimersByTimeAsync(3000)
	const line = () => cart.invoiceItems[0]
	/** What the window of the line hands over (EditItemDialog.vue): the whole line, with its changes. */
	const confirm = async (changes) => {
		await cart.updateItemDetails("CUT", { ...line(), discount_percentage: 0, discount_amount: 0, ...changes }, "Nos", line())
		await settle()
	}
	const typed = (percentage) => confirm({ discount_percentage: percentage, discount_source: "manual_discount" })
	const sent = () => cart.buildOfferEvaluationPayload({}).items[0]

	it("is told to the server when the cashier typed it, and the cart is held to the limit", async () => {
		cart.addItem({ ...cut })
		await typed(50)

		expect(line()).toMatchObject({ amount: 50, discount_source: "manual_discount" })
		expect(sent()).toMatchObject({ discount_percentage: 50, discount_source: "manual_discount" })
		expect(lineBeyondTheLimit(cart.invoiceItems, 10)).toContain("Cut")
		expect(lineBeyondTheLimit(cart.invoiceItems, 0)).toBe(null)
	})

	it("is nobody once the discount is taken off, and an offer may come", async () => {
		cart.addItem({ ...cut })
		await typed(50)
		await confirm({ discount_source: "manual_discount" })

		expect(line()).toMatchObject({ amount: 100, discount_source: "" })
	})

	it("is the offer when one takes its place without the network, and the line is back at its price once the offer has left", async () => {
		site.offers = [{ name: "TWO", title: "TWO", auto: 1, offer: "Item Price", apply_on: "Item Code", eligible_items: ["CUT"], discount_type: "Discount Percentage", discount_percentage: 20, min_qty: 2 }]
		usePOSOffersStore().setAvailableOffers(site.offers)
		cart.addItem({ ...cut })
		await typed(5)
		expect(line().amount).toBe(95)

		cart.updateItemQuantity("CUT", 2)
		await settle()
		expect([line().amount, line().discount_source]).toEqual([160, ""])

		cart.updateItemQuantity("CUT", 1)
		await settle()
		expect([line().amount, line().discount_percentage]).toEqual([100, 0])
	})

	it("is the offer when the server says that one takes its place, and stays the cashier when a gift comes beside the line", () => {
		const own = () => ({ ...cut, quantity: 1, discount_percentage: 5, discount_amount: 5, discount_source: "manual_discount" })
		const [replaced, beside] = [own(), own()]

		mergeServerLine(replaced, { discount_percentage: 20, discount_amount: 20, pricing_rules: "TWO", discount_source: "manual_discount" })
		mergeServerLine(beside, { discount_percentage: 5, discount_amount: 5, pricing_rules: "GIFT", discount_source: "manual_discount" })

		expect([replaced.discount_percentage, replaced.discount_source]).toEqual([20, ""])
		expect([beside.discount_percentage, beside.discount_source]).toEqual([5, "manual_discount"])
	})

	it("is not asked again for a sale already paid without the network, taken up to be corrected", () => {
		cart.addItem(storedRowTerms({ ...cut, rate: 50, discount_percentage: 50, discount_source: "manual_discount" }), 1)

		expect(line().amount).toBe(50)
		expect(lineBeyondTheLimit(cart.invoiceItems, 10)).toBe(null)
	})
})
