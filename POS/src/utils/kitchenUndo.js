//// Neoffice — added file (no upstream equivalent). The five seconds in which a mis-tap on « Ready » or « Deliver » can be taken back (NeoResto lot 1, task 38a-2,
//// ruling 112). A ticket that is marked ready leaves the cook's screen and one that is delivered leaves everyone's, so a finger that slipped was a ticket gone with
//// no way back but the list of what waits at the pass. A small toast says what just happened and offers « Undo » for five seconds; undoing puts each dish back in
//// the state it was in, one call per line (the server moves one line by its id, and back as well as forward, as the call-back to preparation does).
//// The rules of WHAT to put back are here, written once for the kitchen's card and the runner's, and read without a screen.

//// Neoffice — a line cooked in part is put back EXACTLY (kitchen test of 01.11, a line of six marked ready for four): its state is its status AND its two counters
//// (`kds_ready_qty`, units cooked; `kds_delivered_qty`, units delivered). The state before a move can be given whole (`dishState`), and the call that puts it back
//// carries the counters (`restore`), so that « four of six ready » comes back to what was cooked before, and a delivery of the cooked units to what was delivered before.

//// Neoffice — a line is named by its own id (`name`, the Sales Invoice Item's; maintenance#2075): two lines of one dish (another round, another course) have a
//// state each, so a move and its undo name the LINE (`row`), and the server moves that line only. A line the server sent without its id (an older server) is
//// still moved with every line of its dish, by its item code, as it always was.

//// Neoffice — and a dish may have gone through a step of its station, or on to the next station (25.12.2026, utils/stationSteps): its state says where it was too, so that the screen puts it back whole,
//// and to a server that gives the way of each order (`ways`) a move and its undo name the station the screen showed it at. One that has gone on since does not move with a late press.

const COUNTERS = ["kds_ready_qty", "kds_delivered_qty"]
const PLACE = ["kds_step", "preparation_station"]
const WORDS = ["station_name", "went_to", "went_to_name"]

/**
 * The state of a line, to keep before a move: its status, when the server tells them its two counters, and where it is on its way (its step, its station). Given back to the line, it is as it was.
 *
 * @param {{ kds_status?: string, kds_ready_qty?: number, kds_delivered_qty?: number, kds_step?: string, preparation_station?: string }|null|undefined} line
 * @returns {{ kds_status?: string, kds_ready_qty?: number, kds_delivered_qty?: number, kds_step?: string, preparation_station?: string }}
 */
export function dishState(line) {
	const state = {}
	if (!line) return state
	if (line.kds_status !== undefined) state.kds_status = line.kds_status
	for (const key of COUNTERS) if (line[key] !== undefined && line[key] !== null) state[key] = line[key]
	for (const key of [...PLACE, ...WORDS]) state[key] = line[key]
	return state
}

const alike = (before, after, keys, same) => keys.every((key) => before[key] === undefined || after?.[key] === undefined || same(before[key], after[key]))
const sameCounters = (before, after) => alike(before, after, COUNTERS, (one, other) => Number(one) === Number(other))
const samePlace = (before, after) => alike(before, after, PLACE, (one, other) => (one || "") === (other || ""))

/**
 * The lines of the screen to move, one call each: a line that has its id is moved alone, by its id (`row`); the lines that have none are moved together with
 * every line of their dish, one call per item code, as the server always did for them.
 *
 * @param {{ name?: string, item_code?: string, preparation_station?: string }[]} dishes - As the screen shows them, before the move
 * @param {{ ways?: object }} [order] - Their order: with `ways`, each line is named with the station it is at
 * @returns {{ item_code: string, row?: string, station?: string }[]}
 */
export function linesToMove(dishes, { ways } = {}) {
	const targets = []
	const codes = new Set()
	for (const dish of dishes || []) {
		if (!dish?.item_code && !dish?.name) continue
		if (dish.name) {
			targets.push({ item_code: dish.item_code, row: dish.name, ...(ways ? { station: dish.preparation_station } : {}) })
			continue
		}
		if (codes.has(dish.item_code)) continue
		codes.add(dish.item_code)
		targets.push({ item_code: dish.item_code })
	}
	return targets
}

