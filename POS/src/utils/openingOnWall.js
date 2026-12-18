//// Neoffice — added file (no upstream equivalent). Where a door or a window slid on the floor plan lands: on the nearest wall within reach of the pointer, at a multiple of the step along that wall, clear of its ends (asked 18.12.2026: once placed, an opening could not be moved).

const REACH = 12
const STEP = 10
const END_CLEARANCE = 0.1

// Distance from a point to a wall, and where the point projects on it (0 to 1 from the start of the wall)
function measure(wall, x, y) {
	const dx = wall.x2 - wall.x1
	const dy = wall.y2 - wall.y1
	const lenSq = dx * dx + dy * dy
	if (lenSq === 0) return { distance: Math.hypot(x - wall.x1, y - wall.y1), t: 0.5, length: 0 }
	const raw = ((x - wall.x1) * dx + (y - wall.y1) * dy) / lenSq
	const t = Math.max(0, Math.min(1, raw))
	return {
		distance: Math.hypot(x - (wall.x1 + t * dx), y - (wall.y1 + t * dy)),
		t,
		length: Math.sqrt(lenSq),
	}
}

/**
 * The wall and the position (0.1 to 0.9 from its start) a door or a window takes when the pointer is at (x, y),
 * or null when no wall is within reach (the opening then stays where it was).
 */
export function slideOpening(walls, x, y, { reach = REACH, step = STEP } = {}) {
	let best = null
	for (const wall of walls || []) {
		const found = measure(wall, x, y)
		if (found.distance < reach && (!best || found.distance < best.distance)) best = { wall, ...found }
	}
	if (!best) return null
	const snapped = best.length > 0 ? (Math.round((best.t * best.length) / step) * step) / best.length : best.t
	const position = Math.max(END_CLEARANCE, Math.min(1 - END_CLEARANCE, snapped))
	return { wallId: best.wall.id, position: Math.round(position * 10000) / 10000 }
}
