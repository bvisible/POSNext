/**
 * //// Neoffice — added file (no upstream equivalent). A kitchen's or a runner's tablet opens its screen by scanning
 * //// the QR code a manager shows at the till (NeoResto lot 1, task 16): the page the code opens hands it over by a
 * //// POST (never a GET, which a link preview could make), takes it out of the address at once, and goes to the
 * //// screen the server names. A code that opens nothing says so clearly, in the server's words.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const openPage = vi.hoisted(() => vi.fn())
const rememberScreen = vi.hoisted(() => vi.fn())
const cleanupUserSession = vi.hoisted(() => vi.fn(async () => {}))
// How this browser installs the till, and whether it was asked not to offer it for now (composables/usePWAInstall.js)
const pwa = vi.hoisted(() => ({ way: null, asAnApp: null, snoozed: false }))
vi.hoisted(() => {
	globalThis.__ = (text, args) => (args ? text.replace(/\{(\d+)\}/g, (_, index) => args[index]) : text)
})
vi.mock("@/utils/tabletSession", async (importOriginal) => ({ ...(await importOriginal()), openPage, rememberScreen }))
vi.mock("@/utils/signOutOwed", () => ({ sendTheSignOut: vi.fn(async () => {}), forgetTheSignOut: vi.fn() }))
vi.mock("@/utils/sessionCleanup", () => ({ cleanupUserSession }))
vi.mock("@/utils/barcodeReader", () => ({ startReader: vi.fn(async () => ({ stop() {} })) }))
vi.mock("vue-router", () => ({ useRouter: () => ({ push: routerPush }), useRoute: () => ({ name: "PairDevice", query: {} }) }))
const routerPush = vi.hoisted(() => vi.fn())
vi.mock("@/composables/usePWAInstall", async () => {
	const { ref } = await import("vue")
	pwa.way = ref(null)
	pwa.asAnApp = ref(false)
	pwa.stage = ref(null)
	return {
		usePWAInstall: () => ({
			way: pwa.way,
			asAnApp: pwa.asAnApp,
			stage: pwa.stage,
			isSnoozed: () => pwa.snoozed,
			snooze: () => (pwa.snoozed = true),
			promptInstall: async () => {
				pwa.stage.value = "installed"
				return true
			},
		}),
	}
})

// The page keeps what it found for the whole page load (a second mount shows it); each case is a page load of its own
const { default: PairDevice, forgetThePairing } = await import("../PairDevice.vue")

const REDEEM = "/api/method/pos_next.api.restaurant_devices.redeem_pairing_code"
const TOKEN = `Zx3_kQ-9${"a".repeat(35)}`
const SCREEN = "/pos/kds?restaurant=The+Bistro&station=st-1"

function answer(status, body) {
	return { ok: status >= 200 && status < 300, status, json: async () => body }
}

function refusal(status, exc_type, message) {
	return answer(status, {
		exc_type,
		_server_messages: JSON.stringify([JSON.stringify({ message })]),
	})
}

let fetchMock
let opened = []

function visit(address) {
	window.history.replaceState({}, "", address)
	const wrapper = mount(PairDevice, {
		global: {
			mocks: { __: globalThis.__ },
		},
	})
	opened.push(wrapper)
	return wrapper
}

const text = (wrapper, test) => wrapper.get(`[data-test=${test}]`).text()

/** A touch device of a restaurant whose camera the page may ask for, or not. */
function aRestaurantsTablet(yes, { knowsInvitations = true } = {}) {
	window.posnext_neoresto_active = yes
	window.matchMedia = (query) => ({ matches: yes && query === "(pointer: coarse)", addEventListener() {} })
	Object.defineProperty(window.navigator, "mediaDevices", { value: yes ? { getUserMedia: vi.fn() } : undefined, configurable: true })
	if (knowsInvitations) window.onbeforeinstallprompt = null
	else delete window.onbeforeinstallprompt
}

beforeEach(() => {
	fetchMock = vi.fn()
	vi.stubGlobal("fetch", fetchMock)
	openPage.mockReset()
	rememberScreen.mockReset()
	window.csrf_token = undefined
	opened = []
	forgetThePairing?.()
	routerPush.mockReset()
	cleanupUserSession.mockClear()
	pwa.way.value = pwa.stage.value = null
	pwa.asAnApp.value = pwa.snoozed = false
	// A browser that never offers to install anything: the screen opens at once
	aRestaurantsTablet(false, { knowsInvitations: false })
})
afterEach(() => {
	opened.forEach((wrapper) => wrapper.unmount())
	vi.unstubAllGlobals()
})

