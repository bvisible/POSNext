/** //// Neoffice — added file (no upstream equivalent). A request the server never answered is told from one it refused (24.12.2026). */
import { describe, expect, it } from "vitest"
import { isNoAnswer } from "../noAnswer"

describe("a request without an answer", () => {
	it("is one the network lost, or that found nobody behind the proxy", () => {
		expect(isNoAnswer(new TypeError("Failed to fetch"))).toBe(true)
		expect(isNoAnswer(new TypeError("Load failed"))).toBe(true)
		expect(isNoAnswer(new TypeError("NetworkError when attempting to fetch resource."))).toBe(true)
		expect(isNoAnswer(Object.assign(new Error("Internal Server Error"), { status: 502 }))).toBe(true)
	})

	it("is one the site did not look at, closed for an update", () => {
		expect(isNoAnswer(Object.assign(new Error("x SessionStopped"), { status: 503, exc_type: "SessionStopped" }))).toBe(true)
	})

	it("is not a refusal, nor a fault of the page", () => {
		expect(isNoAnswer(Object.assign(new Error("closed"), { status: 417, exc_type: "OrderNoLongerOpenError" }))).toBe(false)
		// Frappe answers 503 itself when it is in read-only mode
		expect(isNoAnswer(Object.assign(new Error("x"), { status: 503, exc_type: "InReadOnlyMode" }))).toBe(false)
		expect(isNoAnswer(Object.assign(new Error("Internal Server Error"), { status: 500 }))).toBe(false)
		expect(isNoAnswer(new TypeError("x is not a function"))).toBe(false)
		expect(isNoAnswer(null)).toBe(false)
	})
})
