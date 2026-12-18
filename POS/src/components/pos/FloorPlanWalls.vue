<template>
	<!-- //// Neoffice — added file (no upstream equivalent). SVG layer that draws the room itself -->
	<!-- //// on the restaurant floor plan: walls as lines, doors as arcs, windows as parallel -->
	<!-- //// lines, with click-to-click drawing, 10px snap-to-grid, endpoint snapping, segment -->
	<!-- //// splitting for doors and windows, and a traceable background image. Stored as JSON on -->
	<!-- //// Restaurant Area. Upstream POSNext has no floor plan. (032298a3, 2026-03-31 "wall -->
	<!-- //// drawing, doors, windows and background image on floor plan"; d7a2025e switches -->
	<!-- //// drawing from drag to click-to-click, 34274686 listens on document so a drag survives -->
	<!-- //// leaving the SVG, 4b289676 moves the layer outside the zoom container so the whole -->
	<!-- //// canvas is drawable.) -->
	<svg
		class="absolute inset-0 pointer-events-none"
		:class="[
			isEditMode && activeTool !== 'select' ? 'pointer-events-auto' : '',
			isEditMode && activeTool === 'wall' ? 'cursor-crosshair' : '',
			isEditMode && (activeTool === 'door' || activeTool === 'window') ? 'cursor-cell' : '',
		]"
		:style="{ opacity: wallOpacity, zIndex: isEditMode && activeTool !== 'select' ? 15 : 1 }"
		width="100%" height="100%"
		@pointerdown="onCanvasPointerDown"
		@pointermove="onCanvasPointerMove"
		@pointerup="onCanvasPointerUp"
	>
		<!-- Transform group: maps content coords to screen coords -->
		<g :transform="`translate(${panX}, ${panY}) scale(${zoomLevel})`">
		<!-- Walls -->
		<template v-for="wall in walls" :key="wall.id">
			<!-- Wall segments (split around doors/windows) -->
			<template v-for="(seg, si) in getWallSegments(wall)" :key="wall.id + '-seg-' + si">
				<!-- //// Neoffice — dark mode (NeoResto lot 1, smoke-test fix): a wall was a fixed dark slate (`#374151`), which a dark canvas swallows (1.7:1). The colour is the text colour of the line now, the same slate in light and, in dark, the design system's tertiary text colour (5:1 on the canvas); a selected wall keeps its clay. -->
				<line
					:x1="seg.x1" :y1="seg.y1" :x2="seg.x2" :y2="seg.y2"
					class="text-[#374151] dark:text-ds-sand-400"
					:stroke="selectedId === wall.id ? '#d68a59' : 'currentColor'"
					stroke-width="4" stroke-linecap="round"
				/>
			</template>
			<!-- Hit area for selection + drag (wider invisible line) -->
			<line v-if="isEditMode && activeTool === 'select'"
				:x1="wall.x1" :y1="wall.y1" :x2="wall.x2" :y2="wall.y2"
				stroke="transparent" stroke-width="16"
				:class="selectedId === wall.id ? 'cursor-grab pointer-events-auto' : 'cursor-pointer pointer-events-auto'"
				@pointerdown.stop="startDragWall($event, wall)"
			/>
			<!-- Endpoint handles in edit mode -->
			<template v-if="isEditMode && selectedId === wall.id && activeTool === 'select'">
				<circle :cx="wall.x1" :cy="wall.y1" r="6" fill="#d68a59" stroke="white" stroke-width="2"
					class="cursor-crosshair pointer-events-auto" @pointerdown.stop="startDragEndpoint($event, wall, 'start')" />
				<circle :cx="wall.x2" :cy="wall.y2" r="6" fill="#d68a59" stroke="white" stroke-width="2"
					class="cursor-crosshair pointer-events-auto" @pointerdown.stop="startDragEndpoint($event, wall, 'end')" />
			</template>
		</template>

		<!-- Doors -->
		<template v-for="door in doors" :key="door.id">
			<g v-if="getDoorGeometry(door)" @pointerdown.stop="isEditMode && startDragOpening($event, 'door', door)">
				<path :d="getDoorGeometry(door).arc" stroke="#6B7280" stroke-width="1.5" fill="none"
					:class="isEditMode && activeTool === 'select' ? 'pointer-events-auto cursor-pointer' : ''" />
				<line :x1="getDoorGeometry(door).leaf.x1" :y1="getDoorGeometry(door).leaf.y1"
					:x2="getDoorGeometry(door).leaf.x2" :y2="getDoorGeometry(door).leaf.y2"
					stroke="#6B7280" stroke-width="2"
					:class="isEditMode && activeTool === 'select' ? 'pointer-events-auto cursor-pointer' : ''" />
				<!-- //// Neoffice — a wider invisible hit area to grab the door and slide it -->
				<circle v-if="isEditMode && activeTool === 'select'" :cx="getDoorGeometry(door).center.x" :cy="getDoorGeometry(door).center.y"
					r="14" fill="transparent" class="pointer-events-auto cursor-grab" />
				<!-- Selected highlight -->
				<circle v-if="selectedId === door.id" :cx="getDoorGeometry(door).center.x" :cy="getDoorGeometry(door).center.y"
					r="6" fill="none" stroke="#d68a59" stroke-width="2" stroke-dasharray="3,2" />
			</g>
		</template>

		<!-- Windows -->
		<template v-for="win in windows" :key="win.id">
			<g v-if="getWindowGeometry(win)" @pointerdown.stop="isEditMode && startDragOpening($event, 'window', win)">
				<template v-for="(seg, si) in getWindowGeometry(win).lines" :key="win.id + '-wl-' + si">
					<line :x1="seg.x1" :y1="seg.y1" :x2="seg.x2" :y2="seg.y2"
						stroke="#93C5FD" stroke-width="2.5"
						:class="isEditMode && activeTool === 'select' ? 'pointer-events-auto cursor-pointer' : ''" />
				</template>
				<circle v-if="isEditMode && activeTool === 'select'" :cx="getWindowGeometry(win).center.x" :cy="getWindowGeometry(win).center.y"
					r="14" fill="transparent" class="pointer-events-auto cursor-grab" />
				<circle v-if="selectedId === win.id" :cx="getWindowGeometry(win).center.x" :cy="getWindowGeometry(win).center.y"
					r="6" fill="none" stroke="#d68a59" stroke-width="2" stroke-dasharray="3,2" />
			</g>
		</template>

		<!-- Drawing preview (wall being drawn) -->
		<line v-if="drawPreview"
			:x1="drawPreview.x1" :y1="drawPreview.y1" :x2="drawPreview.x2" :y2="drawPreview.y2"
			stroke="#d68a59" stroke-width="3" stroke-dasharray="6,4" stroke-linecap="round" opacity="0.7"
		/>

		<!-- Door/window placement preview -->
		<circle v-if="placementPreview"
			:cx="placementPreview.x" :cy="placementPreview.y"
			r="4" fill="#d68a59" opacity="0.6"
		/>
		</g>
	</svg>