describe("the page a tablet opens by scanning the code", () => {
	it("posts the token and goes to the tablet's screen", async () => {
		fetchMock.mockResolvedValue(answer(200, { message: { redirect: SCREEN } }))

		visit(`/pos/pair#${TOKEN}`)
		await flushPromises()

		expect(fetchMock).toHaveBeenCalledTimes(1)
		const [url, request] = fetchMock.mock.calls[0]
		expect(url).toBe(REDEEM)
		expect(request.method).toBe("POST")
		// The server names it `token` wherever it holds it, which its error snapshots redact
		expect(JSON.parse(request.body)).toEqual({ token: TOKEN })
		// Loaded anew, with the session the tablet now holds
		expect(openPage).toHaveBeenCalledWith(SCREEN)
	})

	it("keeps the screen it opened, for the next start from the home-screen icon (task 48)", async () => {
		fetchMock.mockResolvedValue(answer(200, { message: { redirect: SCREEN } }))

		visit(`/pos/pair#${TOKEN}`)
		await flushPromises()

		expect(rememberScreen).toHaveBeenCalledWith(SCREEN)
		expect(rememberScreen.mock.invocationCallOrder[0]).toBeLessThan(openPage.mock.invocationCallOrder[0])
	})

	it("keeps nothing when the code opened nothing", async () => {
		fetchMock.mockResolvedValue(refusal(417, "PairingCodeError", "This code opens no screen."))

		visit(`/pos/pair#${TOKEN}`)
		await flushPromises()

		expect(rememberScreen).not.toHaveBeenCalled()
	})

	it("takes the token out of the address at once, so that a reload never tries it again", async () => {
		fetchMock.mockResolvedValue(answer(200, { message: { redirect: SCREEN } }))

		visit(`/pos/pair#${TOKEN}`)

		expect(window.location.hash).toBe("")
		expect(window.location.href).not.toContain(TOKEN)
	})

	it("shows its wheel alone while the code is handed over: a device that opens the till for the first time holds no word of its language yet", async () => {
		fetchMock.mockReturnValue(new Promise(() => {}))
		const wrapper = visit(`/pos/pair#${TOKEN}`)
		await flushPromises()

		expect(wrapper.get("[role=status]").attributes("aria-label")).toBe("Opening the screen…")
		expect(text(wrapper, "pair-page")).toBe("")
	})

	it("opens the screen when the tablet's own camera had it signed in meanwhile, in the browser beside the installed till", async () => {
		document.cookie = "user_id=Guest; path=/"
		visit("/pos/pair")
		document.cookie = "user_id=tablet-1%40devices.invalid; path=/"
		document.dispatchEvent(new Event("visibilitychange"))
		expect(openPage).toHaveBeenCalledWith("/pos/")
		document.cookie = "user_id=Guest; path=/"
	})

	it("is not hurried by it once its own code was read: the till may be offered first", async () => {
		document.cookie = "user_id=Guest; path=/"
		fetchMock.mockResolvedValue(answer(200, { message: { redirect: SCREEN } }))
		pwa.way.value = "asks"
		visit(`/pos/pair#${TOKEN}`)
		await flushPromises()
		document.cookie = "user_id=tablet-1%40devices.invalid; path=/"
		document.dispatchEvent(new Event("visibilitychange"))
		expect(openPage).not.toHaveBeenCalled()
		document.cookie = "user_id=Guest; path=/"
	})

	it("sends the CSRF token of a browser that is already signed in", async () => {
		window.csrf_token = "token-of-the-session"
		fetchMock.mockResolvedValue(answer(200, { message: { redirect: SCREEN } }))

		visit(`/pos/pair#${TOKEN}`)
		await flushPromises()

		expect(fetchMock.mock.calls[0][1].headers["X-Frappe-CSRF-Token"]).toBe("token-of-the-session")
	})

	it("says clearly that an expired or used code opens nothing, in the server's words", async () => {
		const words = "This code has expired or was already used. Ask for a new one at the till."
		fetchMock.mockResolvedValue(refusal(417, "PairingCodeError", words))

		const wrapper = visit(`/pos/pair#${TOKEN}`)
		await flushPromises()

		expect(openPage).not.toHaveBeenCalled()
		expect(text(wrapper, "code-title")).toBe("This code no longer opens a screen")
		expect(text(wrapper, "code-message")).toBe(words)
	})

	it("says the same with its own words when the server gave none", async () => {
		fetchMock.mockResolvedValue(answer(417, { exc_type: "PairingCodeError" }))

		const wrapper = visit(`/pos/pair#${TOKEN}`)
		await flushPromises()

		expect(text(wrapper, "code-title")).toBe("This code no longer opens a screen")
		expect(text(wrapper, "code-message")).toContain("expired or was already used")
	})

	it("asks to wait when the address tried too often", async () => {
		fetchMock.mockResolvedValue(refusal(429, "RateLimitExceededError", "You hit the rate limit"))

		const wrapper = visit(`/pos/pair#${TOKEN}`)
		await flushPromises()

		expect(text(wrapper, "code-title")).toBe("Too many attempts")
		expect(openPage).not.toHaveBeenCalled()
	})

	it("asks to check the connection when the server cannot be reached", async () => {
		fetchMock.mockRejectedValue(new TypeError("Failed to fetch"))

		const wrapper = visit(`/pos/pair#${TOKEN}`)
		await flushPromises()

		expect(text(wrapper, "code-title")).toBe("The screen could not be opened")
		expect(text(wrapper, "code-message")).toContain("connection")
	})

	it("never follows an answer that leads out of the till", async () => {
		fetchMock.mockResolvedValue(answer(200, { message: { redirect: "https://elsewhere.example/" } }))

		const wrapper = visit(`/pos/pair#${TOKEN}`)
		await flushPromises()

		expect(openPage).not.toHaveBeenCalled()
		expect(text(wrapper, "code-title")).toBe("The screen could not be opened")
	})

	it("shows its refusal again when it is mounted a second time, and asks the server nothing more", async () => {
		const words = "This code was already used: a code opens one screen, once. Ask for a new one at the till."
		fetchMock.mockResolvedValue(refusal(417, "PairingCodeError", words))

		const first = visit(`/pos/pair#${TOKEN}`)
		await flushPromises()
		first.unmount()
		opened = opened.filter((one) => one !== first)
		// The app mounts the page again on the same load: the address no longer holds the code
		const second = mount(PairDevice, {
			global: {
				mocks: { __: globalThis.__ },
			},
		})
		opened.push(second)
		await flushPromises()

		expect(fetchMock).toHaveBeenCalledTimes(1)
		expect(text(second, "code-title")).toBe("This code no longer opens a screen")
		expect(text(second, "code-message")).toBe(words)
	})

	it("redeems the new code a camera opens in the same tab", async () => {
		const NEW_TOKEN = `Nw4_pR-2${"b".repeat(35)}`
		fetchMock
			.mockResolvedValueOnce(refusal(417, "PairingCodeError", "This code has expired."))
			.mockResolvedValueOnce(answer(200, { message: { redirect: SCREEN } }))

		const wrapper = visit(`/pos/pair#${TOKEN}`)
		await flushPromises()
		expect(text(wrapper, "code-title")).toBe("This code no longer opens a screen")

		// The same document, another fragment: no page load, no mount, only a hashchange
		window.history.replaceState({}, "", `/pos/pair#${NEW_TOKEN}`)
		window.dispatchEvent(new HashChangeEvent("hashchange"))
		await flushPromises()

		expect(fetchMock).toHaveBeenCalledTimes(2)
		expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ token: NEW_TOKEN })
		expect(window.location.hash).toBe("")
		expect(openPage).toHaveBeenCalledWith(SCREEN)
	})

	it("with no code, says how to get one and asks the server nothing", async () => {
		const wrapper = visit("/pos/pair")
		await flushPromises()

		expect(fetchMock).not.toHaveBeenCalled()
		expect(text(wrapper, "code-title")).toBe("Scan the code shown at the till")
		expect(text(wrapper, "code-message")).toContain("“Open a tablet or a phone”")
		expect(wrapper.find("[data-test=scan-the-code]").exists()).toBe(false)
		await wrapper.get("[data-test=with-a-password]").trigger("click")
		expect(routerPush).toHaveBeenCalledWith({ name: "Login" })
	})

	it("scans the code itself where the device can: the installed app of a tablet whose session has ended needs no other app", async () => {
		aRestaurantsTablet(true)
		pwa.asAnApp.value = true
		const wrapper = visit("/pos/pair")
		await flushPromises()

		expect(text(wrapper, "code-title")).toBe("Sign in")
		expect(text(wrapper, "code-message")).toBe("The code is shown at the till.")
		await wrapper.get("[data-test=scan-the-code]").trigger("click")
		await flushPromises()
		const scanner = wrapper.getComponent({ name: "CodeScanner" })
		scanner.vm.$emit("opened", { state: "opened", redirect: SCREEN, screen: "Kitchen", station_name: "Grill" })
		await flushPromises()
		expect(openPage).toHaveBeenCalledWith(SCREEN)
	})

	it("offers another scan after a code that opened nothing", async () => {
		aRestaurantsTablet(true)
		fetchMock.mockResolvedValue(refusal(417, "PairingCodeError", "This code has expired."))
		const wrapper = visit(`/pos/pair#${TOKEN}`)
		await flushPromises()
		expect(text(wrapper, "code-message")).toBe("This code has expired.")
		expect(wrapper.find("[data-test=scan-the-code]").exists()).toBe(true)
	})
})

