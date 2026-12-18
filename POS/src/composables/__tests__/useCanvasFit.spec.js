/**
 * //// Neoffice — added file (no upstream equivalent). « Fit to screen » of the floor plan (asked 18.12.2026: at 100 % the plan does not
 * //// adapt to the screen, so a tablet and a Full HD screen show different parts of it): the zoom and the offset that make the
 * //// tables and stations fill the visible plan, centred, within the zoom limits.
 */
import { describe, expect, it, vi } from "vitest"
import { ref } from "vue"
import { fitToBox, useCanvasGestures } from "../useCanvasGestures"

const VIEW = { width: 1000, height: 600 }

describe("the zoom that makes a box fill the visible plan", () => {
	it("zooms out a plan wider than the screen, so that its width fits", () => {
		const fit = fitToBox(VIEW, { x: 0, y: 0, width: 2000, height: 300 }, { margin: 0, min: 0.4, max: 2 })

		expect(fit.zoom).toBe(0.5)
	})

	it("zooms in a small plan, up to the limit", () => {
		const fit = fitToBox(VIEW, { x: 0, y: 0, width: 400, height: 300 }, { margin: 0, min: 0.4, max: 2 })

		expect(fit.zoom).toBe(2)
	})

	it("never goes under the smallest zoom, nor over the largest", () => {
		expect(fitToBox(VIEW, { x: 0, y: 0, width: 10000, height: 10000 }, { margin: 0, min: 0.4, max: 2 }).zoom).toBe(0.4)
		expect(fitToBox(VIEW, { x: 0, y: 0, width: 10, height: 10 }, { margin: 0, min: 0.4, max: 2 }).zoom).toBe(2)
	})

	it("keeps a margin around the plan", () => {
		const fit = fitToBox(VIEW, { x: 0, y: 0, width: 1000, height: 300 }, { margin: 50, min: 0.4, max: 2 })

		expect(fit.zoom).toBe(0.9)
	})

	it("centres the box in the visible plan", () => {
		const fit = fitToBox(VIEW, { x: 100, y: 200, width: 400, height: 300 }, { margin: 0, min: 0.4, max: 2 })

		// zoom 2: the box is 800 x 600, so 100 px of room each side, and its top-left corner stands at (100, 0)
		expect(fit.panX).toBe(100 - 100 * 2)
		expect(fit.panY).toBe(0 - 200 * 2)
	})

	it("answers 100 % and no offset for a plan with nothing on it", () => {
		expect(fitToBox(VIEW, null)).toEqual({ zoom: 1, panX: 0, panY: 0 })
		expect(fitToBox(VIEW, { x: 0, y: 0, width: 0, height: 0 })).toEqual({ zoom: 1, panX: 0, panY: 0 })
	})
})

describe("the fit applied to the plan", () => {
	it("sets zoom and offset, and tells the view that it changed", () => {
		const onZoomChange = vi.fn()
		const onViewChange = vi.fn()
		const containerRef = ref({ getBoundingClientRect: () => ({ width: 1000, height: 600 }) })
		const gestures = useCanvasGestures({ containerRef, onZoomChange, onViewChange })

		gestures.zoomToFit({ x: 0, y: 0, width: 2000, height: 300 }, { margin: 0 })

		expect(gestures.zoomLevel.value).toBe(0.5)
		expect(gestures.panX.value).toBe(0)
		expect(gestures.panY.value).toBe(225)
		expect(onZoomChange).toHaveBeenCalledWith(0.5)
		expect(onViewChange).toHaveBeenCalledWith(0, 225, 0.5)
	})
})