/**
 * The params of one call that moves a line (by its id) or the lines of a dish (by its item code) of an order.
 *
 * @param {string} invoice
 * @param {{ item_code?: string, row?: string, station?: string }} target
 * @param {string} status
 * @param {string} [step] - The step of its station the press reaches
 * @returns {object}
 */
export function moveParams(invoice, target, status, step) {
	const params = { invoice_name: invoice, item_code: target.item_code, status }
	if (target.row) params.row = target.row
	if (target.station) params.station = target.station
	if (step) params.step = step
	return params
}

/**
 * The dishes to put back after a move: one entry per line that changed (by its id), with the state it had before. The lines of an item that have no id are put
 * back together (the server moves them together), to the state of the first of them.
 *
 * @param {{ invoice: string, dishes: { name?: string, item_code?: string, kds_status?: string, kds_ready_qty?: number, kds_delivered_qty?: number }[], before: (string|object|undefined)[], ways?: object }[]} moves
 *   For each invoice, its dishes as they are AFTER the move and, at the same index, the state each had BEFORE it: its status, or its whole state (`dishState`); `ways`: those of the order, when the server gives them
 * @returns {{ invoice: string, item_code: string, row?: string, status: string, ready_qty?: number, delivered_qty?: number, station?: string, step?: string }[]} Nothing for a dish that did not change, one with no item code nor id, or one that had no state
 */
export function dishesToPutBack(moves) {
	const entries = []
	const seen = new Set()
	for (const { invoice, dishes, before, ways } of moves || []) {
		;(dishes || []).forEach((dish, index) => {
			const state = typeof before?.[index] === "string" ? { kds_status: before[index] } : before?.[index]
			const from = state?.kds_status
			if ((!dish?.item_code && !dish?.name) || !from) return
			// A line cooked in part keeps its status when the kitchen or the runner moves units: it changed when its counters did
			//// Neoffice — and so did one that only reached another step, or the next station
			if (from === dish.kds_status && sameCounters(state, dish) && samePlace(state, dish)) return
			const key = dish.name ? `${invoice}\u0000row\u0000${dish.name}` : `${invoice}\u0000${dish.item_code}`
			if (seen.has(key)) return
			seen.add(key)
			const entry = { invoice, item_code: dish.item_code, status: from }
			if (dish.name) entry.row = dish.name
			if (state.kds_ready_qty !== undefined) entry.ready_qty = state.kds_ready_qty
			if (state.kds_delivered_qty !== undefined) entry.delivered_qty = state.kds_delivered_qty
			if (ways) entry.station = state.preparation_station
			if (ways && state.kds_step) entry.step = state.kds_step
			entries.push(entry)
		})
	}
	return entries
}

/**
 * The calls that put the entries back, as [method, params]. An entry that names counters restores them with the status; one that names its line puts that line back alone; one that names its station
 * always says it is a move taken back (`restore`): the server would take it for a press, and a press never brings a dish back from the next station.
 *
 * @param {{ invoice: string, item_code: string, row?: string, status: string, ready_qty?: number, delivered_qty?: number, station?: string, step?: string }[]} entries
 * @returns {[string, object][]}
 */
export function putBackCalls(entries) {
	return (entries || []).map(({ invoice, item_code, row, status, ready_qty, delivered_qty, station, step }) => {
		const params = moveParams(invoice, { item_code, row, station }, status)
		if (station || ready_qty !== undefined || delivered_qty !== undefined)
			params.restore = JSON.stringify({ ready_qty, delivered_qty, step })
		return ["pos_next.api.restaurant.update_item_kds_status", params]
	})
}

/** The moves worth offering to undo: a dish that has become ready, or delivered. Starting a dish is no mis-tap that costs a ticket. */
export const UNDOABLE_STATUSES = ["Ready", "Delivered"]

/**
 * Put the entries back, one call each, in order. Stops at the first refusal and says so by throwing: the caller tells the user.
 *
 * @param {(method: string, params: object) => Promise<unknown>} call - The app's call
 * @param {{ invoice: string, item_code: string, status: string }[]} entries
 */
export async function putBack(call, entries) {
	for (const [method, params] of putBackCalls(entries))
		await call(method, params)
}
