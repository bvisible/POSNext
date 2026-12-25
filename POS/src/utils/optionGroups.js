// //// Neoffice — added file (no upstream equivalent). When a group of options is offered (asked on 23.12.2026: a beer may take a grenadine, but the till must
// //// not ask it at every beer). A group is offered as soon as the dish is ordered (« ask_when_ordering », on by default, as every group was before), or it waits:
// //// the till then adds the dish without a word, and the option is added from the pencil of its line. A required group is always asked: the order cannot do without it.

import { isMenuLine } from "@/utils/menuGroups"
import { isOfferedRow } from "@/utils/offeredRows"

const isOn = (value) => Boolean(Number(value))

/** Whether the till offers this group as soon as the dish is ordered. */
export function asksWhenOrdering(group) {
	if (isOn(group?.required)) return true
	const asked = group?.ask_when_ordering
	return asked === undefined || asked === null || isOn(asked)
}

/**
 * How many options of a group go together: one for « Single »; for « Multiple » what « Max Selections » says from two up, else no limit. That field is born at 1 and no window of the till
 * shows it: a group switched to « Multiple » kept its 1, and the till refused the second sauce of a hot dog without a word (25.12.2026).
 */
export function mostChoices(group) {
	if (group?.selection_type === "Single") return 1
	const most = Number(group?.max_selections) || 0
	return most > 1 ? most : Number.POSITIVE_INFINITY
}

/** The groups of a dish the till offers as soon as it is ordered; none: the dish is added without opening anything. */
export function groupsAskedWhenOrdering(groups) {
	return (groups || []).filter(asksWhenOrdering)
}

/**
 * The options chosen on a line, by the name its groups have now: `{ [group_name]: [option names] }`. A line keeps the name its group had when it was ordered, and that name may be corrected
 * since (asked on 25.12.2026): the group is then the only one of the dish that holds all the options chosen. Without it the window opened with nothing ticked, and what it saved took the
 * option off the line, with its price.
 * @param {Array} saved - What the line keeps (`posa_item_modifiers`, read)
 * @param {Array} groups - The groups of options of the dish
 */
export function choicesOfALine(saved, groups) {
	const kept = Array.isArray(saved) ? saved : []
	const taken = new Set(kept.map((choice) => choice.group))
	const nameNow = (choice, names) => {
		if (!names.length || (groups || []).some((group) => group.group_name === choice.group)) return choice.group
		const holding = (groups || []).filter(
			(group) => !taken.has(group.group_name) && names.every((name) => (group.options || []).some((option) => option.option_name === name)),
		)
		return holding.length === 1 ? holding[0].group_name : choice.group
	}
	const chosen = {}
	for (const choice of kept) {
		const names = (choice.options || []).map((option) => option.name)
		chosen[nameNow(choice, names)] = names
	}
	return chosen
}

function carriesOptions(line) {
	try {
		const chosen = JSON.parse(line.posa_item_modifiers || "[]")
		return Array.isArray(chosen) ? chosen.length > 0 : Boolean(chosen)
	} catch {
		return true
	}
}

/**
 * Whether an option may be given to some of the units of a line and not to the others (two beers, one with grenadine). Only a line whose units
 * are alike and counted one by one: not a line that carries options already, an offered or free row, a dish of a menu, a line a package pays, serial
 * numbers, or a discount set as an amount, which is the whole line's.
 */
export function canTakeOptionsForSome(line) {
	const quantity = Number(line?.quantity)
	if (!Number.isInteger(quantity) || quantity < 2) return false
	if (line.is_free_item || isOfferedRow(line) || isMenuLine(line) || line.customer_package) return false
	if (line.has_serial_no && line.serial_no) return false
	if (line.discount_mode === "amount") return false
	return !carriesOptions(line)
}
