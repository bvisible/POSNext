//// Neoffice — added file (no upstream equivalent). Which preparation station prepares a dish for the area of its table
//// (restaurant flow, layer 1, 20.12.2026). The same rule as `pos_next/restaurant/routing.py`: the stations that prepare the dish (the
//// item itself, else its group), kept to those that serve the area (a station with no area serves every area); one that names the
//// area beats one that serves all; then the first in the list (the oldest). A dish with no table has no area: every station is a candidate.

/**
 * @param {Array<{station: string, areas?: string[]}>} candidates - the stations that prepare the dish, oldest first
 * @param {string|null|undefined} areaId - the area of the table, if any
 * @returns {{station: object|null, status: "routed"|"unrouted"|"no_station"}}
 */
export function routeDish(candidates, areaId) {
	if (!candidates || !candidates.length) return { station: null, status: "no_station" }
	let named = null
	let serving = null
	for (const info of candidates) {
		const areas = info.areas || []
		if (!areas.length || !areaId) {
			serving = serving || info
		} else if (areas.includes(areaId)) {
			named = named || info
		}
	}
	const found = named || serving
	return found ? { station: found, status: "routed" } : { station: null, status: "unrouted" }
}
