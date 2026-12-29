/**
 * //// Neoffice — added file (no upstream equivalent). The order kept on the device (utils/offline/ordersToSend.js) comes back in the cart as the waiter had validated it (24.12.2026).
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s) => s
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => true, getCachedItem: vi.fn() }))

const { usePOSCartStore } = await import("../posCart")
const { linesNotSaved } = await import("@/utils/changedSentLines")
const { linesNotSentYet } = await import("@/utils/removedSentLines")

const TABLE = { name: "t4", table_name: "T4" }
const SOUP = { item_code: "soup", item_name: "Soup", rate: 12, uom: "Unit", kds_status: "Ready", stored_rows: ["row1"], service_family: "Starter" }
const COLA = { item_code: "cola", item_name: "Cola", rate: 4, uom: "Unit", posa_special_instructions: "No ice" }

let cart
beforeEach(async () => {
	setActivePinia(createPinia())
	cart = usePOSCartStore()
	await cart.clearCart()
})

/** T4 as the waiter validates it: its soup at the kitchen, a cola he has just added. */
function validated() {
	cart.setRestaurantTable(TABLE)
	cart.setRestaurantNote(2)
	cart.setRestaurantCovers(3)
	cart.setRestaurantBeeper(7)
	cart.setCustomer({ name: "CUST-1", customer_name: "Dupont" })
	cart.addItem({ ...SOUP }, 2)
	cart.$patch({ currentDraftId: "SINV-1", guestPaidAmount: 5 })
	cart.rememberSentLines()
	cart.rememberTheOrderRead({ joined_by_row: 1, items: [{ name: "row1", qty: 2 }], covers: 3, beeper: 7 })
	cart.addItem({ ...COLA }, 1)
	for (const line of cart.invoiceItems) line.kds_status ||= "Pending"
	return { key: "t4:2", at: 5, payload: {}, cart: cart.copyOfTheOrder() }
}
const shown = () => cart.invoiceItems.map((line) => [line.item_code, line.quantity, line.kds_status, line.posa_special_instructions || ""])
const payload = () => cart.buildOfferEvaluationPayload({ name: "Till" }, { sharedOrder: true })

describe("an order given back", () => {
	it("is the one that was validated: its lines, its draft, its people, what was read of it", async () => {
		const order = validated()
		const before = { shown: shown(), payload: payload() }
		await cart.clearCart()

		await cart.giveTheOrderBack(structuredClone(order), TABLE)

		expect(shown()).toEqual(before.shown)
		// The names of the lines too: the same line sent twice is one line
		expect(payload()).toEqual(before.payload)
		expect(cart.restaurantTable).toMatchObject(TABLE)
		expect(cart).toMatchObject({ currentDraftId: "SINV-1", restaurantNote: 2, restaurantCovers: 3, restaurantBeeper: 7, guestPaidAmount: 5, subtotal: 28 })
		expect(cart.customer).toMatchObject({ name: "CUST-1" })
	})

	it("is a copy: what is typed afterwards is not on the device", () => {
		const order = validated()
		cart.addItem({ ...COLA, item_code: "tart", item_name: "Tart" }, 1)

		expect(order.cart.lines).toHaveLength(2)
	})

	it("holds the lines that were validated, not one that was still to be", () => {
		cart.setRestaurantTable(TABLE)
		cart.addItem({ ...SOUP }, 1)
		cart.addItem({ ...COLA }, 1)

		const copy = cart.copyOfTheOrder((lines) => lines.filter((line) => line.kds_status))

		expect(copy.lines.map((line) => line.item_code)).toEqual(["soup"])
	})

	it("counts as validated: only what the waiter does from there on would be lost, and the whole of it is still to be saved", async () => {
		const order = validated()
		await cart.giveTheOrderBack(structuredClone(order), TABLE)

		expect(linesNotSentYet(cart.invoiceItems)).toEqual([])
		expect(cart.removedSentLines).toEqual([])
		expect(cart.changedSentLines).toEqual([])
		expect(linesNotSaved(cart)).toHaveLength(2)

		cart.addItem({ item_code: "tart", item_name: "Tart", rate: 9, uom: "Unit" }, 1)
		expect(linesNotSentYet(cart.invoiceItems).map((line) => line.item_code)).toEqual(["tart"])

		cart.removeItem(cart.invoiceItems.find((line) => line.item_code === "cola"))
		expect(cart.removedSentLines.map((dish) => dish.item_code)).toEqual(["cola"])
	})

	it("is said to wait on the device until the cart is cleared", async () => {
		const order = validated()
		expect(cart.keptOrder).toBeNull()

		await cart.giveTheOrderBack(order, TABLE)
		expect(cart.keptOrder).toMatchObject({ key: "t4:2", at: 5 })

		await cart.clearCart()
		expect(cart.keptOrder).toBeNull()
	})

	it("has the coupon it was validated with, and the sale names it (29.12.2026)", async () => {
		cart.setRestaurantTable(TABLE)
		cart.addItem({ ...SOUP }, 1)
		cart.applyDiscountToCart({ name: "Ten", code: "TEN", amount: 1.2, percentage: 0, base_amount: 12, coupon: { coupon_code: "TEN" } })
		const order = { key: "t4:1", at: 5, payload: {}, cart: cart.copyOfTheOrder() }
		await cart.clearCart()
		expect(cart.couponCode).toBeNull()

		await cart.giveTheOrderBack(structuredClone(order), TABLE)

		expect(cart).toMatchObject({ couponCode: "TEN", additionalDiscount: 1.2 })
	})

	it("a takeaway comes back as a takeaway", async () => {
		cart.$patch({ isTakeaway: true, takeawayNumber: "T-12" })
		cart.addItem({ ...COLA, kds_status: "Pending" }, 1)
		const order = { key: "takeaway:x", takeaway: "x", at: 5, payload: {}, cart: cart.copyOfTheOrder() }
		await cart.clearCart()

		await cart.giveTheOrderBack(order, null)

		expect(cart.isTakeaway).toBe(true)
		expect(cart.takeawayNumber).toBe("T-12")
		expect(cart.restaurantTable).toBeNull()
	})
})

