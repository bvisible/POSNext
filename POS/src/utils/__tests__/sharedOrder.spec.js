//// Neoffice — added file (no upstream equivalent). A table's order has several hands on it (24.12.2026): what the till says of the order it read, so that the server joins this waiter's
//// changes to what the others did instead of putting the whole order back as this cart has it.
import { describe, expect, it } from "vitest"
import {
	asATry,
	changedSinceRead,
	isOrderChangedError,
	isOrderClosedError,
	nameTheLines,
	newRowName,
	othersChanged,
	othersChangedAfterThePayment,
	readingOfTheSaved,
	rowsRead,
} from "../sharedOrder"

describe("the name a line gives itself", () => {
	it("is one the server accepts, and never the same twice", () => {
		const names = Array.from({ length: 200 }, newRowName)

		for (const name of names) expect(name).toMatch(/^[a-z0-9]{12}$/)
		expect(new Set(names).size).toBe(200)
	})

	it("is given once: a line sent a second time keeps its name, a line of the order keeps its row", () => {
		const lines = [{ item_code: "soup", order_rows: ["r1"] }, { item_code: "cola" }]

		nameTheLines(lines)
		const [, [own]] = lines.map((line) => line.order_rows)
		nameTheLines(lines)

		expect(lines[0].order_rows).toEqual(["r1"])
		expect(lines[1].order_rows).toEqual([own])
	})
})

describe("what the till read of an order", () => {
	it("is the quantity of each of its rows", () => {
		const order = { joined_by_row: 1, items: [{ name: "r1", qty: 2 }, { name: "r2", qty: 0.5 }] }

		expect(rowsRead(order)).toEqual({ r1: 2, r2: 0.5 })
	})

	it("is no row, and still a reading, for a table that has no order yet", () => {
		expect(rowsRead({ joined_by_row: 1, items: [] })).toEqual({})
	})

	it("is nothing when the server does not join by row, so that the till saves as it always did", () => {
		expect(rowsRead({ items: [{ name: "r1", qty: 2 }] })).toBeNull()
		expect(rowsRead({ joined_by_row: 1, items: [{ qty: 2 }] })).toBeNull()
		expect(rowsRead(null)).toBeNull()
	})

	it("is what the cart wrote, after a save the cart goes on from", () => {
		const saved = {
			customer: "Dupont",
			restaurant_covers: 4,
			items: [
				{ qty: 3, order_rows: ["r1", "r2"] },
				{ qty: 1, order_rows: ["own1own1own1"] },
			],
			read_order: { rows: { r1: 1, r2: 1 }, customer: "Walk-in", restaurant_table: "T1", restaurant_note: 1, restaurant_covers: 2, restaurant_beeper: null },
		}

		expect(readingOfTheSaved(saved)).toEqual({
			rows: { r1: 3, r2: 0, own1own1own1: 1 },
			customer: "Dupont",
			restaurant_table: "T1",
			restaurant_note: 1,
			restaurant_covers: 4,
			restaurant_beeper: null,
		})
	})
})

describe("a save nobody answered", () => {
	const save = (send_id, qty, more = {}) => ({
		send_id,
		customer: "Dupont",
		items: [{ qty, order_rows: ["r1"] }],
		read_order: { rows: { r1: 1 }, customer: "Dupont", restaurant_table: "T1", restaurant_note: 1, ...more },
	})
	const wrote = (qty) => ({ rows: { r1: qty }, customer: "Dupont", restaurant_table: "T1", restaurant_note: 1 })

	it("is named by its send, with the order as it had made it: not what it had read itself, nor that a card was charged", () => {
		expect(asATry(save("a:s1", 2, { tries: [asATry(save("z:s1", 9))], charged: 1 }))).toEqual({ send_id: "a:s1", ...wrote(2) })
	})

	it("is no longer named once it is answered, nor the ones before it; one made since still is", () => {
		const [first, second, third] = [save("a:s1", 2), save("b:s1", 3), save("c:s1", 4)]
		const tries = [first, second, third].map(asATry)

		expect(readingOfTheSaved(second, tries)).toEqual({ ...wrote(3), tries: [asATry(third)] })
		expect(readingOfTheSaved(third, tries)).toEqual(wrote(4))
		// A payment comes after all of them, and is no send
		expect(readingOfTheSaved({ ...save(undefined, 5), read_order: { ...first.read_order, tries, charged: 1 } }, tries)).toEqual(wrote(5))
	})
})

