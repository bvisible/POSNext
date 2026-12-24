/**
 * //// Neoffice — added file (no upstream equivalent). The bill of a table is read again when Pay is pressed (24.12.2026): the table may have been open on this pad for ten minutes, and
 * //// another waiter has added a coffee since. The guest is shown the right bill before any money moves; without an answer the window opens all the same.
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const server = vi.hoisted(() => {
	globalThis.__ = (text, args = []) => text.replace(/\{(\d)\}/g, (_all, index) => args[index])
	return { answer: null, asked: [], never: false, fails: false }
})
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn((method, args) => {
		server.asked.push([method, args])
		if (server.never) return new Promise(() => {})
		return server.fails ? Promise.reject(new Error("cut")) : Promise.resolve(server.answer)
	}),
}))

vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))

const { useBillCheck } = await import("../useBillCheck")

const order = (items, more = {}) => ({ name: "SINV-1", joined_by_row: 1, note: 1, notes: [{ note: 1, name: "SINV-1" }], items, ...more })
const soup = { name: "r1", item_code: "soup", item_name: "Soup", qty: 1 }
const cola = { name: "r2", item_code: "cola", item_name: "Cola", qty: 2 }

let cart, said, openTable, saveChanges, orderGone, check
beforeEach(() => {
	Object.assign(server, { answer: order([soup, cola]), asked: [], never: false, fails: false })
	cart = {
		restaurantTable: { name: "t1" },
		restaurantNote: 1,
		restaurantNotes: [{ note: 1, name: "SINV-1" }],
		currentDraftId: "SINV-1",
		guestPaidAmount: 0,
		orderRead: { rows: { r1: 1, r2: 2 }, restaurant_table: "t1" },
		invoiceItems: [
			{ item_code: "soup", item_name: "Soup", quantity: 1, kds_status: "Pending", order_rows: ["r1"] },
			{ item_code: "cola", item_name: "Cola", quantity: 2, kds_status: "Pending", order_rows: ["r2"] },
		],
		changedSentLines: [],
		removedSentLines: [],
		addItem: vi.fn(),
		corrects: vi.fn(),
	}
	said = []
	openTable = vi.fn(async () => true)
	saveChanges = vi.fn(async () => true)
	orderGone = vi.fn(async () => {})
	check = useBillCheck({ cartStore: cart, openTable, saveChanges, orderGone, say: (text) => said.push(text), waitAtMost: 30 }).checkTheBill
})

describe("the bill of a table when Pay is pressed", () => {
	it("is left as it is when nobody touched the order", async () => {
		expect(await check()).toBe("same")

		expect(server.asked).toEqual([["pos_next.api.restaurant.get_table_order", { table_name: "t1" }]])
		expect(openTable).not.toHaveBeenCalled()
		expect(said).toEqual([])
	})

	it("is read again, and the waiter told, when another device added or took off a dish", async () => {
		server.answer = order([{ ...cola, qty: 1 }, { name: "r3", item_code: "coffee", item_name: "Coffee", qty: 1 }])

		expect(await check()).toBe("changed")

		expect(openTable).toHaveBeenCalledExactlyOnceWith({ name: "t1" }, { stillCorrects: true })
		expect(said).toEqual(["Changed at another device meanwhile. Added: 1 × Coffee. Taken off: 1 × Soup, 1 × Cola."])
		expect(saveChanges).not.toHaveBeenCalled()
	})

	it("keeps the dishes the waiter has not sent yet when it is read again", async () => {
		cart.invoiceItems.push({ item_code: "cake", item_name: "Cake", quantity: 3 })
		server.answer = order([soup, { ...cola, qty: 3 }])

		expect(await check()).toBe("changed")

		expect(cart.addItem.mock.calls.map(([item, qty]) => [item.item_code, qty])).toEqual([["cake", 3]])
	})

	it("saves an option given after the dish was sent before it is read again, or the reading would drop it", async () => {
		cart.changedSentLines = [cart.invoiceItems[1]]
		server.answer = order([{ ...soup, qty: 2 }, cola])
		saveChanges.mockImplementation(async () => {
			expect(openTable).not.toHaveBeenCalled()
			// The save empties the cart
			Object.assign(cart, { restaurantTable: null, currentDraftId: null, invoiceItems: [], orderRead: null })
			return true
		})

		expect(await check()).toBe("changed")

		expect(saveChanges).toHaveBeenCalledTimes(1)
		expect(openTable).toHaveBeenCalledExactlyOnceWith({ name: "t1" }, { stillCorrects: true })
	})

	it("is not paid when it could not be read again: what the others did is said, and the waiter presses Pay again", async () => {
		server.answer = order([soup])
		openTable.mockResolvedValue(false)
		expect(await check()).toBe("gone")
		expect(said).toHaveLength(1)

		cart.removedSentLines = [soup]
		saveChanges.mockResolvedValue(false)
		expect(await check()).toBe("gone")
		expect(openTable).toHaveBeenCalledTimes(1)
	})

	it("lets go of the sale it corrected when it was saved and could not be read again: the next bill is another one", async () => {
		server.answer = order([soup])
		openTable.mockResolvedValue(false)
		await check()
		expect(cart.corrects).not.toHaveBeenCalled()

		cart.removedSentLines = [soup]
		saveChanges.mockImplementation(async () => {
			Object.assign(cart, { restaurantTable: null, currentDraftId: null, invoiceItems: [], orderRead: null })
			return true
		})
		await check()

		expect(cart.corrects).toHaveBeenCalledExactlyOnceWith(null)
	})

	it("is read again when a guest paid a part of it from his phone", async () => {
		server.answer = order([soup, cola], { paid_amount: 12.5 })

		expect(await check()).toBe("changed")

		expect(openTable).toHaveBeenCalledTimes(1)
		expect(said).toEqual(["A guest has paid a part of this bill meanwhile."])
	})

	it("is not opened when the order was paid, cancelled or moved at another device", async () => {
		// A paid order comes back under its name, and is no open group of the table any more
		server.answer = order([soup, cola], { notes: [] })
		expect(await check()).toBe("gone")

		server.answer = order([], { name: null, notes: [] })
		expect(await check()).toBe("gone")

		server.answer = null
		expect(await check()).toBe("gone")

		expect(orderGone).toHaveBeenCalledTimes(3)
		expect(openTable).not.toHaveBeenCalled()
	})

	it("asks for the group in front of the waiter", async () => {
		cart.restaurantNote = 2
		server.answer = order([soup, cola], { note: 2, notes: [{ note: 1, name: "SINV-0" }, { note: 2, name: "SINV-1" }] })

		expect(await check()).toBe("same")
		expect(server.asked[0][1]).toEqual({ table_name: "t1", note: 2 })
	})

	it("does not hold the waiter up: without an answer the window opens, and the payment is checked when it is saved", async () => {
		server.never = true
		expect(await check()).toBe("same")

		server.never = false
		server.fails = true
		expect(await check()).toBe("same")
		expect(said).toEqual([])
	})

	it("asks nothing for a sale that is no table's, a table with no order yet, or a server that does not join by row", async () => {
		cart.orderRead = null
		expect(await check()).toBe("same")

		cart.orderRead = { rows: {} }
		cart.currentDraftId = null
		expect(await check()).toBe("same")

		expect(server.asked).toEqual([])
	})
})
