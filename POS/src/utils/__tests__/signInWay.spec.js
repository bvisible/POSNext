/**
 * //// Neoffice — added file (no upstream equivalent). How a person signs in on this device (asked on 28.12.2026): by the code shown at the till where a camera can read it, or by a password. The device
 * //// remembers the way that worked last: a touch till signed in by a password every morning is not asked twice.
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

let touch
async function open({ restaurant = true, camera = true } = {}) {
	vi.resetModules()
	window.posnext_neoresto_active = restaurant
	window.matchMedia = (query) => ({ matches: query === "(pointer: coarse)" && touch })
	Object.defineProperty(window.navigator, "mediaDevices", { value: camera ? { getUserMedia: vi.fn() } : undefined, configurable: true })
	return import("../signInWay")
}
beforeEach(() => {
	touch = true
	localStorage.clear()
})

describe("signing in by the till's code", () => {
	it("is for the touch devices of a restaurant whose camera the page may open", async () => {
		expect((await open()).canScanTheCode()).toBe(true)
		expect((await open({ restaurant: false })).canScanTheCode()).toBe(false)
		expect((await open({ camera: false })).canScanTheCode()).toBe(false)
		touch = false
		expect((await open()).canScanTheCode()).toBe(false)
	})

	it("comes first on a new device, and the way that worked last comes first after that", async () => {
		let way = await open()
		expect(way.signInWay.value).toBe("code")
		way.signInWay.value = "password"
		// Only looked at: the next page starts as the device was
		way = await open()
		expect(way.signInWay.value).toBe("code")

		way.keepSignInWay("password")
		way = await open()
		expect(way.signInWay.value).toBe("password")
		way.keepSignInWay("code")
		expect((await open()).signInWay.value).toBe("code")
	})
})
