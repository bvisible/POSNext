//// Neoffice — added file (no upstream equivalent). The price list the business arranged, at the till (a salon, 23.12.2026): its categories are the filter's buttons, its
//// sub-categories separate the tiles, each in its colour, in the order the person gave them. The server sends it with the till's item groups (pos_next/arranged_list.py): an
//// entry of the list carries `label`, `sections` ([{label, color, groups}], the first one being what stands right under the category) and `items` ({article: [place, minutes]}).
//// A till without a list gets plain groups, `readList` answers null, and nothing changes there.

import { normalizeColor } from "./itemColors"

const LAST = Number.MAX_SAFE_INTEGER

/** The list in the till's item groups: `{ sections, sectionOf, said }`, null where the till has none. */
export function readList(itemGroups) {
	const sections = []
	const sectionOf = new Map()
	const said = new Map()
	for (const entry of itemGroups || []) {
		if (!Array.isArray(entry?.sections)) continue
		for (const section of entry.sections) {
			const index = sections.length
			sections.push({
				key: `${entry.item_group}/${index}`,
				category: entry.item_group,
				categoryLabel: labelOf(entry),
				label: section.label || "",
				color: normalizeColor(section.color),
			})
			for (const group of section.groups || []) if (!sectionOf.has(group)) sectionOf.set(group, index)
		}
		for (const [code, values] of Object.entries(entry.items || {})) said.set(code, { place: Number(values?.[0]) || 0, minutes: Number(values?.[1]) || 0 })
	}
	return sections.length ? { sections, sectionOf, said } : null
}

/** What the button of a filter reads: the category as the person named it; the articles that are in none; else the group's own name. */
export function labelOf(entry) {
	if (!entry) return ""
	if (!Array.isArray(entry.sections)) return __(entry.item_group)
	return entry.label || __("Others")
}

/** The title an article stands under, null outside the list. */
export function sectionFor(item, list) {
	const index = list?.sectionOf.get(item?.item_group)
	return index === undefined ? null : list.sections[index]
}

/** The minutes a service takes, 0 for what takes none. */
export function minutesFor(item, list) {
	return list?.said.get(item?.item_code)?.minutes || 0
}

/** The articles in the order of the list: title after title, by their place, then by name. What the list does not know comes last, in the order it came. */
export function arrange(items, list) {
	if (!list) return items
	const rankOf = (item) => list.sectionOf.get(item.item_group) ?? LAST
	const placeOf = (item) => list.said.get(item.item_code)?.place || LAST
	return items
		.map((item, index) => ({ item, index, rank: rankOf(item), place: placeOf(item) }))
		.sort(
			(a, b) =>
				a.rank - b.rank ||
				(a.rank === LAST
					? a.index - b.index
					: a.place - b.place || (a.item.item_name || "").localeCompare(b.item.item_name || "") || a.index - b.index)
		)
		.map((row) => row.item)
}

/**
 * The titles to draw before an article: `{ [item_code]: [{ kind: "category" | "sub", label, color, key }] }`. The category is said where several of them show
 * (`withCategories`), a sub-category always. The articles a category holds outside its sub-categories stand first, under its title alone.
 */
export function titlesBefore(items, list, withCategories) {
	const titles = {}
	if (!list) return titles
	let current = null
	for (const item of items || []) {
		const section = sectionFor(item, list)
		if (section === current) continue
		const said = []
		// An article of a group the list does not know: said to be apart, or it would read as the last category's
		if (!section) {
			if (current && withCategories) said.push({ kind: "category", label: __("Others"), color: "", key: "others" })
		} else {
			if (withCategories && section.category !== current?.category) said.push({ kind: "category", label: section.categoryLabel, color: "", key: section.category })
			if (section.label) said.push({ kind: "sub", label: section.label, color: section.color, key: section.key })
		}
		if (said.length) titles[item.item_code] = said
		current = section
	}
	return titles
}

/** The colours of a tile without a picture, from the colour of its title (or the one the manager gave the article): custom properties for the stylesheet. */
export function tileColors(hex) {
	const color = normalizeColor(hex)
	if (!color) return {}
	const rgb = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16)).join(", ")
	return { "--tile-color": color, "--tile-edge": `rgba(${rgb}, 0.5)`, "--tile-tint": `rgba(${rgb}, 0.12)` }
}
