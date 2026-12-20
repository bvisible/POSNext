//// Neoffice — added file (no upstream equivalent). The rules of paying a part of a ticket (utils/selectionPayment.js): ticking a line takes it
//// whole, the stepper divides a quantity, nothing ticked means the whole ticket is paid as always, and what is not ticked stays on the ticket.
import { describe, expect, it } from "vitest"
import {
	canTakeAPart,
	hasASelection,
	isPickable,
	quantitiesOf,
	selectionFigures,
	stepQuantity,
	whatIsPaidNow,
	whatStaysOnTheTicket,
} from "../selectionPayment"

const line = (over = {}) => ({ item_code: "A", item_name: "A", uom: "Nos", quantity: 1, rate: 10, amount: 10, ...over })
const ticket = () => [
	line({ item_code: "A", quantity: 3, amount: 30 }),
	line({ item_code: "B", quantity: 1, amount: 47.5 }),
	line({ item_code: "C", quantity: 2, amount: 13 }),
]
const picks = (map) => (row) => map[row.item_code] || 0

describe("which lines can be ticked", () => {
	it("an ordinary line can; a gift, an offered row, a menu line and a package line cannot", () => {
		expect(isPickable(line())).toBe(true)
		expect(isPickable(line({ is_free_item: 1 }))).toBe(false)
		expect(isPickable(line({ posa_is_offered: 1 }))).toBe(false)
		expect(isPickable(line({ menu_group: "g1" }))).toBe(false)
		expect(isPickable(line({ customer_package: "PKG-1" }))).toBe(false)
		// a dish held back at a table has not been ordered: it is not paid before it goes
		expect(isPickable(line({ kds_status: "Waiting" }))).toBe(false)
		expect(isPickable(line({ kds_status: "Delivered" }))).toBe(true)
		expect(isPickable(line({ kds_status: "Preparing" }))).toBe(true)
		expect(isPickable(null)).toBe(false)
		expect(isPickable(line({ quantity: 0 }))).toBe(false)
	})

	it("a quantity can be divided, except a line with serial numbers and a quantity of one", () => {
		expect(canTakeAPart(line({ quantity: 3 }))).toBe(true)
		expect(canTakeAPart(line({ quantity: 1 }))).toBe(false)
		expect(canTakeAPart(line({ quantity: 3, has_serial_no: 1 }))).toBe(false)
	})
})

describe("the stepper", () => {
	it("walks a unit at a time and ends on the whole line, a fraction included", () => {
		expect(quantitiesOf(line({ quantity: 3 }))).toEqual([1, 2, 3])
		expect(quantitiesOf(line({ quantity: 2.5 }))).toEqual([1, 2, 2.5])
		expect(quantitiesOf(line({ quantity: 1 }))).toEqual([1])
		expect(quantitiesOf(line({ quantity: 3, has_serial_no: 1 }))).toEqual([3])
	})

	it("goes down to nothing, and up no further than the line", () => {
		const row = line({ quantity: 3 })
		expect(stepQuantity(row, 3, -1)).toBe(2)
		expect(stepQuantity(row, 1, -1)).toBe(0)
		expect(stepQuantity(row, 3, 1)).toBe(3)
		expect(stepQuantity(row, 2, 1)).toBe(3)
		expect(stepQuantity(line({ quantity: 2.5 }), 2, 1)).toBe(2.5)
	})
})

describe("what the selection is worth", () => {
	it("is the sum of the ticked lines, a part of a line for its share, and what stays is the difference", () => {
		const f = selectionFigures(ticket(), picks({ A: 1, B: 1 }))
		expect(f.picked).toBe(57.5) // 10 for one of the three, 47.50 for the whole line
		expect(f.total).toBe(90.5)
		expect(f.rest).toBe(33)
		expect(f.lines).toBe(2)
		expect(f.units).toBe(2)
	})

	it("is nothing when nothing is ticked: the whole ticket is paid as it always was", () => {
		const f = selectionFigures(ticket(), picks({}))
		expect(f.picked).toBe(0)
		expect(f.rest).toBe(90.5)
		expect(hasASelection(ticket(), picks({}))).toBe(false)
		expect(hasASelection(ticket(), picks({ C: 2 }))).toBe(true)
	})

	it("never counts more than a line holds, nor a line that cannot be ticked", () => {
		const rows = [line({ item_code: "G", is_free_item: 1, quantity: 1, amount: 0 }), line({ item_code: "A", quantity: 2, amount: 20 })]
		expect(selectionFigures(rows, picks({ A: 5, G: 1 })).picked).toBe(20)
	})

	it("spreads a line's centimes without losing one: a third of 10.00, then the last third takes the rest", () => {
		const rows = [line({ item_code: "A", quantity: 3, amount: 10 })]
		const one = selectionFigures(rows, picks({ A: 1 })).picked
		const two = selectionFigures(rows, picks({ A: 2 })).picked
		const three = selectionFigures(rows, picks({ A: 3 })).picked
		expect([one, two, three]).toEqual([3.33, 6.67, 10])
	})
})

describe("what stays on the ticket", () => {
	it("keeps the quantity that is not ticked, drops a line ticked whole, and keeps what cannot be ticked", () => {
		const rows = [...ticket(), line({ item_code: "P", customer_package: "PKG-1", quantity: 1, amount: 0 })]
		const stays = whatStaysOnTheTicket(rows, picks({ A: 1, B: 1 }))
		expect(stays.map((s) => [s.row.item_code, s.quantity])).toEqual([["A", 2], ["C", 2], ["P", 1]])
	})

	it("does not keep a free gift: the offers make it again on each ticket", () => {
		const rows = [...ticket(), line({ item_code: "G", is_free_item: 1, quantity: 1, amount: 0 })]
		expect(whatStaysOnTheTicket(rows, picks({ A: 1 })).map((s) => s.row.item_code)).toEqual(["A", "B", "C"])
	})

	it("hands back copies: changing one never touches the cart's line", () => {
		const rows = ticket()
		const stays = whatStaysOnTheTicket(rows, picks({ A: 1 }))
		stays[0].row.item_name = "changed"
		expect(rows[0].item_name).toBe("A")
	})

	it("with nothing ticked, the whole ticket stays", () => {
		expect(whatStaysOnTheTicket(ticket(), picks({})).map((s) => s.quantity)).toEqual([3, 1, 2])
	})
})

describe("what the cart keeps for the sale", () => {
	it("is the quantity ticked on each line, and nothing for a line that is not ticked or cannot be", () => {
		const rows = [...ticket(), line({ item_code: "G", is_free_item: 1, quantity: 1, amount: 0 })]
		const kept = whatIsPaidNow(rows, picks({ A: 2, B: 1 }))
		expect(kept.map((k) => [k.row.item_code, k.quantity])).toEqual([["A", 2], ["B", 1], ["C", 0], ["G", 0]])
	})
})
