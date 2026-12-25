/**
 * //// Neoffice — added file (no upstream equivalent). Signing out while nobody answers (25.12.2026, seen on screen): the page closed, his session went on, and whoever opened the till next was
 * //// signed in as him, with no password.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())

vi.mock("@/utils/apiWrapper", () => ({ call }))
// A resource is its options here: the test calls the hooks a request's answer would
vi.mock("frappe-ui", () => ({ createResource: (options) => ({ ...options, submit: vi.fn(), reset: vi.fn() }) }))
vi.mock("@/router", () => ({ default: { replace: vi.fn(), push: vi.fn() } }))
vi.mock("@/utils/csrf", () => ({ ensureCSRFToken: vi.fn(async () => {}) }))
vi.mock("@/data/user", () => ({ userResource: { reload: vi.fn(async () => {}), reset: vi.fn() }, userData: { refresh: vi.fn() } }))
vi.mock("@/utils/sessionCleanup", () => ({ cleanupUserSession: vi.fn(async () => {}) }))
vi.mock("@/stores/bootstrap", () => ({ useBootstrapStore: () => ({ loadInitialData: vi.fn(async () => {}) }) }))

const { session, sessionUser } = await import("../session")
const { sendTheSignOut } = await import("@/utils/signOutOwed")

const TOM = "tom@example.com"
const LEA = "lea@example.com"
const signedInAs = (user) => (document.cookie = `user_id=${encodeURIComponent(user)}; path=/`)
const cut = () => new TypeError("Failed to fetch")
const sent = () => call.mock.calls.map(([method]) => method)

beforeEach(() => {
	setActivePinia(createPinia())
	localStorage.clear()
	call.mockReset()
	call.mockImplementation(async () => signedInAs("Guest"))
	signedInAs(TOM)
	session.user = TOM
})

describe("signing out while nobody answers", () => {
	it("leaves nobody signed in, though the cookies of the browser still name him", async () => {
		await session.logout.onError(cut())

		expect(session.user).toBeNull()
		expect(sessionUser()).toBeNull()
	})

	it("is told to the site once it answers, one time", async () => {
		await session.logout.onError(cut())
		await sendTheSignOut()
		await sendTheSignOut()

		expect(sent()).toEqual(["logout"])
		expect(sessionUser()).toBeNull()
	})

	it("stays owed as long as the cut goes on", async () => {
		call.mockRejectedValueOnce(cut())
		await session.logout.onError(cut())
		await sendTheSignOut()

		expect(sessionUser()).toBeNull()
		await sendTheSignOut()
		expect(sent()).toEqual(["logout", "logout"])
	})

	it("ends nobody else's session: a colleague signed in meanwhile on this browser", async () => {
		await session.logout.onError(cut())
		signedInAs(LEA)
		await sendTheSignOut()

		expect(sent()).toEqual([])
		expect(sessionUser()).toBe(LEA)
	})

	it("is over when he signs in again himself", async () => {
		await session.logout.onError(cut())
		await session.login.onSuccess({})

		expect(session.user).toBe(TOM)
		await sendTheSignOut()
		expect(sent()).toEqual([])
	})

	it("owes nothing where the site knows nobody any more", async () => {
		signedInAs("Guest")
		await session.logout.onError(Object.assign(new Error("logout"), { status: 403, exc_type: "PermissionError" }))
		await sendTheSignOut()

		expect(sent()).toEqual([])
	})
})
