//// Neoffice — added file (no upstream equivalent). The steps a dish goes through at a station, and the station it goes on to, as the flow of its order says (asked on 21 and 22.12.2026:
//// « à la cuisine, on met des étapes, autant d'étapes qu'on veut […] puis après on passe au flux suivant »; built on 25.12).
////
//// The server gives each order its `ways`: for every station its dishes are at, `{ steps, use_runner, next, next_label }` (pos_next/api/restaurant.py, `get_kds_orders`). The same kitchen may
//// have two steps inside and one on the terrace: what a ticket's buttons say is the order's, never the screen's. How far a dish is on that way is one rule, written here and on the server
//// (pos_next/restaurant/dish_way.py, `position`), both read against pos_next/tests/station_way_cases.json.
////
//// A dish handed on is « Preparing » for the tills and the guests; the kitchen reads it « Pending » at the station it has reached, and « Delivered » (`went_to`) at the one it has left.

import { goAt, isAhead } from "@/utils/courseCall"
import { timeOf } from "@/utils/serverDateTime"

const USUAL = ["Pending", "Preparing", "Ready"]
//// The two ends of a dish's way at a station: whatever stands between them is a step somebody taps
const ENDS = new Set(["Pending", "Ready", "Delivered"])
const TO_COOK = new Set(["Pending", "Preparing"])
const BEGUN = new Set(["Preparing", "Ready"])
const NOT_SENT = new Set(["", "Waiting"])

/** The steps somebody taps at a station, between « to do » and « ready »; the usual one where an older server does not say them. */
export function stepsOf(station) {
	return (station?.steps || USUAL).filter((step) => !ENDS.has(step))
}

/** How far a dish is on the way of its station, 0 for one to do: a press of the kitchen only brings it forward along it. */
export function placeOf(line, station) {
	const steps = stepsOf(station)
	if (line?.kds_status === "Preparing") return 1 + Math.max(steps.indexOf(line.kds_step), 0)
	const last = Math.max(steps.length, 1) + 1
	return { Ready: last, Delivered: last + 1 }[line?.kds_status] ?? 0
}

/** Whether a press (`{ status, step }`) still moves a dish: one the waiter holds back is not the kitchen's, and none goes back. */
export function isBehind(line, { status, step }, station) {
	return !NOT_SENT.has(line?.kds_status || "") && placeOf(line, station) < placeOf({ kds_status: status, kds_step: step }, station)
}

/**
 * The stations of the screen as the flow of ONE order has them: each with its steps, its runner and the station it hands its dishes on to.
 *
 * @param {Object} order - A ticket (`ways`)
 * @param {Array<Object>} stations - The stations of the screen
 * @returns {Array<Object>} those of the screen, and any other one of the order (a dish finishes where it is, though its station has left the screen's list). An older server gives no `ways` and
 *   takes no step but the usual one: asked for another, it answers « in preparation », and the button would ask for it for ever.
 */
export function stationsFor(order, stations) {
	const ways = order?.ways
	if (!ways) return (stations || []).map((station) => (stepsOf(station).length ? { ...station, steps: USUAL } : station))
	const known = (stations || []).map((station) => ({ ...station, ...ways[station.name] }))
	const names = new Set(known.map((station) => station.name))
	return [...known, ...Object.keys(ways).filter((name) => !names.has(name)).map((name) => ({ name, ...ways[name] }))]
}

/** The station where a line is, among the stations of its order. */
export function stationOf(line, stations) {
	return (stations || []).find((station) => station.name === line?.preparation_station)
}

/** A step as it is said to the server: the usual one is every server's first, and has no name to give. */
const asSent = (steps, place) => (place === 0 && steps[0] === "Preparing" ? undefined : steps[place])

const allIn = (states) => (lines) => (lines || []).filter((line) => states.has(line?.kds_status))
const toCook = allIn(TO_COOK)
const begunOf = allIn(BEGUN)

/**
 * The step the next press brings these dishes to, or null when the next press is their last one there (« ready », « deliver », or on to the next station).
 *
 * The least advanced of the dishes BEGUN says it, and the ones nobody has begun come up with them: a side added to a plate being dressed does not send the ticket back to its first step.
 * Dishes of stations whose steps differ (the screen of every station) keep the two usual presses.
 *
 * @param {Array<Object>} lines - The dishes the press would move
 * @param {Array<Object>} stations - The stations as the order's flow has them (`stationsFor`)
 * @param {{ everyDish?: boolean }} [options] - The least advanced of ALL the dishes says it: the menu of a course offers what is left to begin, beside its last press
 * @returns {{ status: "Preparing", step: string|undefined }|null} `step` is left out for the usual one, which every server knows
 */
