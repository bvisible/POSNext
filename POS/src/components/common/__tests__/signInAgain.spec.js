/**
 * //// Neoffice — added file (no upstream equivalent). Signed out while he uses the till, the waiter signs in again on the spot (asked on 24.12.2026): the login page empties the cart, and the order in
 * //// front of him was lost with it.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	// Frappe says a wrong password in English, whatever the person speaks: the till has the words in his language
	const FRENCH = { "Invalid login credentials": "Identifiants de connexion invalides" }
	globalThis.__ = (s, args = []) => args.reduce((text, arg, index) => text.replace(`{${index}}`, arg), FRENCH[s] || s)
})
const { cached, clearLock, keepSignedIn, lock, refreshToken, replace, route } = vi.hoisted(() => ({
	cached: vi.fn(async () => {}),
	clearLock: vi.fn(),
	keepSignedIn: vi.fn(),
	lock: { locked: false },
	refreshToken: vi.fn(async () => true),
	replace: vi.fn(),
	route: { name: "POSSale", meta: {}, query: { mode: "restaurant" } },
}))
vi.mock("vue-router", () => ({ useRoute: () => route, useRouter: () => ({ replace }) }))
vi.mock("@/data/session", async () => {
	const { reactive } = await import("vue")
	return { session: reactive({ user: null, isLoggedIn: false, login: { submit: vi.fn(), reset: vi.fn() } }) }
})
vi.mock("@/data/user", () => ({ useUserData: () => ({ userName: "Camille Rey" }) }))
vi.mock("@/utils/csrf", () => ({ forceRefreshCSRFToken: refreshToken }))
vi.mock("@/utils/keepSignedIn", () => ({ keepStaffSignedIn: keepSignedIn }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ currentShift: { pos_profile: "Room" } }) }))
vi.mock("@/composables/useSessionLock", () => ({
	useSessionLock: () => ({
		isLocked: {
			get value() {
				return lock.locked
			},
		},
		clearLock,
		cachePasswordHashFromLogin: cached,
	}),
}))

const { session } = await import("@/data/session")
const { sessionEnded } = await import("@/utils/sessionEnded")
const { default: SignInAgain } = await import("../SignInAgain.vue")

let wrapper
const open = async () => {
	wrapper = mount(SignInAgain, { global: { mocks: { __: globalThis.__ } }, attachTo: document.body })
	await flushPromises()
}
const theWindow = () => wrapper.find("[data-test=sign-in-again]")
const type = (password) => wrapper.find("[data-test=sign-in-again-password]").setValue(password)
const press = async () => {
	await wrapper.find("form").trigger("submit")
	await flushPromises()
}

beforeEach(() => {
	vi.clearAllMocks()
	Object.assign(session, { user: "camille@example.com", isLoggedIn: true })
	Object.assign(route, { name: "POSSale", meta: {} })
	session.login.submit.mockImplementation(async () => {
		sessionEnded.value = false
	})
	lock.locked = false
	sessionEnded.value = false
	Object.defineProperty(window, "isSecureContext", { value: true, configurable: true })
})
afterEach(() => wrapper?.unmount())

describe("a till whose person was signed out", () => {
	it("says so over the page, and to whom the password belongs", async () => {
		await open()
		expect(theWindow().exists()).toBe(false)
		sessionEnded.value = true
		await flushPromises()
		expect(theWindow().text()).toContain("Your session has ended on this device")
		expect(theWindow().text()).toContain("Camille Rey")
		expect(document.activeElement).toBe(wrapper.find("[data-test=sign-in-again-password]").element)
	})

	it("signs the same person in again on the spot, and the page goes on", async () => {
		sessionEnded.value = true
		await open()
		await type("secret")
		await press()
		expect(session.login.submit).toHaveBeenCalledWith({ email: "camille@example.com", password: "secret" })
		expect(theWindow().exists()).toBe(false)
		expect(replace).not.toHaveBeenCalled()
		// A new session: a token of its own, kept for the days of the till's settings, and what opens the lock in a cut
		expect(refreshToken).toHaveBeenCalled()
		expect(keepSignedIn).toHaveBeenCalledWith("Room")
		expect(cached).toHaveBeenCalledWith("secret")
		expect(clearLock).not.toHaveBeenCalled()
	})

	it("opens the lock of the screen with it: the password was just typed", async () => {
		lock.locked = true
		sessionEnded.value = true
		await open()
		await type("secret")
		await press()
		expect(clearLock).toHaveBeenCalled()
		expect(clearLock.mock.invocationCallOrder[0]).toBeLessThan(cached.mock.invocationCallOrder[0])
	})

	it("says a wrong password, and waits for another", async () => {
		session.login.submit.mockRejectedValueOnce(Object.assign(new Error("login AuthenticationError"), { messages: ["Invalid login credentials"] }))
		sessionEnded.value = true
		await open()
		await type("wrong")
		await press()
		expect(theWindow().find("[role=alert]").text()).toBe("Identifiants de connexion invalides")
		expect(cached).not.toHaveBeenCalled()
		await type("secret")
		expect(theWindow().find("[role=alert]").exists()).toBe(false)
	})

	it("says that nobody answers when the network goes meanwhile, and stays", async () => {
		session.login.submit.mockRejectedValueOnce(new TypeError("Failed to fetch"))
		sessionEnded.value = true
		await open()
		await type("secret")
		await press()
		expect(theWindow().find("[role=alert]").text()).toBe("No connection. Please try again.")
	})

	it("lets somebody else sign in, by the login page and its door", async () => {
		sessionEnded.value = true
		await open()
		await wrapper.find("[data-test=sign-in-again-leave]").trigger("click")
		await flushPromises()
		expect(session.user).toBeNull()
		expect(replace).toHaveBeenCalledWith({ name: "Login", query: { mode: "restaurant" } })
	})

	it("never sends a password where the login page would not", async () => {
		Object.defineProperty(window, "isSecureContext", { value: false, configurable: true })
		vi.stubEnv("DEV", false)
		sessionEnded.value = true
		await open()
		await type("secret")
		await press()
		vi.unstubAllEnvs()
		expect(session.login.submit).not.toHaveBeenCalled()
		expect(replace).toHaveBeenCalledWith({ name: "Login", query: { mode: "restaurant" } })
	})

	it("stays away from who was not signed in, and from the pages that have their own way", async () => {
		sessionEnded.value = true
		session.isLoggedIn = false
		await open()
		expect(theWindow().exists()).toBe(false)
		wrapper.unmount()
		session.isLoggedIn = true
		for (const elsewhere of [{ meta: { allowGuest: true } }, { meta: { pairable: true } }]) {
			Object.assign(route, elsewhere)
			await open()
			expect(theWindow().exists()).toBe(false)
			wrapper.unmount()
		}
	})
})
