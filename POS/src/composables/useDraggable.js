//// Neoffice — added file (no upstream equivalent). Upstream POSNext sells to retail and
//// has no table service, hence no floor plan and nothing to drag. Restaurants lay their
//// tables out visually, so this gives the floor-plan editor pointer-based drag and
//// resize — one Pointer Events path for mouse and touch
//// (0ebfda03, 2026-03-20 "Phase 2 - visual floor plan editor with drag-and-drop table
//// positioning"). Deltas are divided by the zoom level so a drag still tracks the
//// finger once the plan is zoomed (9ccfe0d8, 2026-03-31).
/**
 * Composable for drag-and-drop and resize in the floor plan editor.
 * Uses native Pointer Events API for unified mouse/touch support.
 */
export function useDraggable(options = {}) {
	//// Neoffice — `onHold`: told what the hand holds when it takes it (moved or resized), then null when it lets go: the plan leaves that one alone when the floor is read again meanwhile
	//// Neoffice — `slidePlan(x, y)`: moves the plan on the screen by so many pixels, asked while the hand stays at the edge of the plan
	const { onDragEnd, onResizeEnd, onHold, slidePlan, canvasRef, zoomLevel, snapStep } = options

	//// Neoffice — magnetic grid (asked 18.12.2026: a plan edited by hand could not be aligned). A position or an edge lands on a multiple of the step (a number or a ref; 0 or nothing = free, as before); Alt held gives the free move back.
	function snap(value, event) {
		const step = Number(snapStep?.value ?? snapStep) || 0
		if (!step || event?.altKey) return value
		return Math.round(value / step) * step
	}

	let dragState = null
	let resizeState = null

	//// Neoffice — what is moved or resized follows the hand anywhere on the plan that is seen, at the left of its origin and above it too (asked on 23.12.2026: a table could not be put at the left
	//// of the room). It used to be held between zero and the size of the screen's plan, read without the zoom: on a plan seen from further away a table standing past that limit jumped back as
	//// soon as it was touched, and shrank as soon as it was resized. The hand itself stops at the edge of the plan, so that nothing is dropped where nobody sees it.
	function handOnThePlan(event) {
		const rect = canvasRef?.value?.getBoundingClientRect()
		if (!rect) return { x: event.clientX, y: event.clientY }
		const left = rect.left ?? 0
		const top = rect.top ?? 0
		return {
			x: Math.max(left, Math.min(event.clientX, left + rect.width)),
			y: Math.max(top, Math.min(event.clientY, top + rect.height)),
		}
	}

	/** How far the hand went since it took hold, in the plan's own pixels. */
	function travelled(event, start) {
		const scale = zoomLevel?.value || 1
		const hand = handOnThePlan(event)
		return { deltaX: (hand.x - start.startX) / scale, deltaY: (hand.y - start.startY) / scale }
	}

	//// Neoffice — the hand kept at the edge of the plan makes it slide, what it holds staying under it (24.12.2026): at 100 % a table could go no further than the edge of the screen, half out of sight,
	//// and nothing said to zoom out first. Only for a hand that went towards that edge: a table taken near it is not carried away.
	const EDGE_PX = 24
	const SLOP_PX = 4
	const SLIDE_PX = 6
	const SLIDE_EVERY_MS = 16
	let sliding = null

	function towardsAnEdge(at, from, low, high) {
		if (from - at > SLOP_PX && at - low < EDGE_PX) return SLIDE_PX
		if (at - from > SLOP_PX && high - at < EDGE_PX) return -SLIDE_PX
		return 0
	}

	/** Slides the plan as long as the hand stays at its edge; `follow` puts what is held under the hand again. */
	function slideAtTheEdge(event, start, follow) {
		const rect = slidePlan && canvasRef?.value?.getBoundingClientRect()
		if (!rect) return
		const hand = handOnThePlan(event)
		const left = rect.left ?? 0
		const top = rect.top ?? 0
		const x = towardsAnEdge(hand.x, start.fromX, left, left + rect.width)
		const y = towardsAnEdge(hand.y, start.fromY, top, top + rect.height)
		stopSliding()
		if (!x && !y) return
		sliding = setInterval(() => {
			slidePlan(x, y)
			start.startX += x
			start.startY += y
			follow(event)
		}, SLIDE_EVERY_MS)
	}

	function stopSliding() {
		clearInterval(sliding)
		sliding = null
	}

	// === DRAG ===

	function handleDragStart(event, table) {
		if (event.isPrimary === false) return
		if (
			event.button !== undefined &&
			event.button !== 0 &&
			event.pointerType !== "touch"
		)
			return

		dragState = {
			pointerId: event.pointerId,
			table,
			startX: event.clientX,
			startY: event.clientY,
			fromX: event.clientX,
			fromY: event.clientY,
			startPosX: table.pos_x || 0,
			startPosY: table.pos_y || 0,
		}
		onHold?.(table)

		document.addEventListener("pointermove", handleDragMove)
		document.addEventListener("pointerup", handleDragEnd)
		document.addEventListener("pointercancel", handleDragEnd)

		event.currentTarget?.setPointerCapture?.(event.pointerId)
		document.body.style.cursor = "grabbing"
		document.body.style.userSelect = "none"

		event.preventDefault()
		event.stopPropagation()
	}

	function handleDragMove(event) {
		if (!dragState || event.pointerId !== dragState.pointerId) return
		dragTo(event)
		slideAtTheEdge(event, dragState, dragTo)
	}

	function dragTo(event) {
		const { deltaX, deltaY } = travelled(event, dragState)

		dragState.table.pos_x = Math.round(snap(dragState.startPosX + deltaX, event))
		dragState.table.pos_y = Math.round(snap(dragState.startPosY + deltaY, event))
	}

	function handleDragEnd(event) {
		if (!dragState) return
		stopSliding()

		const table = dragState.table

		document.removeEventListener("pointermove", handleDragMove)
		document.removeEventListener("pointerup", handleDragEnd)
		document.removeEventListener("pointercancel", handleDragEnd)

		document.body.style.cursor = ""
		document.body.style.userSelect = ""

		if (onDragEnd) onDragEnd(table)
		dragState = null
		onHold?.(null)
	}

	// === RESIZE ===

	function handleResizeStart(event, table, handle) {
		if (event.isPrimary === false) return
		if (
			event.button !== undefined &&
			event.button !== 0 &&
			event.pointerType !== "touch"
		)
			return

		resizeState = {
			pointerId: event.pointerId,
			table,
			handle, // 'se', 'sw', 'ne', 'nw'
			startX: event.clientX,
			startY: event.clientY,
			fromX: event.clientX,
			fromY: event.clientY,
			startW: table.width || 100,
			startH: table.height || 100,
			startPosX: table.pos_x || 0,
			startPosY: table.pos_y || 0,
		}
		onHold?.(table)

		document.addEventListener("pointermove", handleResizeMove)
		document.addEventListener("pointerup", handleResizeEnd)
		document.addEventListener("pointercancel", handleResizeEnd)

		document.body.style.cursor =
			handle === "se" || handle === "nw" ? "nwse-resize" : "nesw-resize"
		document.body.style.userSelect = "none"

		event.preventDefault()
		event.stopPropagation()
	}

	function handleResizeMove(event) {
		if (!resizeState || event.pointerId !== resizeState.pointerId) return
		resizeTo(event)
		slideAtTheEdge(event, resizeState, resizeTo)
	}

	function resizeTo(event) {
		const { deltaX, deltaY } = travelled(event, resizeState)
		const MIN_SIZE = 60

		let newW = resizeState.startW
		let newH = resizeState.startH
		let newX = resizeState.startPosX
		let newY = resizeState.startPosY
		// The edge that does not move (right or bottom for a pull on the left or top) stays where it was; the pulled edge goes onto the grid
		const right = resizeState.startPosX + resizeState.startW
		const bottom = resizeState.startPosY + resizeState.startH

		if (resizeState.handle.includes("e")) {
			newW = Math.max(
				MIN_SIZE,
				snap(right + deltaX, event) - resizeState.startPosX,
			)
		}
		if (resizeState.handle.includes("w")) {
			newX = Math.min(snap(resizeState.startPosX + deltaX, event), right - MIN_SIZE)
			newW = right - newX
		}
		if (resizeState.handle.includes("s")) {
			newH = Math.max(
				MIN_SIZE,
				snap(bottom + deltaY, event) - resizeState.startPosY,
			)
		}
		if (resizeState.handle.includes("n")) {
			newY = Math.min(snap(resizeState.startPosY + deltaY, event), bottom - MIN_SIZE)
			newH = bottom - newY
		}

		resizeState.table.width = Math.round(newW)
		resizeState.table.height = Math.round(newH)
		resizeState.table.pos_x = Math.round(newX)
		resizeState.table.pos_y = Math.round(newY)
	}

	function handleResizeEnd(event) {
		if (!resizeState) return
		stopSliding()

		const table = resizeState.table

		document.removeEventListener("pointermove", handleResizeMove)
		document.removeEventListener("pointerup", handleResizeEnd)
		document.removeEventListener("pointercancel", handleResizeEnd)

		document.body.style.cursor = ""
		document.body.style.userSelect = ""

		if (onResizeEnd) onResizeEnd(table)
		resizeState = null
		onHold?.(null)
	}

	// Cleanup
	function destroy() {
		stopSliding()
		document.removeEventListener("pointermove", handleDragMove)
		document.removeEventListener("pointerup", handleDragEnd)
		document.removeEventListener("pointercancel", handleDragEnd)
		document.removeEventListener("pointermove", handleResizeMove)
		document.removeEventListener("pointerup", handleResizeEnd)
		document.removeEventListener("pointercancel", handleResizeEnd)
		dragState = null
		resizeState = null
	}

	return {
		handleDragStart,
		handleResizeStart,
		destroy,
	}
}
