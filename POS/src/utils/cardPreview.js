//// Neoffice — added file (no upstream equivalent). The card editor shows the card as the till does (asked on 18.12.2026: « voir la carte affichée comme elle est dans la caisse »).
//// The till draws its tiles from the rows the server lists for it; the editor holds the raw rows of the card and, beside them, what it knows of each dish
//// (`get_card_items_extra`): this turns the one into the other, so that the same components draw both. It also says what a drag in that view does (layer 2: « déplacer les boutons »).

import { tilesPerRow } from "@/utils/tileGrid";

/**
 * The rows of a card in the editor, as the till gets them: the disabled dishes left out (the till sells none), and each dish or menu with the name, the picture, the
 * colours and the global price the till draws a tile from. The rows given are not changed. Each row also says where it stands in the editor's list (`editor_index`),
 * which a move is made in: the disabled rows left out leave holes in the numbers.
 * @param {Array<Object>} rows - The rows of the card as the editor holds them (Category, Item, Menu), unsaved edits included
 * @param {(row: Object) => Object|undefined} extraOf - What the editor knows of the item or the menu of a row
 * @returns {Array<Object>}
 */
export function rowsAsTheTillGetsThem(rows, extraOf = () => undefined) {
	return (rows || [])
		.map((row, at) => ({ row, at }))
		.filter(({ row }) => !row.disabled)
		.map(({ row, at }) => {
			if (row.item_type === "Category") return { ...row, editor_index: at };
			const extra = extraOf(row) || {};
			const name = row.item_name || extra.item_name || row.label || "";
			return {
				...row,
				editor_index: at,
				item_name: name,
				...(row.item_type === "Menu"
					? {
							menu_name: extra.item_name || row.label || "",
							//// Neoffice — when the menu is served and by how many guests at least, as the till's menu says it (its button and its tooltip)
							days: extra.days,
							served_from: extra.served_from,
							served_to: extra.served_to,
							min_guests: extra.min_guests,
					  }
					: {}),
				image: extra.image || row.image || "",
				custom_color: extra.custom_color || "",
				service_color: extra.service_color || "",
				default_price: extra.default_price || 0,
			};
		});
}

const isCategory = (row) => row?.item_type === "Category" && !Number(row.is_subcategory);

/**
 * Where the heading of a group stands in the editor's list: the category of that name, or, with a sub-category name, that sub-category under the category.
 * @param {Array<Object>} shown - The rows of `rowsAsTheTillGetsThem`
 * @param {string|null} category
 * @param {string|null} subcategory
 * @returns {number} `editor_index` of the heading, -1 when the card has none of that name
 */
export function headingRowOf(shown, category, subcategory = null) {
	const rows = shown || [];
	const top = rows.findIndex((row) => isCategory(row) && row.label === category);
	if (top < 0) return -1;
	if (!subcategory) return rows[top].editor_index;
	for (let at = top + 1; at < rows.length && !isCategory(rows[at]); at++)
		if (rows[at].item_type === "Category" && rows[at].label === subcategory)
			return rows[at].editor_index;
	return -1;
}

// The narrowest a tile may be in the card view, gap included: the till's grid counts its columns by the screen, the editor's room is the part of it the dish panel leaves
const NARROWEST_TILE = 92;
const FEWEST_TILES = 3;
// What the till's automatic grid shows on a wide screen
const AUTOMATIC_TILES = 5;

/**
 * The tiles per row the card view uses, given the room it has (the dish panel open takes half of it, and six tiles then came out 48 px wide, their name cut). The till's own setting
 * stays when the room holds that many tiles of a decent width; otherwise the row takes as many as fit, three at the fewest.
 * @param {string|number} setting - The till's `tiles_per_row` ("Automatic" or a number from 3 to 8)
 * @param {number} width - The room of the grid, in pixels; 0 or less while it is not known
 * @returns {string|number} The setting itself, or the number of tiles that fit
 */
export function tilesThatFit(setting, width) {
	if (!(width > 0)) return setting;
	const wanted = tilesPerRow(setting) ?? AUTOMATIC_TILES;
	const fit = Math.max(FEWEST_TILES, Math.floor(width / NARROWEST_TILE));
	return fit >= wanted ? setting : fit;
}

/**
 * What dropping a button on another one does in the card view. `source` and `target` are `{ kind, row }`: the kind says what was dragged or aimed at — a `tile` (a dish), a `top` family
 * button, a `sub` family button, a group `heading` in the grid — and `row` is its `editor_index`.
 * - a tile on a tile: it takes the place of that tile (`moveGroup`);
 * - a tile on a title or a family button: it becomes the first of that group (`moveInto`);
 * - a family button on another of its level: the whole group moves (`moveGroup`).
 * Anything else, and a drop on itself, changes nothing.
 * @returns {{ from: number, to: number, into: boolean }|null}
 */
export function decideMove(source, target) {
	if (!source || !target || source.row === target.row) return null;
	if (source.kind === "tile") {
		if (target.kind === "tile") return { from: source.row, to: target.row, into: false };
		return { from: source.row, to: target.row, into: true };
	}
	if (source.kind === target.kind && (source.kind === "top" || source.kind === "sub"))
		return { from: source.row, to: target.row, into: false };
	return null;
}

/** The keys that say which button is aimed at while a drag is over it (the components draw the mark). */
export const tileKey = (row) => `tile:${row}`;
export const chipKey = (level, label) => `${level}:${label}`;
export const headingKey = (category, subcategory) =>
	`heading:${category || ""}|${subcategory || ""}`;
