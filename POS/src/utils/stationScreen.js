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
