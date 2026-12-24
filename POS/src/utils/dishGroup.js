//// Neoffice — added file (no upstream equivalent). The item group proposed for an article made from a category of a restaurant card (asked on 23.12.2026: « j'ai créé des bières […] j'ai tout laissé
//// dans produits »). The group decides the family of the article, its colour and its place in the sales figures: the site's usual group says nothing of it.
import { categoryStart } from "./cardGroupMoves"
import { endOfOwnDishes } from "./cardPlacement"

const same = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase()

/**
 * The group for an article put into the heading at `heading`: the one that has the heading's name, else the one of most of the articles the heading holds, else the same two of the category it
 * stands in, else none (the page then asks for it).
 *
 * @param {object[]} rows - The rows of the card
 * @param {number} heading - The index of the heading, -1 for none
 * @param {{ names: string[], groupOf: (row: object) => string, usual?: string }} known - The groups that may be chosen, the group of a row, and the site's usual one, which is never a proposal
 * @returns {string}
 */
export function groupForHeading(rows, heading, { names, groupOf, usual = "" }) {
	const row = rows[heading]
	if (row?.item_type !== "Category") return ""
	const named = names.find((name) => same(name, row.label))
	if (named) return named
	const counts = new Map()
	for (const dish of rows.slice(heading + 1, endOfOwnDishes(rows, heading))) {
		const group = dish.item_type === "Item" ? groupOf(dish) : ""
		if (group && group !== usual && names.includes(group)) counts.set(group, (counts.get(group) || 0) + 1)
	}
	if (counts.size) return [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0]
	const above = row.is_subcategory ? categoryStart(rows, heading) : heading
	return above < heading ? groupForHeading(rows, above, { names, groupOf, usual }) : ""
}
