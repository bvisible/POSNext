/**
 * //// Neoffice — added file (no upstream equivalent). A device that opens the till for the very first time while the network is cut holds no word of the dictionary: it went on in English
 * //// once the network was back, until somebody loaded the page again (24.12.2026).
 * @vitest-environment jsdom
 */
import { beforeEach, expect, it, vi } from "vitest"

const network = vi.hoisted(() => ({ listeners: new Set(), isOffline: true }))
vi.mock("../offline/offlineState", () => ({
	offlineState: {
		get isOffline() {
			return network.isOffline
		},
		subscribe(listener) {
			network.listeners.add(listener)
			return () => network.listeners.delete(listener)
		},
	},
}))
vi.mock("../offline/db", () => ({ db: { translations: { get: async () => undefined, put: async () => {}, delete: async () => {} } } }))
vi.mock("frappe-ui", () => ({ createResource: vi.fn() }))
const words = { Validate: "Valider" }
const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock("../apiWrapper", () => ({ call }))

const says = (isOffline) => {
	network.isOffline = isOffline
	for (const listener of [...network.listeners]) listener({ isOffline })
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 20))
const nobody = async () => {
	throw new TypeError("Failed to fetch")
}
const answers = async (method) => (method.endsWith("get_app_translations") ? words : "stamp-1")

beforeEach(async () => {
	vi.resetModules()
	network.listeners.clear()
	network.isOffline = true
	window.translatedMessages = undefined
	window.localStorage.setItem("pos_next_language", "fr")
	call.mockReset().mockImplementation(nobody)
	const { default: plugin } = await import("../translation")
	plugin({ config: { globalProperties: {} } })
	await settled()
})

it("asks for its words again once the network is back, and once only", async () => {
	expect(window.translatedMessages).toBeUndefined()
	call.mockClear().mockImplementation(answers)
	says(false)
	await settled()
	expect(window.translatedMessages).toEqual(words)
	const asked = call.mock.calls.length
	says(true)
	says(false)
	await settled()
	expect(call.mock.calls.length).toBe(asked)
})

it("goes on asking when the network left again before the words came", async () => {
	says(false)
	await settled()
	expect(window.translatedMessages).toBeUndefined()
	call.mockImplementation(answers)
	says(true)
	await settled()
	expect(window.translatedMessages).toBeUndefined()
	says(false)
	await settled()
	expect(window.translatedMessages).toEqual(words)
})
