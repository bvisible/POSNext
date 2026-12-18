/**
 * //// Neoffice — added file (no upstream equivalent). A door or a window already on the plan can be slid (asked 18.12.2026: once placed, its
 * //// position could not be changed): it follows the pointer along the nearest wall within reach, goes over to another wall when the pointer
 * //// is brought onto it, lands on a multiple of the step along the wall, and keeps clear of the ends of the wall.
 */
import { describe, expect, it } from "vitest"
import { slideOpening } from "../openingOnWall"

const WALLS = [
	{ id: "a", x1: 0, y1: 0, x2: 400, y2: 0 },
	{ id: "b", x1: 0, y1: 100, x2: 0, y2: 500 },
]

describe("an opening slid along the walls", () => {
	it("stays on the wall under the pointer, at the position of the pointer on it", () => {
		expect(slideOpening(WALLS, 200, 3)).toEqual({ wallId: "a", position: 0.5 })
	})

	it("lands on a multiple of the step along the wall", () => {
		// 123 px along a 400 px wall, snapped to 10 px: 120 px
		expect(slideOpening(WALLS, 123, 0)).toEqual({ wallId: "a", position: 0.3 })
	})

	it("goes over to another wall when the pointer is brought onto it", () => {
		expect(slideOpening(WALLS, 4, 300)).toEqual({ wallId: "b", position: 0.5 })
	})

	it("takes the nearest wall where two are in reach", () => {
		const close = [
			{ id: "far", x1: 0, y1: 10, x2: 400, y2: 10 },
			{ id: "near", x1: 0, y1: 2, x2: 400, y2: 2 },
		]

		expect(slideOpening(close, 200, 0).wallId).toBe("near")
	})

	it("keeps clear of the ends of the wall", () => {
		expect(slideOpening(WALLS, 0, 0).position).toBe(0.1)
		expect(slideOpening(WALLS, 400, 0).position).toBe(0.9)
	})

	it("answers nothing when no wall is within reach, so the opening stays where it was", () => {
		expect(slideOpening(WALLS, 200, 80)).toBeNull()
	})

	it("answers nothing without walls", () => {
		expect(slideOpening([], 10, 10)).toBeNull()
	})
})
