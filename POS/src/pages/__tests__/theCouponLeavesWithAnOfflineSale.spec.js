/**
 * //// Neoffice — added file (no upstream equivalent). A coupon entered before a cut leaves with the sale it was taken off (29.12.2026): the page read a code the cart did not tell, the queue
 * //// kept the lower price and no coupon, and a coupon for one use served again; a gift card kept all its money. The sale page is far too big to mount, so its part is read in its source.
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { createPinia, setActivePinia } from "pinia"
import { nextTick } from "vue"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s)
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: () => ({ submit: vi.fn(async () => ({})), reload: vi.fn(), fetch: vi.fn() }),
}))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn() }),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }) }))

const { usePOSCartStore } = await import("@/stores/posCart")
const { storedRowTerms, storedRowWithoutItsCoupon } = await import("@/utils/linePriceTerms")

const page = readFileSync(path.resolve(__dirname, "../POSSale.vue"), "utf8")

/** From the first brace after `mark` to the one that closes it. */
function blockAfter(source, mark) {
	const at = source.indexOf(mark)
	expect(at, `${mark} is in the source`).toBeGreaterThanOrEqual(0)
	const open = source.indexOf("{", at)
	let depth = 0
	for (let i = open; i < source.length; i++) {
		if (source[i] === "{") depth++
		else if (source[i] === "}" && --depth === 0) return source.slice(open, i + 1)
	}
	throw new Error(`${mark} does not end`)
}

const line = (item_code, rate) => ({ item_code, item_name: item_code, rate, price_list_rate: rate, uom: "Nos", stock_uom: "Nos", conversion_factor: 1 })
const WHOLE = { name: "Ten", code: "TEN", percentage: 10, base_amount: 150, coupon: { coupon_code: "TEN" } }
const ON_THE_CUT = {
	name: "Cut",
	code: "CUT10",
	percentage: 0,
	line_level: true,
	coupon: { coupon_code: "CUT10", pricing_rule: "PRLE-1" },
	line_updates: [{ line_key: 0, item_code: "cut", discount_percentage: 10, coupon_only_discount: 10 }],
}

describe("the cart tells the code of its coupon", () => {
	let cart
	beforeEach(() => {
		setActivePinia(createPinia())
		cart = usePOSCartStore()
		cart.posProfile = "POS-1"
		cart.customer = "CUST-1"
		cart.addItem(line("cut", 100))
		cart.addItem(line("care", 50))
	})

	it.each([
		["on the whole sale", WHOLE],
		["made for one article", ON_THE_CUT],
	])("%s, until it is taken off", (_what, coupon) => {
		expect(cart.couponCode).toBeNull()
		cart.applyDiscountToCart(coupon)
		expect(cart.couponCode).toBe(coupon.code)
		cart.removeDiscountFromCart()
		expect(cart.couponCode).toBeNull()
	})

	it("and of a gift card", () => {
		cart.applyDiscountToCart({ name: "Card", code: "GC-1", amount: 40, base_amount: 150, isGiftCard: true, availableBalance: 60, coupon: { is_gift_card: true, balance: 60 } })
		expect(cart.couponCode).toBe("GC-1")
		expect(cart.additionalDiscount).toBe(40)
	})
})

