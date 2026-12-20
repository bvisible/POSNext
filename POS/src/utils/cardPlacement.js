//// Neoffice — added file (no upstream equivalent). Where a dish goes on a restaurant card (asked on 20.12.2026: « quand j'ajoute un article […] il me le plante tout au fond »): a dish
//// added, or moved in the dish's drawer, goes into the category the manager chooses, after the dishes that category already holds, and not at the end of the card.
// A card is a flat list of rows (see cardGroupMoves.js). A heading is a "Category" row; a sub-category is a heading one level under the category above it. The dishes of a heading are the
// rows under it, up to the next heading of any kind: a category's own dishes come before its first sub-category.

import { categoryStart, groupEnd } from "./cardGroupMoves";

const isHeading = (row) => row?.item_type === "Category";

/**
 * The headings of a card, as a manager chooses among them in the dish drawer or when adding a dish.
 *
 * @param {object[]} rows
 * @returns {Array<{ at: number, label: string, isSub: boolean, parent: string, text: string }>} `text` is what the choice says: « Drinks » or « Drinks › Wines »
 */
export function headingsOf(rows) {
	const headings = [];
	let top = "";
	(rows || []).forEach((row, at) => {
		if (!isHeading(row)) return;
		const label = String(row.label || "").trim();
		const isSub = Boolean(row.is_subcategory) && top !== "";
		if (!isSub) top = label;
		headings.push({ at, label, isSub, parent: isSub ? top : "", text: isSub ? `${top} › ${label}` : label });
	});
	return headings;
}

/**
 * The heading the row at `at` sits under: the nearest heading at or above it, -1 for a dish put before the first heading.
 *
 * @param {object[]} rows
 * @param {number} at
 * @returns {number}
 */
export function headingOf(rows, at) {
	for (let i = Math.min(at, rows.length - 1); i >= 0; i--) if (isHeading(rows[i])) return i;
	return -1;
}

/**
 * Where a dish put into the heading at `heading` goes (the index it is inserted at): after the dishes the heading holds, before the next heading of any kind. -1 is the top of the card, the
 * dishes before the first heading. A card with no heading takes the dish at its end.
 *
 * @param {object[]} rows
 * @param {number} heading
 * @returns {number}
 */
export function endOfOwnDishes(rows, heading) {
	let end = heading + 1;
	while (end < rows.length && !isHeading(rows[end])) end++;
	return end;
}

/**
 * Put `row` into the heading at `heading`, after its dishes.
 *
 * @param {object[]} rows - Changed in place
 * @param {number} heading - The index of a heading, or -1 for the top of the card
 * @param {object} row
 * @returns {number} The index the row now has
 */
export function insertInto(rows, heading, row) {
	const at = endOfOwnDishes(rows, heading);
	rows.splice(at, 0, row);
	return at;
}

/**
 * Move the dish at `from` into the heading at `heading`, after its dishes. A dish already under that heading stays where it is.
 *
 * @param {object[]} rows - Changed in place
 * @param {number} from
 * @param {number} heading - The index of a heading, or -1 for the top of the card, counted in the list as it is before the move
 * @returns {number} The index the dish has now, -1 when it did not move
 */
export function moveToHeading(rows, from, heading) {
	if (isHeading(rows[from]) || headingOf(rows, from) === heading) return -1;
	const [row] = rows.splice(from, 1);
	// The list lost one row above the heading when the dish came from there
	const shifted = from < heading ? heading - 1 : heading;
	return insertInto(rows, shifted, row);
}

/**
 * The heading a dish added without a word about its place goes into: the one the dish selected sits under, else the last heading of the card, else none (the card has no heading: the
 * dish goes at its end, as it always did).
 *
 * @param {object[]} rows
 * @param {number|null} selected - The index of the row selected, if any
 * @returns {number}
 */
export function defaultHeading(rows, selected = null) {
	if (selected !== null && selected >= 0 && selected < rows.length) return headingOf(rows, selected);
	const headings = headingsOf(rows);
	return headings.length ? headings[headings.length - 1].at : -1;
}

/**
 * Give a heading another name, and keep the row that says which category the till opens on.
 *
 * @param {{ items: object[], default_category?: string }} card - Changed in place
 * @param {number} at - The index of the heading
 * @param {string} name
 * @returns {boolean} Whether the name changed (an empty name does not)
 */
export function renameHeading(card, at, name) {
	const row = card.items[at];
	const next = String(name || "").trim();
	if (!isHeading(row) || !next || next === row.label) return false;
	if (card.default_category && card.default_category === row.label) card.default_category = next;
	row.label = next;
	return true;
}

