//// Neoffice — added file (no upstream equivalent). Upstream POSNext has no floor plan,
//// so nothing to navigate. A restaurant plan is a canvas the staff pans and zooms on a
//// tablet, so this adds pinch-to-zoom centred on the finger midpoint, one-finger pan in
//// view mode / two-finger in edit mode, and wheel zoom centred on the cursor — native
//// Pointer Events, zero dependency (9ccfe0d8, 2026-03-31 "pinch-to-zoom and pan
//// gestures on restaurant floor plan"). Every gesture end persists the pan so the view
//// survives a reload in both modes (5a44ccb1, same day).
/**
 * Composable for pinch-to-zoom, pan/drag, and wheel zoom on a canvas container.
 * Uses native Pointer Events — zero dependencies.
 *
 * Transform model: translate(panX, panY) scale(zoomLevel)  with origin 0 0
 */
import { ref, computed, onMounted, onUnmounted, toValue } from "vue"
// A pan begins past the slop a tap is allowed (NeoResto lot 1, task 26, fix round 1): a table opens when the finger lifts
// and its pointer goes on to these gestures, and a tap that shook 4 px moved the plan by 4 px, and saved it
import { SLOP_PX } from "@/utils/pointerSlop"

//// Neoffice — « fit to screen » (asked 18.12.2026: 100 % is the base scale, it does not adapt to the screen, so a tablet and a Full HD screen show different parts of the plan). The zoom and the offset that make a box (the tables and stations, in plan units) fill the visible plan, centred, with a margin, within the zoom limits. The zoom is rounded down to a hundredth so that the box never overflows.
export function fitToBox(viewport, box, { margin = 24, min = 0.4, max = 2 } = {}) {
	if (!box || !(box.width > 0) || !(box.height > 0)) return { zoom: 1, panX: 0, panY: 0 }
	const availableW = Math.max(1, viewport.width - 2 * margin)
	const availableH = Math.max(1, viewport.height - 2 * margin)
	const wanted = Math.min(availableW / box.width, availableH / box.height)
	const zoom = Math.min(max, Math.max(min, Math.floor(wanted * 100) / 100))
	return {
		zoom,
		panX: Math.round((viewport.width - box.width * zoom) / 2 - box.x * zoom),
		panY: Math.round((viewport.height - box.height * zoom) / 2 - box.y * zoom),
	}
}