</template>

<script setup>
import { ref, computed, toRefs, onUnmounted } from "vue"
//// Neoffice — a door or a window already placed can be slid along its wall and onto another (asked 18.12.2026)
import { slideOpening } from "@/utils/openingOnWall"

const props = defineProps({
	walls: { type: Array, default: () => [] },
	doors: { type: Array, default: () => [] },
	windows: { type: Array, default: () => [] },
	isEditMode: { type: Boolean, default: false },
	activeTool: { type: String, default: "select" },
	zoomLevel: { type: Number, default: 1 },
	panX: { type: Number, default: 0 },
	panY: { type: Number, default: 0 },
	wallOpacity: { type: Number, default: 1 },
})

const emit = defineEmits([
	"update:walls", "update:doors", "update:windows",
	"select", "add-wall", "add-door", "add-window",
])

const { walls, doors, windows } = toRefs(props)

const selectedId = ref(null)
const drawPreview = ref(null)
const placementPreview = ref(null)
let drawStart = null
let dragState = null

const GRID = 10
const SNAP_DISTANCE = 15

// ── Helpers ──────────────────────────────────────────────

function snap(v) {
	return Math.round(v / GRID) * GRID
}

let svgEl = null

function getSVGCoords(event) {
	// Convert screen coords to content coords (reverse of translate + scale)
	const svg = svgEl || event.currentTarget?.closest("svg")
	if (!svg) return { x: 0, y: 0 }
	if (!svgEl) svgEl = svg
	const rect = svg.getBoundingClientRect()
	const zoom = props.zoomLevel || 1
	// Screen position relative to SVG → subtract pan → divide by zoom
	const screenX = event.clientX - rect.left
	const screenY = event.clientY - rect.top
	return {
		x: snap((screenX - props.panX) / zoom),
		y: snap((screenY - props.panY) / zoom),
	}
}

