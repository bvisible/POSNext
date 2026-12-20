/**
 * @vitest-environment jsdom
 */
//// Neoffice — added file (no upstream equivalent). The store of « pay a part of the ticket » (stores/posSelection.js) against a cart that does what the
//// real one does with its lines: nothing ticked pays nothing apart, ticking cuts the cart to the ticked lines, and the rest comes back after the payment
//// (or when it is given up), on the customer of the ticket.
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { restLeftOnTheDevice, usePOSSelectionStore } from "../posSelection"

const line = (over = {}) => ({ item_code: "A", item_name: "A", uom: "Nos", quantity: 1, rate: 10, amount: 10, ...over })

// A cart with the three calls the store makes: remove a line, set a quantity, add a line (which joins an existing line of the same item)
function fakeCart(rows, customer = { name: "CUST-1" }) {
	const cart = {
		invoiceItems: rows,
		customer,
		removeItem: vi.fn((row) => cart.invoiceItems.splice(cart.invoiceItems.indexOf(row), 1)),
		updateItemQuantity: vi.fn((code, quantity, uom, row) => {
			row.quantity = quantity
		}),
		addItem: vi.fn((item, quantity) => {
			const same = cart.invoiceItems.find((r) => r.item_code === item.item_code && r.uom === item.uom)
			if (same) same.quantity += quantity
			else cart.invoiceItems.push({ ...item, quantity })
		}),
		setCustomer: vi.fn(async (c) => {
			cart.customer = c
		}),
		rebuildIncrementalCache: vi.fn(),
		forceRefreshOffers: vi.fn(),
	}
	return cart
}

const ticket = () => [
	line({ item_code: "A", quantity: 3, amount: 30 }),
	line({ item_code: "B", quantity: 1, amount: 47.5 }),
	line({ item_code: "C", quantity: 2, amount: 13 }),
]

beforeEach(() => {
	setActivePinia(createPinia())
	localStorage.clear()
})

describe("the circles", () => {
	it("a line is ticked whole, ticked again it lets go, and the stepper divides it", () => {
		const s = usePOSSelectionStore()
		const rows = ticket()
		s.enter()
		s.toggle(rows[0])
		expect(s.pickedOf(rows[0])).toBe(3)
		s.step(rows[0], -1)
		expect(s.pickedOf(rows[0])).toBe(2)
		s.step(rows[0], -1)
		s.step(rows[0], -1)
		expect(s.isPicked(rows[0])).toBe(false)
		s.toggle(rows[0])
		s.toggle(rows[0])
		expect(s.isPicked(rows[0])).toBe(false)
	})

	it("a gift cannot be ticked", () => {
		const s = usePOSSelectionStore()
		const gift = line({ item_code: "G", is_free_item: 1 })
		s.toggle(gift)
		expect(s.isPicked(gift)).toBe(false)
	})

	it("says what the selection is worth, and « untick all » empties it", () => {
		const s = usePOSSelectionStore()
		const rows = ticket()
		s.toggle(rows[1])
		s.toggle(rows[0])
		s.step(rows[0], -1)
		s.step(rows[0], -1)
		expect(s.figures(rows)).toMatchObject({ picked: 57.5, total: 90.5, rest: 33 })
		s.untickAll()
		expect(s.hasSelection(rows)).toBe(false)
	})
})

describe("cutting the ticket", () => {
	it("with nothing ticked it changes nothing: the whole ticket is paid as always", () => {
		const s = usePOSSelectionStore()
		const cart = fakeCart(ticket())
		expect(s.begin(cart)).toBe(false)
		expect(cart.invoiceItems).toHaveLength(3)
		expect(s.hasStash).toBe(false)
	})

	it("leaves the cart with the ticked lines and keeps the rest aside, on the device too", () => {
		const s = usePOSSelectionStore()
		const rows = ticket()
		const cart = fakeCart(rows)
		s.enter()
		s.toggle(rows[0])
		s.step(rows[0], -1) // two of the three units of A
		s.toggle(rows[1]) // all of B
		expect(s.begin(cart)).toBe(true)
		expect(cart.invoiceItems.map((r) => [r.item_code, r.quantity])).toEqual([["A", 2], ["B", 1]])
		expect(s.stash.stays.map((x) => [x.row.item_code, x.quantity])).toEqual([["A", 1], ["C", 2]])
		expect(restLeftOnTheDevice().stays).toHaveLength(2)
		expect(s.active).toBe(false)
	})
})

