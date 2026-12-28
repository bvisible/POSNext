/**
 * //// Neoffice — added file (no upstream equivalent). How a browser puts the till on the screen of its device (asked on 28.12.2026): Chrome opens its own window for a button of ours, an iPhone and an iPad
 * //// install by hand from their Share menu, another touch device from the menu of its browser, and a till that already runs without tabs has nothing to install.
 * @vitest-environment node
 */
import { describe, expect, it } from "vitest"
import { ASKS, GESTURES, MENU, installWay, isAnAppleTouchDevice, runsAsAnApp } from "../installWay"

const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36"
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1"
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15"
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36"

/** A browser: what it says it is, how many fingers it takes, and the media queries that hold in it. */
const browser = ({ userAgent = WINDOWS, maxTouchPoints = 0, holds = [], standalone } = {}) => ({
	navigator: { userAgent, maxTouchPoints, standalone },
	matchMedia: (query) => ({ matches: holds.includes(query) }),
})
const COARSE = "(pointer: coarse)"
const ALONE = "(display-mode: standalone)"

describe("how a browser installs the till", () => {
	it("by a button, wherever the browser sent its invitation: a computer, a tablet, a phone", () => {
		for (const userAgent of [ANDROID, WINDOWS, MAC]) expect(installWay({ invited: true, win: browser({ userAgent }) })).toBe(ASKS)
	})

	it("by hand on an iPhone and on an iPad, which says it is a Mac but takes several fingers", () => {
		expect(installWay({ win: browser({ userAgent: IPHONE, maxTouchPoints: 5, holds: [COARSE] }) })).toBe(GESTURES)
		expect(installWay({ win: browser({ userAgent: MAC, maxTouchPoints: 5, holds: [COARSE] }) })).toBe(GESTURES)
		expect(isAnAppleTouchDevice(browser({ userAgent: MAC, maxTouchPoints: 0 }))).toBe(false)
	})

	it("from the browser's own menu on another touch device, and not at all on a computer that sent nothing", () => {
		expect(installWay({ win: browser({ userAgent: ANDROID, maxTouchPoints: 5, holds: [COARSE] }) })).toBe(MENU)
		expect(installWay({ win: browser({ userAgent: WINDOWS }) })).toBe(null)
		expect(installWay({ win: browser({ userAgent: MAC }) })).toBe(null)
	})

	it("has nothing left to do once the till runs without tabs, or fills the screen", () => {
		for (const mode of ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"]) {
			expect(installWay({ invited: true, win: browser({ holds: [`(display-mode: ${mode})`] }) }), mode).toBe(null)
		}
		expect(installWay({ win: browser({ userAgent: IPHONE, maxTouchPoints: 5, standalone: true }) })).toBe(null)
		expect(runsAsAnApp(browser({ holds: [ALONE] }))).toBe(true)
		expect(runsAsAnApp(browser())).toBe(false)
	})
})
