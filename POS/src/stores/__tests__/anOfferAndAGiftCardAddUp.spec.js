/**
 * //// Neoffice — added file (no upstream equivalent). An offer on the whole ticket and a gift card add up (decided on 29.12.2026, neoffice-maintenance#4340): of 150.00 with 10.00 off and a card of
 * //// 40.00 the customer pays 100.00. The offer is taken off first, on the lines; the card pays what is left, no more than it holds, whichever came first.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { nextTick } from "vue"
import { beforeEach, describe, expect, it, vi } from "vitest"

const server = vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s)
	return { sent: [], says: [], taxes: [] }
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: (options) => ({
		submit: vi.fn(async (params) => {
			if (String(options.url).endsWith("invoices.update_invoice")) server.sent.push(JSON.parse(JSON.stringify(params.data)))
			if (String(options.url).includes("invoices.")) return { name: "SINV-1", docstatus: 1, status: 1, grand_total: 0 }
			return server.taxes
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
/** What the window of the coupons hands the cart: a card that holds `balance`, on a cart that owes `due`. */
const card = (balance, due) => ({
	name: "Card", code: "GC-1", percentage: 0, amount: Math.min(balance, due), base_amount: due, isGiftCard: true, availableBalance: balance,
	remainingBalance: Math.max(balance - due, 0), coupon: { is_gift_card: true, balance },
})

let cart
const settled = async () => {
	for (let i = 0; i < 4; i++) await nextTick()
}
const offer = async (amount) => {
	cart.$patch({ ruleHeaderDiscount: amount })
	await settled()
}
const enter = async (balance) => {
	cart.applyDiscountToCart(card(balance, cart.amountDueBeforeAdditionalDiscount))
	await settled()
}
const paid = async () => {
	cart.$patch({ payments: [{ mode_of_payment: "Cash", amount: cart.grandTotal, type: "Cash" }] })
	await cart.submitInvoice()
	const { discount_amount, coupon_code, posa_coupon_code, posa_gift_card_amount_used } = server.sent.at(-1)
	return [discount_amount, coupon_code, posa_coupon_code, posa_gift_card_amount_used]
}
const opened = () => {
	setActivePinia(createPinia())
	cart = usePOSCartStore()
	cart.posProfile = "POS-1"
	cart.customer = "CUST-1"
}

beforeEach(() => {
	server.sent.length = 0
	server.says.length = 0
	server.taxes = []
	opened()
	cart.addItem(line("cut", 100))
	cart.addItem(line("care", 50))
})