/**
 * Take a heading off the card. Its dishes stay and fall under the heading above (or to the top of the card), and the sub-categories of a category stand alone as categories; with
 * `withDishes` the whole group goes with it.
 *
 * @param {{ items: object[], default_category?: string }} card - Changed in place
 * @param {number} at
 * @param {boolean} withDishes
 * @returns {number} How many rows left the card
 */
export function removeHeading(card, at, withDishes = false) {
	const rows = card.items;
	const heading = rows[at];
	if (!isHeading(heading)) return 0;
	const label = heading.label;
	const wasCategory = !heading.is_subcategory;
	let gone;
	if (withDishes) gone = rows.splice(at, groupEnd(rows, at) - at);
	else {
		gone = rows.splice(at, 1);
		if (wasCategory)
			for (let i = at; i < rows.length && !(isHeading(rows[i]) && !rows[i].is_subcategory); i++)
				if (isHeading(rows[i])) rows[i].is_subcategory = false;
	}
	if (wasCategory && card.default_category === label && !rows.some((row) => isHeading(row) && !row.is_subcategory && row.label === label)) card.default_category = "";
	return gone.length;
}

/**
 * Turn a category into a sub-category of the category above it, or a sub-category into a category. A card whose first heading is asked to be a sub-category has no category above it:
 * it stays as it is. The sub-categories of a category that becomes one follow it under the category above.
 *
 * @param {{ items: object[], default_category?: string }} card - Changed in place
 * @param {number} at
 * @param {boolean} sub
 * @returns {boolean} Whether the heading changed level
 */
export function setHeadingLevel(card, at, sub) {
	const row = card.items[at];
	if (!isHeading(row) || Boolean(row.is_subcategory) === Boolean(sub)) return false;
	if (sub) {
		if (!card.items.slice(0, at).some((other) => isHeading(other) && !other.is_subcategory)) return false;
		if (card.default_category === row.label) card.default_category = "";
	}
	row.is_subcategory = Boolean(sub);
	return true;
}

/**
 * The category a sub-category sits under: the nearest category above it, -1 for a heading that is not a sub-category or that has none above it.
 *
 * @param {object[]} rows
 * @param {number} at - The index of the sub-category
 * @returns {number}
 */
export function categoryOf(rows, at) {
	const row = rows[at];
	if (!isHeading(row) || !row.is_subcategory) return -1;
	const start = categoryStart(rows, at);
	return start < at && isHeading(rows[start]) && !rows[start].is_subcategory ? start : -1;
}

/**
 * Move a sub-category, with the dishes it holds, to the end of another category (asked on 20.12.2026: « changer de catégorie facilement »). A sub-category already under that category stays.
 *
 * @param {object[]} rows - Changed in place
 * @param {number} from - The index of the sub-category
 * @param {number} category - The index of the category that takes it, counted in the list as it is before the move
 * @returns {number} The index the sub-category has now, -1 when it did not move (not a sub-category, not a category to go under, or already there)
 */
export function moveUnder(rows, from, category) {
	const row = rows[from];
	const target = rows[category];
	if (!isHeading(row) || !row.is_subcategory || !isHeading(target) || target.is_subcategory) return -1;
	if (categoryOf(rows, from) === category) return -1;
	const end = groupEnd(rows, from);
	const group = rows.splice(from, end - from);
	// The category lost the rows of the group when the group came from above it
	const shifted = category > from ? category - group.length : category;
	const at = groupEnd(rows, shifted);
	rows.splice(at, 0, ...group);
	return at;
}

//// Neoffice — a heading is at most as long as the column that stores it (Data, 140): a longer one was refused by the save, with the whole card left unsaved (found by the independent test, 20.12.2026)
export const HEADING_MAX = 140;

/**
 * Whether another heading of the card already has this name where the new one would stand: a category among the categories, a sub-category among those of the same category. Capitals,
 * and the spaces round the name, do not make two names.
 *
 * @param {object[]} rows
 * @param {string} name
 * @param {boolean} sub - The heading is a sub-category
 * @param {string} [parent] - The label of the category a sub-category goes under
 * @param {number} [except] - The index of the heading that is being renamed, which is not another one
 * @returns {boolean}
 */
export function headingNameTaken(rows, name, sub, parent = "", except = -1) {
	const same = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
	if (!String(name || "").trim()) return false;
	return headingsOf(rows).some((heading) => heading.at !== except && Boolean(heading.isSub) === Boolean(sub) && (!sub || same(heading.parent, parent)) && same(heading.label, name));
}