export function useCanvasGestures(options = {}) {
	const {
		containerRef,
		initialZoom = 1,
		zoomMin = 0.4,
		zoomMax = 2,
		zoomStep = 0.15,
		isEditMode = ref(false),
		onZoomChange = null,
		onViewChange = null,
	} = options

	const zoomLevel = ref(Math.max(zoomMin, Math.min(zoomMax, initialZoom)))
	const panX = ref(0)
	const panY = ref(0)
	const isAnimating = ref(false)

	// Active pointers map
	const pointers = new Map()

	// Gesture state: 'idle' | 'panning' | 'pinching'
	let gesture = "idle"
	let panStart = null
	let pinchStart = null
	let animTimeout = null

	// ── Helpers ────────────────────────────────────────────────

	function clamp(v, min, max) {
		return Math.min(max, Math.max(min, v))
	}

	function getDistance(p1, p2) {
		const dx = p1.x - p2.x
		const dy = p1.y - p2.y
		return Math.sqrt(dx * dx + dy * dy)
	}

	function getMidpoint(p1, p2) {
		return { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 }
	}

	function getContainerOffset(clientX, clientY) {
		const rect = containerRef.value?.getBoundingClientRect()
		if (!rect) return { x: clientX, y: clientY }
		return { x: clientX - rect.left, y: clientY - rect.top }
	}

	function getTwoPointers() {
		const entries = Array.from(pointers.values())
		if (entries.length < 2) return null
		return [entries[0], entries[1]]
	}

	// ── Focal-point zoom ──────────────────────────────────────

	function applyZoomAtFocal(newZoom, focalX, focalY) {
		const oldZoom = zoomLevel.value
		const clamped = clamp(newZoom, zoomMin, zoomMax)
		if (clamped === oldZoom) return

		panX.value = focalX - (focalX - panX.value) * (clamped / oldZoom)
		panY.value = focalY - (focalY - panY.value) * (clamped / oldZoom)
		zoomLevel.value = clamped

		onZoomChange?.(clamped)
	}

	// ── Pointer handlers ──────────────────────────────────────

	function onPointerDown(event) {
		// Ignore if the target is inside the zoom-controls area
		if (event.target.closest("[data-gesture-ignore]")) return

		pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })

		if (pointers.size === 2) {
			// Transition to pinching
			gesture = "pinching"
			const [p1, p2] = getTwoPointers()
			const containerMid = getContainerOffset(
				...Object.values(getMidpoint(p1, p2)),
			)
			pinchStart = {
				distance: getDistance(p1, p2),
				midpoint: getMidpoint(p1, p2),
				containerMid,
				zoom: zoomLevel.value,
				panX: panX.value,
				panY: panY.value,
			}
			// Cancel any active single-finger pan
			panStart = null
			event.preventDefault()
		} else if (pointers.size === 1) {
			// Single finger: pan only if NOT in edit mode (edit mode uses single finger for table drag)
			if (!toValue(isEditMode)) {
				gesture = "panning"
				panStart = {
					pointerId: event.pointerId,
					startX: event.clientX,
					startY: event.clientY,
					panX: panX.value,
					panY: panY.value,
				}
			}
		}
	}

	function onPointerMove(event) {
		if (!pointers.has(event.pointerId)) return
		pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })

		if (gesture === "pinching" && pointers.size >= 2) {
			event.preventDefault()
			const [p1, p2] = getTwoPointers()
			const newDist = getDistance(p1, p2)
			const newMid = getMidpoint(p1, p2)

			// Zoom centered on pinch midpoint
			const newZoom = clamp(
				pinchStart.zoom * (newDist / pinchStart.distance),
				zoomMin,
				zoomMax,
			)

			// Focal point in container coords
			const containerMid = getContainerOffset(newMid.x, newMid.y)

			// Pan adjustment for zoom focal point
			const zoomRatio = newZoom / pinchStart.zoom
			let newPanX =
				containerMid.x -
				(pinchStart.containerMid.x - pinchStart.panX) * zoomRatio
			let newPanY =
				containerMid.y -
				(pinchStart.containerMid.y - pinchStart.panY) * zoomRatio

			// Also account for midpoint movement (two-finger pan)
			const midDeltaX = newMid.x - pinchStart.midpoint.x
			const midDeltaY = newMid.y - pinchStart.midpoint.y
			newPanX += midDeltaX - (containerMid.x - pinchStart.containerMid.x)
			newPanY += midDeltaY - (containerMid.y - pinchStart.containerMid.y)

			zoomLevel.value = newZoom
			panX.value = newPanX
			panY.value = newPanY
		} else if (
			gesture === "panning" &&
			panStart &&
			event.pointerId === panStart.pointerId
		) {
			const dx = event.clientX - panStart.startX
			const dy = event.clientY - panStart.startY
			// Within the slop the pointer is a tap that shakes: the plan stays where it is
			if (!panStart.moved && Math.hypot(dx, dy) <= SLOP_PX) return
			panStart.moved = true
			panX.value = panStart.panX + dx
			panY.value = panStart.panY + dy
		}
	}

	function onPointerUp(event) {
		pointers.delete(event.pointerId)

		if (pointers.size < 2 && gesture === "pinching") {
			// End pinch, persist zoom + pan
			onZoomChange?.(zoomLevel.value)
			onViewChange?.(panX.value, panY.value, zoomLevel.value)
			pinchStart = null

			if (pointers.size === 1 && !toValue(isEditMode)) {
				// One finger left — start panning from current state
				const remaining = Array.from(pointers.entries())[0]
				gesture = "panning"
				panStart = {
					pointerId: remaining[0],
					startX: remaining[1].x,
					startY: remaining[1].y,
					panX: panX.value,
					panY: panY.value,
				}
			} else {
				gesture = "idle"
			}
		} else if (pointers.size === 0) {
			// Only a pan that moved the plan is saved: a tap writes nothing
			if (gesture === "panning" && panStart?.moved) {
				onZoomChange?.(zoomLevel.value)
				onViewChange?.(panX.value, panY.value, zoomLevel.value)
			}
			gesture = "idle"
			panStart = null
			pinchStart = null
		}
	}

	// ── Wheel zoom ────────────────────────────────────────────

	function onWheel(event) {
		event.preventDefault()
		const focal = getContainerOffset(event.clientX, event.clientY)
		const factor = event.deltaY < 0 ? 1.08 : 1 / 1.08
		applyZoomAtFocal(zoomLevel.value * factor, focal.x, focal.y)
		onViewChange?.(panX.value, panY.value, zoomLevel.value)
	}

	// ── Programmatic zoom (buttons) ───────────────────────────

	function animateTransition() {
		isAnimating.value = true
		clearTimeout(animTimeout)
		animTimeout = setTimeout(() => {
			isAnimating.value = false
		}, 250)
	}

	function getViewportCenter() {
		const rect = containerRef.value?.getBoundingClientRect()
		if (!rect) return { x: 0, y: 0 }
		return { x: rect.width / 2, y: rect.height / 2 }
	}

	function zoomIn() {
		animateTransition()
		const center = getViewportCenter()
		applyZoomAtFocal(
			+(zoomLevel.value + zoomStep).toFixed(2),
			center.x,
			center.y,
		)
	}

	function zoomOut() {
		animateTransition()
		const center = getViewportCenter()
		applyZoomAtFocal(
			+(zoomLevel.value - zoomStep).toFixed(2),
			center.x,
			center.y,
		)
	}

	function zoomReset() {
		animateTransition()
		zoomLevel.value = 1
		panX.value = 0
		panY.value = 0
		onZoomChange?.(1)
	}

	//// Neoffice — fit the plan to the visible screen (see fitToBox)
	function zoomToFit(box, fitOptions = {}) {
		const rect = containerRef.value?.getBoundingClientRect()
		if (!rect) return
		const fit = fitToBox(
			{ width: rect.width, height: rect.height },
			box,
			{ min: zoomMin, max: zoomMax, ...fitOptions },
		)
		animateTransition()
		zoomLevel.value = fit.zoom
		panX.value = fit.panX
		panY.value = fit.panY
		onZoomChange?.(fit.zoom)
		onViewChange?.(fit.panX, fit.panY, fit.zoom)
	}

	function resetPan() {
		panX.value = 0
		panY.value = 0
	}

	// ── Computed style ────────────────────────────────────────

	const transformStyle = computed(() => ({
		transform: `translate(${panX.value}px, ${panY.value}px) scale(${zoomLevel.value})`,
		transformOrigin: "0 0",
		willChange: "transform",
		transition: isAnimating.value ? "transform 0.25s ease-out" : "none",
	}))

	// ── Lifecycle ─────────────────────────────────────────────

	function setup() {
		const el = containerRef.value
		if (!el) return

		el.addEventListener("pointerdown", onPointerDown, { passive: false })
		el.addEventListener("pointermove", onPointerMove, { passive: false })
		el.addEventListener("pointerup", onPointerUp)
		el.addEventListener("pointercancel", onPointerUp)
		el.addEventListener("wheel", onWheel, { passive: false })
	}

	function cleanup() {
		clearTimeout(animTimeout)
		const el = containerRef.value
		if (!el) return

		el.removeEventListener("pointerdown", onPointerDown)
		el.removeEventListener("pointermove", onPointerMove)
		el.removeEventListener("pointerup", onPointerUp)
		el.removeEventListener("pointercancel", onPointerUp)
		el.removeEventListener("wheel", onWheel)
		pointers.clear()
		gesture = "idle"
		panStart = null
		pinchStart = null
	}

	onMounted(setup)
	onUnmounted(cleanup)

	return {
		zoomLevel,
		panX,
		panY,
		transformStyle,
		zoomIn,
		zoomOut,
		zoomReset,
		zoomToFit,
		resetPan,
		cleanup,
	}
}
