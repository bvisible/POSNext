//// Neoffice — added file (no upstream equivalent). How the words of a table on the floor plan are set out, by the shape of the table (asked on 20.12.2026: « quand tu as une table en hauteur, il s'en sort
//// pas, il pétouille, il faudrait écrire plutôt en colonne plutôt qu'en ligne »): the count of dishes, the marks (paid, cash in, not received, waiting), the time and the waiter's initials sit in ONE line
//// on a wide table, which a narrow one cannot hold; a table taller than it is wide holds them one under the other.

// A table this much taller than wide has its words stacked
const TALL = 1.1;

/**
 * Whether the words of a table are stacked, one per line: the table is taller than it is wide. Any other table keeps them in a line, which wraps onto a second line when the table is too
 * narrow to hold it (a default 100 px table) instead of running over its edges.
 *
 * @param {{ width?: number|string, height?: number|string }} table - Its size on the plan, in pixels (a table with none is the default 100 × 100)
 * @returns {boolean}
 */
export function stacksItsWords(table) {
	const width = Number(table?.width) || 100;
	const height = Number(table?.height) || 100;
	return height > width * TALL;
}
