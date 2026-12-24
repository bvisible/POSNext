//// Neoffice — added file (no upstream equivalent). A table's order has several hands on it (24.12.2026): what the till says of the order it read, so that the server joins this waiter's
//// changes to what the others did instead of putting the whole order back as this cart has it.
import { describe, expect, it } from "vitest"
import {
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