describe("after the payment", () => {
	it("puts the rest on the empty cart, on the customer of the ticket, and says what was paid", async () => {
		const s = usePOSSelectionStore()
		const rows = ticket()
		const cart = fakeCart(rows, { name: "CUST-7" })
		s.toggle(rows[1])
		s.begin(cart)
		// the sale is booked: the cart is emptied and the till goes back to its default customer
		cart.invoiceItems.length = 0
		cart.customer = { name: "CUST-DEFAULT" }
		await s.putBack(cart, { invoice: "INV-1", paid: 47.5 })
		expect(cart.invoiceItems.map((r) => [r.item_code, r.quantity])).toEqual([["A", 3], ["C", 2]])
		expect(cart.customer.name).toBe("CUST-7")
		expect(s.notice).toEqual({ paid: 47.5, rest: 43, invoice: "INV-1" })
		expect(s.hasStash).toBe(false)
		expect(restLeftOnTheDevice()).toBe(null)
		expect(cart.forceRefreshOffers).toHaveBeenCalled()
	})

	it("given up, the rest joins the ticked lines again and the ticket is whole", async () => {
		const s = usePOSSelectionStore()
		const rows = ticket()
		const cart = fakeCart(rows)
		s.toggle(rows[0])
		s.step(rows[0], -1)
		s.begin(cart) // two of A stay in the cart
		await s.putBack(cart)
		const whole = Object.fromEntries(cart.invoiceItems.map((r) => [r.item_code, r.quantity]))
		expect(whole).toEqual({ A: 3, B: 1, C: 2 })
		expect(s.notice).toBe(null)
	})

	it("with nothing set aside, there is nothing to put back", async () => {
		const s = usePOSSelectionStore()
		const cart = fakeCart(ticket())
		await s.putBack(cart)
		expect(cart.addItem).not.toHaveBeenCalled()
	})
})

describe("when the payment is handed over twice (a double click on « Collect »)", () => {
	it("only the first hand-over starts the sale, so only the first may give it up again", async () => {
		const s = usePOSSelectionStore()
		const rows = ticket()
		const cart = fakeCart(rows)
		s.toggle(rows[1])
		s.begin(cart)
		expect(s.startSale()).toBe(true)
		// the second hand-over of the same click pair: the sale is already on its way, it changes nothing
		expect(s.startSale()).toBe(false)
		expect(s.settling).toBe(true)
		// a second hand-over that is refused must not put the rest back under the first one
		expect(s.hasStash).toBe(true)
		expect(cart.addItem).not.toHaveBeenCalled()
	})

	it("with no selection there is no sale of a part to start", () => {
		const s = usePOSSelectionStore()
		expect(s.startSale()).toBe(false)
		expect(s.settling).toBe(false)
	})

	it("a sale that did not start after all makes the closing of the window a cancel again", () => {
		const s = usePOSSelectionStore()
		const rows = ticket()
		s.toggle(rows[1])
		s.begin(fakeCart(rows))
		expect(s.startSale()).toBe(true)
		s.giveUpSale()
		expect(s.settling).toBe(false)
		expect(s.startSale()).toBe(true)
	})
})

describe("a reload in the middle of the payment", () => {
	it("keeps the customer whole and what was being paid, and gives the rest back to that customer", async () => {
		const s = usePOSSelectionStore()
		const rows = ticket()
		const cart = fakeCart(rows, { name: "CUST-7", customer_name: "Cliente Sept" })
		s.toggle(rows[1]) // B, 47.50
		s.begin(cart)
		const saved = restLeftOnTheDevice()
		expect(saved.part).toBe(47.5)
		expect(saved.customer).toEqual({ name: "CUST-7", customer_name: "Cliente Sept" })
		// the page is reloaded: a new store, an empty cart on the default customer
		setActivePinia(createPinia())
		const again = usePOSSelectionStore()
		const fresh = fakeCart([], { name: "CUST-DEFAULT" })
		expect(await again.recover(fresh)).toBe(true)
		expect(fresh.invoiceItems.map((r) => [r.item_code, r.quantity])).toEqual([["A", 3], ["C", 2]])
		expect(fresh.customer.name).toBe("CUST-7")
	})
})
