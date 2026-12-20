//// Neoffice — added file (no upstream equivalent). The groups of a restaurant card (asked on 18.12.2026: « si je veux déplacer un groupe, par exemple les boissons, il prend le titre, mais pas ce qu'il y a dans le groupe »).
// A card is a flat list of rows. A heading (a "Category" row) opens a group that holds every row under it, up to the next heading of its own level or above: a category holds its
// sub-categories and their dishes, a sub-category holds its dishes. These functions read those groups and move one as a whole, so that the editor never parts a heading from what it holds.

const isHeading = (row) => row?.item_type === "Category";
const isCategory = (row) => isHeading(row) && !row.is_subcategory;

/**
 * Where the group opened by the row at `at` ends (exclusive). A dish holds nothing: it ends right after itself.
 *
 * @param {object[]} rows
 * @param {number} at
 * @returns {number}
 */
export function groupEnd(rows, at) {
	const row = rows[at];
	if (!isHeading(row)) return at + 1;
	let end = at + 1;
	while (
		end < rows.length &&
		!(isCategory(rows[end]) || (row.is_subcategory && isHeading(rows[end])))
	)
		end++;
	return end;
}

/**
 * Where the category that holds the row at `at` starts: the row itself when it is a category, 0 when no category is above it (the dishes put before the first one).
 *
 * @param {object[]} rows
 * @param {number} at
 * @returns {number}
 */
export function categoryStart(rows, at) {
	for (let i = Math.min(at, rows.length - 1); i >= 0; i--) if (isCategory(rows[i])) return i;
	return 0;
}

/**
 * Where the category that holds the row at `at` ends (exclusive): right before the next category.
 *
 * @param {object[]} rows
 * @param {number} at
 * @returns {number}
 */
export function categoryEnd(rows, at) {
	let end = at + 1;
	while (end < rows.length && !isCategory(rows[end])) end++;
	return end;
}

/**
 * Move the row at `from`, and with it everything its group holds, onto the row at `target`. A dish or a sub-category goes where the row is dropped (before it when it comes
 * from below, after it when it comes from above), as a single row always did. A category goes before the category that holds the target when it comes from below, and after
 * it when it comes from above, so that it never lands between another category's heading and its dishes.
 *
 * @param {object[]} rows - Moved in place
 * @param {number} from
 * @param {number} target
 * @returns {boolean} Whether the list changed. A group dropped on itself, or on a row it holds, does not move.
 */
export function moveGroup(rows, from, target) {
	const end = groupEnd(rows, from);
	if (target >= from && target < end) return false;
	const wholeCategory = isCategory(rows[from]);
	const up = target < from;
	// Where the group lands, counted in the list as it is before the move
	const at = up
		? wholeCategory
			? categoryStart(rows, target)
			: target
		: wholeCategory
		? categoryEnd(rows, target)
		: target + 1;
	const group = rows.splice(from, end - from);
	rows.splice(up ? at : at - group.length, 0, ...group);
	return true;
}

/**
 * Move the dish at `from` to the top of the group opened by the heading at `heading`: the first row under it, before the dishes it already holds (the card view: a tile dropped on a
 * group's title or family button). A heading is never moved this way (it takes its group along: `moveGroup`).
 *
 * @param {object[]} rows - Moved in place
 * @param {number} from
 * @param {number} heading
 * @returns {boolean} Whether the list changed. A heading cannot be moved here, and a dish already at the top of that group stays.
 */
export function moveInto(rows, from, heading) {
	if (isHeading(rows[from]) || !isHeading(rows[heading]) || from === heading + 1) return false
	const [row] = rows.splice(from, 1)
	rows.splice(from < heading ? heading : heading + 1, 0, row)
	return true
}

/**
 * Where a drop would put what is dragged, before it is made (asked on 20.12.2026: « on voit pas visuellement assez bien là où on va le poser »). It follows `moveGroup`, or `moveInto` with
 * `into`, to the row, so that the mark the editor draws is where the group really lands.
 *
 * @param {object[]} rows - Not changed
 * @param {number} from - The row dragged: a dish, or a heading that takes its group along
 * @param {number} target - The row it is dropped on
 * @param {boolean} [into] - The dish is dropped on a heading to be its first (the card view), as `moveInto` does
 * @returns {{ at: number }|null} `at` is where the group lands, counted in the list as it is before the move: between the rows `at - 1` and `at` (`at` is the list's length when it
 *   lands last). `null` when the drop changes nothing.
 */
export function landing(rows, from, target, into = false) {
	if (!rows[from] || !rows[target] || from === target) return null;
	if (into) {
		if (isHeading(rows[from]) || !isHeading(rows[target]) || from === target + 1) return null;
		return { at: target + 1 };
	}
	const end = groupEnd(rows, from);
	if (target >= from && target < end) return null;
	const wholeCategory = isCategory(rows[from]);
	if (target < from) return { at: wholeCategory ? categoryStart(rows, target) : target };
	return { at: wholeCategory ? categoryEnd(rows, target) : target + 1 };
}

/**
 * Which rows a folded heading hides: every row of its group, under the heading itself.
 *
 * @param {object[]} rows
 * @param {(row: object) => boolean} isFolded
 * @returns {boolean[]} One flag per row
 */
export function hiddenRows(rows, isFolded) {
	const hidden = new Array(rows.length).fill(false);
	rows.forEach((row, at) => {
		if (!isHeading(row) || !isFolded(row)) return;
		const end = groupEnd(rows, at);
		for (let i = at + 1; i < end; i++) hidden[i] = true;
	});
	return hidden;
}

/**
 * How many dishes the group opened by the row at `at` holds, headings of its sub-categories not counted.
 *
 * @param {object[]} rows
 * @param {number} at
 * @returns {number}
 */
export function dishesIn(rows, at) {
	let count = 0;
	for (let i = at + 1; i < groupEnd(rows, at); i++) if (!isHeading(rows[i])) count++;
	return count;
}
