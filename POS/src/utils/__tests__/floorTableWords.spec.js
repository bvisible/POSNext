//// Neoffice — added file (no upstream equivalent). The words of a table on the floor plan are stacked when the table is taller than wide (asked on 20.12.2026).
import { describe, expect, it } from "vitest"
import { stacksItsWords } from "../floorTableWords"

describe("the words of a table on the floor plan", () => {
	it("are stacked on a table taller than it is wide", () => {
		expect(stacksItsWords({ width: 80, height: 130 })).toBe(true)
		expect(stacksItsWords({ width: "70", height: "120" })).toBe(true)
	})

	it("stay in a line on a wide table and on a square one", () => {
		expect(stacksItsWords({ width: 170, height: 55 })).toBe(false)
		expect(stacksItsWords({ width: 100, height: 100 })).toBe(false)
		expect(stacksItsWords({ width: 100, height: 108 })).toBe(false)
	})

	it("read a table with no size as the default 100 × 100", () => {
		expect(stacksItsWords({})).toBe(false)
		expect(stacksItsWords(null)).toBe(false)
		expect(stacksItsWords({ width: 0, height: 0 })).toBe(false)
	})
})