describe("a sale kept on the device", () => {
	const CARD = { name: "Card", code: "gc-1", amount: 60, base_amount: 150, isGiftCard: true, availableBalance: 60, remainingBalance: 0, coupon: { is_gift_card: true, balance: 60 } }
	const settled = async () => {
		for (let i = 0; i < 4; i++) await nextTick()
	}
	const aCart = () => {
		setActivePinia(createPinia())
		const cart = usePOSCartStore()
		cart.posProfile = "POS-1"
		cart.customer = "CUST-1"
		cart.addItem(line("cut", 100))
		cart.addItem(line("care", 50))
		return cart
	}
	/** The total of a kept sale, and the one of its correction. */
	const corrected = async (coupon, typed) => {
		let cart = aCart()
		cart.applyDiscountToCart(coupon)
		await settled()
		if (typed != null) cart.$patch({ additionalDiscount: typed })
		await settled()
		const [paid, kept] = [cart.grandTotal, cart.couponOfTheSale()]
		cart = aCart()
		cart.restoreLineCoupon(kept.applied_coupon)
		await settled()
		return { paid, kept, again: cart.grandTotal }
	}

	it.each([
		["a coupon on the whole sale", WHOLE, null, 135],
		["a coupon made for one article", ON_THE_CUT, null, 140],
		["a gift card", CARD, null, 90],
		["a gift card the cashier took 20 from", CARD, 20, 130],
		["a coupon the cashier brought down to 5", WHOLE, 5, 145],
	])("corrected, asks what was paid: %s", async (_what, coupon, typed, total) => {
		const { paid, kept, again } = await corrected(coupon, typed)
		expect(paid).toBe(total)
		expect(again).toBe(total)
		expect(kept).toMatchObject({ coupon_code: coupon.code, posa_coupon_code: coupon.code.toUpperCase() })
	})

	it("says no code when the card took nothing off", async () => {
		expect((await corrected(CARD, 0)).kept).toMatchObject({ coupon_code: null, posa_coupon_code: null, applied_coupon: { code: "gc-1" } })
	})

	it("says no code of a coupon an offer on the whole sale stands in place of, and the code of a card beside it", async () => {
		for (const [coupon, said] of [
			[WHOLE, null],
			[CARD, "gc-1"],
		]) {
			setActivePinia(createPinia())
			const cart = aCart()
			cart.applyDiscountToCart(coupon)
			await settled()
			cart.$patch({ ruleHeaderDiscount: 10 })
			expect(cart.couponOfTheSale().coupon_code, coupon.code).toBe(said)
			cart.$patch({ bypassRuleDiscount: true })
			expect(cart.couponOfTheSale().coupon_code).toBe(coupon.code)
		}
	})
})

describe("the page", () => {
	it("keeps the coupon with the sale, for the site and for a correction", () => {
		const kept = blockAfter(blockAfter(page, "if (offlineStore.isOffline)"), "const invoiceData =")
		expect(kept).toMatch(/\.\.\.cartStore\.couponOfTheSale\(\)/)
		expect(kept).not.toMatch(/coupon_code:/)
	})

	it("asks before any money is taken whether a sale kept here has it already, the sale being corrected apart", () => {
		const opens = blockAfter(page, "async function openThePaymentWindow()")
		const asked = opens.indexOf("theCouponIsTaken()")
		expect(asked).toBeGreaterThan(0)
		expect(asked).toBeLessThan(opens.indexOf("showPaymentDialog = true"))
		const taken = blockAfter(page, "async function theCouponIsTaken()")
		expect(taken).toMatch(/leftOfTheCoupon\(applied\.coupon, applied\.code\)/)
		expect(taken).toMatch(/dropRefusedCoupon\(\)/)
		expect(blockAfter(page, "function leftOfTheCoupon(")).toMatch(/except: cartStore\.correctedSale\?\.offlineId/)
	})

	it("puts the coupon back on a kept sale that is corrected, and its lines at the price they had without it", () => {
		const edits = blockAfter(page, "async function handleEditOfflineInvoice(")
		expect(edits).toMatch(/applied_coupon \? known\.map\(storedRowWithoutItsCoupon\)/)
		expect(edits.indexOf("restoreLineCoupon(invoiceData.applied_coupon)")).toBeGreaterThan(edits.indexOf("cartStore.addItem("))
	})
})

describe("a line of a kept sale, without its coupon", () => {
	const row = (more) => ({ item_code: "cut", price_list_rate: 100, rate: 90, discount_percentage: 10, discount_amount: 10, discount_source: "coupon", ...more })

	it("is at its list price", () => {
		expect(storedRowTerms(storedRowWithoutItsCoupon(row()))).toMatchObject({ rate: 100, discount_percentage: 0, discount_source: "" })
	})

	it("or at the price the cashier had typed", () => {
		const typed = row({ is_rate_manually_edited: 1, original_rate: 100, rate: 72 })
		expect(storedRowTerms(storedRowWithoutItsCoupon(typed))).toMatchObject({ rate: 80, discount_percentage: 0 })
	})

	it("a line the coupon was not for is as it was", () => {
		const other = row({ discount_source: "manual_discount" })
		expect(storedRowWithoutItsCoupon(other)).toBe(other)
	})
})