function findNearEndpoint(x, y, excludeId = null) {
	for (const wall of walls.value) {
		if (wall.id === excludeId) continue
		if (Math.hypot(wall.x1 - x, wall.y1 - y) < SNAP_DISTANCE) return { x: wall.x1, y: wall.y1 }
		if (Math.hypot(wall.x2 - x, wall.y2 - y) < SNAP_DISTANCE) return { x: wall.x2, y: wall.y2 }
	}
	return null
}

function findWallAt(x, y) {
	for (const wall of walls.value) {
		const dist = pointToSegmentDist(x, y, wall.x1, wall.y1, wall.x2, wall.y2)
		if (dist < 12) return wall
	}
	return null
}

function pointToSegmentDist(px, py, x1, y1, x2, y2) {
	const dx = x2 - x1
	const dy = y2 - y1
	const lenSq = dx * dx + dy * dy
	if (lenSq === 0) return Math.hypot(px - x1, py - y1)
	let t = ((px - x1) * dx + (py - y1) * dy) / lenSq
	t = Math.max(0, Math.min(1, t))
	return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}

function positionOnWall(wall, t) {
	return {
		x: wall.x1 + (wall.x2 - wall.x1) * t,
		y: wall.y1 + (wall.y2 - wall.y1) * t,
	}
}

function wallLength(wall) {
	return Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1)
}

function wallAngle(wall) {
	return Math.atan2(wall.y2 - wall.y1, wall.x2 - wall.x1)
}

function generateId() {
	return Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}

// ── Wall segments (split around doors/windows) ──────────

function getWallSegments(wall) {
	const len = wallLength(wall)
	if (len === 0) return []

	// Collect all gaps on this wall (doors + windows)
	const gaps = []
	for (const door of doors.value) {
		if (door.wallId !== wall.id) continue
		const halfW = (door.width || 50) / 2 / len
		gaps.push({ start: Math.max(0, door.position - halfW), end: Math.min(1, door.position + halfW) })
	}
	for (const win of windows.value) {
		if (win.wallId !== wall.id) continue
		const halfW = (win.width || 60) / 2 / len
		gaps.push({ start: Math.max(0, win.position - halfW), end: Math.min(1, win.position + halfW) })
	}

	if (gaps.length === 0) {
		return [{ x1: wall.x1, y1: wall.y1, x2: wall.x2, y2: wall.y2 }]
	}

	// Sort gaps and merge overlaps
	gaps.sort((a, b) => a.start - b.start)
	const merged = [gaps[0]]
	for (let i = 1; i < gaps.length; i++) {
		const last = merged[merged.length - 1]
		if (gaps[i].start <= last.end) {
			last.end = Math.max(last.end, gaps[i].end)
		} else {
			merged.push(gaps[i])
		}
	}

	// Build segments between gaps
	const segments = []
	let t = 0
	for (const gap of merged) {
		if (gap.start > t) {
			const p1 = positionOnWall(wall, t)
			const p2 = positionOnWall(wall, gap.start)
			segments.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y })
		}
		t = gap.end
	}
	if (t < 1) {
		const p1 = positionOnWall(wall, t)
		segments.push({ x1: p1.x, y1: p1.y, x2: wall.x2, y2: wall.y2 })
	}
	return segments
}

// ── Door geometry ────────────────────────────────────────

function getDoorGeometry(door) {
	const wall = walls.value.find((w) => w.id === door.wallId)
	if (!wall) return null

	const len = wallLength(wall)
	if (len === 0) return null

	const angle = wallAngle(wall)
	const pos = positionOnWall(wall, door.position)
	const radius = (door.width || 50) / 2
	const swing = door.swing === "ccw" ? -1 : 1

	// Door leaf: from hinge point to open position
	const hingeX = pos.x - Math.cos(angle) * radius
	const hingeY = pos.y - Math.sin(angle) * radius
	const openX = hingeX + Math.cos(angle + (swing * Math.PI / 2)) * radius * 2
	const openY = hingeY + Math.sin(angle + (swing * Math.PI / 2)) * radius * 2

	// Arc from closed to open position
	const closedX = pos.x + Math.cos(angle) * radius
	const closedY = pos.y + Math.sin(angle) * radius
	const sweepFlag = swing > 0 ? 1 : 0
	const arc = `M ${closedX},${closedY} A ${radius * 2},${radius * 2} 0 0,${sweepFlag} ${openX},${openY}`

	return {
		arc,
		leaf: { x1: hingeX, y1: hingeY, x2: closedX, y2: closedY },
		center: pos,
	}
}

