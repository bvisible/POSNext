/**
 * //// Neoffice — added file (no upstream equivalent). A code shown at the till, read by the camera of a tablet or a phone, or by the installed app itself (asked on 28.12.2026): what of it is
 * //// a token, where it is handed over, and where the browser goes once the site has said yes.
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { cleanupUserSession, openPage, order } = vi.hoisted(() => {
	const order = []
	return { order, openPage: vi.fn(() => order.push("open")), cleanupUserSession: vi.fn(async () => order.push("clean")) }
})
vi.mock("@/utils/tabletSession", async (importOriginal) => ({ ...(await importOriginal()), openPage }))
vi.mock("@/utils/sessionCleanup", () => ({ cleanupUserSession }))
vi.mock("@/utils/signOutOwed", () => ({
	sendTheSignOut: vi.fn(async () => order.push("sign-out")),
	forgetTheSignOut: vi.fn(() => order.push("forget")),
}))

const { handOver, openWhatItOpens, tokenIn } = await import("../tillCode")

const TOKEN = `Zx3_kQ-9${"a".repeat(35)}`
const KITCHEN = "/pos/kds?restaurant=The+Bistro&station=st-1"
const answer = (status, body) => ({ ok: status < 300, status, json: async () => body })
const refusal = (status, exc_type, message) => answer(status, { exc_type, _server_messages: JSON.stringify([JSON.stringify({ message })]) })

let site
beforeEach(() => {
	order.length = 0
	localStorage.clear()
	document.cookie = "user_id=tablet-1@devices.invalid"
	site = vi.fn(async () => {
		order.push("redeem")
		return answer(200, { message: { redirect: KITCHEN, screen: "Kitchen", station_name: "Grill" } })
	})
	vi.stubGlobal("fetch", site)
	openPage.mockClear()
	cleanupUserSession.mockClear()
	window.csrf_token = undefined
})
afterEach(() => vi.unstubAllGlobals())

describe("what a camera read", () => {
	it("is a till's code when it is the address of the pairing page with its token, whatever the name of the site", () => {
		for (const address of [`https://bistro.example/pos/pair#${TOKEN}`, `http://192.168.1.10:8000/pos/pair#${TOKEN}`, ` https://bistro.example/pos/pair/#${TOKEN}\n`]) {
			expect(tokenIn(address), address).toBe(TOKEN)
		}
	})

	it("is nothing of ours otherwise: a table's code, a link, a bottle", () => {
		for (const text of [
			"https://bistro.example/pos",
			"https://bistro.example/pos/pair",
			`https://bistro.example/pos/order/${TOKEN}`,
			`https://bistro.example/pos/pair#${TOKEN}!more`,
			`https://bistro.example/pos/pair?next=#short`,
			`javascript:alert(1)//pos/pair#${TOKEN}`,
			TOKEN,
			"7610097111072",
			"",
			null,
		]) {
			expect(tokenIn(text), String(text)).toBe(null)
		}
	})
})

describe("a token handed over", () => {
	it("goes to the site of the page only, by a POST, once the sign-out it still owes is told", async () => {
		window.csrf_token = "token-of-the-session"
		const found = await handOver(TOKEN)

		expect(order).toEqual(["sign-out", "redeem"])
		const [url, request] = site.mock.calls[0]
		expect(url).toBe("/api/method/pos_next.api.restaurant_devices.redeem_pairing_code")
		expect(request.method).toBe("POST")
		expect(request.credentials).toBe("same-origin")
		expect(request.headers["X-Frappe-CSRF-Token"]).toBe("token-of-the-session")
		expect(JSON.parse(request.body)).toEqual({ token: TOKEN })
		expect(found).toEqual({ state: "opened", redirect: KITCHEN, screen: "Kitchen", station_name: "Grill" })
	})

	it("keeps the screen of a tablet for its next start, and nothing of a person's", async () => {
		await handOver(TOKEN)
		expect(JSON.parse(localStorage.getItem("pos_tablet_screen")).path).toBe(KITCHEN)

		document.cookie = "user_id=lea@bistro.example"
		site.mockResolvedValue(answer(200, { message: { redirect: "/pos?mode=restaurant", user: "lea@bistro.example", full_name: "Léa Rey" } }))
		expect(await handOver(TOKEN)).toMatchObject({ state: "opened", user: "lea@bistro.example" })
		// The device is a person's now: started from its icon, it opens the till, not the kitchen
		expect(localStorage.getItem("pos_tablet_screen")).toBe(null)
	})

	it("opens nothing for an address that is no page of the till", async () => {
		for (const redirect of ["https://elsewhere.example/pos", "//elsewhere.example/pos", "/app/user", "/position", undefined]) {
			site.mockResolvedValue(answer(200, { message: { redirect } }))
			expect((await handOver(TOKEN)).state, String(redirect)).toBe("failed")
		}
	})

	it("says why nothing opened, in the words of the site", async () => {
		site.mockResolvedValue(refusal(417, "PairingCodeError", "This code has expired."))
		expect(await handOver(TOKEN)).toEqual({ state: "refused", message: "This code has expired." })
		site.mockResolvedValue(refusal(429, "RateLimitExceededError", "Slow down"))
		expect(await handOver(TOKEN)).toEqual({ state: "busy", message: "" })
		site.mockResolvedValue(refusal(403, "ValidationError", "Outside the hours of this account"))
		expect(await handOver(TOKEN)).toEqual({ state: "failed", message: "Outside the hours of this account" })
		site.mockRejectedValue(new TypeError("Failed to fetch"))
		expect(await handOver(TOKEN)).toEqual({ state: "failed", message: "" })
	})
})

describe("what a code opens", () => {
	it("is a tablet's screen, at once", async () => {
		await openWhatItOpens({ redirect: KITCHEN, screen: "Kitchen" })
		expect(openPage).toHaveBeenCalledWith(KITCHEN)
		expect(cleanupUserSession).not.toHaveBeenCalled()
	})

	it("is the till for a person, once the device has forgotten who used it before", async () => {
		await openWhatItOpens({ redirect: "/pos?mode=restaurant", user: "lea@bistro.example" })
		expect(order).toEqual(["forget", "clean", "open"])
		expect(openPage).toHaveBeenCalledWith("/pos?mode=restaurant")
	})

	it("opens all the same when the device could not be cleaned", async () => {
		cleanupUserSession.mockRejectedValue(new Error("no storage"))
		await openWhatItOpens({ redirect: "/pos?mode=restaurant", user: "lea@bistro.example" })
		expect(openPage).toHaveBeenCalledTimes(1)
	})
})