export function nextStep(lines, stations, { everyDish = false } = {}) {
	const theirs = (line) => stepsOf(stationOf(line, stations))
	const waiting = toCook(lines)
	if (!waiting.length) return null
	const [first, ...others] = waiting.map((line) => theirs(line).join("\n"))
	const alike = others.every((steps) => steps === first)
	const steps = alike ? theirs(waiting[0]) : ["Preparing"]
	const speaking = everyDish ? waiting.filter((line) => theirs(line).length) : begunOf(lines)
	const done = speaking.length ? Math.min(...speaking.map((line) => placeOf(line, { steps }))) : 0
	return done < steps.length ? { status: "Preparing", step: asSent(steps, done) } : null
}

/** The station (`{ next, next_label }`) all these dishes go on to when they are done where they are, or null: they do not all go there. */
export function handsOnTo(lines, stations) {
	const there = toCook(lines).map((line) => stationOf(line, stations))
	return there.length && there[0]?.next && there.every((station) => station?.next === there[0].next) ? there[0] : null
}

/** One press back: the step before, the last one for a dish that is ready, « to do » before the first one. */
export function stepBefore(line, stations) {
	const steps = stepsOf(stationOf(line, stations))
	const before = placeOf(line, { steps }) - 2
	return steps[before] ? { status: "Preparing", step: asSent(steps, before) } : { status: "Pending" }
}

/** The name of the step a dish in progress is at; nothing where the usual one stands alone, whose state says it already. */
export function stepWord(line, stations) {
	if (line?.kds_status !== "Preparing") return ""
	const steps = stepsOf(stationOf(line, stations))
	return steps.join() === "Preparing" ? "" : steps[placeOf(line, { steps }) - 1] || ""
}

/**
 * What a press makes of a dish, on the screen at once, before the server has answered: what the server's own rules will answer (pos_next/restaurant/dish_way.py, `_press_line`).
 *
 * @param {Object} line - The dish, changed in place
 * @param {{ status: string, step?: string }} move - The state the press brings it to
 * @param {Array<Object>} stations - The stations as the order's flow has them (`stationsFor`)
 * @param {boolean} atOneStation - Whether the screen is the one of a station: a dish handed on is done there; on the screen of them all it is to do at the next one
 * @returns {boolean} Whether it went on to the next station
 */
export function bring(line, { status, step }, stations, atOneStation) {
	const station = stationOf(line, stations)
	const steps = stepsOf(station)
	const goesOn = Boolean(station?.next) && !TO_COOK.has(status) && TO_COOK.has(line.kds_status)
	// Called back to the stove, it is at the last step before « ready » again
	const reached = step || (TO_COOK.has(line.kds_status) ? undefined : steps.at(-1))
	const kept = status === "Preparing" && steps.includes(reached) ? reached : null
	if (kept || "kds_step" in line) line.kds_step = kept
	if (!goesOn) line.kds_status = status
	else if (atOneStation) Object.assign(line, { kds_status: "Delivered", went_to: station.next, went_to_name: station.next_label })
	else Object.assign(line, { kds_status: "Pending", preparation_station: station.next, station_name: station.next_label })
	return goesOn
}

/**
 * The dishes of a ticket at a station, each counting from the moment it reached it: a dish another station hands on is news there, as one the till sends is (utils/nextCourseWatch). One sent
 * ahead of its course still counts from the room's call, when that comes later. On the screen of every station a dish counts from the till alone: whoever handed it on stands in front of it.
 *
 * @param {Object} order - A ticket (`items`)
 * @param {string} station - The station of the screen, none for all of them
 * @returns {Array<Object>}
 */
export function linesAt(order, station) {
	const lines = order?.items || []
	if (!station) return lines
	return lines.filter((line) => line?.preparation_station === station).map((line) => {
		if (!(timeOf(line.arrived_at) > timeOf(line.kds_sent_at))) return line
		if (!isAhead(line)) return { ...line, kds_sent_at: line.arrived_at }
		return timeOf(goAt(line)) < timeOf(line.arrived_at) ? { ...line, kds_called_at: line.arrived_at } : line
	})
}
