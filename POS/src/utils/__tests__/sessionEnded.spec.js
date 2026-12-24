/**
 * //// Neoffice — added file (no upstream equivalent). A person signed out while he uses the till (asked on 24.12.2026: « des choses qu'on va imaginer, que ça va des fois arriver »): his account signed in
 * //// at one more device than it may have, or his password was changed. Every press then failed with « Not permitted », and nothing said what to do.
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { heedTheEndOfTheSession, sessionEnded } from "../sessionEnded"

const signedInAs = (user) => {
	document.cookie = `user_id=${encodeURIComponent(user)}; path=/`
}

/** A page whose site answers with these statuses, one after the other; `then`: what an answer leaves in the cookies. */
function page(...answers) {
	const asked = vi.fn(async () => {
		const { status, leaves } = answers.shift()
		if (leaves) signedInAs(leaves)
		return new Response("{}", { status })
	})
	const target = { fetch: asked }
	stop = heedTheEndOfTheSession({ target })
	return { target, asked }
}

let stop
beforeEach(() => {
	signedInAs("waiter@example.com")
	sessionEnded.value = false
})
afterEach(() => stop())

describe("the session of the person at the till", () => {
	it("has ended when the site refuses him as a visitor", async () => {
		const { target } = page({ status: 403, leaves: "Guest" })
		await target.fetch("/api/method/pos_next.api.invoices.update_invoice", { method: "POST" })
		expect(sessionEnded.value).toBe(true)
	})

	it("goes on when the site refuses him something he may not do", async () => {
		const { target } = page({ status: 403 })
		await target.fetch("/api/method/pos_next.api.shifts.close")
		expect(sessionEnded.value).toBe(false)
	})

	it("is there again once he has signed in, and not before: what a visitor may read says nothing", async () => {
		const { target } = page({ status: 403, leaves: "Guest" }, { status: 200 }, { status: 200, leaves: "waiter@example.com" })
		await target.fetch("/api/method/a")
		await target.fetch("/api/method/pos_next.api.ping")
		expect(sessionEnded.value).toBe(true)
		await target.fetch("/api/method/login", { method: "POST" })
		expect(sessionEnded.value).toBe(false)
	})

	it("hands every answer and every failure on as it came", async () => {
		const { target, asked } = page({ status: 200 })
		const init = { method: "POST", body: "x" }
		expect((await target.fetch("/api/method/a", init)).status).toBe(200)
		expect(asked).toHaveBeenCalledWith("/api/method/a", init)
		asked.mockRejectedValueOnce(new TypeError("Failed to fetch"))
		await expect(target.fetch("/api/method/a")).rejects.toThrow("Failed to fetch")
	})
})
