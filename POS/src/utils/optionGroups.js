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

/** The groups of a dish the till offers as soon as it is ordered; none: the dish is added without opening anything. */
export function groupsAskedWhenOrdering(groups) {
	return (groups || []).filter(asksWhenOrdering)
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