describe("an offer on the whole ticket and a gift card", () => {
	const inThisOrder = {
		"the offer, then the card": [() => offer(10), () => enter(40)],
		"the card, then the offer": [() => enter(40), () => offer(10)],
	}
	it.each(Object.entries(inThisOrder))("%s: 100.00 to pay, 40.00 of the card, and the site is told both", async (_order, steps) => {
		for (const step of steps) await step()

		expect([cart.grandTotal, cart.totalDiscount, cart.paidByTheCard]).toEqual([100, 50, 40])
		expect(cart.appliedCouponTakesOff).toBe(40)
		expect(server.says.map(([tone]) => tone)).not.toContain("warning")
		expect(await paid()).toEqual([50, "GC-1", "GC-1", 40])
	})

	const holdingMore = {
		"the offer, then the card": [() => offer(15), () => enter(200)],
		"the card, then the offer": [() => enter(200), () => offer(15)],
	}
	it.each(Object.entries(holdingMore))("%s that holds more than what is left: nothing to pay, and it keeps the rest", async (_order, steps) => {
		for (const step of steps) await step()

		expect([cart.grandTotal, cart.paidByTheCard, cart.appliedCoupon.remainingBalance]).toEqual([0, 135, 65])
		expect(await paid()).toEqual([150, "GC-1", "GC-1", 135])
	})

	it("the offer taken off: the card pays what it left, as if it had never been there", async () => {
		await offer(15)
		await enter(200)
		await offer(0)
		expect([cart.grandTotal, cart.paidByTheCard, cart.appliedCoupon.remainingBalance]).toEqual([0, 150, 50])

		await offer(15)
		cart.setBypassRuleDiscount(true)
		await settled()
		expect([cart.grandTotal, cart.paidByTheCard]).toEqual([0, 150])
	})

	it("the card taken off: the offer stays", async () => {
		await offer(10)
		await enter(40)
		cart.removeDiscountFromCart()
		await settled()
		expect([cart.grandTotal, cart.totalDiscount, cart.paidByTheCard]).toEqual([140, 10, 0])
		expect(await paid()).toEqual([10, null, null, 0])
	})

	it("an offer that pays everything: the card gives nothing, and the site is not told of it", async () => {
		await enter(40)
		await offer(150)
		expect([cart.grandTotal, cart.paidByTheCard]).toEqual([0, 0])
		await offer(120)
		expect([cart.grandTotal, cart.paidByTheCard]).toEqual([0, 30])

		await offer(150)
		expect(await paid()).toEqual([150, null, null, 0])
	})

	it("entered while the offer pays everything, it is not named either", async () => {
		await offer(150)
		await enter(40)
		expect(cart.couponOfTheSale()).toMatchObject({ coupon_code: null, posa_coupon_code: null, posa_gift_card_amount_used: 0 })
		await offer(10)
		expect([cart.grandTotal, cart.paidByTheCard]).toEqual([100, 40])
		expect(await paid()).toEqual([50, "GC-1", "GC-1", 40])
	})

	it("beside a discount of the shop: the three of them", async () => {
		await enter(40)
		await offer(10)
		cart.$patch({ shopOrderDiscount: 20 })
		await settled()
		expect([cart.grandTotal, cart.paidByTheCard]).toEqual([80, 40])
		expect(await paid()).toEqual([70, "GC-1", "GC-1", 40])
	})

	it("an amount the cashier typed for the card stays hers", async () => {
		await offer(10)
		await enter(40)
		cart.$patch({ additionalDiscount: 25 })
		await settled()
		expect([cart.grandTotal, cart.paidByTheCard]).toEqual([115, 25])
		await offer(0)
		expect([cart.grandTotal, cart.paidByTheCard]).toEqual([125, 25])
		expect(await paid()).toEqual([25, "GC-1", "GC-1", 25])
	})

	it("kept on the device, the sale says the same, and the card it holds is for a correction", async () => {
		await enter(40)
		await offer(10)
		expect(cart.couponOfTheSale()).toMatchObject({ coupon_code: "GC-1", posa_coupon_code: "GC-1", posa_gift_card_amount_used: 40, applied_coupon: { isGiftCard: true } })
		expect(cart.effectiveHeaderDiscount).toBe(50)
	})

	it("the order of a table given back to its waiter: the two still add up", async () => {
		await offer(10)
		await enter(40)
		await cart.giveTheOrderBack({ key: "o-1", cart: cart.copyOfTheOrder() }, null)
		await offer(10)
		expect([cart.grandTotal, cart.paidByTheCard]).toEqual([100, 40])
	})

	it("a ticket put on hold and taken back: the card pays what the offers of the day leave", async () => {
		await offer(15)
		await enter(200)
		const held = JSON.parse(JSON.stringify(cart.appliedCoupon))
		expect(held.amount).toBe(135)

		opened()
		cart.addItem(line("cut", 100))
		cart.addItem(line("care", 50))
		cart.restoreLineCoupon(held)
		await settled()
		expect([cart.grandTotal, cart.paidByTheCard]).toEqual([0, 150])
		await offer(15)
		expect([cart.grandTotal, cart.paidByTheCard, cart.appliedCoupon.remainingBalance]).toEqual([0, 135, 65])
	})
})

describe("with the VAT", () => {
	const vat = (included_in_print_rate) => [{ account_head: "VAT 8.1", description: "VAT 8.1 %", charge_type: "On Net Total", rate: 8.1, included_in_print_rate }]
	const till = async (inclusive) => {
		server.taxes = vat(inclusive ? 1 : 0)
		opened()
		await cart.loadTaxRules("POS-1")
		cart.setTaxInclusive(inclusive)
		cart.addItem(line("cut", 100))
		cart.addItem(line("care", 50))
	}

	it.each([
		["in the prices", true, 100, 7.49],
		["on top of the prices", false, 112.15, 8.4],
	])("%s: the card pays the total less the offer", async (_what, inclusive, total, tax) => {
		await till(inclusive)
		await offer(10)
		await enter(40)
		expect([cart.grandTotal, cart.paidByTheCard]).toEqual([total, 40])
		expect(cart.totalTax).toBeCloseTo(tax, 2)
	})

	it.each([
		["in the prices", true, 140],
		["on top of the prices", false, 152.15],
	])("%s: a card that holds more covers the VAT too", async (_what, inclusive, given) => {
		await till(inclusive)
		await enter(200)
		await offer(10)
		expect([cart.grandTotal, cart.paidByTheCard]).toEqual([0, given])
	})
})
