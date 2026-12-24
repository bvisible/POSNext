//// Neoffice — added file (no upstream equivalent). A service flow as the « Stations and flows » screen holds it while it is drawn (22.12.2026): what a flow holds and nothing else, so that « changed » and
//// what is sent are the same thing. The rules of a flow are the server's (pos_next/restaurant/flows.py).

export const READY = { till: "Till", runner: "Runner", pass: "Pass" }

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
		stations: (flow?.stations || []).map((row) => ({ station: row.station, ready: row.ready || READY.runner, via: row.via || null })),
		default_station: flow?.default_station || null,
	}
}

export const isChanged = (draft, saved) => JSON.stringify(draft) !== JSON.stringify(draftOf(saved))

/** Add or take off a name of a list (a till, a room), in place. */
export function toggle(list, name) {
	const at = list.indexOf(name)
	if (at >= 0) list.splice(at, 1)
	else list.push(name)
}

/** Move a station one place up (-1) or down (1): the first of the flow that prepares a dish takes it. */
export function moveStation(draft, at, by) {
	const to = at + by
	if (to < 0 || to >= draft.stations.length) return
	const [row] = draft.stations.splice(at, 1)
	draft.stations.splice(to, 0, row)
}

/** Say how a station tells a dish is ready here; a pass takes the only one there is, or keeps the one chosen. */
export function sayReady(row, ready, passes) {
	row.ready = ready
	row.via = ready === READY.pass ? row.via || passes[0]?.name || null : null
}

/** Take a station out of the flow, and with it its part as the station of the dishes nobody prepares. */
export function removeStation(draft, at) {
	const [gone] = draft.stations.splice(at, 1)
	if (gone && draft.default_station === gone.station) draft.default_station = null
}

/** What keeps the flow from being saved, as a key the screen puts in words; null when nothing does. */
export function problemOf(draft) {
	if (!draft.flow_name.trim()) return "name"
	if (!draft.is_default && draft.is_active && draft.order_type === "Any" && !draft.tills.length && !draft.areas.length) return "orders"
	if (draft.stations.some((row) => row.ready === READY.pass && !row.via)) return "pass"
	return null
}
