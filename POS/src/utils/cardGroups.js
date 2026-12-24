//// Neoffice — added file (no upstream equivalent). The groups of a restaurant card as the till lays them out, with a second level (NeoResto lot 1, product owner, 03.11.2026:
//// « des sous-familles : vin blanc, vin rouge, bière… dans les boissons »). A card is a list of rows: categories and the dishes under them. A category row may be a SUB-CATEGORY
//// (`is_subcategory`), one level under the last category that is not one. The grid draws a group per category and per sub-category; the chips choose a category, then one of
//// its sub-categories. Pure functions: the till's page and the specs read the card through here.

import { cardColor } from "@/utils/phoneCard"

/**
 * The groups of a card, in order: [{ category, subcategory?, items }]. A sub-category's group carries the category it stands under, so that choosing the category
 * keeps it; a sub-category with no category above it is a category of its own.
 * @param {Array<Object>} rows - The rows of a card as the server lists them (Category, Item, Menu)
 */
export function groupsOfCard(rows) {
	const groups = []
	let current = { category: null, items: [] }
	// The category a sub-category stands under: the last one that is not a sub-category
	let top = null
	//// Neoffice — the colour of a heading (asked on 20.12.2026): a group carries it (`color`), and the dishes under it carry the one they take when they have none of their own (`heading_color`).
	//// A group with no colour has no such key, so a card with no heading colour reads exactly as before.
	const colors = headingColorsOf(rows)
	;(rows || []).forEach((row, at) => {
		if (row.item_type === "Category") {
			if (current.items.length > 0 || current.category) groups.push(current)
			const own = colors[at]
			if (Number(row.is_subcategory) && top !== null) {
				current = { category: top, subcategory: row.label, items: [], ...(own ? { color: own } : {}) }
			} else {
				top = row.label
				current = { category: row.label, items: [], ...(own ? { color: own } : {}) }
			}
		} else {
			current.items.push(colors[at] && row.item_type === "Item" ? { ...row, heading_color: colors[at] } : row)
		}
	})
	if (current.items.length > 0 || current.category) groups.push(current)
	return groups
}

/**
 * The colour each row of a card has from its headings (asked on 20.12.2026), one entry per row: for a heading the colour it was given (`#RRGGBB`, else null), for a dish the colour it
 * takes when it has none of its own: that of the heading it stands under, else, under a sub-category with no colour, that of the category above it.
 * @param {Array<Object>} rows - The rows of a card (Category, Item, Menu)
 * @returns {Array<string|null>}
 */
export function headingColorsOf(rows) {
	let hasTop = false
	let topColor = null
	let inherited = null
	return (rows || []).map((row) => {
		if (row.item_type !== "Category") return inherited
		const own = cardColor(row.color)
		if (Number(row.is_subcategory) && hasTop) {
			inherited = own || topColor
		} else {
			hasTop = true
			topColor = own
			inherited = own
		}
		return own
	})
}

/** The labels of the categories that are not sub-categories: the first row of chips. */
export function categoriesOfCard(rows) {
	return (rows || []).filter((row) => row.item_type === "Category" && !Number(row.is_subcategory)).map((row) => row.label)
}

/**
 * The first row of chips with the colour of each heading (asked on 20.12.2026): `{ label, color }`, the colour being the one the heading was given, else none (a category
 * has no colour of its dishes' to borrow: its chip stays plain until its manager gives it one).
 * @param {Array<Object>} rows - The rows of a card as the server lists them (Category, Item, Menu)
 * @returns {Array<{ label: string, color: string|null }>}
 */
export function categoryChipsOf(rows) {
	return (rows || []).filter((row) => row.item_type === "Category" && !Number(row.is_subcategory)).map((row) => ({ label: row.label, color: cardColor(row.color) }))
}

/**
 * The category a card opens on when a table is opened (asked on 18.12.2026: « un groupe par défaut d'entrée »): the one its manager chose in the card editor,
 * when the card still has it as a category, else none (the till then shows every group). The name is read as the card writes it.
 * @param {{ default_category?: string, items?: Array<Object> }|null} card - A card of the till's list, with its rows
 * @returns {string|null}
 */
export function openingCategory(card) {
	const label = String(card?.default_category || "").trim()
	if (!label) return null
	return categoriesOfCard(card.items).includes(label) ? label : null
}

/**
 * The sub-categories of a category, with the colour most of their dishes carry (the first met wins a tie): the second row of chips.
 * @returns {Array<{ label: string, color: string|null }>}
 */
export function subcategoriesOf(groups, category) {
	if (!category) return []
	return groups.filter((group) => group.category === category && group.subcategory).map((group) => ({ label: group.subcategory, color: colorOfGroup(group) }))
}

