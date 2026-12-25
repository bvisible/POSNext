//// Neoffice — added file (no upstream equivalent). Which preparation station prepares a dish: the till's own copy of `pos_next/restaurant/flows.py`
//// (22.12.2026), held to the same cases by the two suites (stationRouting.spec.js, test_the_named_service_flows.py). An order takes one flow of the
//// restaurant (by its till, the room of its table, on site or taken away); the dish goes to the first station of that flow that prepares it.
import { isDirectService } from "@/utils/directService"

const ANY = "Any"
const TAKEAWAY = "Takeaway"

/** What chooses the flow of the order in the cart: the room of its table, and whether it is taken away. `counter`: it is typed at a table of direct service, where a station may have nothing to see. */
export function orderPlace(cart) {
	return { area: cart?.restaurantTable?.area || null, takeaway: Boolean(cart?.isTakeaway), counter: isDirectService(cart?.restaurantTable) }
}

/** Whether what is typed at a counter for this station is served on the spot instead of going to it: the box of its row in the flow (25.12.2026). */
export const servesAtTheCounter = (flow, station) => Boolean(flow?.stations?.some((row) => row.station === station && Number(row.served_at_counter)))

/**
 * The flow an order takes: the one in service that names the most of what the order is, then the oldest; else the default one.
 * @param {Array<Object>} flows - as `get_station_items_map` gives them: the default one first, then the oldest
 * @param {{ till?: string|null, area?: string|null, takeaway?: boolean }} order
 * @returns {Object|null} null only where the restaurant has no flow
 */
export function chooseFlow(flows, { till = null, area = null, takeaway = false } = {}) {
	let best = null
	let most = 0
	for (const flow of flows || []) {
		if (Number(flow.is_default) || !Number(flow.is_active)) continue
		let named = 0
		if (flow.tills?.length) {
			if (!flow.tills.includes(till)) continue
			named += 1
		}
		if (flow.areas?.length) {
			if (!flow.areas.includes(area)) continue
			named += 1
		}
		const kind = flow.order_type || ANY
		if (kind !== ANY) {
			if ((kind === TAKEAWAY) !== Boolean(takeaway)) continue
			named += 1
		}
		if (named > most) {
			best = flow
			most = named
		}
	}
	return best || (flows || []).find((flow) => Number(flow.is_default)) || null
}

/**
 * Where a dish goes in a flow. `unrouted`: a station of the restaurant prepares it, none of this flow does; `no_station`: none prepares it, or the flow
 * prepares nothing (a self-service). `served`: it is typed at a counter, whoever rings it up prepares it and hands it over.
 * @param {Object|null} flow
 * @param {{ byItem?: string[], byGroup?: string[], active?: string[], counter?: boolean }} stations - the names of the stations that name the dish, that name its item group,
 *   and those in service, the oldest first; and whether the order is typed at a counter
 * @returns {{ station: string|null, status: "routed"|"unrouted"|"no_station"|"served" }}
 */
export function placeDish(flow, { byItem = [], byGroup = [], active = [], counter = false } = {}) {
	const first = (names) => names.find((name) => byItem.includes(name)) || names.find((name) => byGroup.includes(name)) || null
	if (!flow) {
		const found = first(active)
		return { station: found, status: found ? "routed" : "no_station" }
	}
	const here = (flow.stations || []).map((row) => row.station).filter((name) => active.includes(name))
	const found = first(here) || (active.includes(flow.default_station) ? flow.default_station : null)
	if (counter && servesAtTheCounter(flow, found)) return { station: null, status: "served" }
	if (found) return { station: found, status: "routed" }
	return { station: null, status: here.length && first(active) ? "unrouted" : "no_station" }
}