describe("a save of the order that may never be answered", () => {
	it("is named by the next one, also once the order is given back by the device", async () => {
		const order = validated()
		const first = { ...payload(), send_id: "a:s1" }
		cart.rememberTheSend(first)
		const copy = cart.copyOfTheOrder()
		await cart.clearCart()

		await cart.giveTheOrderBack({ ...order, cart: copy }, TABLE)

		const cola = first.items[1].order_rows[0]
		expect(payload().read_order).toMatchObject({ rows: { row1: 2 }, tries: [{ send_id: "a:s1", rows: { row1: 2, [cola]: 1 }, restaurant_table: "t4" }] })
	})

	it("is not named for ever: the site takes so many of them and no more", () => {
		validated()

		for (let at = 0; at < 130; at++) cart.rememberTheSend({ ...payload(), send_id: `${at}:s1` })

		const tries = payload().read_order.tries
		expect(tries).toHaveLength(100)
		expect(tries.at(-1).send_id).toBe("129:s1")
	})

	it("is said by the save of a table alone: another cart replaces its order, as it always did", () => {
		cart.addItem({ ...COLA }, 1)

		cart.rememberTheSend({ ...payload(), send_id: "a:s1" })

		expect(payload()).not.toHaveProperty("read_order")
	})

	it("answered while the waiter had validated again, leaves the second one named: nobody has heard of it yet", () => {
		validated()
		const first = { ...payload(), send_id: "a:s1" }
		cart.rememberTheSend(first)
		cart.addItem({ item_code: "tart", item_name: "Tart", rate: 9, uom: "Unit" }, 1)
		cart.rememberTheSend({ ...payload(), send_id: "b:s1" })

		cart.theKeptOrderHasLeft(first, { name: "SINV-1" })

		expect(payload().read_order.tries.map((one) => one.send_id)).toEqual(["b:s1"])
	})
})

describe("an order that leaves by itself while the waiter goes on with it", () => {
	it("is one the server has: its draft, its rows; the dish added meanwhile is still to be validated", async () => {
		cart.setRestaurantTable(TABLE)
		cart.rememberTheOrderRead({ joined_by_row: 1, items: [] })
		cart.addItem({ ...COLA, kds_status: "Pending" }, 1)
		const order = { key: "t4:1", at: 5, payload: payload(), cart: cart.copyOfTheOrder() }
		await cart.giveTheOrderBack(structuredClone(order), TABLE)
		cart.addItem({ item_code: "tart", item_name: "Tart", rate: 9, uom: "Unit" }, 1)

		cart.theKeptOrderHasLeft(order.payload, { name: "SINV-9" })

		expect(cart.keptOrder).toBeNull()
		expect(cart.currentDraftId).toBe("SINV-9")
		expect(linesNotSaved(cart).map((line) => line.item_code)).toEqual(["tart"])
		const [cola] = cart.invoiceItems
		expect(payload().read_order.rows).toEqual({ [cola.order_rows[0]]: 1 })
	})
})

describe("an order emptied without the network that leaves while the waiter goes on at its table", () => {
	it("is cancelled: what he orders now is a new one", async () => {
		await cart.giveTheOrderBack(validated(), TABLE)
		cart.$patch({ currentDraftId: "SINV-1" })
		const emptied = { ...payload(), items: [] }
		cart.addItem({ item_code: "tart", item_name: "Tart", rate: 9, uom: "Unit" }, 1)

		cart.theKeptOrderHasLeft(emptied, { cancelled: true })

		expect(cart.currentDraftId).toBeNull()
		expect(payload().read_order.rows).toEqual({})
	})
})

describe("an order that was paid at another device", () => {
	it("leaves the waiter with the dishes he had added, a course held back too, to validate again", async () => {
		await cart.giveTheOrderBack(validated(), TABLE)
		cart.addItem({ item_code: "tart", item_name: "Tart", rate: 9, uom: "Unit", kds_status: "Waiting" }, 1)

		cart.theOrderIsClosed()

		expect(linesNotSentYet(cart.invoiceItems).map((line) => line.item_code)).toEqual(["cola", "tart"])
	})
})