// ── Window geometry ──────────────────────────────────────

function getWindowGeometry(win) {
	const wall = walls.value.find((w) => w.id === win.wallId)
	if (!wall) return null

	const len = wallLength(wall)
	if (len === 0) return null

	const angle = wallAngle(wall)
	const perpX = -Math.sin(angle)
	const perpY = Math.cos(angle)
	const pos = positionOnWall(wall, win.position)
	const halfW = (win.width || 60) / 2
	const lineLen = 6

	// 3 perpendicular lines across the window gap
	const lines = []
	for (const offset of [-halfW * 0.6, 0, halfW * 0.6]) {
		const cx = pos.x + Math.cos(angle) * offset
		const cy = pos.y + Math.sin(angle) * offset
		lines.push({
			x1: cx + perpX * lineLen,
			y1: cy + perpY * lineLen,
			x2: cx - perpX * lineLen,
			y2: cy - perpY * lineLen,
		})
	}
	return { lines, center: pos }
}

// ── Pointer interactions ─────────────────────────────────

function onCanvasPointerDown(event) {
	if (!props.isEditMode) return
	const { x, y } = getSVGCoords(event)

	if (props.activeTool === "wall") {
		event.preventDefault()
		event.stopPropagation()
		if (!drawStart) {
			// First click: set start point
			const snapped = findNearEndpoint(x, y) || { x, y }
			drawStart = { x: snapped.x, y: snapped.y }
			drawPreview.value = { x1: snapped.x, y1: snapped.y, x2: snapped.x, y2: snapped.y }
		} else {
			// Second click: complete the wall
			const snapped = findNearEndpoint(x, y) || { x, y }
			const len = Math.hypot(snapped.x - drawStart.x, snapped.y - drawStart.y)
			if (len > 15) {
				emit("add-wall", {
					id: generateId(),
					x1: drawStart.x, y1: drawStart.y,
					x2: snapped.x, y2: snapped.y,
				})
			}
			drawStart = null
			drawPreview.value = null
		}
	} else if (props.activeTool === "door") {
		event.preventDefault()
		const wall = findWallAt(x, y)
		if (wall) {
			const t = projectOnWall(wall, x, y)
			emit("add-door", { id: generateId(), wallId: wall.id, position: t, width: 50, swing: "cw" })
		}
	} else if (props.activeTool === "window") {
		event.preventDefault()
		const wall = findWallAt(x, y)
		if (wall) {
			const t = projectOnWall(wall, x, y)
			emit("add-window", { id: generateId(), wallId: wall.id, position: t, width: 60 })
		}
	}
}

function onCanvasPointerMove(event) {
	if (!props.isEditMode) return

	if (props.activeTool === "wall" && drawStart) {
		const { x, y } = getSVGCoords(event)
		const snapped = findNearEndpoint(x, y) || { x, y }
		drawPreview.value = { x1: drawStart.x, y1: drawStart.y, x2: snapped.x, y2: snapped.y }
	} else if (props.activeTool === "door" || props.activeTool === "window") {
		const { x, y } = getSVGCoords(event)
		const wall = findWallAt(x, y)
		placementPreview.value = wall ? positionOnWall(wall, projectOnWall(wall, x, y)) : null
	}
}

function onCanvasPointerUp() {
	placementPreview.value = null
}

// Document-level drag handlers (work outside SVG bounds)
function onDocumentDragMove(event) {
	if (!dragState) return
	event.preventDefault()
	const { x, y } = getSVGCoords(event)

	if (dragState.mode === "door" || dragState.mode === "window") {
		// //// Neoffice — the opening follows the pointer along the nearest wall within reach; out of reach it stays where it was
		const placed = slideOpening(walls.value, x, y)
		if (!placed) return
		const list = dragState.mode === "door" ? doors.value : windows.value
		emit(
			dragState.mode === "door" ? "update:doors" : "update:windows",
			list.map((item) => (item.id === dragState.id ? { ...item, wallId: placed.wallId, position: placed.position } : item)),
		)
		return
	}

	if (dragState.mode === "endpoint") {
		const snapped = findNearEndpoint(x, y, dragState.wall.id) || { x, y }
		if (dragState.endpoint === "start") {
			dragState.wall.x1 = snapped.x
			dragState.wall.y1 = snapped.y
		} else {
			dragState.wall.x2 = snapped.x
			dragState.wall.y2 = snapped.y
		}
	} else if (dragState.mode === "wall") {
		const dx = x - dragState.lastX
		const dy = y - dragState.lastY
		dragState.wall.x1 += dx
		dragState.wall.y1 += dy
		dragState.wall.x2 += dx
		dragState.wall.y2 += dy
		dragState.lastX = x
		dragState.lastY = y
		// Also move attached doors/windows (they stay relative to the wall)
	}
	emit("update:walls", [...walls.value])
}

