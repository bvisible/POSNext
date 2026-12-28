/**
 * //// Neoffice — added file (no upstream equivalent). The sign-in page of a phone or a tablet in a restaurant (board of 28.12.2026): « Scan the code », shown at the till, or « With a password ». The way that worked
 * //// last comes first the next time, a computer and a shop keep the page they had, and somebody who types is never interrupted by the offer to install the till.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { openPage, openWhatItOpens, startReader } = vi.hoisted(() => ({ openPage: vi.fn(), openWhatItOpens: vi.fn(), startReader: vi.fn(async () => ({ stop() {} })) }))
vi.hoisted(() => {
	globalThis.__ = (text) => text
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
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: { subscribe: () => () => {} } }))
vi.mock("@/utils/signOutOwed", () => ({ sendTheSignOut: vi.fn(async () => {}), forgetTheSignOut: vi.fn() }))
vi.mock("@/utils/barcodeReader", () => ({ startReader }))
vi.mock("@/utils/tillCode", async (importOriginal) => ({ ...(await importOriginal()), openWhatItOpens }))
vi.mock("@/utils/tabletSession", async (importOriginal) => ({ ...(await importOriginal()), openPage }))

const LEA = { state: "opened", redirect: "/pos?mode=restaurant", user: "lea@bistro.example", full_name: "Léa Rey" }
let page
let session
let work

async function open({ touch = true, restaurant = true } = {}) {
	page?.unmount()
	vi.resetModules()
	window.posnext_neoresto_active = restaurant
	window.matchMedia = (query) => ({ matches: touch && query === "(pointer: coarse)" })
	Object.defineProperty(window.navigator, "mediaDevices", { value: { getUserMedia: vi.fn() }, configurable: true })
	;({ session } = await import("@/data/session"))
	session.isLoggedIn = false
	work = await import("@/utils/atWork")
	const { default: Login } = await import("../Login.vue")
	page = mount(Login, { global: { mocks: { __: globalThis.__ }, stubs: { Teleport: true } } })
	await flushPromises()
}
const has = (test) => page.find(`[data-test=${test}]`).exists()
const press = async (test) => {
	await page.get(`[data-test=${test}]`).trigger("click")
	await flushPromises()
}

beforeEach(() => {
	localStorage.clear()
	openWhatItOpens.mockReset()
	openPage.mockReset()
	document.cookie = "user_id=Guest; path=/"
	window.history.replaceState({}, "", "/pos/account/login?mode=restaurant")
	startReader.mockClear()
	Object.defineProperty(window, "isSecureContext", { value: true, configurable: true })
})
afterEach(() => {
	page?.unmount()
	page = null
})

describe("signing in on a phone or a tablet of a restaurant", () => {
	it("scans the till's code first, with nothing to type", async () => {
		await open()
		expect(page.find("form").exists()).toBe(false)
		expect(page.get("[data-test=code-title]").text()).toBe("Sign in")

		await press("scan-the-code")
		page.getComponent({ name: "CodeScanner" }).vm.$emit("opened", LEA)
		await flushPromises()
		expect(openWhatItOpens).toHaveBeenCalledWith(LEA)
		await open()
		expect(page.find("form").exists()).toBe(false)
	})

	it("gives the form for a password, and comes back to it the next time once it has worked", async () => {
		await open()
		await press("with-a-password")
		expect(page.find("form").exists()).toBe(true)
		// Only looked at: the device is as it was
		await open()
		expect(page.find("form").exists()).toBe(false)

		await press("with-a-password")
		session.isLoggedIn = true
		await flushPromises()
		await open()
		expect(page.find("form").exists()).toBe(true)
	})

	it("opens the camera from the form too, in one press, and comes back to it when it is left", async () => {
		localStorage.setItem("pos_sign_in_way", "password")
		await open()
		await press("scan-the-code")
		expect(has("code-scanner")).toBe(true)
		await press("scanner-close")
		expect(has("code-scanner")).toBe(false)
		expect(page.find("form").exists()).toBe(true)

		await press("scan-the-code")
		page.getComponent({ name: "CodeScanner" }).vm.$emit("opened", LEA)
		await flushPromises()
		expect(openWhatItOpens).toHaveBeenCalledTimes(1)
	})

	it("changes nothing on a computer, nor on the tablet of a shop", async () => {
		for (const elsewhere of [{ touch: false }, { restaurant: false }]) {
			await open(elsewhere)
			expect(page.find("form").exists()).toBe(true)
			expect(has("scan-the-code")).toBe(false)
		}
	})
})

describe("signed in meanwhile on this device, by the phone's own camera or in another window", () => {
	const lookAgain = async () => {
		document.dispatchEvent(new Event("visibilitychange"))
		window.dispatchEvent(new Event("focus"))
		await flushPromises()
	}

	it("opens what he works with as soon as the page is looked at again, and stays while nobody is", async () => {
		await open()
		await lookAgain()
		expect(openPage).not.toHaveBeenCalled()

		document.cookie = "user_id=lea%40bistro.example; path=/"
		await lookAgain()
		expect(openPage).toHaveBeenCalledWith("/pos/?mode=restaurant")
	})

	it("leaves alone a sign-in made here: the money of the drawer is being counted", async () => {
		await open()
		document.cookie = "user_id=lea%40bistro.example; path=/"
		session.login.loading = true
		await lookAgain()
		session.login.loading = false
		session.isLoggedIn = true
		await lookAgain()
		expect(openPage).not.toHaveBeenCalled()
	})

	it("leaves alone who signed out here with nobody to hear it: his cookies still name him", async () => {
		document.cookie = "user_id=lea%40bistro.example; path=/"
		await open()
		await lookAgain()
		expect(openPage).not.toHaveBeenCalled()
	})
})

describe("somebody who signs in is at work", () => {
	it("from the first letter he types until the till opens", async () => {
		await open({ touch: false })
		expect(work.atWork.value).toBe(false)
		page.vm.$.setupState.loginForm.email = "l"
		await flushPromises()
		expect(work.atWork.value).toBe(true)
		page.vm.$.setupState.loginForm.email = ""
		await flushPromises()
		expect(work.atWork.value).toBe(false)
		session.isLoggedIn = true
		await flushPromises()
		expect(work.atWork.value).toBe(true)
	})
})
