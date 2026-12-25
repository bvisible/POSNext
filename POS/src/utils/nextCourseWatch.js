//// Neoffice — added file (no upstream equivalent). The kitchen's notice that the next course is ordered (NeoResto lot 1, Daniel, 01.11: « quand on commande la suite il doit y avoir un popup à la cuisine, et
//// aussi un son pour aviser »). The waiter's gesture releases the dishes held back at a table, and they reach the kitchen as a new send on a ticket that is already on the screen; nothing told the cooks.
////
//// There is NO new realtime event: the screen already reads its orders (every 15 seconds and on each `kds_update`), and each dish carries the time it left for the kitchen (`kds_sent_at`, utils/courseTimer).
//// The notice is a comparison between two readings of the same orders, written ONCE here and tested without a screen:
////
//// - an order that was ALREADY on the screen at the last reading, with dishes sent before it, and whose latest send is newer: the next course is ordered. The first reading of a screen is only what the next
////   ones are compared with, and a ticket the last reading did not hold is a new ticket, not a next course. A takeaway has no next course.
//// - the dishes counted are those of the stations the screen shows (the station chip, or all of them), and the courses named are their families (Starter, Main, Dessert).
//// - a send of drinks alone is no next course (a beer ordered late), nor is a dish of no family where the restaurant has families; a restaurant that has none at all is told of every later send, without a course.
//// - never twice for the same send (the key is the order and the time of the send), and a stale answer that arrives after a newer one changes nothing: what was seen of an order never goes back.
//// - an ADDITION (Daniel, 05.11: « il faut faire un pop-up, parce qu'autrement, en cuisine, ils ne savent pas qu'on a rajouté cette information sur leur ticket »): a later send that brings MORE of a dish than the last reading
////   held for that ticket (a starter forgotten, a guest who comes late) is told as an addition, with what was added, whatever its course, and a drink counts on a station's own screen (the bar). A next course
////   released by the waiter brings no more dishes than the ticket held (they were there, held back), so it stays a next course.
//// - a CHANGE (24.12.2026): a dish the kitchen has, given an option or a remark since (« une bière, puis de la grenadine »), or that lost one. No send tells it, the line keeps its own; the ticket held as many of
////   the dish at the last reading, but not like this. Told as an addition is, with what the dish is now.
//// - a dish that ARRIVES from another station (25.12.2026) is news at the station it reaches, as one the till sends is: it counts there from the moment it was handed on (utils/stationSteps, `linesAt`). The screen of
////   every station is told nothing: whoever handed the dish on stands in front of it.
//// - where the kitchen prepares ahead (NeoResto lot 1, the service rhythm, Daniel, 01.11), the next course is not SENT, it is CALLED: its dishes are on the ticket from « Valider », marked ahead, and the room's call stamps
////   `kds_called_at` on them. A dish counts from its call (utils/courseCall.goAt, read by utils/courseTimer), so the notice goes off on the call, names the families of the dishes called, and stays quiet when a course merely
////   arrives ahead or when the kitchen starts or finishes one that is not called.

import { earliestSendAt, latestSendAt, linesOfLatestSend } from "@/utils/courseTimer"
import { extrasOf } from "@/utils/changedSentLines"
import { hasLeftForTheKitchen } from "@/utils/lineKitchenState"
import { COURSES, familyOf } from "@/utils/serviceFamilies"
import { linesAt } from "@/utils/stationSteps"
//// Neoffice — the table's label with the group's rank when the table has several (NeoResto lot 1, notes)
import { orderTableLabel } from "@/utils/tableNotes"

/** The later of two times, either of which may be NaN (no time known). */
function later(first, second) {
	if (Number.isNaN(first)) return second
	if (Number.isNaN(second)) return first
	return Math.max(first, second)
}

/** The quantity of each dish of a ticket, whatever the state of its lines (a held line is part of the order): `item_code -> units`. */
function quantitiesOf(lines) {
	const quantities = new Map()
	for (const line of lines) {
		const code = line?.item_code
		if (!code) continue
		quantities.set(code, (quantities.get(code) || 0) + (Number(line.qty) || 0))
	}
	return quantities
}

/**
 * What a send brings MORE of than the ticket held at the last reading: the dishes of the latest send whose total quantity on the ticket went up, with the units added.
 * Nothing for a ticket the last reading did not hold (nothing to compare with).
 */
function addedSince(before, now, send) {
	if (!before) return []
	const added = []
	const told = new Set()
	for (const line of send) {
		const code = line?.item_code
		if (!code || told.has(code)) continue
		const units = (now.get(code) || 0) - (before.get(code) || 0)
		if (units > 0) {
			told.add(code)
			added.push({ item_code: code, name: line.item_name || code, qty: units, family: familyOf(line) })
		}
	}
	return added
}

/** The units of each dish by what it carries (its options, its remark): `item_code|extras -> { units, line, extras }`. */
function dressedOf(lines) {
	const dressed = new Map()
	for (const line of lines) {
		if (!line?.item_code) continue
		const extras = extrasOf(line)
		const key = JSON.stringify([line.item_code, extras])
		const known = dressed.get(key)
		if (known) known.units += Number(line.qty) || 0
		else dressed.set(key, { units: Number(line.qty) || 0, line, extras })
	}
	return dressed
}

/**
 * The dishes that are not as the last reading held them: more units of a dish with these options, where the ticket holds no more of the dish itself (that is an addition, `addedSince`).
 */
