//// Neoffice — added file (no upstream equivalent). Where the screen of a preparation station opens when a chip of the floor plan is pressed
//// (NeoResto lot 1, Daniel, 17.12.2026): as a PANEL over the till, which is the default, or as a screen of its own, in a tab or on a second display.
//// An installed app (a tablet at the bar) has no tab to open, so the panel is what a till with one screen needs; a station that has its own
//// display keeps the separate screen. The choice is the station's own (its field « Screen opening » on its form), never a rule of this code.

export const OPENING_ON_THE_TILL = "On the till"
export const OPENING_SEPARATE = "Separate screen"

/**
 * Whether the screen of a station opens as a panel over the till. A station whose field is empty (a site that has not migrated yet, a station
 * made before the field) opens on the till too: the panel is the default.
 *
 * @param {{ screen_opening?: string|null }|null|undefined} station
 * @returns {boolean}
 */
export function opensOnTheTill(station) {
	return station?.screen_opening !== OPENING_SEPARATE
}

/**
 * Whether the chip of a station asks for the cashier's eye when something waits at it. Only a station that opens on the till needs it (a station with a
 * display of its own is watched there), and the station can turn it off (its field « Blink when something waits », on by default): a kitchen far from the
 * till may not want it.
 *
 * @param {{ screen_opening?: string|null, chip_blinks?: number|boolean|null, paper_only?: number|boolean|null }|null|undefined} station
 * @returns {boolean}
 */
export function blinksWhenSomethingWaits(station) {
	if (!station || Number(station.paper_only)) return false
	if (!opensOnTheTill(station)) return false
	return station.chip_blinks === undefined || station.chip_blinks === null ? true : Boolean(Number(station.chip_blinks))
}

/**
 * How many tickets wait at each station: the tickets none of whose dishes for that station has begun (the band « To do » of its screen, utils/kitchenBands).
 *
 * @param {object[]} orders - The orders of `get_kds_orders`, every station together
 * @param {string[]} stationNames - The stations to count for
 * @param {(order: object) => string} statusOf - `kitchenStatusOf` of utils/kitchenBands, handed in so that this file reads nothing of the screen
 * @returns {Record<string, number>} A count for each station named, 0 when nothing waits
 */
export function ticketsWaitingByStation(orders, stationNames, statusOf) {
	const counts = Object.fromEntries(stationNames.map((name) => [name, 0]))
	for (const order of orders || []) {
		for (const name of stationNames) {
			const items = (order.items || []).filter((item) => item.preparation_station === name)
			if (items.length && statusOf({ ...order, items }) === "Pending") counts[name] += 1
		}
	}
	return counts
}