describe("right after the code, the till offers to be installed (asked on 28.12.2026)", () => {
	const KITCHEN = { redirect: SCREEN, screen: "Kitchen", station_name: "Grill" }
	const scanned = async (message = KITCHEN) => {
		fetchMock.mockResolvedValue(answer(200, { message }))
		const wrapper = visit(`/pos/pair#${TOKEN}`)
		await flushPromises()
		return wrapper
	}

	it("says what the tablet is now, with one real button, before its screen opens", async () => {
		pwa.way.value = "asks"
		const wrapper = await scanned()

		expect(openPage).not.toHaveBeenCalled()
		expect(text(wrapper, "paired-as")).toBe("Tablet connected: Grill")
		expect(wrapper.find("[data-test=install-now]").exists()).toBe(true)
		// Kept already: the icon opens the kitchen even if nobody presses « Go on here »
		expect(rememberScreen).toHaveBeenCalledWith(SCREEN)

		await wrapper.get("[data-test=install-now]").trigger("click")
		await flushPromises()
		await wrapper.get("[data-test=install-go-on]").trigger("click")
		await flushPromises()
		expect(openPage).toHaveBeenCalledWith(SCREEN)
	})

	it("opens the screen on « Later »", async () => {
		pwa.way.value = "gestures"
		const wrapper = await scanned({ redirect: SCREEN, screen: "Kitchen", station_name: null })
		expect(text(wrapper, "paired-as")).toBe("Tablet connected: Kitchen, all stations")
		await wrapper.get("[data-test=install-later]").trigger("click")
		await flushPromises()
		expect(openPage).toHaveBeenCalledWith(SCREEN)
	})

	it("names the waiter it signed in, and the device forgets who used it before: the icon may be pressed next", async () => {
		pwa.way.value = "asks"
		const wrapper = await scanned({ redirect: "/pos?mode=restaurant", user: "lea@bistro.example", full_name: "Léa Rey" })
		expect(text(wrapper, "paired-as")).toBe("Signed in as Léa Rey")
		expect(cleanupUserSession).toHaveBeenCalledTimes(1)
		expect(rememberScreen).not.toHaveBeenCalled()

		await wrapper.get("[data-test=install-later]").trigger("click")
		await flushPromises()
		expect(openPage).toHaveBeenCalledWith("/pos?mode=restaurant")
		expect(cleanupUserSession).toHaveBeenCalledTimes(1)
	})

	it("offers nothing in the installed app, nor to who said « later » this week", async () => {
		pwa.asAnApp.value = true
		await scanned()
		expect(openPage).toHaveBeenCalledTimes(1)

		forgetThePairing()
		pwa.asAnApp.value = false
		pwa.way.value = "asks"
		pwa.snoozed = true
		await scanned()
		expect(openPage).toHaveBeenCalledTimes(2)
	})

	it("waits three seconds at most for the browser's invitation", async () => {
		aRestaurantsTablet(true)
		vi.useFakeTimers()
		try {
			let wrapper = await scanned()
			expect(openPage).not.toHaveBeenCalled()
			await vi.advanceTimersByTimeAsync(400)
			pwa.way.value = "asks"
			await flushPromises()
			expect(wrapper.find("[data-test=install-now]").exists()).toBe(true)

			// None came: the till is on the screen of this device already
			forgetThePairing()
			pwa.way.value = "menu"
			wrapper = await scanned()
			await vi.advanceTimersByTimeAsync(2_999)
			expect(openPage).not.toHaveBeenCalled()
			await vi.advanceTimersByTimeAsync(1)
			expect(openPage).toHaveBeenCalledWith(SCREEN)
		} finally {
			vi.useRealTimers()
		}
	})

	it("says where to look in the menu of a browser that never sends an invitation", async () => {
		aRestaurantsTablet(true, { knowsInvitations: false })
		pwa.way.value = "menu"
		const wrapper = await scanned()
		expect(wrapper.find("[data-test=install-menu]").exists()).toBe(true)
	})

	it("opens the screen by itself once the page has become the installed app, as on a computer", async () => {
		pwa.way.value = "asks"
		await scanned()
		expect(openPage).not.toHaveBeenCalled()
		pwa.asAnApp.value = true
		await flushPromises()
		expect(openPage).toHaveBeenCalledWith(SCREEN)
	})
})
