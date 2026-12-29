/**
 * //// Neoffice — added file (no upstream equivalent). What the till tells the site of a coupon or a gift card is what it took off (neoffice-maintenance#4340, 29.12.2026). An offer on the
 * //// whole ticket takes the place of a coupon in the total, and the payment still named it. A gift card adds up with the offer: anOfferAndAGiftCardAddUp.spec.js.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { nextTick } from "vue"
import { beforeEach, describe, expect, it, vi } from "vitest"

const server = vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s)
	return { sent: [], says: [] }
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: (options) => ({
		submit: vi.fn(async (params) => {
			if (String(options.url).endsWith("invoices.update_invoice")) server.sent.push(JSON.parse(JSON.stringify(params.data)))
			return String(options.url).includes("invoices.") ? { name: "SINV-1", docstatus: 1, status: 1, grand_total: 0 } : {}
		}),
		reload: vi.fn(),
		fetch: vi.fn(),
	}),
}))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: (said) => server.says.push(["success", said]), showError: vi.fn(), showWarning: (said) => server.says.push(["warning", said]), showInfo: vi.fn() }),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false, settings: {} }) }))

const { usePOSCartStore } = await import("../posCart")

const line = (item_code, rate) => ({ item_code, item_name: item_code, rate, price_list_rate: rate, uom: "Nos", stock_uom: "Nos", conversion_factor: 1 })
const CARD = { name: "Card", code: "gc-1", amount: 40, base_amount: 150, isGiftCard: true, availableBalance: 40, remainingBalance: 0, coupon: { is_gift_card: true, balance: 40 } }
const TEN = { name: "Ten", code: "ten", percentage: 10, amount: 15, base_amount: 150, coupon: { coupon_code: "ten" } }
const ON_THE_CUT = {
	name: "Cut",
	code: "cut10",
	percentage: 0,
	line_level: true,
	coupon: { coupon_code: "cut10", pricing_rule: "PRLE-1" },
	line_updates: [{ line_key: 0, item_code: "cut", discount_percentage: 10, coupon_only_discount: 10 }],
}

describe("the payment says what the coupon took off", () => {
	let cart
	const settled = async () => {
		for (let i = 0; i < 4; i++) await nextTick()
	}
	const enter = async (coupon) => {
		cart.applyDiscountToCart(coupon)
		await settled()
	}
	const paid = async () => {
		cart.$patch({ payments: [{ mode_of_payment: "Cash", amount: cart.grandTotal, type: "Cash" }] })
		await cart.submitInvoice()
		const { discount_amount, coupon_code, posa_coupon_code, posa_gift_card_amount_used } = server.sent.at(-1)
		return [discount_amount, coupon_code, posa_coupon_code, posa_gift_card_amount_used]
	}

	beforeEach(() => {
		server.sent.length = 0
		server.says.length = 0
		setActivePinia(createPinia())
		cart = usePOSCartStore()
		cart.posProfile = "POS-1"
		cart.customer = "CUST-1"
		cart.addItem(line("cut", 100))
		cart.addItem(line("care", 50))
	})

	it("a gift card alone", async () => {
		await enter(CARD)
		expect(await paid()).toEqual([40, "gc-1", "GC-1", 40])
	})

	it("a coupon an offer on the whole ticket took the place of: nothing, and it is not named", async () => {
		await enter(TEN)
		cart.$patch({ ruleHeaderDiscount: 10 })
		expect(cart.grandTotal).toBe(140)
		expect(await paid()).toEqual([10, null, null, 0])
	})

	it("a coupon alone: the amount of the card is the card's, and it has none", async () => {
		await enter(TEN)
		expect(await paid()).toEqual([15, "ten", "TEN", 0])
	})

	it("and the cashier reads it: the cart says 0.00 of the coupon, the amount again once the offer is gone", async () => {
		cart.$patch({ ruleHeaderDiscount: 10 })
		await enter({ ...TEN, percentage: 0, amount: 40 })
		expect(server.says).toEqual([["warning", "Ten can't be combined with the order discount already applied"]])
		expect(cart.appliedCouponTakesOff).toBe(0)
		expect(cart.takenByTheCoupon).toBe(0)

		cart.$patch({ ruleHeaderDiscount: 0 })
		expect(cart.appliedCouponTakesOff).toBe(40)
	})

	it("one that takes something is applied as before, on the whole cart or on an article", async () => {
		await enter(CARD)
		expect(cart.appliedCouponTakesOff).toBe(40)
		await enter(ON_THE_CUT)
		expect(cart.appliedCouponTakesOff).toBe(10)
		expect(server.says.map(([tone]) => tone)).not.toContain("warning")
	})

	it("the offer set aside for this ticket: the card again", async () => {
		await enter(CARD)
		cart.$patch({ ruleHeaderDiscount: 10, bypassRuleDiscount: true })
		expect(await paid()).toEqual([40, "gc-1", "GC-1", 40])
	})

	it("beside a discount of the shop, its own part alone", async () => {
		await enter(CARD)
		cart.$patch({ shopOrderDiscount: 15 })
		expect(await paid()).toEqual([55, "gc-1", "GC-1", 40])
	})

	it("no more than what was left to pay", async () => {
		await enter(CARD)
		cart.$patch({ shopOrderDiscount: 130 })
		await settled()
		expect(cart.grandTotal).toBe(0)
		expect(await paid()).toEqual([150, "gc-1", "GC-1", 20])
	})

	it("brought down to nothing by the cashier, it is not named, and one that gives no money is", async () => {
		await enter(CARD)
		cart.$patch({ additionalDiscount: 0, shopOrderDiscount: 15 })
		await settled()
		expect(await paid()).toEqual([15, null, null, 0])

		await cart.clearCart()
		cart.customer = "CUST-1"
		cart.addItem(line("cut", 100))
		await enter({ name: "Coffee", code: "coffee", percentage: 0, amount: 0, base_amount: 100, coupon: { coupon_code: "coffee" } })
		expect(await paid()).toEqual([0, "coffee", "COFFEE", 0])
	})

	it("the order of a table given back to its waiter names them as before", async () => {
		await enter({ name: "Coffee", code: "coffee", percentage: 0, amount: 0, base_amount: 150, coupon: { coupon_code: "coffee" } })
		await cart.giveTheOrderBack({ key: "o-1", cart: cart.copyOfTheOrder() }, null)
		await settled()
		expect(await paid()).toEqual([0, "coffee", "COFFEE", 0])
	})

	it("kept on the device, it says the same", async () => {
		await enter(TEN)
		expect(cart.couponOfTheSale()).toMatchObject({ coupon_code: "ten", posa_gift_card_amount_used: 0 })
		cart.$patch({ ruleHeaderDiscount: 10 })
		expect(cart.couponOfTheSale()).toMatchObject({ coupon_code: null, posa_coupon_code: null, posa_gift_card_amount_used: 0 })
	})

	it("a coupon made for one article keeps its line, the offer beside it", async () => {
		await enter(ON_THE_CUT)
		cart.$patch({ ruleHeaderDiscount: 10 })
		expect(await paid()).toEqual([10, "cut10", "CUT10", 0])
	})
})