function onDocumentDragEnd() {
	if (dragState) {
		document.removeEventListener("pointermove", onDocumentDragMove)
		document.removeEventListener("pointerup", onDocumentDragEnd)
		document.removeEventListener("pointercancel", onDocumentDragEnd)
		document.body.style.cursor = ""
		document.body.style.userSelect = ""
		dragState = null
	}
}

function startDocumentDrag(event) {
	event.preventDefault()
	event.stopPropagation()
	document.addEventListener("pointermove", onDocumentDragMove)
	document.addEventListener("pointerup", onDocumentDragEnd)
	document.addEventListener("pointercancel", onDocumentDragEnd)
	document.body.style.userSelect = "none"
}

function projectOnWall(wall, px, py) {
	const dx = wall.x2 - wall.x1
	const dy = wall.y2 - wall.y1
	const lenSq = dx * dx + dy * dy
	if (lenSq === 0) return 0.5
	return Math.max(0.1, Math.min(0.9, ((px - wall.x1) * dx + (py - wall.y1) * dy) / lenSq))
}

function selectElement(id) {
	if (props.activeTool !== "select") return
	selectedId.value = id
	emit("select", id)
}

function startDragWall(event, wall) {
	if (props.activeTool !== "select") return
	// First click selects, subsequent clicks on selected wall start drag
	if (selectedId.value !== wall.id) {
		selectElement(wall.id)
		return
	}
	const { x, y } = getSVGCoords(event)
	dragState = { mode: "wall", wall, lastX: x, lastY: y }
	document.body.style.cursor = "grabbing"
	startDocumentDrag(event)
}

//// Neoffice — a door or a window is selected and grabbed in one gesture, then slid until the pointer is released
function startDragOpening(event, kind, opening) {
	if (props.activeTool !== "select") return
	selectElement(opening.id)
	// The canvas is read from the press, where the event belongs to the layer: the moves come from the document (found on osiris, 18.12.2026)
	getSVGCoords(event)
	dragState = { mode: kind, id: opening.id }
	document.body.style.cursor = "grabbing"
	startDocumentDrag(event)
}

function startDragEndpoint(event, wall, endpoint) {
	if (props.activeTool !== "select") return
	dragState = { mode: "endpoint", wall, endpoint }
	document.body.style.cursor = "crosshair"
	startDocumentDrag(event)
}

// Public: delete selected element
function deleteSelected() {
	if (!selectedId.value) return
	const id = selectedId.value

	const wallIdx = walls.value.findIndex((w) => w.id === id)
	if (wallIdx >= 0) {
		// Also remove doors/windows attached to this wall
		const newDoors = doors.value.filter((d) => d.wallId !== id)
		const newWindows = windows.value.filter((w) => w.wallId !== id)
		const newWalls = walls.value.filter((w) => w.id !== id)
		emit("update:walls", newWalls)
		emit("update:doors", newDoors)
		emit("update:windows", newWindows)
		selectedId.value = null
		return
	}
	const doorIdx = doors.value.findIndex((d) => d.id === id)
	if (doorIdx >= 0) {
		emit("update:doors", doors.value.filter((d) => d.id !== id))
		selectedId.value = null
		return
	}
	const winIdx = windows.value.findIndex((w) => w.id === id)
	if (winIdx >= 0) {
		emit("update:windows", windows.value.filter((w) => w.id !== id))
		selectedId.value = null
	}
}

function clearSelection() {
	selectedId.value = null
}

function cancelDraw() {
	drawStart = null
	drawPreview.value = null
}

onUnmounted(() => {
	onDocumentDragEnd()
})

defineExpose({ deleteSelected, clearSelection, cancelDraw, selectedId })
</script>
