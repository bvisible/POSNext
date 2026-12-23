//// Neoffice — added file (no upstream equivalent). Once an appointment is paid the till goes back to the agenda (23.12.2026): the desk's when the desk asked for it, else its own,
//// on the day of the appointment, and never under a window of the sale, with something left in the cart, or without the network.
// @vitest-environment jsdom
import { mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { nextTick, ref } from "vue"
import { agendaOfTheTill, agendaOnTheDay, deskPage } from "@/utils/wayBack"
import { useBackToTheAgenda } from "../useBackToTheAgenda"

const AGENDA = "/app/dispatch/agenda"
const APPOINTMENT = { booking: "BKG-7", starts_at: "2026-12-23 10:00:00" }

describe("the agenda a till is left for", () => {
	it("is a page of the desk of this site, never an address that leaves it", () => {
		expect(deskPage(AGENDA)).toBe(AGENDA)
		expect(deskPage("/desk/dispatch/agenda")).toBe("/desk/dispatch/agenda")
		for (const url of ["//evil.example/app/x", "https://evil.example", "javascript:alert(1)", "/apparel", "/app", "", null, undefined, {}]) {
			expect(deskPage(url)).toBe("")
		}
	})

	it("is the site's for a till that takes appointments and before a till is open, none for another till", () => {
		expect(agendaOfTheTill({ url: AGENDA, hasOpenShift: true, takesAppointments: true })).toBe(AGENDA)
		expect(agendaOfTheTill({ url: AGENDA, hasOpenShift: false, takesAppointments: false })).toBe(AGENDA)
		expect(agendaOfTheTill({ url: AGENDA, hasOpenShift: true, takesAppointments: false })).toBe("")
		expect(agendaOfTheTill({ url: null, hasOpenShift: true, takesAppointments: true })).toBe("")
	})

	it("opens on a day", () => {
		expect(agendaOnTheDay(AGENDA, "2026-12-23")).toBe(`${AGENDA}?day=2026-12-23`)
		expect(agendaOnTheDay(AGENDA, "")).toBe(AGENDA)
	})
})

describe("back to the agenda once an appointment is paid", () => {
	let wrapper
	let busy
	let agendaUrl
	let empty
	let offline
	let showTheTillsAgenda
	let leave
	let way

	beforeEach(() => {
		busy = ref(false)
		agendaUrl = ref(AGENDA)
		empty = true
		offline = false
		showTheTillsAgenda = vi.fn()
		leave = vi.fn()
		wrapper = mount({
			template: "<i />",
			setup() {
				way = useBackToTheAgenda({ busy, agendaUrl, cartIsEmpty: () => empty, offline: () => offline, showTheTillsAgenda, leave })
				return {}
			},
		})
	})
	afterEach(() => wrapper.unmount())

	it("shows the till's agenda on the day of the appointment", () => {
		way.paid(APPOINTMENT)
		expect(showTheTillsAgenda).toHaveBeenCalledWith("2026-12-23")
		expect(leave).not.toHaveBeenCalled()
	})

	it("does nothing after a sale that collected no appointment", () => {
		way.paid(null)
		expect(showTheTillsAgenda).not.toHaveBeenCalled()
		expect(way.waiting.value).toBeNull()
	})

	it("waits until the windows of the sale are closed", async () => {
		busy.value = true
		way.paid(APPOINTMENT)
		await nextTick()
		expect(showTheTillsAgenda).not.toHaveBeenCalled()
		expect(way.waiting.value).not.toBeNull()

		busy.value = false
		await nextTick()
		expect(showTheTillsAgenda).toHaveBeenCalledTimes(1)
		expect(way.waiting.value).toBeNull()

		// the window of the next sale leads nowhere
		busy.value = true
		await nextTick()
		busy.value = false
		await nextTick()
		expect(showTheTillsAgenda).toHaveBeenCalledTimes(1)
	})

	it("goes back to the desk's agenda for the appointment the desk asked for, and says it is leaving", () => {
		way.openedFromTheDesk({ key: "BKG-7", booking: "BKG-7" })
		way.paid(APPOINTMENT)
		expect(leave).toHaveBeenCalledWith(`${AGENDA}?day=2026-12-23`)
		expect(way.leaving.value).toBe(true)
		expect(showTheTillsAgenda).not.toHaveBeenCalled()

		const back = new Event("pageshow")
		back.persisted = true
		globalThis.dispatchEvent(back)
		expect(way.leaving.value).toBe(false)
	})

	it("stays in the till for another appointment than the one the desk asked for", () => {
		way.openedFromTheDesk({ key: "BKG-1", booking: "BKG-1" })
		way.paid(APPOINTMENT)
		expect(leave).not.toHaveBeenCalled()
		expect(showTheTillsAgenda).toHaveBeenCalledTimes(1)
	})

	it("never leaves the page without the network, nor where the site says no agenda", () => {
		way.openedFromTheDesk({ booking: "BKG-7" })
		offline = true
		way.paid(APPOINTMENT)
		expect(leave).not.toHaveBeenCalled()
		expect(showTheTillsAgenda).toHaveBeenCalledTimes(1)

		offline = false
		agendaUrl.value = ""
		way.openedFromTheDesk({ booking: "BKG-7" })
		way.paid(APPOINTMENT)
		expect(leave).not.toHaveBeenCalled()
	})

	it("stays on the cart when something is left to pay in it", () => {
		empty = false
		way.paid(APPOINTMENT)
		expect(showTheTillsAgenda).not.toHaveBeenCalled()
		expect(leave).not.toHaveBeenCalled()
	})
})
