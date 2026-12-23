/**
 * //// Neoffice — added file (no upstream equivalent). The floor plan editor snaps a table, a station or a wall to the dots of its
 * //// grid (asked 18.12.2026: the plan could not be aligned by hand): a move lands on a multiple of the step, a resize moves the
 * //// edge being pulled onto the grid, and Alt held gives the free move back. Without a step nothing snaps, as before.
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { useDraggable } from "../useDraggable"

const canvasRef = { value: { getBoundingClientRect: () => ({ width: 1000, height: 800 }) } }

function press(x, y) {
	return { pointerId: 1, isPrimary: true, button: 0, clientX: x, clientY: y, preventDefault() {}, stopPropagation() {} }
}

function move(x, y, extra = {}) {
	const event = new MouseEvent("pointermove", { clientX: x, clientY: y, ...extra })
	Object.defineProperty(event, "pointerId", { value: 1 })
	document.dispatchEvent(event)
}

function release() {
	const event = new MouseEvent("pointerup")
	Object.defineProperty(event, "pointerId", { value: 1 })
	document.dispatchEvent(event)
}

let drag
afterEach(() => drag?.destroy())

describe("a table dragged on a grid", () => {
	it("lands on the dots of the grid", () => {
		const table = { pos_x: 40, pos_y: 40, width: 100, height: 100 }
		drag = useDraggable({ canvasRef, snapStep: 20 })

		drag.handleDragStart(press(0, 0), table)
		move(33, 47)
		release()

		expect([table.pos_x, table.pos_y]).toEqual([80, 80])
	})

	it("stays where the hand puts it without a step", () => {
		const table = { pos_x: 40, pos_y: 40, width: 100, height: 100 }
		drag = useDraggable({ canvasRef })

		drag.handleDragStart(press(0, 0), table)
		move(33, 47)
		release()

		expect([table.pos_x, table.pos_y]).toEqual([73, 87])
	})

	it("is free while Alt is held", () => {
		const table = { pos_x: 40, pos_y: 40, width: 100, height: 100 }
		drag = useDraggable({ canvasRef, snapStep: 20 })

		drag.handleDragStart(press(0, 0), table)
		move(33, 47, { altKey: true })
		release()

		expect([table.pos_x, table.pos_y]).toEqual([73, 87])
	})

	it("reads the step when it is a ref that changes", () => {
		const step = { value: 0 }
		const table = { pos_x: 40, pos_y: 40, width: 100, height: 100 }
		drag = useDraggable({ canvasRef, snapStep: step })
		step.value = 20

		drag.handleDragStart(press(0, 0), table)
		move(33, 47)
		release()

		expect([table.pos_x, table.pos_y]).toEqual([80, 80])
	})

	it("follows the finger on a zoomed plan, then snaps", () => {
		const table = { pos_x: 0, pos_y: 0, width: 100, height: 100 }
		drag = useDraggable({ canvasRef, snapStep: 20, zoomLevel: { value: 2 } })

		drag.handleDragStart(press(0, 0), table)
		move(90, 30)
		release()

		expect([table.pos_x, table.pos_y]).toEqual([40, 20])
	})
})

describe("a table resized on a grid", () => {
	it("snaps the edge being pulled, and keeps the opposite one where it was", () => {
		const table = { pos_x: 40, pos_y: 40, width: 100, height: 100 }
		drag = useDraggable({ canvasRef, snapStep: 20 })

		drag.handleResizeStart(press(0, 0), table, "se")
		move(33, 17)
		release()

		expect([table.pos_x, table.pos_y, table.width, table.height]).toEqual([40, 40, 140, 120])
	})

	it("snaps the left and top edges, and the size follows so that the right and bottom edges do not move", () => {
		const table = { pos_x: 40, pos_y: 40, width: 100, height: 100 }
		drag = useDraggable({ canvasRef, snapStep: 20 })

		drag.handleResizeStart(press(200, 200), table, "nw")
		move(187, 173)
		release()

		expect([table.pos_x, table.pos_y, table.width, table.height]).toEqual([20, 20, 120, 120])
	})

	it("never goes under the smallest size", () => {
		const table = { pos_x: 40, pos_y: 40, width: 100, height: 100 }
		drag = useDraggable({ canvasRef, snapStep: 20 })

		drag.handleResizeStart(press(200, 200), table, "se")
		move(110, 110)
		release()

		expect([table.width, table.height]).toEqual([60, 60])
	})
})

//// Neoffice — asked on 23.12.2026: a table could not be put at the left of the room. A place could not go under zero, whatever the plan showed at its left, and the right and bottom limits
//// were the size of the screen's plan read without its zoom: a table standing past them jumped back as soon as it was touched, and shrank as soon as it was resized.
describe("a table goes anywhere on the plan that is seen", () => {
	const plan = { value: { getBoundingClientRect: () => ({ left: 200, top: 100, right: 1200, bottom: 900, width: 1000, height: 800 }) } }

	it("is put at the left of the plan's origin and above it", () => {
		const table = { pos_x: 40, pos_y: 40, width: 100, height: 100 }
		drag = useDraggable({ canvasRef: plan, snapStep: 20 })

		drag.handleDragStart(press(600, 500), table)
		move(400, 360)
		release()

		expect([table.pos_x, table.pos_y]).toEqual([-160, -100])
	})

	it("is put past the width of the screen on a plan seen from further away", () => {
		const table = { pos_x: 900, pos_y: 700, width: 100, height: 100 }
		drag = useDraggable({ canvasRef: plan, snapStep: 20, zoomLevel: { value: 0.5 } })

		drag.handleDragStart(press(700, 500), table)
		move(900, 600)
		release()

		expect([table.pos_x, table.pos_y]).toEqual([1300, 900])
	})

	it("stays under the hand when the pointer leaves the plan, so that it is never dropped out of sight", () => {
		const table = { pos_x: 40, pos_y: 40, width: 100, height: 100 }
		drag = useDraggable({ canvasRef: plan, snapStep: 20 })

		drag.handleDragStart(press(300, 200), table)
		move(-5000, -5000)
		release()

		// The hand held it at (300, 200) and the plan starts at (200, 100): 100 px each way, no more
		expect([table.pos_x, table.pos_y]).toEqual([-60, -60])
	})

	it("is resized to the left of the origin, its right edge where it was", () => {
		const table = { pos_x: 40, pos_y: 40, width: 100, height: 100 }
		drag = useDraggable({ canvasRef: plan, snapStep: 20 })

		drag.handleResizeStart(press(600, 500), table, "w")
		move(480, 500)
		release()

		expect([table.pos_x, table.width]).toEqual([-80, 220])
	})

	it("keeps its size when it stands past the width of the screen and is resized", () => {
		const table = { pos_x: 1100, pos_y: 40, width: 100, height: 100 }
		drag = useDraggable({ canvasRef: plan, snapStep: 20, zoomLevel: { value: 0.5 } })

		drag.handleResizeStart(press(700, 500), table, "e")
		move(720, 500)
		release()

		expect([table.pos_x, table.width]).toEqual([1100, 140])
	})

	it("says which table the hand holds, and that it holds none once it is let go", () => {
		const table = { name: "t1", pos_x: 40, pos_y: 40, width: 100, height: 100 }
		const onHold = vi.fn()
		drag = useDraggable({ canvasRef: plan, onHold })

		drag.handleDragStart(press(300, 200), table)
		expect(onHold).toHaveBeenLastCalledWith(table)
		release()
		expect(onHold).toHaveBeenLastCalledWith(null)

		drag.handleResizeStart(press(300, 200), table, "se")
		expect(onHold).toHaveBeenLastCalledWith(table)
		release()
		expect(onHold).toHaveBeenLastCalledWith(null)
	})

	it("makes the plan slide while the hand stays at its edge, the table under it", () => {
		vi.useFakeTimers()
		const table = { pos_x: 40, pos_y: 40, width: 100, height: 100 }
		const slid = { x: 0, y: 0 }
		drag = useDraggable({ canvasRef: plan, zoomLevel: { value: 0.5 }, slidePlan: (x, y) => { slid.x += x; slid.y += y } })

		drag.handleDragStart(press(300, 400), table)
		move(205, 400)
		const reached = table.pos_x
		vi.advanceTimersByTime(500)

		// The plan came from the left by so much, and the table went as far to the left of what it shows
		expect(slid.x).toBeGreaterThan(100)
		expect(slid.y).toBe(0)
		expect(table.pos_x).toBe(reached - slid.x / 0.5)

		// Back in the middle, nothing slides any more; nor once it is let go
		move(600, 400)
		const stopped = slid.x
		vi.advanceTimersByTime(500)
		move(205, 400)
		release()
		vi.advanceTimersByTime(500)
		expect(slid.x).toBe(stopped)
		vi.useRealTimers()
	})

	it("does not slide the plan for a table taken near an edge and pulled away from it", () => {
		vi.useFakeTimers()
		const slidePlan = vi.fn()
		drag = useDraggable({ canvasRef: plan, slidePlan })
		drag.handleDragStart(press(210, 400), { pos_x: 0, pos_y: 40, width: 100, height: 100 })
		vi.advanceTimersByTime(300)
		move(216, 420)
		vi.advanceTimersByTime(300)
		expect(slidePlan).not.toHaveBeenCalled()
		vi.useRealTimers()
	})
})
