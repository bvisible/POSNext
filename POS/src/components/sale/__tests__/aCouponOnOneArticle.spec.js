/**
 * //// Neoffice — added file (no upstream equivalent). A coupon made for some articles takes its discount off those articles alone (neoffice-maintenance#4038, 29.12.2026): « 10 % on the
 * //// haircut » took 10 % of the whole cart. The window of the coupon, the cart and the ticket on hold are the real ones; the server is played, with the prices of its own test
 * //// (pos_next/tests/test_a_coupon_on_one_article_leaves_the_others_alone.py).
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

const said = vi.hoisted(() => {
	globalThis.__ = (text, args = []) => (args || []).reduce((out, arg, at) => out.replace(`{${at}}`, arg), text)
	return []
})
// `offer`: what the house takes off the cut; `care`: off the care; `shop`: what the shop takes off each cut
const server = vi.hoisted(() => ({ rule: null, offer: 0, care: 0, shop: 0, asked: [] }))
const held = vi.hoisted(() => [])
// The sale of the cart, as it is saved
const sale = vi.hoisted(() => ({ composable: null, sent: null }))
const network = vi.hoisted(() => {
	const listeners = new Set()
	const state = { isOffline: false, subscribe: (told) => (listeners.add(told), () => listeners.delete(told)) }
	const say = (isOffline) => {
		state.isOffline = isOffline
		for (const told of listeners) told({ isOffline, transition: isOffline ? "went-offline" : "went-online" })
	}
	return { state, say, listeners }
})

/** The server's answer to a code: the lines its rule covers, each at the stronger of the coupon and of what it had (pos_next/coupon_lines.py). */
const answer = vi.hoisted(() => (rule, params) => {
	const coupon = { name: "SPRING", coupon_code: "SPRING", coupon_name: "SPRING", coupon_type: "Promotional", discount_type: "Percentage", discount_percentage: rule.percentage, pricing_rule: "RULE" }
	if (rule.whole) return { valid: true, coupon: { ...coupon, apply_on: "Grand Total" } }
	if (!params.items) return { valid: false, message: "reload the till" }
	const lines = JSON.parse(params.items).map((line, line_key) => ({ ...line, line_key }))
	const covered = lines.filter((line) => rule.codes.includes(line.item_code) && !line.is_fixed && !line.is_free_item && line.qty >= (rule.min_qty || 0))
	if (covered.length === 0) return { valid: false, message: "nothing here takes it" }
	const taken = covered.filter((line) => !line.shop_discount && !line.earns_a_gift && line.price_list_rate * (1 - rule.percentage / 100) < line.sold_at - 0.004)
	if (taken.length === 0) return { valid: false, reason: "better_discount_exists", message: "better already" }
	return {
		valid: true,
		coupon,
		line_updates: taken.map(({ line_key, item_code }) => ({ line_key, item_code, discount_percentage: rule.percentage, discount_amount: 0 })),
		kept_promotion_items: covered.filter((line) => !taken.includes(line)).map((line) => line.item_code),
	}
})
const call = vi.hoisted(() =>
	vi.fn(async (method, params) => {
		if (network.state.isOffline) throw new TypeError("Failed to fetch")
		if (!String(method).includes("validate_coupon")) return []
		server.asked.push(params)
		return answer(server.rule, params)
	})
)
vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<div><slot name='body-content' /><slot /></div>" },
	Input: { template: "<input />" },
	call,
	createResource: (options) => ({
		submit: vi.fn(async ({ invoice_data: cart, data }) => {
			if (data) sale.sent = data
			if (!String(options.url).includes("apply_offers")) return {}
			const [offerOn, ruleOn] = [{ CUT: server.offer, CARE: server.care }, { CUT: "HOUSE", CARE: "CARE-WEEK" }]
			const items = cart.items.map((item) => ({
				...item,
				discount_percentage: offerOn[item.item_code] || 0,
				discount_amount: 0,
				pricing_rules: offerOn[item.item_code] ? ruleOn[item.item_code] : "",
				...(item.item_code === "CUT" && server.shop ? { shop_discount: server.shop, shop_discount_rule: "SHOP" } : {}),
			}))
			return {
				items,
				applied_pricing_rules: ["CUT", "CARE"].filter((code) => offerOn[code]).map((code) => ruleOn[code]),
				free_items: [],
				discount_amount: 0,
				...(server.shop ? { shop: { codes: [], order_discount: 0 } } : {}),
			}
		}),
		reload: vi.fn(),
		fetch: vi.fn(),
	}),
}))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useInvoice", async (original) => {
	const real = await original()
	return { ...real, useInvoice: (...args) => (sale.composable ??= real.useInvoice(...args)) }
})
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: (text) => said.push(text), showInfo: vi.fn() }),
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
vi.mock("@/utils/draftManager", () => ({
	saveDraft: vi.fn(async (draft) => (held.push(JSON.parse(JSON.stringify(draft))), { draft_id: "DRAFT-1", ...draft })),
	updateDraft: vi.fn(),
	deleteDraft: vi.fn(),
	getAllDrafts: vi.fn(async () => []),
}))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ currentProfile: { customer: "WALK-IN", company: "House" }, profileName: "Till A" }) }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false, settings: {} }) }))

