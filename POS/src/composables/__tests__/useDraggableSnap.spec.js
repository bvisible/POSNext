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

		drag.handleResizeStart(press(0, 0), table, "nw")
		move(-13, -27)
		release()

		expect([table.pos_x, table.pos_y, table.width, table.height]).toEqual([20, 20, 120, 120])
	})

	it("never goes under the smallest size", () => {
		const table = { pos_x: 40, pos_y: 40, width: 100, height: 100 }
		drag = useDraggable({ canvasRef, snapStep: 20 })

		drag.handleResizeStart(press(0, 0), table, "se")
		move(-90, -90)
		release()

		expect([table.width, table.height]).toEqual([60, 60])
	})
})
