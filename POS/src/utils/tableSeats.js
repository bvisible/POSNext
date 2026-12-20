//// Neoffice — added file (no upstream equivalent). Where the seats stand around a table on the floor plan (asked on 20.12.2026: « quand on n'a qu'une table pour deux, il faudrait mettre
//// les deux points l'un en face de l'autre […] des tables à 4 ou 6, c'est vraiment 2 en dessus, 2 en dessous, ou 2 à côté, ou 3 de chaque côté […] les tables rondes, midi, 3 heures, 6 heures, 9 heures »).
//
// A round table seats its people round it, evenly, from twelve o'clock. A rectangular table seats them along its sides, and says on which: « Automatic » reads the table's proportions,
// the others are the manager's choice for that one table.

export const AUTOMATIC = "Automatic";
export const TOP_AND_BOTTOM = "Top and bottom";
export const LEFT_AND_RIGHT = "Left and right";
export const ALL_AROUND = "All around";
// The choices, in the order the editor offers them (the values the server stores)
export const SEAT_LAYOUTS = [AUTOMATIC, TOP_AND_BOTTOM, LEFT_AND_RIGHT, ALL_AROUND];

// A table at least this much longer than wide (or the other way round) is an elongated one: its people sit along the long sides
const ELONGATED = 1.25;

/**
 * Where the seats of a rectangular table stand when the table says « Automatic »: an elongated table seats along its long sides, a squarish one seats a pair face to face, and from
 * four people round it.
 *
 * @param {number} count - The seats
 * @param {number} width
 * @param {number} height
 * @returns {string} One of the three explicit layouts
 */
export function layoutFor(count, width, height) {
	const ratio = width / height;
	if (ratio >= ELONGATED) return TOP_AND_BOTTOM;
	if (ratio <= 1 / ELONGATED) return LEFT_AND_RIGHT;
	return count >= 4 ? ALL_AROUND : TOP_AND_BOTTOM;
}

/**
 * How many seats each side holds. Along two sides, the people sit in pairs facing each other (the one that makes an odd number sits at the end of the table, from three seats); all around,
 * each side holds the same number and the extra ones go to the top, the bottom, the left, then the right.
 *
 * @param {number} count
 * @param {string} layout - An explicit layout
 * @returns {{ top: number, right: number, bottom: number, left: number }}
 */
export function seatsPerSide(count, layout) {
	if (layout === ALL_AROUND) {
		const each = Math.floor(count / 4);
		const extra = count % 4;
		return {
			top: each + (extra > 0 ? 1 : 0),
			bottom: each + (extra > 1 ? 1 : 0),
			left: each + (extra > 2 ? 1 : 0),
			right: each,
		};
	}
	const atTheEnd = count >= 3 && count % 2 === 1 ? 1 : 0;
	const pairs = count - atTheEnd;
	const first = Math.ceil(pairs / 2);
	const second = Math.floor(pairs / 2);
	if (layout === LEFT_AND_RIGHT) return { top: 0, right: second, bottom: atTheEnd, left: first };
	return { top: first, right: atTheEnd, bottom: second, left: 0 };
}

/**
 * The seats of a table, each placed by the side it stands on and how far along that side (0 to 1, from the left or from the top), or, round a round table, by its angle in radians
 * (from twelve o'clock, clockwise).
 *
 * @param {{ capacity?: number, width?: number, height?: number, shape?: string, seat_layout?: string }} table
 * @returns {Array<{ side: string, along: number }|{ side: "round", angle: number }>}
 */
export function seatsOf(table) {
	const count = Math.max(0, Math.floor(Number(table?.capacity) || 4));
	const width = Number(table?.width) || 100;
	const height = Number(table?.height) || 100;
	if (table?.shape === "Round") {
		return Array.from({ length: count }, (_, i) => ({ side: "round", angle: (2 * Math.PI * i) / count }));
	}
	const chosen = SEAT_LAYOUTS.includes(table?.seat_layout) ? table.seat_layout : AUTOMATIC;
	const layout = chosen === AUTOMATIC ? layoutFor(count, width, height) : chosen;
	const perSide = seatsPerSide(count, layout);
	const seats = [];
	for (const side of ["top", "bottom", "left", "right"]) {
		const n = perSide[side];
		for (let i = 0; i < n; i++) seats.push({ side, along: (i + 1) / (n + 1) });
	}
	return seats;
}
