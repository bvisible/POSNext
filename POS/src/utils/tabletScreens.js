//// Neoffice — added file (no upstream equivalent). What the screens a tablet opens are called, in one place: the window that opens a tablet, and the tablet itself once it has read the code (28.12.2026).

export const KITCHEN = "Kitchen"
export const RUNNER = "Runner"
/** The type of a station that prepares nothing: dishes wait there for whoever takes them. */
export const PASS = "Pass"

/**
 * A station goes by its own name: the bar's screen is « Bar », nobody calls it « Kitchen — Bar ». A pass too: its screen is the runner's.
 *
 * @param {{ screen: string, station_name?: string|null, station_type?: string|null }} device - A tablet, or a choice of screen, as the site says it; no name: every station
 */
export function screenName({ screen, station_name, station_type }) {
	if (screen !== RUNNER) return station_name || __("Kitchen, all stations")
	if (!station_name) return __("Runner, all stations")
	return station_type === PASS ? station_name : __("Runner — {0}", [station_name])
}
