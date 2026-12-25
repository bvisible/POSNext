//// Neoffice — added file (no upstream equivalent). The app draws the till again when the translations arrive after it: the page that leaves stops what it kept running in a shared store, and
//// never what the page on screen has just started. The salon's agenda stayed empty under its date, with no reading to come, and the state of the till's printer was read no more (25.12.2026).
// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils"
import { readFileSync } from "node:fs"
import path from "node:path"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { defineComponent, h, ref } from "vue"

const lane = vi.hoisted(() => ({ loadDay: vi.fn(), loadWeek: vi.fn(async () => null) }))
const site = vi.hoisted(() => ({ call: vi.fn(async () => ({ printers: [] })) }))
vi.hoisted(() => {
	globalThis.__ = (text) => text
})
vi.mock("frappe-ui", () => site)
vi.mock("@/composables/useAppointment", () => ({ useAppointment: () => lane }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till A" }) }))
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: { isOffline: false } }))

const { useWhileOnScreen } = await import("../useWhileOnScreen")
const { REFRESH_EVERY_MS, useAppointmentsStore } = await import("@/stores/appointments")
const { useCloudPrntStore } = await import("@/stores/cloudPrnt")

const TODAY = "2026-12-25"
// What the till does of the two stores (pages/POSSale.vue), alone on its page
const Till = defineComponent({
	setup() {
		const agenda = useAppointmentsStore()
		const printer = useCloudPrntStore()
		useWhileOnScreen(
			() => true,
			() => agenda.start(),
			() => agenda.reset(),
		)
		useWhileOnScreen(
			() => "Till A",
			(profile) => printer.follow(profile),
			() => printer.stop(),
		)
		return () => h("div", agenda.appointments.length)
	},
})

let app
let translations
beforeEach(() => {
	vi.useFakeTimers()
	vi.setSystemTime(new Date(2026, 11, 25, 10, 0))
	localStorage.clear()
	setActivePinia(createPinia())
	lane.loadDay.mockReset()
	lane.loadDay.mockResolvedValue({ available: true, date: TODAY, appointments: [{ key: "BKG-1", booking: "BKG-1", steps: [] }], people: [] })
	site.call.mockClear()
	translations = ref(0)
	app = mount(defineComponent({ setup: () => () => h(Till, { key: translations.value }) }))
})
afterEach(() => {
	app.unmount()
	vi.useRealTimers()
})

const drawnAgain = async () => {
	translations.value += 1
	await flushPromises()
}

describe("the till drawn again when its translations arrive", () => {
	it("shows the agenda of the day, and goes on reading it", async () => {
		await drawnAgain()
		expect(app.text()).toBe("1")
		const read = lane.loadDay.mock.calls.length
		await vi.advanceTimersByTimeAsync(REFRESH_EVERY_MS)
		expect(lane.loadDay.mock.calls.length).toBe(read + 1)
	})

	it("goes on reading the state of the till's printer", async () => {
		await drawnAgain()
		const read = site.call.mock.calls.length
		await vi.advanceTimersByTimeAsync(30000)
		expect(site.call.mock.calls.length).toBe(read + 1)
	})

	it("stops both when the page is left for good", async () => {
		await flushPromises()
		app.unmount()
		const read = [lane.loadDay.mock.calls.length, site.call.mock.calls.length]
		await vi.advanceTimersByTimeAsync(REFRESH_EVERY_MS)
		expect([lane.loadDay.mock.calls.length, site.call.mock.calls.length]).toEqual(read)
		expect(useAppointmentsStore().loaded).toBe(false)
	})

	it("is how the till itself keeps them running", () => {
		const page = readFileSync(path.resolve(__dirname, "../../pages/POSSale.vue"), "utf8")
		expect(page).not.toMatch(/onUnmounted\(\(\) => (appointmentsStore|cloudPrntStore)\./)
		expect(page.match(/^useWhileOnScreen\($/gm)).toHaveLength(2)
	})
})
