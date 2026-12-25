//// Neoffice — added file (no upstream equivalent). A line that had left for the kitchen and that the waiter changed since: an option or a remark given afterwards (« une bière, puis de la grenadine »), its price, a
//// discount, a part of it offered (24.12.2026). The order on the server does not have the change until it is saved, and nothing said so: « Validate » stayed greyed out, « Tables » left without a question, and the option
//// was neither billed nor made. The cart keeps, on the row, what the saved order had before the first change (`holdWhatWasSent`), and a row that no longer says the same is a change to validate. A course held back
//// (« Waiting ») is in the saved order too: changed or taken off, it is a change as well.
import { linesNotSentYet } from "@/utils/removedSentLines"

const HELD = "_sent_terms"
const amount = (value) => Math.round((Number(value) || 0) * 1e6) / 1e6

/** The names of the options a line carries, in their order: the choices of the groups the line keeps as JSON; what cannot be read says nothing. */
export function optionNamesOf(line) {
	try {
		const groups = JSON.parse(line?.posa_item_modifiers || "[]")
		return (Array.isArray(groups) ? groups : []).flatMap((group) => (group.options || []).map((option) => option.name || option.option_name || String(option)))
	} catch {
		return []
	}
}

/** What a dish carries besides itself: its options, then its remark. */
export const extrasOf = (line) => [...optionNamesOf(line), String(line?.posa_special_instructions || "").trim()].filter(Boolean)

const termsOf = (line) =>
	JSON.stringify([
		extrasOf(line),
		amount(line.rate),
		amount(line.discount_percentage),
		amount(line.discount_amount),
		line.posa_is_offered ? 1 : 0,
		amount(line.quantity),
		line.service_family || "",
	])

/**
 * Called before a change the waiter makes to a line: a line the saved order has (sent, or held back) remembers how it was. Only the first call counts, and a line added since remembers nothing.
 * @param {Object|null|undefined} line - The cart row about to change
 */
export function holdWhatWasSent(line) {
	if (line?.kds_status && line[HELD] === undefined) line[HELD] = termsOf(line)
}

/** The order was saved: what the rows say now is what the server has. */
export function forgetWhatWasSent(lines) {
	for (const line of lines || []) {
		if (!line) continue
		delete line[HELD]
		delete line._split_from_sent
		delete line._split_from_row
	}
}

const keyOf = (line) => `${line.item_code}\u0000${line.uom || ""}`

/** The courses the waiter holds back, one entry for each dish and unit with its quantities added up. */
export function heldLinesOf(lines) {
	const dishes = new Map()
	for (const line of lines || []) {
		if (line?.kds_status !== "Waiting" || line.is_free_item) continue
		const known = dishes.get(keyOf(line))
		if (known) known.quantity += Number(line.quantity) || 0
		else dishes.set(keyOf(line), { item_code: line.item_code, item_name: line.item_name || line.item_code, uom: line.uom || "", quantity: Number(line.quantity) || 0, kds_status: "Waiting" })
	}
	return [...dishes.values()]
}

/**
 * The lines of the saved order that are no longer what it has, and the dishes held back that were taken off it. One brought back to what it was is not one.
 * @param {Array<Object>|undefined} lines - The cart's lines
 * @param {Array<Object>} [heldBefore] - The courses held back when the order was read (`heldLinesOf`)
 * @returns {Array<Object>}
 */
export function changedSentLines(lines, heldBefore = []) {
	const changed = (lines || []).filter((line) => line?.kds_status && !line.is_free_item && line[HELD] !== undefined && line[HELD] !== termsOf(line))
	const said = new Set(changed.map(keyOf))
	const now = new Map(heldLinesOf(lines).map((dish) => [keyOf(dish), dish.quantity]))
	return [...changed, ...heldBefore.filter((dish) => !said.has(keyOf(dish)) && amount(dish.quantity - (now.get(keyOf(dish)) || 0)) > 0)]
}

/** What the saved order does not have as the cart says it: the lines never sent, then the changes. The whole of an order that waits on the device (utils/offline/ordersToSend.js). */
export const linesNotSaved = (cart) => (cart.keptOrder ? [...cart.invoiceItems] : [...linesNotSentYet(cart.invoiceItems), ...(cart.changedSentLines || [])])
