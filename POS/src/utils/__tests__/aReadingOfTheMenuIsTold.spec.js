/**
 * //// Neoffice — added file (no upstream equivalent). The restaurant's statistics say how many people read its menu by the QR code (asked on
 * //// 26.12.2026): the guest's phone tells that it shows the menu, and whether it does for the first time today, which it keeps for itself.
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { tellMenuWasRead } = await import("../publicMenu")

const said = () => fetch.mock.calls.map(([address, asked]) => [address, asked.method, JSON.parse(asked.body)])
const signedInAs = (user) => {
	document.cookie = `user_id=${encodeURIComponent(user)}; path=/`
}

describe("a guest's phone tells that it shows the menu", () => {
	beforeEach(() => {
		localStorage.clear()
		vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true })))
		vi.useFakeTimers()
		vi.setSystemTime(new Date(2026, 11, 26, 19, 0))
		signedInAs("Guest")
	})

	afterEach(() => {
		vi.useRealTimers()
		vi.unstubAllGlobals()
		document.cookie = "user_id=; path=/; max-age=0"
	})

	it("says the first time of the day once, and every opening", async () => {
		await tellMenuWasRead("The Bistro")
		await tellMenuWasRead("The Bistro")

		const address = "/api/method/pos_next.api.public_menu.tell_menu_was_read"
		expect(said()).toEqual([
			[address, "POST", { restaurant: "The Bistro", first_today: 1 }],
			[address, "POST", { restaurant: "The Bistro", first_today: 0 }],
		])
	})

	it("is a new person the next day, and at another restaurant", async () => {
		await tellMenuWasRead("The Bistro")
		await tellMenuWasRead("The Brasserie")
		vi.setSystemTime(new Date(2026, 11, 27, 0, 5))
		await tellMenuWasRead("The Bistro")

		expect(said().map(([, , asked]) => asked.first_today)).toEqual([1, 1, 1])
	})

	it("sends nothing that tells who reads", async () => {
		await tellMenuWasRead("The Bistro")

		expect(Object.keys(said()[0][2]).sort()).toEqual(["first_today", "restaurant"])
		expect(document.cookie).toBe("user_id=Guest")
	})

	it("says nothing from a device where somebody is signed in: the till's tablet, the owner's phone", async () => {
		signedInAs("waiter@example.test")

		await tellMenuWasRead("The Bistro")

		expect(fetch).not.toHaveBeenCalled()
	})

	it("counts on a browser that keeps nothing, and never fails the page", async () => {
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new Error("denied")
		})
		fetch.mockRejectedValue(new Error("no network"))

		await expect(tellMenuWasRead("The Bistro")).resolves.toBeUndefined()

		expect(said()[0][2]).toEqual({ restaurant: "The Bistro", first_today: 1 })
		vi.restoreAllMocks()
	})
})
