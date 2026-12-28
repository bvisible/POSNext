/**
 * //// Neoffice — added file (no upstream equivalent). A till that collects « Price announced at booking »: the price announced is the most the customer pays (product owner, 28.12.2026).
 * //// The offer that made it may have ended since, or a smaller one runs today: she pays what she was told. A better offer of the day still counts, never the two added up, and what the
 * //// cashier types commands. Offers off, this file is about the price of the line; what the site answers is played by `mergeServerLine`.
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
const { usePOSSelectionStore } = await import("../posSelection")
const { mergeServerLine } = await import("@/utils/friendsAndFamily")
const { lineSavingTitle } = await import("@/utils/cartLineLabels")
const { isHeldAtTheAnnouncedPrice } = await import("@/utils/announcedPrice")
const { lineBeyondTheLimit } = await import("@/utils/lineBeyondTheLimit")
const { addShopDiscount, stripShopDiscount } = await import("@/utils/shopDiscounts")
const { heldLineTerms, storedRowTerms } = await import("@/utils/linePriceTerms")

// Listed at 100, announced at 80: « 20 % on the cut » ran the day she booked
const booked = (extra = {}) => ({
	item_code: "CUT",
	item_name: "Cut",
	item_group: "Services",
	rate: 100,
	price_list_rate: 100,
	announced_price: 80,
	uom: "Nos",
	stock_uom: "Nos",
	conversion_factor: 1,
	...extra,
})
const plain = (extra = {}) => booked({ announced_price: undefined, ...extra })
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
const offTheSale = (name, percentage) => offer(name, percentage, { apply_on: "Transaction", eligible_items: [] })

describe("the price announced at booking is the most a customer pays", () => {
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
	const taken = async (list = [], line = booked(), quantity = 1) => {
		offers(...list)
		await cart.clearCart()
		await cart.setCustomer({ name: "CUST-2", customer_name: "Somebody" })
		cart.addItem(line, quantity)
		await settle()
		return cart.invoiceItems[0]
	}
	const sent = () =>
		cart
			.formatItemsForSubmission(cart.invoiceItems)
			.map((row) => [row.qty, row.price_list_rate, row.rate, row.discount_percentage, row.discount_amount, row.pricing_rules, row.discount_source])
	const typed = async (item, updates) => {
		await cart.updateItemDetails(item.item_code, updates, item.uom, item)
		await settle()
		return cart.invoiceItems[0].amount
	}

	it("sells at the price announced when the offer that made it has ended, and says where that price comes from", async () => {
		const item = await taken()

		expect([item.amount, cart.grandTotal, item.price_list_rate]).toEqual([80, 80, 100])
		expect(isHeldAtTheAnnouncedPrice(item)).toBe(true)
		expect(sent()).toEqual([[1, 100, 80, 20, 20, "", "announced_price"]])
	})

	it.each([
		["a smaller offer for everybody", [offer("TODAY", 10)], 80],
		["her own discount", [offer("HERS", 10, { customer: "CUST-2" })], 80],
		["the same offer still running", [offer("SAME", 20)], 80],
		["a better one", [offer("TODAY", 30)], 70],
		["a small amount off", [amount("TODAY", 5)], 80],
		["a larger amount off", [amount("TODAY", 35)], 65],
		["a fixed price above it", [fixed("TODAY", 90)], 80],
		["a fixed price below it", [fixed("TODAY", 60)], 60],
	])("is the cheaper of the price announced and today's: %s", async (_case, list, price) => {
		const item = await taken(list)

		expect([item.amount, cart.grandTotal, sent()[0][2]]).toEqual([price, price, price])
	})

	it("names the offer of the day only when it is the one that counts", async () => {
		const held = await taken([offer("TODAY", 10)])
		expect([isHeldAtTheAnnouncedPrice(held), lineSavingTitle(held), sent()[0].slice(5)]).toEqual([true, "20% off", ["", "announced_price"]])

		const better = await taken([offer("TODAY", 30)])
		expect([isHeldAtTheAnnouncedPrice(better), lineSavingTitle(better), sent()[0].slice(5)]).toEqual([false, "30% off", ["TODAY", ""]])
	})

	it("holds for each unit, whatever the quantity, and to the cent", async () => {
		const item = await taken([offer("TODAY", 10)])
		for (const quantity of [3, 1, 2]) {
			cart.updateItemQuantity("CUT", quantity, "Nos", item)
			await settle()
			expect([cart.grandTotal, sent()[0][2]]).toEqual([80 * quantity, 80])
		}

		await taken([], booked({ rate: 65, price_list_rate: 65, announced_price: 52.35 }), 3)
		expect([cart.grandTotal, sent()[0][2]]).toEqual([157.05, 52.35])
	})

	it("comes back when the better offer of the day leaves the cart", async () => {
		await taken([offer("TODAY", 30)])
		expect(cart.grandTotal).toBe(70)

		offers()
		await cart.removeOffer("TODAY")
		await settle()
		expect(cart.grandTotal).toBe(80)
	})

	it("is what an offer on the whole sale counts on", async () => {
		await taken([offTheSale("SALE", 10)])
		expect(cart.grandTotal).toBe(72)
	})

	it("leaves the cashier's hand alone: a price typed, a discount typed, and gives the price announced again once the discount is taken off", async () => {
		const item = await taken()

		expect(await typed(item, { discount_percentage: 25, discount_amount: 0, discount_source: "manual_discount" })).toBe(75)
		expect(await typed(item, { discount_percentage: 20, discount_amount: 0, discount_source: "manual_discount" })).toBe(80)
		expect(await typed(item, { discount_percentage: 5, discount_amount: 0, discount_source: "manual_discount" })).toBe(95)
		expect(await typed(item, { discount_percentage: 0, discount_amount: 0, discount_source: "" })).toBe(80)
		expect(await typed(item, { discount_percentage: 0, discount_amount: 0, rate: 120, is_rate_manually_edited: 1, original_rate: 100 })).toBe(120)
	})

	it("is not a discount the cashier typed: the limit of the till does not hold it, and the window of the line changes a quantity without a word about it", async () => {
		const item = await taken()
		expect(lineBeyondTheLimit(cart.invoiceItems, 10)).toBeNull()

		// The window gives every field of the line back, the discount it shows included
		expect(await typed(item, { quantity: 2, discount_percentage: item.discount_percentage, discount_amount: 0, discount_source: "" })).toBe(160)
		expect(await typed(item, { quantity: 1, discount_percentage: item.discount_percentage, discount_amount: 0, discount_source: "" })).toBe(80)
	})

	it("asks the site for the offers of the line as if nothing had been taken off it, with the price it may not go over", async () => {
		await taken()

		const [line] = cart.buildOfferEvaluationPayload({}).items
		expect([line.rate, line.price_list_rate, line.discount_percentage, line.discount_amount, line.discount_source, line.announced_price]).toEqual([100, 100, 0, 0, "", 80])
	})

	it.each([
		["none", {}, 80],
		["a smaller one", { pricing_rules: "TODAY", discount_percentage: 10 }, 80],
		["a better one", { pricing_rules: "TODAY", discount_percentage: 30 }, 70],
		["a fixed price above it", { pricing_rules: "TODAY", discount_percentage: 10, fixed_rate: 90 }, 80],
	])("holds with the network too, whatever the site answers: %s", async (_case, answer, price) => {
		const item = await taken()

		// Twice: the cart is priced again at each change
		for (let pass = 0; pass < 2; pass++) {
			mergeServerLine(item, { ...answer })
			cart.recalculateItem(item)
			expect(item.amount).toBe(price)
		}
		mergeServerLine(item, {})
		cart.recalculateItem(item)
		expect(item.amount).toBe(80)
	})

	it("is what the shop takes its share off, whatever the quantity, and comes back when the share leaves", async () => {
		const item = await taken([offer("TODAY", 10)], booked(), 2)
		const answers = (share) => {
			stripShopDiscount(item)
			cart.recalculateItem(item)
			if (addShopDiscount(item, share, "SHOP")) cart.recalculateItem(item)
			return item.amount
		}

		expect([answers(5), lineSavingTitle(item)]).toEqual([150, "25% off"])
		expect(sent()[0].slice(2)).toEqual([75, 25, 50, "", "announced_price"])
		expect(cart.buildOfferEvaluationPayload({}).items[0]).toMatchObject({ discount_percentage: 0, discount_amount: 0, announced_price: 80 })
		for (const quantity of [1, 3]) {
			cart.updateItemQuantity("CUT", quantity, "Nos", item)
			expect(item.amount).toBe(75 * quantity)
			expect(answers(5)).toBe(75 * quantity)
		}
		expect(answers(0)).toBe(240)
	})

	it("is counted by a coupon on the whole cart as an offer at that price is", async () => {
		const withTheCoupon = async (list, line) => {
			await taken(list, line)
			cart.applyDiscountToCart({ name: "WELCOME", code: "WELCOME", percentage: 10, amount: 8, coupon: { discount_type: "Percentage", discount_percentage: 10, apply_on: "Grand Total" } })
			await settle()
			return [cart.totalDiscount, cart.grandTotal]
		}

		expect(await withTheCoupon([], booked())).toEqual(await withTheCoupon([offer("SAME", 20)], plain()))
	})

	it("is for what she booked: the same service added at the counter is a line of its own, at today's price", async () => {
		await taken()
		cart.addItem(plain())
		await settle()

		expect(cart.invoiceItems.map((item) => [item.quantity, item.amount])).toEqual([
			[1, 80],
			[1, 100],
		])
	})

	it("comes back with a ticket that was held", async () => {
		const held = { ...(await taken([offer("TODAY", 10)])) }
		offers()
		await cart.clearCart()
		cart.addItem({ ...held, ...heldLineTerms(held), keeps_its_person: true }, 1)
		await settle()

		expect(cart.grandTotal).toBe(80)
	})

	it("is kept on both sides of a ticket paid in two times, one unit then the other", async () => {
		const row = await taken([offer("TODAY", 10)], booked(), 2)
		expect(row.amount).toBe(160)
		const selection = usePOSSelectionStore()
		selection.toggle(row)
		selection.step(row, -1)
		selection.begin(cart)
		await settle()
		expect([cart.invoiceItems[0].quantity, cart.grandTotal]).toEqual([1, 80])
		await cart.clearCart()

		await selection.putBack(cart, { invoice: "INV-1", paid: 80 })
		await settle()

		expect([cart.invoiceItems[0].quantity, cart.grandTotal, selection.notice.rest]).toEqual([1, 80, 80])
	})

	it("comes back with a sale made without the network, opened again to be changed", async () => {
		await taken([offer("TODAY", 10)])
		const [stored] = cart.formatItemsForSubmission(cart.invoiceItems)
		await cart.clearCart()
		cart.addItem(storedRowTerms(JSON.parse(JSON.stringify(stored))), 1, true)
		await settle()
		expect(cart.grandTotal).toBe(80)

		// The network is back: the site answers with the offer of today, which leaves her at 90
		const [item] = cart.invoiceItems
		mergeServerLine(item, { pricing_rules: "TODAY", discount_percentage: 10 })
		cart.recalculateItem(item)
		expect(item.amount).toBe(80)
	})

	it("follows an option added at the counter, and the unit of the line", async () => {
		const item = await taken()
		cart.updateItemModifiers("CUT", "Nos", "[]", "", 15)
		await settle()
		expect([item.price_list_rate, cart.grandTotal]).toEqual([115, 95])
	})

	it("changes nothing for a line that has no price announced, nor for one that costs less anyway", async () => {
		expect((await taken([], plain())).amount).toBe(100)
		expect((await taken([offer("TODAY", 10)], plain())).amount).toBe(90)
		expect((await taken([], booked({ rate: 70, price_list_rate: 70 }))).amount).toBe(70)
		expect((await taken([], booked({ announced_price: null }))).amount).toBe(100)
		// Announced for nothing (a gift of the house): she pays nothing
		expect((await taken([], booked({ announced_price: 0 }))).amount).toBe(0)
	})
})
