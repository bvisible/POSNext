/**
 * //// Neoffice — added file (no upstream equivalent). When the till offers to be installed (asked on 28.12.2026): at the first opening, on every screen of the staff, a computer included; never during an
 * //// order or a payment, never on the restaurant's management nor on a page of the customers; it comes back a few days after « Later », and gives way by itself to work that arrives.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { effectScope, nextTick, ref } from "vue"

const { route } = vi.hoisted(() => ({ route: {} }))
const live = vi.hoisted(() => ({ route: null }))
vi.hoisted(() => {
	globalThis.__ = (text) => text
})
vi.mock("vue-router", async () => {
	const { reactive } = await import("vue")
	live.route = reactive(route)
	return { useRoute: () => live.route }
})

vi.mock("@/utils/translation", async () => {
	const { ref } = await import("vue")
	return { translationVersion: ref(0) }
})

let InstallOffer, openInstallOffer, useWork, wrapper, busy, scope
const FIRST = 800
const STILL = 20_000

const theOffer = () => wrapper.find("[data-test=install-offer]")
const wait = async (ms) => {
	await vi.advanceTimersByTimeAsync(ms)
	await flushPromises()
}
const touch = (type = "pointerdown", init = {}) => document.body.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), init))

function invite() {
	const event = new Event("beforeinstallprompt", { cancelable: true })
	event.prompt = vi.fn(async () => {})
	event.userChoice = Promise.resolve({ outcome: "accepted" })
	window.posInstallInvitation = event
	return event
}

/** Opens a page of the till: `on` its screen, `invited` by the browser or not. */
async function openThe({ on = "POSSale", invited = true, media = [], userAgent = "Chrome/159", fingers = 0 } = {}) {
	vi.resetModules()
	delete window.posInstallInvitation
	window.matchMedia = (query) => ({ matches: media.includes(query), addEventListener() {}, removeEventListener() {} })
	Object.defineProperty(window.navigator, "userAgent", { value: userAgent, configurable: true })
	Object.defineProperty(window.navigator, "maxTouchPoints", { value: fingers, configurable: true })
	if (invited) invite()
	;({ default: InstallOffer } = await import("../InstallOffer.vue"))
	;({ openInstallOffer } = await import("@/composables/useInstallOffer"))
	;({ useWork } = await import("@/utils/atWork"))
	live.route.name = on
	busy = ref(false)
	scope = effectScope()
	scope.run(() => useWork(() => busy.value))
	wrapper = mount(InstallOffer, { global: { mocks: { __: globalThis.__ } }, attachTo: document.body })
	await flushPromises()
}

beforeEach(() => {
	localStorage.clear()
	vi.useFakeTimers()
})
afterEach(() => {
	wrapper?.unmount()
	scope?.stop()
	document.body.innerHTML = ""
	vi.useRealTimers()
	Object.defineProperty(window, "opener", { value: null, configurable: true, writable: true })
})