function changedSince(before, now, lines) {
	if (!before?.dressed) return []
	const told = []
	for (const [key, { units, line, extras }] of dressedOf(lines)) {
		const more = Math.round((units - (before.dressed.get(key)?.units || 0)) * 10000) / 10000
		const code = line.item_code
		if (more <= 0 || !hasLeftForTheKitchen(line) || !before.quantities.has(code) || (now.get(code) || 0) > before.quantities.get(code)) continue
		told.push({ item_code: code, name: line.item_name || code, qty: more, family: familyOf(line), extras, changed: true })
	}
	return told
}

/** The table a notice names: what the ticket shows, else the table's code. */
//// Neoffice — « Table 5.2 · Dupont » when the table has several groups (NeoResto lot 1, notes): the notice names the group whose course is called
const tableOf = (order) => orderTableLabel(order)

/** The courses of the dishes of a send, in the order of the meal, once each. */
function coursesOf(lines) {
	const families = new Set(lines.map(familyOf))
	return COURSES.filter((course) => families.has(course))
}

/**
 * Whether a send is a next course. Where the restaurant has courses (some dish of the order carries a family), the send must hold one of them: a drink ordered late is
 * not the next course, and neither is a dish with no family. Where it has none, every later send counts.
 */
function isNextCourse(send, lines) {
	if (coursesOf(send).length) return true
	return !lines.some((line) => familyOf(line))
}

/**
 * Compares a reading of the screen's orders with the last one.
 *
 * @param {Array<Object>} orders - The orders of `get_kds_orders`, as the screen reads them
 * @param {{ orders: Map<string, { left: boolean, sentAt: number }>, alerted: Set<string>, newestSendAt: number }|null} memory - What the last call gave back; `null` for the first reading of a screen
 * @param {{ station?: string }} [scope] - The station the screen shows, none for all of them
 * @returns {{ alerts: Array<{ key: string, order: string, table: string, families: string[], sentAt: number, count: number }>, memory: Object }}
 *   The notices to give (none on the first reading) and the memory to hand to the next call. The memory handed in is not changed.
 */
export function readNextCourses(orders, memory, { station = "" } = {}) {
	const known = new Map()
	const alerted = new Set()
	const alerts = []
	// The newest send the screen had seen at the last reading, and at this one: a ticket the last reading did not hold is new, or was only out of the list (see below)
	const newestBefore = memory?.newestSendAt ?? Number.NaN
	let newestNow = newestBefore

	for (const order of orders || []) {
		if (!order?.name) continue
		const lines = linesAt(order, station)
		const left = lines.some(hasLeftForTheKitchen)
		const sentAt = latestSendAt(lines)
		const before = memory?.orders.get(order.name)
		newestNow = later(newestNow, sentAt)

		const quantities = quantitiesOf(lines)
		known.set(order.name, {
			left: left || Boolean(before?.left),
			sentAt: before ? later(before.sentAt, sentAt) : sentAt,
			quantities,
			dressed: dressedOf(lines),
			modified: order.modified || before?.modified || "",
		})
		for (const key of memory?.alerted || []) if (key.startsWith(`${order.name}|`)) alerted.add(key)

		// //// Neoffice — a ticket the last reading did not hold is NOT always a new ticket: the server leaves an order out of the kitchen's list while none of its dishes is still to cook
		// //// (everything sent was delivered and the next course is held back), and it comes back when the waiter orders the next course, which is the most common one of a service
		// //// (Daniel, 01.11: no popup on a table whose starters were all delivered). Such an order has a send older than the newest the screen had seen, and a send newer than it; a
		// //// brand-new ticket has every send newer than anything seen.
		const earliest = earliestSendAt(lines)
		const comesBack =
			Boolean(memory) &&
			!before &&
			left &&
			!Number.isNaN(sentAt) &&
			!Number.isNaN(earliest) &&
			!Number.isNaN(newestBefore) &&
			earliest <= newestBefore &&
			sentAt > newestBefore
		//// Neoffice — what changed on dishes the kitchen has (24.12.2026). An answer older than the last reading says nothing
		const stale = Boolean(before?.modified && order.modified && order.modified < before.modified)
		const changed = before?.left && !stale ? changedSince(before, quantities, lines) : []
		const newer =
			comesBack || (before && left && !Number.isNaN(sentAt) && (Number.isNaN(before.sentAt) || sentAt > before.sentAt))
		if ((!newer && !changed.length) || (before && !before.left) || order.is_takeaway) continue
		const table = tableOf(order)
		const send = linesOfLatestSend(lines)
		if (!newer) {
			if (table) alerts.push({ key: `${order.name}|${order.modified || sentAt}|changed`, kind: "addition", order: order.name, table, families: [], sentAt, count: changed.length, added: changed })
			continue
		}
		const key = `${order.name}|${sentAt}`
		//// Neoffice — an addition: more of a dish than the ticket held (Daniel, 05.11). A station's own screen is told of any addition, its drinks included (the bar); the screen of every station is not told of a drink
		const added = [...addedSince(before?.quantities, quantities, send).filter((dish) => station || dish.family !== "Drink"), ...changed]
		if (!table || alerted.has(key) || !(added.length || isNextCourse(send, lines))) continue
		alerted.add(key)
		alerts.push({
			key,
			kind: added.length ? "addition" : "course",
			order: order.name,
			table,
			families: coursesOf(send),
			sentAt,
			count: send.length,
			added,
		})
	}

	return { alerts, memory: { orders: known, alerted, newestSendAt: newestNow } }
}
