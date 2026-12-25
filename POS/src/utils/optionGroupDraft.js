//// Neoffice — added file (no upstream equivalent). A group of options while somebody changes it, and what its closed row says (asked on 25.12.2026: the window told the dishes of a group in three
//// small grey codes, and « Done » closed it without saving what was still shown as changed). The window draws, this works out: a group is changed on a copy, thrown away by « Cancel ».
import { asksWhenOrdering } from "@/utils/optionGroups"
import { amountOf } from "@/utils/menuEditor"
import { priceText } from "@/utils/priceText"

const isOn = (value) => Boolean(Number(value))
const byName = (a, b) => a.localeCompare(b)
const noChoice = () => ({ option_name: "", price: "", counts: "", is_default: 0 })

/** An amount as its field shows it once left: « 1,5 » is « 1.50 », zero is an empty field, and what is no number stays for its author to see. */
export function tidyAmount(typed) {
	const amount = amountOf(typed)
	if (Number.isNaN(amount)) return typed
	return amount ? priceText(amount) : ""
}

/** The copy of a group its form writes in; `null` for a new one, which starts with one row to fill in. */
export function draftOf(group) {
	return {
		name: group?.name || "",
		group_name: group?.group_name || "",
		several: group?.selection_type === "Multiple",
		required: isOn(group?.required),
		// What the group holds: a required one is asked anyway, and finds its own answer again if it is no longer required
		asked: asksWhenOrdering({ ask_when_ordering: group?.ask_when_ordering }),
		options: group
			? (group.options || []).map((option) => ({
					option_name: option.option_name || "",
					price: tidyAmount(option.price_adjustment),
					counts: Number(option.quantity_value) ? String(option.quantity_value) : "",
					is_default: isOn(option.is_default) ? 1 : 0,
				}))
			: [noChoice()],
		dishes: [...(group?.applicable_items || [])],
		families: [...(group?.applicable_item_groups || [])],
		everyDish: isOn(group?.apply_to_all_items),
	}
}

/** One more row for a choice. */
export const addChoice = (draft) => draft.options.push(noChoice())

const isWritten = (row) => Boolean(row.option_name.trim() || String(row.price).trim() || String(row.counts).trim())

/**
 * What is wrong with a draft before it is sent: `"name"`, `"nothing"` (no choice: the till would open an empty window at the order), `"choice"` (a supplement or a count without a name),
 * `"amount"` (no number, a count below zero), or `""`.
 */
export function problemOf(draft) {
	if (!draft.group_name.trim()) return "name"
	const rows = draft.options.filter(isWritten)
	if (!rows.length) return "nothing"
	if (rows.some((row) => !row.option_name.trim())) return "choice"
	return rows.some((row) => Number.isNaN(amountOf(row.price)) || !(amountOf(row.counts) >= 0)) ? "amount" : ""
}

const asSaid = (draft) =>
	JSON.stringify([
		draft.group_name.trim(),
		draft.several,
		draft.required,
		draft.required || draft.asked,
		draft.options.filter(isWritten).map((row) => [row.option_name.trim(), amountOf(row.price), amountOf(row.counts), row.is_default]),
		[...draft.dishes].sort(),
		[...draft.families].sort(),
	])

/** Whether a draft says something else than its group (`null`: a new one). */
export const isChanged = (draft, group) => asSaid(draft) !== asSaid(draftOf(group))

/**
 * What the site is sent for a draft (`save_product_option_group`, `create_product_option_group`).
 * @param {Function} groupOf - The group of articles of a dish: one whose whole group is given is not said again by itself
 */
export function payloadOf(draft, groupOf = () => "") {
	return {
		...(draft.name ? { name: draft.name } : {}),
		group_name: draft.group_name.trim(),
		selection_type: draft.several ? "Multiple" : "Single",
		required: draft.required ? 1 : 0,
		ask_when_ordering: draft.required || draft.asked ? 1 : 0,
		options: JSON.stringify(
			draft.options
				.filter((row) => row.option_name.trim())
				.map((row) => ({ option_name: row.option_name.trim(), price_adjustment: amountOf(row.price), quantity_value: amountOf(row.counts), is_default: row.is_default })),
		),
		applicable_items: JSON.stringify(draft.dishes.filter((code) => !draft.families.includes(groupOf(code)))),
		applicable_item_groups: JSON.stringify(draft.families),
	}
}

/** The dishes to choose among: those the site lists, and those the group has that it did not list (it could not be read): they are taken off there or nowhere. */
export function withItsOwn(dishes, group) {
	const listed = new Set(dishes.map((dish) => dish.name))
	const names = group?.applicable_item_names || {}
	const own = (group?.applicable_items || []).filter((code) => !listed.has(code))
	return [...dishes, ...own.map((code) => ({ name: code, item_name: names[code] || code, item_group: "" }))]
}

/**
 * The dishes under their group of articles: `[{ name, dishes }]`, the groups in the order the dishes come (the card's), the dishes of each by name.
 * @param {{dishes?: string[], families?: string[]}} given - What an option group is given to already: those groups come first
 * @param {string[]} named - Other groups of articles to list; one with no dish here is listed all the same, as one given whole is
 */
export function familiesOf(dishes, { dishes: given = [], families: whole = [] } = {}, named = []) {
	const families = new Map()
	for (const dish of dishes) families.set(dish.item_group || "", [...(families.get(dish.item_group || "") || []), dish])
	for (const name of [...whole, ...named]) if (!families.has(name)) families.set(name, [])
	const listed = [...families].map(([name, held]) => ({ name, dishes: held.sort((a, b) => byName(a.item_name, b.item_name)) }))
	const isGiven = (family) => whole.includes(family.name) || family.dishes.some((dish) => given.includes(dish.name))
	return [...listed.filter(isGiven), ...listed.filter((family) => !isGiven(family))]
}

/** What the closed row of a group says it is offered on: `{ everyDish, families, dishes }`, the dishes by the name they have now. */
export function proposedOn(group, groupOf = () => "") {
	const families = [...(group.applicable_item_groups || [])]
	const names = group.applicable_item_names || {}
	return {
		everyDish: isOn(group.apply_to_all_items),
		families,
		dishes: (group.applicable_items || [])
			.filter((code) => !families.includes(groupOf(code)))
			.map((code) => names[code] || code)
			.sort(byName),
	}
}

/** The dishes a choice counts, kept or typed, when it is news: 0 for one dish, or for a choice that does not say. */
export function countsOf(typed) {
	const counted = amountOf(typed)
	return counted > 0 && counted !== 1 ? counted : 0
}