describe("the till offers to be installed", () => {
	it("in the first moments of the page, on every screen of the staff", async () => {
		for (const on of ["Login", "POSSale", "KDS", "Runner"]) {
			await openThe({ on })
			expect(theOffer().exists(), on).toBe(false)
			await wait(FIRST)
			expect(theOffer().exists(), on).toBe(true)
			expect(theOffer().find("[data-test=install-now]").exists(), on).toBe(true)
			wrapper.unmount()
			scope.stop()
		}
	})

	it("never on the restaurant's management, nor on a page of the customers", async () => {
		for (const on of ["Manage", "CustomerDisplay", "CFD", "GuestOrder", "PublicMenu", "TakeawayOrder", "ShopScan", "PairDevice"]) {
			await openThe({ on })
			await wait(FIRST + STILL)
			expect(theOffer().exists(), on).toBe(false)
			wrapper.unmount()
			scope.stop()
		}
	})

	it("never where the browser cannot install it, where it runs without tabs, nor in a window of the till itself", async () => {
		await openThe({ invited: false })
		await wait(FIRST + STILL)
		expect(theOffer().exists()).toBe(false)
		wrapper.unmount()

		await openThe({ media: ["(display-mode: standalone)"] })
		await wait(FIRST + STILL)
		expect(theOffer().exists()).toBe(false)
		wrapper.unmount()

		Object.defineProperty(window, "opener", { value: {}, configurable: true, writable: true })
		await openThe({ on: "KDS" })
		await wait(FIRST + STILL)
		expect(theOffer().exists()).toBe(false)
	})

	it("with the gestures on an iPad, which sends no invitation", async () => {
		await openThe({ invited: false, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605", fingers: 5, media: ["(pointer: coarse)"] })
		await wait(FIRST)
		expect(theOffer().findAll("[data-test=install-gesture]")).toHaveLength(3)
	})

	it("not while something is under way: it waits for the end of it, then for twenty seconds without a touch", async () => {
		await openThe()
		busy.value = true
		await wait(FIRST + STILL)
		expect(theOffer().exists()).toBe(false)

		touch()
		busy.value = false
		await wait(STILL - 1)
		expect(theOffer().exists()).toBe(false)
		touch()
		await wait(STILL - 1)
		expect(theOffer().exists()).toBe(false)
		await wait(1)
		expect(theOffer().exists()).toBe(true)
	})

	it("not over a window that is open", async () => {
		await openThe()
		const dialog = document.createElement("div")
		dialog.setAttribute("role", "dialog")
		document.body.append(dialog)
		await wait(FIRST + STILL)
		expect(theOffer().exists()).toBe(false)

		dialog.remove()
		touch()
		await wait(STILL)
		expect(theOffer().exists()).toBe(true)
	})

	it("not under the fingers of somebody who already works", async () => {
		await openThe()
		await wait(FIRST - 100)
		touch()
		await wait(FIRST)
		expect(theOffer().exists()).toBe(false)
		await wait(STILL)
		expect(theOffer().exists()).toBe(true)
	})
})

describe("the offer once shown", () => {
	it("gives way to work that arrives, and is not taken for refused", async () => {
		await openThe({ on: "KDS" })
		await wait(FIRST)
		busy.value = true
		await nextTick()
		expect(theOffer().exists()).toBe(false)

		busy.value = false
		await wait(STILL)
		expect(theOffer().exists()).toBe(true)

		// Twice for one page: a kitchen's screen nobody touches is not asked all day
		busy.value = true
		await nextTick()
		busy.value = false
		await wait(10 * STILL)
		expect(theOffer().exists()).toBe(false)
		expect(localStorage.getItem("pwa-install-dismissed")).toBe(null)
	})

	it("gives way to a window the till opens, and to somebody who types", async () => {
		await openThe()
		await wait(FIRST)
		const dialog = document.createElement("div")
		dialog.setAttribute("role", "dialog")
		document.body.append(dialog)
		await flushPromises()
		await wait(0)
		expect(theOffer().exists()).toBe(false)
		dialog.remove()

		for (const key of ["7", "Unidentified"]) {
			touch()
			await wait(STILL)
			expect(theOffer().exists(), key).toBe(true)
			touch("keydown", { key })
			await nextTick()
			expect(theOffer().exists(), key).toBe(false)
			wrapper.unmount()
			scope.stop()
			await openThe()
		}
	})

	it("comes back seven days after « Later », in the same page too", async () => {
		await openThe()
		await wait(FIRST)
		await theOffer().get("[data-test=install-later]").trigger("click")
		expect(theOffer().exists()).toBe(false)
		touch()
		await wait(STILL)
		expect(theOffer().exists()).toBe(false)

		vi.setSystemTime(Date.now() + 7 * 24 * 3600 * 1000)
		touch()
		await wait(STILL)
		expect(theOffer().exists()).toBe(true)
	})

	it("« Later » is also Escape, and a press beside the window", async () => {
		for (const leave of [() => touch("keydown", { key: "Escape" }), () => theOffer().trigger("click")]) {
			localStorage.clear()
			await openThe()
			await wait(FIRST)
			await leave()
			await nextTick()
			expect(theOffer().exists()).toBe(false)
			expect(localStorage.getItem("pwa-install-dismissed")).not.toBe(null)
			wrapper.unmount()
			scope.stop()
		}
	})

	it("stays, once accepted, until the person has read where the till is", async () => {
		await openThe()
		await wait(FIRST)
		await theOffer().get("[data-test=install-now]").trigger("click")
		await flushPromises()
		expect(theOffer().find("[data-test=install-go-on]").exists()).toBe(true)
		await theOffer().get("[data-test=install-go-on]").trigger("click")
		expect(theOffer().exists()).toBe(false)
		touch()
		await wait(10 * STILL)
		expect(theOffer().exists()).toBe(false)
	})
})

describe("« Install the app » of the user's menu", () => {
	it("opens the same window, put off or not, and work does not close it", async () => {
		await openThe({ invited: false, userAgent: "Mozilla/5.0 (iPhone) Safari", fingers: 5, media: ["(pointer: coarse)"] })
		localStorage.setItem("pwa-install-dismissed", new Date().toISOString())
		openInstallOffer()
		await nextTick()
		expect(theOffer().findAll("[data-test=install-gesture]")).toHaveLength(3)
		busy.value = true
		await nextTick()
		expect(theOffer().exists()).toBe(true)
		await theOffer().get("[data-test=install-later]").trigger("click")
		expect(theOffer().exists()).toBe(false)
	})

	it("speaks the person's language as soon as the words have arrived, without coming a second time", async () => {
		await openThe({ media: [], userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", fingers: 5, invited: false })
		await wait(FIRST)
		expect(wrapper.findAll("[data-test=install-gesture]")[0].text()).toBe("Share")
		const english = globalThis.__
		try {
			globalThis.__ = (text) => ({ Share: "Partager", Later: "Plus tard" })[text] || text
			wrapper.vm.$.appContext.config.globalProperties.__ = globalThis.__
			const { translationVersion } = await import("@/utils/translation")
			translationVersion.value += 1
			await flushPromises()
			expect(wrapper.findAll("[data-test=install-gesture]")[0].text()).toBe("Partager")
			expect(theOffer().exists()).toBe(true)
		} finally {
			globalThis.__ = english
		}
	})
})