describe("what others did since the order was read", () => {
	const say = (text, args = []) => args.reduce((said, arg, at) => said.replace(`{${at}}`, arg), text)
	const cart = { orderRead: { rows: { r1: 1 } }, invoiceItems: [{ item_code: "soup", item_name: "Soup", order_rows: ["r1"] }], guestPaidAmount: 0 }
	const soup = { name: "r1", item_code: "soup", item_name: "Soup", qty: 1 }
	const order = (items, more = {}) => ({ joined_by_row: 1, items, ...more })

	it("is a dish more, a dish less, or a payment of the guests", () => {
		expect(changedSinceRead(cart, order([soup, { name: "r2", item_code: "fries", item_name: "Fries", qty: 2 }]), say)).toBe("Changed at another device meanwhile. Added: 2 × Fries.")
		expect(changedSinceRead(cart, order([]), say)).toBe("Changed at another device meanwhile. Taken off: 1 × Soup.")
		expect(changedSinceRead(cart, order([soup], { paid_amount: 4 }), say)).toBe("A guest has paid a part of this bill meanwhile.")
	})

	it("is nothing when nobody touched it: a row left at zero is no dish", () => {
		expect(changedSinceRead(cart, order([soup, { name: "r2", item_code: "soup", item_name: "Soup", qty: 0 }]), say)).toBe("")
	})

	it("is not guessed when the site does not say its rows, nor for a cart that has read nothing", () => {
		expect(changedSinceRead(cart, { items: [] }, say)).toBe("")
		expect(changedSinceRead({ ...cart, orderRead: null }, order([]), say)).toBe("")
	})
})

describe("what the waiter is told", () => {
	const __ = (text, args = []) => text.replace(/\{(\d)\}/g, (_all, index) => args[index])

	it("names the dishes another device added or took off", () => {
		const answer = {
			changed_elsewhere: {
				added: [{ item_name: "Penne", qty: 2 }, { item_name: "Tart", qty: 0.5 }],
				removed: [{ item_name: "Soup", qty: 1 }],
			},
		}

		expect(othersChanged(answer, __)).toBe("Changed at another device meanwhile. Added: 2 × Penne, 0.5 × Tart. Taken off: 1 × Soup.")
	})

	it("is nothing when nobody else touched the order", () => {
		expect(othersChanged({ name: "INV-1" }, __)).toBe("")
		expect(othersChanged({ changed_elsewhere: { added: [], removed: [] } }, __)).toBe("")
		expect(othersChanged(undefined, __)).toBe("")
	})

	it("says of a bill already charged what is still to be paid on the table, and what was paid though it was taken off", () => {
		const answer = {
			changed_elsewhere: { added: [{ item_name: "Coffee", qty: 1 }], removed: [{ item_name: "Soup", qty: 2 }], note: 2 },
		}

		expect(othersChangedAfterThePayment(answer, __)).toBe(
			"Ordered at another device after this bill was paid, still to be paid on the table (.1): 1 × Coffee. Taken off at another device after this bill was paid: 2 × Soup.",
		)
		expect(othersChangedAfterThePayment({ name: "INV-1" }, __)).toBe("")
	})

	it("tells an order closed meanwhile from one that changed", () => {
		expect(isOrderClosedError({ exc_type: "OrderNoLongerOpenError" })).toBe(true)
		expect(isOrderClosedError({ exc_type: "OrderChangedError" })).toBe(false)
		expect(isOrderChangedError({ exc_type: "OrderChangedError" })).toBe(true)
		expect(isOrderChangedError(new Error("cut"))).toBe(false)
	})
})
