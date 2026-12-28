/**
 * //// Neoffice — added file (no upstream equivalent). The browser's invitation to install the till (`beforeinstallprompt`) comes ONCE, when the page loads: it is kept for whoever asks later, the
 * //// entry « Install the app » of the user's menu (kitchen test of 01.11) and the offer every screen of the till makes (28.12.2026). « Later » holds seven days, and so does a refusal in the browser's window.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { defineComponent, h, nextTick } from "vue"

let holds, onChange
function setBrowser({ userAgent = "Mozilla/5.0 (X11; Linux x86_64) Chrome/159", fingers = 0, media = [] } = {}) {
	holds = new Set(media)
	onChange = []
	window.matchMedia = vi.fn((query) => ({
		get matches() {
			return holds.has(query)
		},
		media: query,
		addEventListener: (_, listener) => onChange.push(listener),
		removeEventListener() {},
	}))
	Object.defineProperty(window.navigator, "userAgent", { value: userAgent, configurable: true })
	Object.defineProperty(window.navigator, "maxTouchPoints", { value: fingers, configurable: true })
}
const PHONE = { userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 8) Chrome/159 Mobile", fingers: 5, media: ["(pointer: coarse)"] }

/** `use…` of the composable, as a component of the till has it. */
async function use(name) {
	const module = await import("../usePWAInstall")
	let api
	wrapper = mount(
		defineComponent({
			setup() {
				api = module[name]()
				return () => h("div")
			},
		}),
	)
	return api
}

function invitation(outcome = "accepted") {
	const event = new Event("beforeinstallprompt", { cancelable: true })
	event.prompt = vi.fn(async () => {})
	event.userChoice = Promise.resolve({ outcome })
	return event
}

let wrapper
beforeEach(() => {
	vi.resetModules()
	localStorage.clear()
	delete window.posInstallInvitation
	setBrowser()
})
afterEach(() => {
	wrapper?.unmount()
	vi.useRealTimers()
})

describe("the browser's invitation", () => {
	it("that arrived before this program ran is taken from the page, one that arrives later is kept", async () => {
		window.posInstallInvitation = invitation()
		const early = await use("usePWAInstall")
		expect(early.way.value).toBe("asks")

		vi.resetModules()
		delete window.posInstallInvitation
		const later = await use("usePWAInstall")
		expect(later.way.value).toBe(null)
		const event = invitation()
		window.dispatchEvent(event)
		expect(event.defaultPrevented).toBe(true)
		expect(later.way.value).toBe("asks")
	})

	it("opens the browser's window once, at once, and the till is installed when the person agrees", async () => {
		const event = (window.posInstallInvitation = invitation())
		const { promptInstall, isInstalled, way } = await use("usePWAInstall")

		const asked = promptInstall()
		// The browser opens its window only in the very press: nothing is waited for before it
		expect(event.prompt).toHaveBeenCalledTimes(1)
		expect(await asked).toBe(true)
		expect(isInstalled.value).toBe(true)
		expect(way.value).toBe(null)
		expect(await promptInstall()).toBe(false)
		expect(event.prompt).toHaveBeenCalledTimes(1)
	})

	it("refused in the browser's window counts as « later »", async () => {
		window.posInstallInvitation = invitation("dismissed")
		const { promptInstall, isInstalled, isSnoozed } = await use("usePWAInstall")

		expect(await promptInstall()).toBe(false)
		expect(isInstalled.value).toBe(false)
		expect(isSnoozed()).toBe(true)
	})

	it("« later » holds seven days", async () => {
		vi.useFakeTimers({ toFake: ["Date"] })
		vi.setSystemTime(new Date("2026-12-28T18:00:00"))
		const { snooze, isSnoozed } = await use("usePWAInstall")
		expect(isSnoozed()).toBe(false)
		snooze()
		vi.setSystemTime(new Date("2027-01-04T17:59:00"))
		expect(isSnoozed()).toBe(true)
		vi.setSystemTime(new Date("2027-01-04T18:01:00"))
		expect(isSnoozed()).toBe(false)
	})

	it("is worth nothing once the page itself became the installed app, as Chrome does on a computer", async () => {
		window.posInstallInvitation = invitation()
		const { way, asAnApp } = await use("usePWAInstall")
		expect(way.value).toBe("asks")

		holds.add("(display-mode: standalone)")
		for (const listener of onChange) listener()
		await nextTick()
		expect(asAnApp.value).toBe(true)
		expect(way.value).toBe(null)
	})

	it("and once the browser says the app is installed", async () => {
		window.posInstallInvitation = invitation()
		const { way, isInstalled } = await use("usePWAInstall")
		window.dispatchEvent(new Event("appinstalled"))
		expect(isInstalled.value).toBe(true)
		expect(way.value).toBe(null)
	})
})

describe("the install entry of the user's menu", () => {
	it("opens the browser's window where the browser sent its invitation, even one put off", async () => {
		const event = (window.posInstallInvitation = invitation())
		const { canInstall, install } = await use("useInstallEntry")
		expect(canInstall.value).toBe(true)

		expect(await install()).toEqual({ done: true })
		expect(event.prompt).toHaveBeenCalledTimes(1)
	})

	it("is offered on a phone and on an iPad whose browser sent nothing, and then says how to do it by hand", async () => {
		setBrowser(PHONE)
		const phone = await use("useInstallEntry")
		expect(phone.canInstall.value).toBe(true)
		expect(await phone.install()).toEqual({ manual: true })

		vi.resetModules()
		setBrowser({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/27.0 Safari/605.1.15", fingers: 5, media: ["(pointer: coarse)"] })
		const tablet = await use("useInstallEntry")
		expect(tablet.canInstall.value).toBe(true)
	})

	it("is not offered on a computer that sent no invitation, nor once the till runs as an app", async () => {
		expect((await use("useInstallEntry")).canInstall.value).toBe(false)

		vi.resetModules()
		setBrowser({ media: ["(display-mode: standalone)"] })
		window.posInstallInvitation = invitation()
		expect((await use("useInstallEntry")).canInstall.value).toBe(false)
	})

	it("says nothing was done when the person turns the browser's window down", async () => {
		window.posInstallInvitation = invitation("dismissed")
		expect(await (await use("useInstallEntry")).install()).toEqual({ done: false })
	})
})
