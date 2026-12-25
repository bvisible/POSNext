/**
 * //// Neoffice — added file (no upstream equivalent). Signing in while nobody answers (24.12.2026, seen on screen while the site restarted): the page read the words of the site in the
 * //// error, a cut has none, and the whole page went white. Somebody who begins his service during a cut had nothing left on his screen.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s) => ({ "Invalid login credentials": "Identifiants de connexion invalides" })[s] || s
})
vi.mock("frappe-ui", () => ({
	FeatherIcon: { template: "<i />" },
	Button: { template: "<button><slot /></button>" },
	Input: { template: "<input />" },
}))
vi.mock("vue-router", () => ({ useRoute: () => ({ query: {} }), useRouter: () => ({ push: vi.fn() }) }))
vi.mock("../../data/session", async () => {
	const { reactive } = await import("vue")
	return { session: reactive({ isLoggedIn: false, login: { error: null, loading: false, reset: vi.fn(), submit: vi.fn() } }) }
})
vi.mock("@/components/ShiftOpeningDialog.vue", () => ({ default: { template: "<div />" } }))
vi.mock("@/composables/useSessionLock", () => ({ useSessionLock: () => ({ cachePasswordHashFromLogin: vi.fn(async () => {}) }) }))
vi.mock("@/utils/sessionCleanup", () => ({ cleanupUserSession: vi.fn(async () => {}) }))
vi.mock("@/utils/csrf", () => ({ ensureCSRFToken: vi.fn(async () => {}) }))
vi.mock("@/utils/offline/workerClient", () => ({ offlineWorker: { setCSRFToken: vi.fn(async () => {}) } }))
const net = vi.hoisted(() => ({ told: null, call: null }))
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: { subscribe: (tell) => ((net.told = tell), () => (net.told = null)) } }))
vi.mock("@/utils/apiWrapper", () => ({ call: (...asked) => net.call(...asked) }))

const { session } = await import("@/data/session")
const { default: Login } = await import("../Login.vue")

let page
beforeEach(async () => {
	session.login.error = null
	page = mount(Login, { global: { mocks: { __: globalThis.__ } } })
	await flushPromises()
})
afterEach(() => page.unmount())
const answered = async (error) => {
	session.login.error = error
	await flushPromises()
	return page.text()
}

describe("signing in without an answer", () => {
	it("says that nobody answered, and keeps the page", async () => {
		expect(await answered(new TypeError("Failed to fetch"))).toContain("No connection. Please try again.")
		expect(page.find("form button[type=submit]").exists()).toBe(true)
	})

	it("says the same of a site that restarts behind its proxy", async () => {
		expect(await answered(Object.assign(new Error("login"), { status: 502, messages: ["Internal Server Error"] }))).toContain("No connection. Please try again.")
	})

	it("gives the words of the site when it refuses, in the language of the person: the site says them in English whatever he speaks", async () => {
		expect(await answered(Object.assign(new Error("login AuthenticationError"), { exc_type: "AuthenticationError", messages: ["Invalid login credentials"] }))).toContain("Identifiants de connexion invalides")
	})
})

//// A colleague signs in after somebody signed out in a cut (utils/signOutOwed.js)
describe("after a sign-out the site did not hear", () => {
	const TOM = "tom@example.com"
	const signedInAs = (user) => (document.cookie = `user_id=${encodeURIComponent(user)}; path=/`)
	beforeEach(() => {
		signedInAs(TOM)
		localStorage.setItem("pos_sign_out_owed", TOM)
		net.call = vi.fn(async () => signedInAs("Guest"))
		session.login.submit.mockReset()
	})

	it("tells the site as soon as the network is back, by itself", async () => {
		net.told({ isOffline: true })
		expect(net.call).not.toHaveBeenCalled()
		net.told({ isOffline: false })
		await flushPromises()
		expect(net.call.mock.calls.map(([method]) => method)).toEqual(["logout"])
	})

	it("tells it before the colleague signs in: the two answers write the same cookies", async () => {
		const order = []
		net.call = vi.fn(async (method) => {
			await Promise.resolve()
			order.push(method)
			signedInAs("Guest")
		})
		session.login.submit.mockImplementation(() => order.push("login"))
		page.vm.$.setupState.loginForm.email = "lea@example.com"
		page.vm.$.setupState.loginForm.password = "a word"
		await page.find("form").trigger("submit")
		await flushPromises()
		expect(order).toEqual(["logout", "login"])
	})

	it("leaves the page as it was when nothing is owed", async () => {
		localStorage.clear()
		net.told({ isOffline: false })
		await flushPromises()
		expect(net.call).not.toHaveBeenCalled()
	})
})
