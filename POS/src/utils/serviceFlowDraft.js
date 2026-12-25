//// Neoffice — added file (no upstream equivalent). A service flow as the « Stations and flows » screen holds it while it is drawn (22.12.2026): what a flow holds and nothing else, so that « changed » and
//// what is sent are the same thing. The rules of a flow are the server's (pos_next/restaurant/flows.py).
//// 25.12.2026: each station has its steps in the flow, and may hand its dishes on to another station of it; the next one stands under it, and one is put between the two without redrawing the rest.
//// It may also see nothing of what is typed at a counter (`served_at_counter`): whoever rings it up makes it.

export const READY = { till: "Till", runner: "Runner", pass: "Pass", station: "Station" }

/** The flow as it is drawn: a copy of the one read, or a new one. */
export function draftOf(flow) {
	return {
		name: flow?.name || null,
		flow_name: flow?.flow_name || "",
		is_default: Boolean(flow?.is_default),
		is_active: flow ? Boolean(flow.is_active) : true,
		order_type: flow?.order_type || "Any",
		tills: [...(flow?.tills || [])],
		areas: [...(flow?.areas || [])],
		stations: (flow?.stations || []).map((row) => ({ station: row.station, ready: row.ready || READY.runner, via: row.via || null, steps: stepsRead(row), served_at_counter: row.served_at_counter })),
		default_station: flow?.default_station || null,
	}
}
// An older server says no steps: none are made up here, and none are sent
const stepsRead = ({ steps }) => (steps ? [...steps] : null)

export const isChanged = (draft, saved) => JSON.stringify(draft) !== JSON.stringify(draftOf(saved))

/** Add or take off a name of a list (a till, a room), in place. */
export function toggle(list, name) {
	const at = list.indexOf(name)
	if (at >= 0) list.splice(at, 1)
	else list.push(name)
}

/**
 * A station of the restaurant as a flow takes it in: with its own steps, its dishes for the runner until somebody says otherwise, or for the till where no station of `rows` has a runner.
 *
 * @param {object} station
 * @param {object[]} [rows] - The stations placed already, in this flow or in the others when it has none
 */
export function placed(station, rows = []) {
	const carried = !rows.length || rows.some((row) => [READY.runner, READY.pass].includes(row.ready))
	return { station: station.name, ready: carried ? READY.runner : READY.till, via: null, steps: stepsRead(station) }
}

const rowOf = (draft, name) => draft.stations.find((row) => row.station === name)
const goesOnTo = (row, name) => row.ready === READY.station && row.via === name

/** The stations whose dishes go on to this one. */
export const feedersOf = (draft, name) => draft.stations.filter((row) => goesOnTo(row, name))

/** Whether dishes are ordered for this station: not one that only takes over what others began, unless the dishes nobody prepares go to it. */
export const isOrderedFor = (draft, { name, families, dishes }) => Boolean(families?.length || dishes || draft.default_station === name || !feedersOf(draft, name).length)

/** Whether a station is drawn under the one that hands its dishes on to it: the two stand, and move, together. */
export const isUnder = (draft, at) => at > 0 && goesOnTo(draft.stations[at - 1], draft.stations[at]?.station)

/** Where the group of a station ends: the station itself, then those drawn under it one after the other. */
export function groupEnd(draft, at) {
	let end = at + 1
	while (end < draft.stations.length && isUnder(draft, end)) end++
	return end
}

/** Move a station with those drawn under it over the group above (-1) or below (1): the first of the flow that prepares a dish takes it. */
export function moveStation(draft, at, by) {
	const rows = draft.stations
	const end = groupEnd(draft, at)
	if (by > 0 && end < rows.length) {
		rows.splice(at, 0, ...rows.splice(end, groupEnd(draft, end) - end))
	} else if (by < 0 && at > 0) {
		let above = at - 1
		while (isUnder(draft, above)) above--
		rows.splice(above, 0, ...rows.splice(at, end - at))
	}
}

/** Say how a station tells a dish is ready here; a pass takes the only one there is, or keeps the one chosen. */
export function sayReady(row, ready, passes) {
	const chosen = row.ready === READY.pass ? row.via : null
	row.ready = ready
	row.via = ready === READY.pass ? chosen || passes[0]?.name || null : null
}

/** The stations the dishes of one go on to, one after the other. */
function furtherFrom(draft, name) {
	const further = []
	let row = rowOf(draft, name)
	while (row?.ready === READY.station && row.via && !further.includes(row.via)) {
		further.push(row.via)
		row = rowOf(draft, row.via)
	}
	return further
}

// In service, with a screen that says when a dish is done there
const hasAScreen = ({ type, active, paper_only }) => active && type !== "Pass" && !paper_only
const comesBack = (draft, name, station) => name === station || furtherFrom(draft, name).includes(station)

/** The stations of the restaurant that can come after one, or between it and the next: no dish would come back from them. */
export function mayTakeOver(draft, at, stations) {
	const { station } = draft.stations[at]
	const already = furtherFrom(draft, station)
	return stations.filter((one) => hasAScreen(one) && !already.includes(one.name) && !comesBack(draft, one.name, station))
}

/** The stations of the flow the dishes of one may go on to instead of the next one it has, which is among them. */
export function mayBeNext(draft, at, stations) {
	const { station, via } = draft.stations[at]
	return stations.filter((one) => rowOf(draft, one.name) && (one.name === via || hasAScreen(one)) && !comesBack(draft, one.name, station))
}

/**
 * Have the dishes of a station go on to another one of the restaurant.
 *
 * The next one stands right under it and hands them on in turn the way they went until now: that is how a station is put in the middle of a flow. One that has its place in the flow already keeps its own way,
 * unless it is put between two.
 */
export function goOnTo(draft, at, station) {
	const from = draft.stations[at]
	const held = rowOf(draft, station.name)
	if (!held || from.ready === READY.station) {
		if (held) draft.stations.splice(draft.stations.indexOf(held), 1)
		draft.stations.splice(draft.stations.indexOf(from) + 1, 0, { ...(held || placed(station)), ready: from.ready, via: from.via })
	}
	Object.assign(from, { ready: READY.station, via: station.name })
}

/** Take a station out of the flow, and with it its part as the station of the dishes nobody prepares; those that handed their dishes on to it take its own way. */
export function removeStation(draft, at) {
	const [gone] = draft.stations.splice(at, 1)
	if (!gone) return
	for (const row of feedersOf(draft, gone.station)) Object.assign(row, { ready: gone.ready, via: gone.via })
	if (draft.default_station === gone.station) draft.default_station = null
}

/** What keeps the flow from being saved, as a key the screen puts in words; null when nothing does. */
export function problemOf(draft) {
	if (!draft.flow_name.trim()) return "name"
	if (!draft.is_default && draft.is_active && draft.order_type === "Any" && !draft.tills.length && !draft.areas.length) return "orders"
	if (draft.stations.some((row) => row.ready === READY.pass && !row.via)) return "pass"
	if (draft.stations.some((row) => row.ready === READY.station && !row.via)) return "next"
	return null
}
