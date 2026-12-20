//// Neoffice — added file (no upstream equivalent). Paying a PART of a ticket (asked on 2026-12-20: « si on fait rien, ça prend tout; si on
//// commence à cocher, on prend ce qui est coché »). The rules, with no store and no screen: which lines may be ticked, how much of each is
//// ticked, what the selection is worth, and what stays on the ticket. The selection becomes a sale of its own; the rest is put back on the
//// cart once it is paid. Amounts are the lines' own (`amount`), spread over the quantity; the payment window shows the real total.

import { isMenuLine } from "@/utils/menuGroups"
import { isOfferedRow } from "@/utils/offeredRows"

const quantityOf = (row) => Number.parseFloat(row?.quantity ?? row?.qty) || 0
const cents = (value) => Math.round((Number(value) || 0) * 100)
const money = (centimes) => centimes / 100
const roundQuantity = (qty) => Math.round(qty * 10000) / 10000

/**
 * Whether a cart line may be ticked. A line that only exists because of another one (a free gift, an offered row), a menu of a
 * restaurant, or a line paid by sessions of a package, stays with the rest: the offers and the package are worked out again on
 * each of the two tickets, so splitting them would give a different price.
 * @param {Object|null|undefined} row
 * @returns {boolean}
 */
export function isPickable(row) {
	if (!row || quantityOf(row) <= 0) return false
	if (row.is_free_item || isOfferedRow(row) || isMenuLine(row)) return false
	//// Neoffice — a dish the waiter holds back (« Waiting ») has not been ordered yet: it is no part of a bill that is paid before it goes to the kitchen
	if (row.kds_status === "Waiting") return false
	return !row.customer_package
}

/**
 * Whether only a part of a line's quantity may be ticked: a line with serial numbers is taken whole (the serials of the unit
 * are a line's own), and a quantity of one has nothing to divide.
 * @param {Object|null|undefined} row
 * @returns {boolean}
 */
export function canTakeAPart(row) {
	return isPickable(row) && !row.has_serial_no && quantityOf(row) > 1
}

/**
 * The quantity the cashier may tick on a line, as the stepper walks it: from one up to the whole line, a unit at a time, and the
 * whole line last (a line of 2.5 kg steps 1, 2, then 2.5).
 * @param {Object} row
 * @returns {number[]}
 */
export function quantitiesOf(row) {
	const whole = roundQuantity(quantityOf(row))
	if (!canTakeAPart(row)) return [whole]
	const steps = []
	for (let n = 1; n < whole; n++) steps.push(n)
	steps.push(whole)
	return steps
}

/**
 * What ticking a line first takes: the whole line (« si on fait rien, ça prend tout »), and what one press of the stepper does to it.
 * @param {Object} row
 * @param {number} current - The quantity ticked now
 * @param {1|-1} direction
 * @returns {number} The new quantity, kept within the line; 0 when the line is unticked by going under one
 */
export function stepQuantity(row, current, direction) {
	const steps = quantitiesOf(row)
	const index = steps.findIndex((n) => n >= current)
	const at = index < 0 ? steps.length - 1 : index
	const next = at + direction
	if (next < 0) return 0
	return steps[Math.min(next, steps.length - 1)]
}

/**
 * What the selection is worth next to the ticket: the figure of the ticked part, of the whole ticket, and of what stays. A line
 * counts for its amount spread over its quantity, to the centime; the last unit of a line takes the centimes the others left.
 * @param {Array<Object>} rows - The cart's lines
 * @param {(row: Object) => number} pickedOf - The quantity ticked on a line (0 when it is not ticked)
 * @returns {{picked: number, total: number, rest: number, lines: number, units: number, restUnits: number}}
 */
export function selectionFigures(rows, pickedOf) {
	let picked = 0
	let total = 0
	let lines = 0
	let units = 0
	let restUnits = 0
	for (const row of rows || []) {
		const amount = cents(row?.amount)
		total += amount
		const quantity = quantityOf(row)
		const taken = isPickable(row) ? Math.min(Math.max(pickedOf(row) || 0, 0), quantity) : 0
		if (taken > 0) {
			lines += 1
			units += taken
			picked += taken >= quantity ? amount : Math.round((amount * taken) / quantity)
		}
		if (isPickable(row)) restUnits += quantity - taken
	}
	return { picked: money(picked), total: money(total), rest: money(total - picked), lines, units: roundQuantity(units), restUnits: roundQuantity(restUnits) }
}

/**
 * What stays on the ticket once the selection is paid: a copy of each line with the quantity that was not ticked (a line ticked
 * whole is gone), and, untouched, every line that cannot be ticked, except the free gifts of the offers. The copies are plain
 * data, safe to keep and to put back.
 * @param {Array<Object>} rows - The cart's lines
 * @param {(row: Object) => number} pickedOf - The quantity ticked on a line
 * @returns {Array<{row: Object, quantity: number}>}
 */
export function whatStaysOnTheTicket(rows, pickedOf) {
	const stays = []
	for (const row of rows || []) {
		// A free gift is made by an offer: the offers are worked out again on each ticket, so the rest does not carry the old one
		if (row?.is_free_item) continue
		const quantity = quantityOf(row)
		const taken = isPickable(row) ? Math.min(Math.max(pickedOf(row) || 0, 0), quantity) : 0
		const left = roundQuantity(quantity - taken)
		if (left <= 0) continue
		stays.push({ row: JSON.parse(JSON.stringify(row)), quantity: left })
	}
	return stays
}

/**
 * What the cart keeps for the sale of the selection: for each line, the quantity to pay (0 = the line leaves the cart for now).
 * @param {Array<Object>} rows - The cart's lines
 * @param {(row: Object) => number} pickedOf
 * @returns {Array<{row: Object, quantity: number}>} Every line of the cart with the quantity it keeps for this sale
 */
export function whatIsPaidNow(rows, pickedOf) {
	return (rows || []).map((row) => ({
		row,
		quantity: isPickable(row) ? Math.min(Math.max(pickedOf(row) || 0, 0), quantityOf(row)) : 0,
	}))
}

/**
 * Whether the selection can be paid: something is ticked.
 * @param {Array<Object>} rows
 * @param {(row: Object) => number} pickedOf
 * @returns {boolean}
 */
export function hasASelection(rows, pickedOf) {
	return (rows || []).some((row) => isPickable(row) && (pickedOf(row) || 0) > 0)
}

/**
 * What a restaurant's server is asked to move for the selection: each ticked line by its place on the ticket (from 1, the order the
 * server holds the lines in), its item and how many units, and whether everything is ticked (then the table's ticket is paid whole, as
 * a ticket that is not cut).
 * @param {Array<Object>} rows - The cart's lines
 * @param {(row: Object) => number} pickedOf
 * @returns {{ picks: Array<{pos: number, item_code: string, qty: number}>, everything: boolean }}
 */
export function picksForTheServer(rows, pickedOf) {
	const picks = []
	let everything = (rows || []).length > 0
	;(rows || []).forEach((row, index) => {
		const picked = isPickable(row) ? Math.min(Math.max(pickedOf(row) || 0, 0), quantityOf(row)) : 0
		if (picked > 0) picks.push({ pos: index + 1, item_code: row.item_code, qty: roundQuantity(picked) })
		if (picked < quantityOf(row) - 0.00005) everything = false
	})
	return { picks, everything }
}