/** The colour of a group: the one its heading was given, else the one most of its dishes carry (their own, else their item group's). */
export function colorOfGroup(group) {
	if (group.color) return group.color
	const counts = new Map()
	for (const item of group.items) {
		//// Neoffice — the order the tiles follow (23.12.2026): the dish's own, its heading's, its item group's
		const color = item.item_type === "Menu" ? null : cardColor(item.custom_color) || item.heading_color || cardColor(item.service_color)
		if (color) counts.set(color, (counts.get(color) || 0) + 1)
	}
	let best = null
	for (const [color, count] of counts) if (best === null || count > counts.get(best)) best = color
	return best
}

/**
 * The groups to draw: all of them, or those of the category chosen (its own dishes and its sub-categories', or only the sub-category chosen), then the dishes that
 * match the search. The group of a category chosen no longer carries its name (the chip says it).
 */
export function visibleGroups(groups, { category = null, subcategory = null, query = "" } = {}) {
	let shown = groups
	if (category) {
		shown = groups
			.filter((group) => group.category === category)
			.filter((group) => !subcategory || group.subcategory === subcategory)
			.map((group) => ({ category: null, subcategory: group.subcategory, items: group.items }))
	}
	const q = (query || "").toLowerCase().trim()
	if (!q) return shown
	return shown
		.map((group) => ({
			category: group.category,
			subcategory: group.subcategory,
			items: group.items.filter((item) => (item.item_name || item.menu_name || item.label || "").toLowerCase().includes(q)),
		}))
		.filter((group) => group.items.length > 0)
}

/**
 * The menus of a card (formulas at a fixed price) stand apart from its dishes: a button at the left of the families, not a group of tiles that took a line for one article
 * (product owner, 13.12.2026: « ça prend une ligne pour 1 article »). `isOpen(row)` says whether the menu of a row can be sold now (it is active and within its dates), which is also
 * whether a click on it opens anything: a menu that cannot be sold is not shown at all. A category left with nothing but menus goes with them, its chip too.
 * @param {Array<Object>} rows - The rows of a card as the server lists them (Category, Item, Menu)
 * @returns {{ menus: Array<Object>, rows: Array<Object> }} the menu rows to show as buttons (one per menu), and the rows left for the chips and the grid, in order
 */
export function liftMenus(rows, isOpen = () => true) {
	const list = rows || []
	const seen = new Set()
	const menus = []
	for (const row of list) {
		if (row.item_type !== "Menu" || seen.has(row.menu) || !isOpen(row)) continue
		seen.add(row.menu)
		menus.push(row)
	}
	// A segment is a category row with the rows under it (the rows before the first category make a segment with no head)
	const segments = [{ head: null, rows: [] }]
	for (const row of list) {
		if (row.item_type === "Category") segments.push({ head: row, rows: [] })
		else segments[segments.length - 1].rows.push(row)
	}
	const kept = []
	segments.forEach((segment, index) => {
		const dishes = segment.rows.filter((row) => row.item_type !== "Menu")
		const heldOnlyMenus = segment.head && segment.rows.length > 0 && dishes.length === 0
		// A category whose sub-categories follow keeps its head: they stand under it
		const next = segments[index + 1]
		const hasSubcategories = !!next?.head && !!Number(next.head.is_subcategory) && !Number(segment.head?.is_subcategory)
		if (heldOnlyMenus && !hasSubcategories) return
		if (segment.head) kept.push(segment.head)
		kept.push(...dishes)
	})
	return { menus, rows: kept }
}

/**
 * //// Neoffice — the card of a phone, where the menus stay buttons among the dishes: a menu the till cannot sell now (out of its days or hours, switched off) is no button,
 * //// and a category that held nothing but such menus goes with them (gastro menus, layer 2, 13.12.2026; the tester found a menu offered on a phone on a day it is not served).
 * Unlike `liftMenus`, the menus that can be sold stay in their place.
 * @param {Array<Object>} rows - The rows of a card as the server lists them (Category, Item, Menu)
 * @param {(row: Object) => boolean} [isOpen] - Whether the menu of a row can be sold now
 * @returns {Array<Object>} the rows to show, in order
 */
export function withoutClosedMenus(rows, isOpen = () => true) {
	const list = rows || []
	const segments = [{ head: null, rows: [] }]
	for (const row of list) {
		if (row.item_type === "Category") segments.push({ head: row, rows: [] })
		else segments[segments.length - 1].rows.push(row)
	}
	const kept = []
	segments.forEach((segment, index) => {
		const shown = segment.rows.filter((row) => row.item_type !== "Menu" || isOpen(row))
		const heldOnlyClosedMenus = segment.head && segment.rows.length > 0 && shown.length === 0
		// A category whose sub-categories follow keeps its head: they stand under it
		const next = segments[index + 1]
		const hasSubcategories = !!next?.head && !!Number(next.head.is_subcategory) && !Number(segment.head?.is_subcategory)
		if (heldOnlyClosedMenus && !hasSubcategories) return
		if (segment.head) kept.push(segment.head)
		kept.push(...shown)
	})
	return kept
}