const { default: CouponDialog } = await import("../CouponDialog.vue")
const { usePOSCartStore } = await import("@/stores/posCart")
const { usePOSOffersStore } = await import("@/stores/posOffers")
const { usePOSDraftsStore } = await import("@/stores/posDrafts")
const { usePOSSelectionStore } = await import("@/stores/posSelection")
const { heldLineTerms } = await import("@/utils/linePriceTerms")

const article = (code, price, more = {}) => ({
	item_code: code,
	item_name: code,
	item_group: "Services",
	rate: price,
	price_list_rate: price,
	uom: "Nos",
	stock_uom: "Nos",
	conversion_factor: 1,
	...more,
})

describe("a coupon made for one article", () => {
	let cart
	const settle = () => vi.advanceTimersByTimeAsync(3000)
	/** The coupon's rule, on the server and in the list of offers the till keeps for a cut. */
	const rule = (more = {}) => {
		server.rule = { percentage: 10, codes: ["CUT"], ...more }
		usePOSOffersStore().setAvailableOffers([
			{
				name: "RULE",
				title: "RULE",
				coupon_based: 1,
				offer: "Item Price",
				apply_on: server.rule.whole ? "Transaction" : "Item Code",
				eligible_items: server.rule.bought || server.rule.codes,
				discount_type: "Discount Percentage",
				discount_percentage: server.rule.percentage,
				min_qty: server.rule.min_qty || 0,
				...(server.rule.told || {}),
			},
			...[["HOUSE", "CUT", server.offer], ["CARE-WEEK", "CARE", server.care]]
				.filter(([, , percentage]) => percentage)
				.map(([name, code, percentage]) => ({ name, title: name, auto: 1, offer: "Item Price", apply_on: "Item Code", eligible_items: [code], discount_type: "Discount Percentage", discount_percentage: percentage })),
		])
	}
	/** The code typed in the window of the till, which stays closed (as for the code of an appointment). */
	const enter = async () => {
		const wrapper = mount(CouponDialog, {
			props: {
				modelValue: true,
				subtotal: cart.subtotal,
				netTotal: cart.netTotalBeforeAdditionalDiscount,
				dueBeforeDiscount: cart.amountDueBeforeAdditionalDiscount,
				taxAmount: cart.totalTax,
				grandTotal: cart.roundedGrandTotal,
				customer: "CUST-1",
				company: "House",
				posProfile: "Till A",
				onDiscountApplied: (discount) => cart.applyDiscountToCart(discount),
			},
			global: { mocks: { __: globalThis.__ } },
		})
		const refused = await wrapper.vm.applyCode("SPRING")
		await settle()
		return refused
	}
	const sell = async (...lines) => {
		await cart.setCustomer({ name: "CUST-1", customer_name: "Somebody", customer_group: "Regulars" })
		for (const [line, quantity = 1] of lines) cart.addItem(line, quantity)
		await settle()
	}
	const cutAndCare = () => sell([article("CUT", 100)], [article("CARE", 50)])
	const lines = () => cart.invoiceItems.map((item) => [item.item_code, item.amount])
	const hold = async () => {
		await usePOSDraftsStore().saveDraftInvoice(cart.invoiceItems, cart.customer, "Till A", [], null, cart.appliedCoupon)
		await cart.clearCart()
		await settle()
		return held.at(-1)
	}
	/** The code a sale paid now would use up. */
	const codeOfTheSale = async () => {
		await sale.composable.saveDraft()
		return sale.sent.coupon_code
	}
	/** As the page opens a ticket on hold (POSSale.vue, handleLoadDraft). */
	const takeBack = async (ticket) => {
		for (const item of ticket.items) cart.addItem({ ...item, ...heldLineTerms(item), keeps_its_person: true }, item.quantity)
		cart.setCustomer(ticket.customer)
		cart.restoreLineCoupon(ticket.applied_coupon)
		cart.rebuildIncrementalCache()
		await settle()
	}

	beforeEach(() => {
		vi.useFakeTimers()
		vi.spyOn(console, "error").mockImplementation(() => {})
		setActivePinia(createPinia())
		network.listeners.clear()
		network.state.isOffline = false
		Object.assign(server, { rule: null, offer: 0, care: 0, shop: 0, asked: [] })
		said.length = held.length = 0
		Object.assign(sale, { composable: null, sent: null })
		cart = usePOSCartStore()
		cart.setPosProfile("Till A")
	})

	it("takes its 10 % off that article, and the sale says so to the server", async () => {
		rule()
		await cutAndCare()
		expect(await enter()).toBe("")

		expect(lines()).toEqual([["CUT", 90], ["CARE", 50]])
		expect(cart.grandTotal).toBe(140)
		expect(cart.additionalDiscount).toBe(0)
		expect(cart.appliedCoupon.amount).toBe(10)
		const sent = cart.formatItemsForSubmission(cart.invoiceItems)
		expect(sent.map((line) => [line.rate, line.discount_percentage, line.discount_source])).toEqual([[90, 10, "coupon"], [50, 0, ""]])
		expect(await codeOfTheSale()).toBe("SPRING")
	})

	it("on the whole sale, it still takes 10 % of everything", async () => {
		rule({ whole: true })
		await cutAndCare()
		await enter()
		expect(cart.grandTotal).toBe(135)
	})

	it("the stronger of the coupon and of the offer of the house counts, never both", async () => {
		server.offer = 5
		rule()
		await cutAndCare()
		expect(cart.grandTotal).toBe(145)
		await enter()
		expect(cart.grandTotal).toBe(140)
		// The offer is not what the line is sold at: the sale does not name it, or it would be used up
		expect(cart.formatItemsForSubmission(cart.invoiceItems)[0]).toMatchObject({ rate: 90, pricing_rules: "" })

		cart.removeDiscountFromCart()
		await settle()
		expect(cart.grandTotal).toBe(145)
	})

	it("an offer that is better stays, and the coupon is kept for another day", async () => {
		server.offer = 20
		rule()
		await cutAndCare()
		expect(await enter()).toBe("better already")
		expect(cart.grandTotal).toBe(130)
		expect(cart.appliedCoupon).toBeNull()
	})

	it("the price announced at booking stays the most she pays", async () => {
		rule()
		await sell([article("CUT", 100, { announced_price: 85 })], [article("CARE", 50)])
		expect(cart.grandTotal).toBe(135)
		await enter()
		expect(cart.grandTotal).toBe(135)
		rule({ percentage: 30 })
		await enter()
		expect(cart.grandTotal).toBe(120)
	})

	it.each([[false], [true]])("follows the cart, the network cut: %s", async (cut) => {
		rule({ codes: ["CUT", "COLOUR"] })
		await cutAndCare()
		await enter()
		network.say(cut)

		cart.updateItemQuantity("CUT", 3)
		await settle()
		expect(lines()).toEqual([["CUT", 270], ["CARE", 50]])
		cart.addItem(article("COLOUR", 200))
		await settle()
		expect(lines()).toEqual([["CUT", 270], ["CARE", 50], ["COLOUR", 180]])
		expect(cart.appliedCoupon.amount).toBe(50)
		cart.removeItem("CUT")
		cart.removeItem("COLOUR")
		await settle()
		expect(lines()).toEqual([["CARE", 50]])
		expect(cart.appliedCoupon).toBeNull()
		expect(said.join()).toContain("SPRING")
	})

	it.each([[false], [true]])("leaves when its quantity is no longer there, the network cut: %s", async (cut) => {
		rule({ min_qty: 2 })
		await sell([article("CUT", 100), 2], [article("CARE", 50)])
		await enter()
		expect(cart.grandTotal).toBe(230)
		network.say(cut)
		cart.updateItemQuantity("CUT", 1)
		await settle()
		expect(cart.grandTotal).toBe(150)
		expect(cart.appliedCoupon).toBeNull()
	})

	it("gives way to an offer that a quantity earns, without the network", async () => {
		rule()
		await cutAndCare()
		await enter()
		network.say(true)
		const three = { name: "THREE", title: "THREE", auto: 1, offer: "Item Price", apply_on: "Item Code", eligible_items: ["CUT"], discount_type: "Discount Percentage", discount_percentage: 20, min_qty: 3 }
		usePOSOffersStore().setAvailableOffers([...usePOSOffersStore().availableOffers, three])
		cart.updateItemQuantity("CUT", 2)
		await settle()
		expect(lines()).toEqual([["CUT", 180], ["CARE", 50]])
		cart.updateItemQuantity("CUT", 3)
		await settle()
		expect(lines()).toEqual([["CUT", 240], ["CARE", 50]])
		expect(cart.appliedCoupon).toBeNull()
	})

	it.each([
		["of a group", { customer_groups: ["Regulars"] }],
		["of a territory", { territories: ["Vaud"] }],
		["her alone", { customer: "CUST-1" }],
	])("kept for the customers %s, it leaves with another one, without the network", async (_whose, told) => {
		rule({ told })
		await cutAndCare()
		await cart.setCustomer({ name: "CUST-1", customer_name: "Somebody", customer_group: "Regulars", territory: "Vaud" })
		await enter()
		network.say(true)
		cart.updateItemQuantity("CUT", 2)
		await settle()
		expect(lines()).toEqual([["CUT", 180], ["CARE", 50]])
		await cart.setCustomer({ name: "CUST-2", customer_name: "A passer-by", customer_group: "Others", territory: "Bern" })
		await settle()
		expect(lines()).toEqual([["CUT", 200], ["CARE", 50]])
		expect(cart.appliedCoupon).toBeNull()
		expect(said.join()).toContain("Reserved for other customers")
	})

	it("made for an article bought with another, it stays on it without the network, and leaves with the other", async () => {
		rule({ percentage: 50, codes: ["CARE"], bought: ["CUT"], told: { only_online: 1 } })
		await cutAndCare()
		await enter()
		expect(lines()).toEqual([["CUT", 100], ["CARE", 25]])
		network.say(true)
		cart.addItem(article("COLOUR", 70))
		await settle()
		expect(lines()).toEqual([["CUT", 100], ["CARE", 25], ["COLOUR", 70]])
		cart.removeItem("CUT")
		await settle()
		expect(lines()).toEqual([["CARE", 50], ["COLOUR", 70]])
		expect(cart.appliedCoupon).toBeNull()
	})

	it.each([
		["the rest is paid after", { invoice: "INV-1", paid: 50 }],
		["the payment is given up", null],
	])("a part of the ticket paid apart does not use it up, and it comes back with the rest: %s", async (_what, paid) => {
		rule()
		await cutAndCare()
		await enter()
		const selection = usePOSSelectionStore()
		selection.enter()
		selection.toggle(cart.invoiceItems[1])
		expect(selection.begin(cart)).toBe(true)
		await settle()
		expect(lines()).toEqual([["CARE", 50]])
		expect(await codeOfTheSale()).toBeNull()
		expect(said).toEqual([])

		if (paid) await cart.clearCart()
		await selection.putBack(cart, paid)
		await settle()
		expect(lines().find(([code]) => code === "CUT")).toEqual(["CUT", 90])
		expect(await codeOfTheSale()).toBe("SPRING")
	})

	it("what was sold without the network is asked again when it is back", async () => {
		rule({ codes: ["CUT", "COLOUR"] })
		await cutAndCare()
		await enter()
		network.say(true)
		// The list the till keeps does not know the coupon: the line it holds keeps it, one added waits for the server
		usePOSOffersStore().setAvailableOffers([])
		cart.updateItemQuantity("CUT", 2)
		cart.addItem(article("COLOUR", 200))
		await settle()
		expect(lines()).toEqual([["CUT", 180], ["CARE", 50], ["COLOUR", 200]])
		network.say(false)
		await settle()
		expect(lines()).toEqual([["CUT", 180], ["CARE", 50], ["COLOUR", 180]])
	})

	it.each([[false], [true]])("comes back with a ticket on hold, the network cut: %s", async (cut) => {
		rule()
		await cutAndCare()
		await enter()
		const ticket = await hold()
		expect(cart.appliedCoupon).toBeNull()
		network.say(cut)
		await takeBack(ticket)
		expect(lines()).toEqual([["CUT", 90], ["CARE", 50]])
		expect(cart.grandTotal).toBe(140)
		expect(cart.appliedCoupon).toMatchObject({ code: "SPRING", amount: 10 })
	})

	it.each([[false], [true]])("a ticket put on hold before the update, 10 %% off everything, comes back right, the network cut: %s", async (cut) => {
		rule()
		await cutAndCare()
		const ticket = {
			items: JSON.parse(JSON.stringify(cart.invoiceItems)),
			customer: "CUST-1",
			applied_coupon: { name: "SPRING", code: "SPRING", percentage: 10, amount: 15, base_amount: 150, apply_on: "Grand Total", coupon: { coupon_code: "SPRING", discount_type: "Percentage", discount_percentage: 10, pricing_rule: "RULE" } },
		}
		await cart.clearCart()
		network.say(cut)
		await takeBack(ticket)
		expect(cart.grandTotal).toBe(140)
		expect(cart.additionalDiscount).toBe(0)
	})

	it("a line the shop takes its share off is left to the shop", async () => {
		Object.assign(server, { shop: 20, care: 10 })
		rule()
		await cutAndCare()
		expect(lines()).toEqual([["CUT", 80], ["CARE", 45]])
		expect(await enter()).toBe("better already")
		expect(cart.grandTotal).toBe(125)
	})

	it("and a share the shop gives after the coupon takes its place", async () => {
		server.care = 10
		rule()
		await cutAndCare()
		await enter()
		expect(lines()).toEqual([["CUT", 90], ["CARE", 45]])
		server.shop = 20
		cart.forceRefreshOffers()
		await settle()
		expect(lines()).toEqual([["CUT", 80], ["CARE", 45]])
		expect(cart.appliedCoupon).toBeNull()
	})

	it.each([
		["a stronger one is the line's, and the coupon is kept for another day", 50, 100, null],
		["a weaker one gives way to the coupon", 5, 140, "SPRING"],
	])("a discount the cashier types on its line: %s", async (_what, typed, total, code) => {
		rule()
		await cutAndCare()
		await enter()
		await cart.updateItemDetails("CUT", { quantity: 1, discount_percentage: typed, discount_amount: 0, discount_source: "manual_discount" })
		await settle()
		expect(cart.grandTotal).toBe(total)
		expect(cart.appliedCoupon?.code ?? null).toBe(code)
	})

	it("a line that earns an article keeps it, and the coupon takes the others", async () => {
		rule({ codes: ["CUT", "COLOUR"] })
		await sell([article("CUT", 100)], [article("COLOUR", 200)])
		cart.appliedOffers = [{ code: "GIFT", offer: { name: "GIFT", offer: "Give Product", apply_on: "Item Code", eligible_items: ["CUT"], free_item: "CARE", free_qty: 1 } }]
		await enter()
		expect(lines()).toEqual([["CUT", 100], ["COLOUR", 180]])
	})
})
