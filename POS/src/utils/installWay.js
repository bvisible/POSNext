//// Neoffice — added file (no upstream equivalent). How this browser puts the till on the screen of its device, as an app: an icon, no tabs, no address bar, so more room (asked on 28.12.2026).
//// No browser lets a page install itself: Chrome gives the page an invitation to open its own window with, Safari has nothing but its Share menu.
import { onATouchScreen } from "@/utils/stationScreen"

/** The browser sent its invitation: a button of ours opens its window (Chrome, Edge, Samsung). */
export const ASKS = "asks"
/** An iPhone or an iPad: three gestures in the Share menu, by hand. */
export const GESTURES = "gestures"
/** Another touch device whose browser sent nothing: its own menu may do it. */
export const MENU = "menu"

const WITHOUT_TABS = ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"].map((mode) => `(display-mode: ${mode})`)

/** Whether the till already runs without tabs: installed, or filling the screen. */
export function runsAsAnApp(win = window) {
	return win.navigator?.standalone === true || WITHOUT_TABS.some((query) => Boolean(win.matchMedia?.(query)?.matches))
}

/** An iPhone or an iPad. Safari on an iPad says it is a Mac: no Mac takes several fingers. */
export function isAnAppleTouchDevice(win = window) {
	const { userAgent = "", maxTouchPoints = 0 } = win.navigator || {}
	return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
}

/**
 * @param {{ invited?: boolean, win?: object }} [options] - `invited`: the browser sent its invitation; `win`: for the tests
 * @returns {"asks"|"gestures"|"menu"|null} null: nothing to install, or no way to
 */
export function installWay({ invited = false, win = window } = {}) {
	if (runsAsAnApp(win)) return null
	if (invited) return ASKS
	if (isAnAppleTouchDevice(win)) return GESTURES
	return onATouchScreen(win) ? MENU : null
}
