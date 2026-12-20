//// Neoffice — added file (no upstream equivalent). Where the seats stand around a table on the floor plan (asked on 20.12.2026).
import { describe, expect, it } from "vitest"
import { ALL_AROUND, AUTOMATIC, LEFT_AND_RIGHT, SEAT_LAYOUTS, TOP_AND_BOTTOM, layoutFor, seatsOf, seatsPerSide } from "../tableSeats"

const count = (seats, side) => seats.filter((seat) => seat.side === side).length
const sides = (table) => {
	const seats = seatsOf(table)
	return { top: count(seats, "top"), right: count(seats, "right"), bottom: count(seats, "bottom"), left: count(seats, "left") }
}

describe("the seats of a rectangular table", () => {
	it("face each other when the table is for two, across its long side", () => {
		expect(sides({ capacity: 2, width: 100, height: 100 })).toEqual({ top: 1, right: 0, bottom: 1, left: 0 })
		expect(sides({ capacity: 2, width: 170, height: 55 })).toEqual({ top: 1, right: 0, bottom: 1, left: 0 })
		expect(sides({ capacity: 2, width: 55, height: 170 })).toEqual({ top: 0, right: 1, bottom: 0, left: 1 })
	})

	it("stand two above and two below on a long table of four, three and three for six", () => {
		expect(sides({ capacity: 4, width: 170, height: 55 })).toEqual({ top: 2, right: 0, bottom: 2, left: 0 })
		expect(sides({ capacity: 6, width: 220, height: 60 })).toEqual({ top: 3, right: 0, bottom: 3, left: 0 })
	})

	it("stand two to the left and two to the right on a tall table", () => {
		expect(sides({ capacity: 4, width: 60, height: 160 })).toEqual({ top: 0, right: 2, bottom: 0, left: 2 })
		expect(sides({ capacity: 6, width: 60, height: 200 })).toEqual({ top: 0, right: 3, bottom: 0, left: 3 })
	})

	it("stand one on each side of a square table of four", () => {
		expect(sides({ capacity: 4, width: 100, height: 100 })).toEqual({ top: 1, right: 1, bottom: 1, left: 1 })
		expect(sides({ capacity: 4, width: 110, height: 90 })).toEqual({ top: 1, right: 1, bottom: 1, left: 1 })
	})

	it("spread round a square table of six or eight", () => {
		expect(sides({ capacity: 6, width: 100, height: 100 })).toEqual({ top: 2, right: 1, bottom: 2, left: 1 })
		expect(sides({ capacity: 8, width: 100, height: 100 })).toEqual({ top: 2, right: 2, bottom: 2, left: 2 })
	})

	it("put the odd one at the end of the table", () => {
		expect(sides({ capacity: 3, width: 170, height: 55 })).toEqual({ top: 1, right: 1, bottom: 1, left: 0 })
		expect(sides({ capacity: 5, width: 170, height: 55 })).toEqual({ top: 2, right: 1, bottom: 2, left: 0 })
		expect(sides({ capacity: 5, width: 55, height: 170 })).toEqual({ top: 0, right: 2, bottom: 1, left: 2 })
	})

	it("hold one seat on the top side and keep as many seats as the table has", () => {
		expect(sides({ capacity: 1, width: 100, height: 100 })).toEqual({ top: 1, right: 0, bottom: 0, left: 0 })
		for (const capacity of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12])
			for (const [width, height] of [[100, 100], [170, 55], [55, 170], [110, 90]])
				expect(seatsOf({ capacity, width, height })).toHaveLength(capacity)
	})

	it("are evenly spaced along their side, never at its corners", () => {
		const along = seatsOf({ capacity: 4, width: 170, height: 55 }).filter((seat) => seat.side === "top").map((seat) => seat.along)
		expect(along[0]).toBeCloseTo(1 / 3)
		expect(along[1]).toBeCloseTo(2 / 3)
		for (const seat of seatsOf({ capacity: 9, width: 100, height: 100 })) {
			expect(seat.along).toBeGreaterThan(0)
			expect(seat.along).toBeLessThan(1)
		}
	})
})

describe("the choice of a table", () => {
	const table = { capacity: 4, width: 100, height: 100 }

	it("puts the seats above and below, whatever the proportions", () => {
		expect(sides({ ...table, seat_layout: TOP_AND_BOTTOM })).toEqual({ top: 2, right: 0, bottom: 2, left: 0 })
		expect(sides({ ...table, width: 55, height: 170, seat_layout: TOP_AND_BOTTOM })).toEqual({ top: 2, right: 0, bottom: 2, left: 0 })
	})

	it("puts the seats to the left and to the right, whatever the proportions", () => {
		expect(sides({ ...table, seat_layout: LEFT_AND_RIGHT })).toEqual({ top: 0, right: 2, bottom: 0, left: 2 })
		expect(sides({ ...table, capacity: 2, seat_layout: LEFT_AND_RIGHT })).toEqual({ top: 0, right: 1, bottom: 0, left: 1 })
	})

	it("puts the seats all around, even on a long table", () => {
		expect(sides({ ...table, width: 170, height: 55, seat_layout: ALL_AROUND })).toEqual({ top: 1, right: 1, bottom: 1, left: 1 })
	})

	it("reads a choice that is none of the four, or none at all, as Automatic", () => {
		const long = { capacity: 4, width: 170, height: 55 }
		for (const seat_layout of [undefined, null, "", AUTOMATIC, "Diagonal"])
			expect(sides({ ...long, seat_layout })).toEqual({ top: 2, right: 0, bottom: 2, left: 0 })
		expect(SEAT_LAYOUTS).toEqual([AUTOMATIC, TOP_AND_BOTTOM, LEFT_AND_RIGHT, ALL_AROUND])
	})

	it("leaves a round table alone", () => {
		for (const seat_layout of SEAT_LAYOUTS) {
			const seats = seatsOf({ capacity: 4, width: 100, height: 100, shape: "Round", seat_layout })
			expect(seats.map((seat) => seat.side)).toEqual(["round", "round", "round", "round"])
			// Twelve, three, six and nine o'clock
			expect(seats.map((seat) => Math.round((seat.angle * 180) / Math.PI))).toEqual([0, 90, 180, 270])
		}
	})
})

describe("the parts of the rule", () => {
	it("reads the proportions of an automatic table", () => {
		expect(layoutFor(2, 170, 55)).toBe(TOP_AND_BOTTOM)
		expect(layoutFor(2, 55, 170)).toBe(LEFT_AND_RIGHT)
		expect(layoutFor(2, 100, 100)).toBe(TOP_AND_BOTTOM)
		expect(layoutFor(4, 100, 100)).toBe(ALL_AROUND)
		expect(layoutFor(4, 124, 100)).toBe(ALL_AROUND)
		expect(layoutFor(4, 126, 100)).toBe(TOP_AND_BOTTOM)
	})

	it("counts the seats of each side", () => {
		expect(seatsPerSide(0, TOP_AND_BOTTOM)).toEqual({ top: 0, right: 0, bottom: 0, left: 0 })
		expect(seatsPerSide(7, ALL_AROUND)).toEqual({ top: 2, right: 1, bottom: 2, left: 2 })
	})

	it("reads a table with no size or no seats as the default one", () => {
		expect(seatsOf({})).toHaveLength(4)
		expect(seatsOf(null)).toHaveLength(4)
		expect(seatsOf({ capacity: 0, width: 100, height: 100 })).toHaveLength(4)
	})
})
