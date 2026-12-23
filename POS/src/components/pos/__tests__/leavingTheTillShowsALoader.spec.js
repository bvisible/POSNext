/**
 * //// Neoffice — added file (no upstream equivalent). « Leave POS? » then « Leave »: the back office takes 5 to 10 s to answer and nothing showed it (asked on 2026-12-20).
 * The button turns into a spinner and « Leaving… », cannot be pressed twice, and the question cannot be closed meanwhile; if the browser brings the till back from
 * its back/forward cache the question is gone and the button is itself again.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s)
})

vi.mock("@/stores/posShift", () => ({
	usePOSShiftStore: () => ({ currentShift: null }),
}))
vi.mock("@/components/common/ActionButton.vue", () => ({ default: { template: "<button><slot /></button>" } }))
vi.mock("@/components/common/StatusBadge.vue", () => ({ default: { template: "<span />" } }))
vi.mock("@/components/common/UserMenu.vue", () => ({ default: { template: "<div />" } }))
vi.mock("@/components/common/LanguageSwitcher.vue", () => ({ default: { template: "<div />" } }))

const { default: POSHeader } = await import("../POSHeader.vue")

describe("leaving the till for the back office", () => {
	let wrapper
	const realLocation = window.location

	beforeEach(() => {
		Object.defineProperty(window, "location", { value: { href: "/pos" }, writable: true, configurable: true })
	})
	afterEach(() => {
		wrapper?.unmount()
		document.body.innerHTML = ""
		Object.defineProperty(window, "location", { value: realLocation, writable: true, configurable: true })
	})

	async function openTheQuestion(props = {}) {
		wrapper = mount(POSHeader, {
			attachTo: document.body,
			props: { currentTime: "10:00", userName: "Cashier", ...props },
			global: { mocks: { __: globalThis.__ } },
		})
		await wrapper.get('[data-test="header-logo"]').trigger("click")
	}
	const leave = () => document.body.querySelector('[data-test="leave-pos"]')
	const loader = () => document.body.querySelector('[data-test="leave-pos-loader"]')

	it("shows a spinner and « Leaving… » as soon as « Leave » is pressed, then goes", async () => {
		await openTheQuestion()
		expect(leave().textContent.trim()).toBe("Leave")
		expect(loader()).toBeNull()

		leave().click()
		await nextTick()

		expect(loader()).not.toBeNull()
		expect(leave().textContent.trim()).toBe("Leaving…")
		expect(leave().disabled).toBe(true)
		expect(leave().getAttribute("aria-busy")).toBe("true")
		await nextTick()
		expect(window.location.href).toBe("/app/retail")
	})

	it("goes back to the agenda of a till that takes appointments, and the question says so", async () => {
		await openTheQuestion({ agendaUrl: "/app/dispatch/agenda" })
		expect(document.body.textContent).toContain("You go back to the agenda.")
		expect(document.body.textContent).not.toContain("back-office")

		leave().click()
		await nextTick()
		await nextTick()
		expect(window.location.href).toBe("/app/dispatch/agenda")
	})

	it("cannot be closed while it loads: not by « Cancel », not by a tap outside", async () => {
		await openTheQuestion()
		leave().click()
		await nextTick()

		const cancel = [...document.body.querySelectorAll("button")].find((b) => b.textContent.trim() === "Cancel")
		expect(cancel.disabled).toBe(true)
		document.body.querySelector(".bg-black\\/40").click()
		await nextTick()
		expect(document.body.textContent).toContain("Leaving…")
	})

	it("a second press does nothing more", async () => {
		await openTheQuestion()
		leave().click()
		await nextTick()
		window.location.href = "/pos"
		leave().click()
		await nextTick()
		expect(window.location.href).toBe("/pos")
	})

	it("is itself again when the browser brings the till back from its cache", async () => {
		await openTheQuestion()
		leave().click()
		await nextTick()
		expect(loader()).not.toBeNull()

		const back = new Event("pageshow")
		back.persisted = true
		window.dispatchEvent(back)
		await nextTick()

		expect(document.body.textContent).not.toContain("Leaving…")
		expect(document.body.textContent).not.toContain("Leave POS?")
	})
})
