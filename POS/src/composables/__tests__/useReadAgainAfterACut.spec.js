//// Neoffice — a till that opened in a cut lives on what its device had kept (utils/keptAnswers.js): once the server is back it reads all of it again, and leaves the cart as it is (24.12.2026).
// @vitest-environment jsdom
import { mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const kept = vi.hoisted(() => ({ listener: null, stopped: false }))
vi.mock("@/utils/keptAnswers", () => ({
	readAgainOnReturn: (listener) => {
		kept.listener = listener
		return () => {
			kept.stopped = true
		}
	},
}))
vi.mock("@/utils/csrf", () => ({ ensureCSRFToken: vi.fn(async () => done.push("token")) }))
const { useReadAgainAfterACut } = await import("../useReadAgainAfterACut")

let done, till, wrapper
const says = (name, answer) => vi.fn(async () => (done.push(name), answer))
beforeEach(() => {
	done = []
	kept.stopped = false
	till = {
		bootstrap: { readAgain: says("first data") },
		settings: { settings: { enable_restaurant_mode: 1 }, loadSettings: says("settings", true) },
		shift: { profileName: "Bar", currentProfile: { name: "Bar" }, currentShift: { name: "SHIFT-1" } },
		offline: { preloadDataForOffline: says("copy of the device") },
		cart: { loadTaxRules: says("taxes") },
		leaveAClosedSession: says("session", false),
	}
	wrapper = mount({ template: "<div />", setup: () => useReadAgainAfterACut(till) })
})
afterEach(() => wrapper.unmount())

describe("the return of the network, for a till that lived on its device", () => {
	it("reads the session first, then the till, then what it sells", async () => {
		await kept.listener()
		expect(done).toEqual(["token", "session", "first data", "settings", "copy of the device", "taxes"])
		expect(till.settings.loadSettings).toHaveBeenCalledWith("Bar")
		expect(till.offline.preloadDataForOffline).toHaveBeenCalledWith({ name: "Bar" }, "SHIFT-1")
		expect(till.cart.loadTaxRules).toHaveBeenCalledWith("Bar", till.settings.settings)
	})

	it("stops there when the session was closed meanwhile: its own way out reads the till again", async () => {
		till.leaveAClosedSession.mockImplementation(says("session", true))
		await kept.listener()
		expect(done).toEqual(["token", "session"])
	})

	//// Neoffice — who signs out leaves nothing behind her to be asked (25.12.2026)
	it.each([
		["first data", (leaves) => till.bootstrap.readAgain.mockImplementation(leaves)],
		["settings", (leaves) => till.settings.loadSettings.mockImplementation(leaves)],
		["copy of the device", (leaves) => till.offline.preloadDataForOffline.mockImplementation(leaves)],
	])("stops there when the person signs out during « %s »", async (during, onItsWay) => {
		onItsWay(async () => {
			done.push(during)
			till.shift.profileName = undefined
		})
		await kept.listener()
		expect(done.at(-1)).toBe(during)
	})

	it("has nothing to read for a till that is not open", async () => {
		till.shift.profileName = null
		await kept.listener()
		expect(done).toEqual([])
	})

	it("goes with the page", () => {
		wrapper.unmount()
		expect(kept.stopped).toBe(true)
	})
})
