/**
 * //// Neoffice — added file (no upstream equivalent). « Open a tablet or a phone » at the till: one window for a screen (the kitchen's tablet, NeoResto lot 1, task 16) and for a waiter, whose code
 * //// signs him in as himself (28.12.2026). One choice, then the QR code of a one-time code and the time it stays valid; the window notices that the device has opened, and lists the devices that are
 * //// open, each with « Disconnect ». The till's own address, to scan or to send, is one of the choices: whoever keeps his password uses it.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())
const toString = vi.hoisted(() => vi.fn(async (url) => `<svg data-url="${url}"></svg>`))
const showError = vi.hoisted(() => vi.fn())
const restaurantStore = vi.hoisted(() => ({ can: {}, tillRestaurant: "The Bistro", runnerEnabled: true }))

vi.hoisted(() => {
	globalThis.__ = (text, args) => (args ? text.replace(/\{(\d+)\}/g, (_, index) => args[index]) : text)
})

vi.mock("frappe-ui", () => ({
	Dialog: {
		props: ["modelValue", "options"],
		template: "<div v-if='modelValue' data-test='dialog'><h2>{{ options.title }}</h2><slot name='body-content' /></div>",
	},
}))
vi.mock("qrcode", () => ({ default: { toString } }))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showError, showSuccess: vi.fn() }) }))
vi.mock("@/utils/currency", () => ({
	formatTime: (value) => `time of ${value}`,
	formatDateTime: (value) => `date of ${value}`,
}))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => restaurantStore }))

const { default: OpenDeviceDialog } = await import("../OpenDeviceDialog.vue")

const API = "pos_next.api.restaurant_devices"
const URL_OF_THE_CODE = "https://bistro.example/pos/pair#Zx3_kQ-9aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
const GRILL = { name: "st-grill", station_name: "Grill", station_type: "Kitchen", restaurant: "The Bistro" }
const PASS = { name: "st-pass", station_name: "Kitchen pass", station_type: "Pass", restaurant: "The Bistro" }
const TABLETS = [
	{
		name: "dev-1",
		device_name: "Kitchen — Grill",
		screen: "Kitchen",
		station: "st-grill",
		station_name: "Grill",
		station_type: "Kitchen",
		paired_by_name: "Anne Martin",
		paired_at: "2026-10-30 18:00:00",
		last_seen: "2026-10-29 21:05:00",
		disconnected: false,
		sessions: 2,
	},
	{
		name: "dev-2",
		device_name: "Runner",
		screen: "Runner",
		station: null,
		station_name: "",
		paired_by_name: "Paul Favre",
		paired_at: "2026-10-28 18:00:00",
		last_seen: null,
		disconnected: true,
		sessions: 0,
	},
]

const person = (user, full_name, rest = {}) => ({ user, full_name, code: true, why: null, sessions: 0, last_seen: null, code_used_at: null, ...rest })
const LEA = "lea@bistro.example"

let stations
let staff
let tablets
let opened = []

function answer(method, params) {
	if (method === "pos_next.api.restaurant.get_preparation_stations") return stations
	if (method === `${API}.get_staff`) return staff.map((one) => ({ ...one }))
	if (method === `${API}.create_staff_code`) {
		const last_opening = staff.find((one) => one.user === params.user)?.code_used_at || null
		return { url: URL_OF_THE_CODE, expires_in: 300, user: params.user, code: `code-${params.user}`, last_opening }
	}
	if (method === `${API}.disconnect_staff`) return { ended_sessions: 2 }
	// A real answer is a new list every time
	if (method === `${API}.get_devices`) return tablets.map((tablet) => ({ ...tablet }))
	if (method === `${API}.create_pairing_code`) {
		const last_opening = tablets.find((one) => one.screen === params.screen && one.station === params.station)?.paired_at || null
		return { url: URL_OF_THE_CODE, expires_in: 300, screen: params.screen, station: params.station, code: `code-${params.screen}`, last_opening }
	}
	if (method === `${API}.disconnect_device`) return { ended_sessions: 1 }
	if (method === `${API}.retire_pairing_codes`) return { retired: true }
	return null
}

function open(props = {}) {
	const wrapper = mount(OpenDeviceDialog, { props: { modelValue: true, restaurant: "The Bistro", ...props }, global: { mocks: { __: globalThis.__ } } })
	opened.push(wrapper)
	return wrapper
}

const asked = (method) => call.mock.calls.filter(([name]) => name === method).map(([, params]) => params)

beforeEach(() => {
	tablets = TABLETS.map((tablet) => ({ ...tablet }))
	stations = [GRILL]
	staff = [
		person("anne@bistro.example", "Anne Martin", { code: false, why: "manager" }),
		person(LEA, "Léa Rey"),
		person("marc@bistro.example", "Marc Favre", { sessions: 2, last_seen: "2026-10-30 21:00:00" }),
	]
	restaurantStore.runnerEnabled = true
	call.mockReset()
	call.mockImplementation(async (method, params) => answer(method, params))
	toString.mockClear()
	showError.mockReset()
	opened = []
})
afterEach(() => {
	opened.forEach((wrapper) => wrapper.unmount())
	vi.useRealTimers()
})

describe("opening a screen on a tablet", () => {
	const choices = (wrapper) => wrapper.findAll("[data-test=screen-choices] button").map((button) => button.text())

	it("offers each screen by the name people give it: the kitchen, each station, each pass, the runner's, the till", async () => {
		stations = [GRILL, PASS]
		const wrapper = open()
		await flushPromises()

		expect(choices(wrapper)).toEqual(["Kitchen, all stations", "Grill", "Kitchen pass", "Runner, all stations", "Till"])
		expect(asked("pos_next.api.restaurant.get_preparation_stations")).toEqual([{ restaurant: "The Bistro" }])

		// The screen of a pass is the runner's, whatever the button says
		await wrapper.get("[data-test=screen-runner-st-pass]").trigger("click")
		await flushPromises()
		expect(asked(`${API}.create_pairing_code`)).toEqual([{ screen: "Runner", station: "st-pass", restaurant: "The Bistro" }])
	})

	it("offers the runner of one place only where several send their dishes by it", async () => {
		const bar = { ...GRILL, name: "st-bar", station_name: "Bar", use_runner: 0 }
		stations = [GRILL, bar]
		let wrapper = open()
		await flushPromises()
		expect(choices(wrapper)).toEqual(["Kitchen, all stations", "Grill", "Bar", "Runner, all stations", "Till"])

		wrapper.unmount()
		stations = [{ ...GRILL, use_runner: 1 }, bar, { ...GRILL, name: "st-cold", station_name: "Cold" }]
		wrapper = open()
		await flushPromises()
		expect(choices(wrapper)).toEqual(["Kitchen, all stations", "Grill", "Bar", "Cold", "Runner, all stations", "Runner — Grill", "Runner — Cold", "Till"])
	})

	it("offers no pass where the restaurant has none, nor the screen of a station that works on paper", async () => {
		restaurantStore.runnerEnabled = false
		stations = [GRILL, { ...GRILL, name: "st-cold", station_name: "Cold", paper_only: 1 }]
		const wrapper = open()
		await flushPromises()
		expect(choices(wrapper)).toEqual(["Kitchen, all stations", "Grill", "Till"])
	})

	it("opens at once the code of the station it is asked for, even one it does not offer", async () => {
		restaurantStore.runnerEnabled = false
		stations = [GRILL, PASS]
		const wrapper = open({ start: { screen: "Runner", station: "st-pass" } })
		await flushPromises()
		expect(asked(`${API}.create_pairing_code`)).toEqual([{ screen: "Runner", station: "st-pass", restaurant: "The Bistro" }])
		expect(wrapper.get("[data-test=screen-runner-st-pass]").attributes("aria-pressed")).toBe("true")
	})

	it("does not take yesterday's pairing for the one it waits for, however late the list comes", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
		let listed
		call.mockImplementation(async (method, params) => {
			if (method !== `${API}.get_devices` || listed) return answer(method, params)
			return new Promise((resolve) => {
				listed = () => resolve(TABLETS.map((tablet) => ({ ...tablet })))
			})
		})
		const wrapper = open({ start: { screen: "Kitchen", station: "st-grill" } })
		await flushPromises()
		listed()
		await flushPromises()
		await vi.advanceTimersByTimeAsync(6_000)
		await flushPromises()
		expect(wrapper.find("[data-test=pairing-done]").exists()).toBe(false)
		expect(wrapper.find("[data-test=pairing-qr]").exists()).toBe(true)
	})

	it("shows the QR code of a code made for the screen chosen, with the time it stays valid", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
		const wrapper = open()
		await flushPromises()

		await wrapper.get("[data-test=screen-kitchen-st-grill]").trigger("click")
		await flushPromises()

		expect(asked(`${API}.create_pairing_code`)).toEqual([
			{ screen: "Kitchen", station: "st-grill", restaurant: "The Bistro" },
		])
		expect(toString).toHaveBeenCalledWith(URL_OF_THE_CODE, expect.objectContaining({ type: "svg" }))
		expect(wrapper.get("[data-test=pairing-qr]").html()).toContain(`data-url="${URL_OF_THE_CODE}"`)
		expect(wrapper.get("[data-test=pairing-time-left]").text()).toBe("5 min 00 left")

		await vi.advanceTimersByTimeAsync(31_000)
		expect(wrapper.get("[data-test=pairing-time-left]").text()).toBe("4 min 29 left")
		await vi.advanceTimersByTimeAsync(260_000)
		expect(wrapper.get("[data-test=pairing-time-left]").text()).toBe("9 s left")
	})

	it("says when the code has expired, and makes a new one on request", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
		const wrapper = open()
		await flushPromises()
		await wrapper.get("[data-test=screen-runner]").trigger("click")
		await flushPromises()

		await vi.advanceTimersByTimeAsync(300_000)

		expect(wrapper.find("[data-test=pairing-time-left]").exists()).toBe(false)
		expect(wrapper.get("[data-test=pairing-expired]").text()).toBe("This code has expired.")
		await wrapper.get("[data-test=pairing-new-code]").trigger("click")
		await flushPromises()
		expect(asked(`${API}.create_pairing_code`)).toEqual([
			{ screen: "Runner", station: null, restaurant: "The Bistro" },
			{ screen: "Runner", station: null, restaurant: "The Bistro" },
		])
		expect(wrapper.get("[data-test=pairing-time-left]").text()).toBe("5 min 00 left")
	})

	it("notices the tablet opening, and stops showing a code it has spent", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
		const wrapper = open()
		await flushPromises()
		await wrapper.get("[data-test=screen-kitchen-st-grill]").trigger("click")
		await flushPromises()

		// The grill's tablet scans the code: the list says it was paired again
		tablets[0] = { ...tablets[0], paired_at: "2026-10-30 21:40:00", last_seen: "2026-10-30 21:40:02" }
		await vi.advanceTimersByTimeAsync(4_000)

		expect(wrapper.get("[data-test=pairing-done]").text()).toBe("The tablet is open.")
		expect(wrapper.find("[data-test=pairing-qr]").exists()).toBe(false)
	})

	it("keeps the code of a second tablet on the screen when the first had just opened", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
		const wrapper = open()
		await flushPromises()
		await wrapper.get("[data-test=screen-kitchen-st-grill]").trigger("click")
		await flushPromises()

		tablets[0] = { ...tablets[0], paired_at: "2026-10-30 21:40:00" }
		await wrapper.get("[data-test=screen-kitchen-st-grill]").trigger("click")
		await flushPromises()
		await vi.advanceTimersByTimeAsync(7_000)
		expect(wrapper.find("[data-test=pairing-done]").exists()).toBe(false)
		expect(wrapper.find("[data-test=pairing-qr]").exists()).toBe(true)
	})

	it("lists the restaurant's tablets: who paired each one, when it was last seen, which are disconnected", async () => {
		const wrapper = open()
		await flushPromises()

		expect(asked(`${API}.get_devices`)).toEqual([{ restaurant: "The Bistro" }])
		const grill = wrapper.get("[data-test=tablet-dev-1]").text()
		expect(grill).toContain("Grill")
		expect(grill).toContain("Paired by Anne Martin")
		expect(grill).toContain("Last seen: date of 2026-10-29 21:05:00")
		expect(wrapper.find("[data-test=disconnect-dev-1]").exists()).toBe(true)
		// A row is a screen: it says on how many tablets it is open
		expect(wrapper.get("[data-test=open-on-dev-1]").text()).toBe("Open on 2 devices")
		const runner = wrapper.get("[data-test=tablet-dev-2]").text()
		expect(runner).toContain("Runner")
		expect(runner).toContain("Not seen yet")
		expect(runner).toContain("Disconnected")
		expect(wrapper.find("[data-test=disconnect-dev-2]").exists()).toBe(false)
		expect(wrapper.find("[data-test=open-on-dev-2]").exists()).toBe(false)
	})

	it("says a screen open on one tablet, or on none", async () => {
		tablets[0] = { ...tablets[0], sessions: 1 }
		tablets[1] = { ...tablets[1], disconnected: false, sessions: 0 }
		const wrapper = open()
		await flushPromises()

		expect(wrapper.get("[data-test=open-on-dev-1]").text()).toBe("Open on 1 device")
		expect(wrapper.get("[data-test=open-on-dev-2]").text()).toBe("Open on no device")
	})

	it("retires the tokens it made when it closes, and says which: another till may be signed in with the same account", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
		const wrapper = open()
		await flushPromises()
		await wrapper.get("[data-test=screen-kitchen-st-grill]").trigger("click")
		await flushPromises()
		await wrapper.get(`[data-test='staff-${LEA}']`).trigger("click")
		await flushPromises()
		expect(asked(`${API}.retire_pairing_codes`)).toEqual([])

		await wrapper.setProps({ modelValue: false })
		await flushPromises()
		expect(asked(`${API}.retire_pairing_codes`)).toEqual([{ codes: ["code-Kitchen", `code-${LEA}`], restaurant: "The Bistro" }])

		// Closed for good: nothing more to retire
		wrapper.unmount()
		opened = opened.filter((one) => one !== wrapper)
		expect(asked(`${API}.retire_pairing_codes`)).toHaveLength(1)
	})

	it("asks nothing to be retired when it made no token", async () => {
		const wrapper = open()
		await flushPromises()

		wrapper.unmount()
		opened = opened.filter((one) => one !== wrapper)
		expect(asked(`${API}.retire_pairing_codes`)).toEqual([])
	})

	it("disconnects a tablet once the manager confirms", async () => {
		const wrapper = open()
		await flushPromises()

		await wrapper.get("[data-test=disconnect-dev-1]").trigger("click")
		expect(asked(`${API}.disconnect_device`)).toEqual([])
		expect(wrapper.get("[data-test=confirm-dev-1]").text()).toContain("must scan a new code")

		tablets[0] = { ...tablets[0], disconnected: true }
		await wrapper.get("[data-test=disconnect-confirm-dev-1]").trigger("click")
		await flushPromises()

		expect(asked(`${API}.disconnect_device`)).toEqual([{ device: "dev-1" }])
		expect(wrapper.get("[data-test=tablet-dev-1]").text()).toContain("Disconnected")
	})

	it("no longer says that a tablet is open once it is disconnected", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
		const wrapper = open()
		await flushPromises()
		await wrapper.get("[data-test=screen-kitchen-st-grill]").trigger("click")
		await flushPromises()
		tablets[0] = { ...tablets[0], paired_at: "2026-10-30 21:42:00" }
		await vi.advanceTimersByTimeAsync(3_000)
		expect(wrapper.find("[data-test=pairing-done]").exists()).toBe(true)

		await wrapper.get("[data-test=disconnect-dev-1]").trigger("click")
		await wrapper.get("[data-test=disconnect-confirm-dev-1]").trigger("click")
		await flushPromises()
		expect(wrapper.find("[data-test=pairing-done]").exists()).toBe(false)
		expect(wrapper.get("[data-test=screen-kitchen-st-grill]").attributes("aria-pressed")).toBe("false")
	})

	it("keeps the list of tablets current while it is open, with no code on screen", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
		const wrapper = open()
		await flushPromises()
		expect(wrapper.get("[data-test=tablet-dev-2]").text()).toContain("Disconnected")

		// The runner's tablet scans a code made by another till, and the grill's one is disconnected there
		tablets[0] = { ...tablets[0], disconnected: true, sessions: 0 }
		tablets[1] = { ...tablets[1], disconnected: false, sessions: 1, last_seen: "2026-10-30 21:50:00" }
		await vi.advanceTimersByTimeAsync(3_000)
		await flushPromises()

		expect(wrapper.get("[data-test=tablet-dev-1]").text()).toContain("Disconnected")
		expect(wrapper.find("[data-test=disconnect-dev-1]").exists()).toBe(false)
		const runner = wrapper.get("[data-test=tablet-dev-2]").text()
		expect(runner).not.toContain("Disconnected")
		expect(wrapper.get("[data-test=open-on-dev-2]").text()).toBe("Open on 1 device")
		expect(runner).toContain("Last seen: date of 2026-10-30 21:50:00")
	})

	it("goes on following the tablets once the one it waited for has opened", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
		const wrapper = open()
		await flushPromises()
		await wrapper.get("[data-test=screen-kitchen-st-grill]").trigger("click")
		await flushPromises()
		tablets[0] = { ...tablets[0], paired_at: "2026-10-30 21:40:00" }
		await vi.advanceTimersByTimeAsync(3_000)
		await flushPromises()
		expect(wrapper.get("[data-test=pairing-done]").exists()).toBe(true)

		// The tablet opened with a session, then a second tablet opens the same screen
		tablets[0] = { ...tablets[0], sessions: 3 }
		await vi.advanceTimersByTimeAsync(3_000)
		await flushPromises()

		expect(wrapper.get("[data-test=open-on-dev-1]").text()).toBe("Open on 3 devices")
	})

	it("stops looking at the tablets when it closes, and looks at once when it opens again", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
		const wrapper = open()
		await flushPromises()

		await wrapper.setProps({ modelValue: false })
		await flushPromises()
		const whileClosed = asked(`${API}.get_devices`).length
		await vi.advanceTimersByTimeAsync(30_000)
		expect(asked(`${API}.get_devices`)).toHaveLength(whileClosed)

		tablets[1] = { ...tablets[1], disconnected: false, sessions: 1 }
		await wrapper.setProps({ modelValue: true })
		await flushPromises()
		expect(asked(`${API}.get_devices`)).toHaveLength(whileClosed + 1)
		expect(wrapper.get("[data-test=open-on-dev-2]").text()).toBe("Open on 1 device")

		wrapper.unmount()
		opened = opened.filter((one) => one !== wrapper)
		const afterUnmount = asked(`${API}.get_devices`).length
		await vi.advanceTimersByTimeAsync(30_000)
		expect(asked(`${API}.get_devices`)).toHaveLength(afterUnmount)
	})

	it("does not ask again while the last answer is still on its way", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
		let release
		const wrapper = open()
		await flushPromises()
		const before = asked(`${API}.get_devices`).length
		call.mockImplementation(async (method, params) => {
			if (method === `${API}.get_devices`) await new Promise((resolve) => (release = resolve))
			return answer(method, params)
		})

		await vi.advanceTimersByTimeAsync(3_000)
		await vi.advanceTimersByTimeAsync(3_000)
		await vi.advanceTimersByTimeAsync(3_000)
		expect(asked(`${API}.get_devices`)).toHaveLength(before + 1)
		release()
		await flushPromises()
		expect(wrapper.exists()).toBe(true)
	})

	it("says so when the server refuses a code", async () => {
		call.mockImplementation(async (method, params) => {
			if (method === `${API}.create_pairing_code`) throw Object.assign(new Error("Not permitted"), { status: 403 })
			return answer(method, params)
		})
		const wrapper = open()
		await flushPromises()

		await wrapper.get("[data-test=screen-kitchen]").trigger("click")
		await flushPromises()

		expect(showError).toHaveBeenCalledWith("Could not create a code.")
		expect(wrapper.find("[data-test=pairing-qr]").exists()).toBe(false)
	})
})

describe("signing a waiter in on his phone (asked on 28.12.2026)", () => {
	const names = (wrapper) => wrapper.findAll("[data-test=staff-choices] button").map((button) => button.text())
	const lea = "[data-test='staff-lea@bistro.example']"

	it("offers the waiters a code can be made for, and says in one line who signs in with a password", async () => {
		staff.push(person("nina@bistro.example", "Nina Roux", { code: false, why: "no_role" }))
		staff.push(person("paul@bistro.example", "Paul Favre", { code: false, why: "more_rights" }))
		const wrapper = open()
		await flushPromises()
		expect(names(wrapper)).toEqual(["Léa Rey", "Marc Favre"])
		expect(wrapper.get("[data-test=staff-by-password]").text()).toBe("With their password: Anne Martin, Paul Favre.")
		expect(wrapper.get("[data-test=staff-no-access]").text()).toBe("Without access to the till: Nina Roux.")
	})

	it("says where to add a waiter when there is none", async () => {
		staff = [staff[0]]
		const wrapper = open()
		await flushPromises()
		expect(names(wrapper)).toEqual([])
		expect(wrapper.get("[data-test=staff-none]").text()).toContain("Till settings")
	})

	it("shows his code, with his name, and one code at a time", async () => {
		const wrapper = open()
		await flushPromises()
		await wrapper.get(lea).trigger("click")
		await flushPromises()

		expect(asked(`${API}.create_staff_code`)).toEqual([{ user: LEA, restaurant: "The Bistro" }])
		expect(asked(`${API}.create_pairing_code`)).toEqual([])
		expect(wrapper.get("[data-test=pairing-qr]").html()).toContain(`data-url="${URL_OF_THE_CODE}"`)
		expect(wrapper.get("[data-test=pairing]").text()).toContain("Léa Rey scans this code with a phone or a tablet.")
		expect(wrapper.get(lea).attributes("aria-pressed")).toBe("true")

		await wrapper.get("[data-test=screen-kitchen]").trigger("click")
		await flushPromises()
		expect(wrapper.get(lea).attributes("aria-pressed")).toBe("false")
		expect(wrapper.get("[data-test=pairing]").text()).not.toContain("Léa Rey")
	})

	it("pressed twice, asks for one code: a second one would put out the first, whichever answer came last", async () => {
		const answers = []
		call.mockImplementation((method, params) => (method === `${API}.create_staff_code` ? new Promise((resolve) => answers.push(resolve)) : Promise.resolve(answer(method, params))))
		const wrapper = open()
		await flushPromises()
		await wrapper.get(lea).trigger("click")
		await wrapper.get(lea).trigger("click")
		expect(answers).toHaveLength(1)
		answers[0]({ url: `${URL_OF_THE_CODE}-one`, expires_in: 300, user: LEA, code: "one" })
		await flushPromises()
		expect(wrapper.get("[data-test=pairing-qr]").html()).toContain(`data-url="${URL_OF_THE_CODE}-one"`)

		// Once it is there, a press makes another
		await wrapper.get(lea).trigger("click")
		expect(answers).toHaveLength(2)
	})

	it("retires a code whose answer comes once the window is closed", async () => {
		let answers
		call.mockImplementation((method, params) => (method === `${API}.create_staff_code` ? new Promise((resolve) => (answers = resolve)) : Promise.resolve(answer(method, params))))
		const wrapper = open()
		await flushPromises()
		await wrapper.get(lea).trigger("click")
		await wrapper.setProps({ modelValue: false })
		expect(asked(`${API}.retire_pairing_codes`)).toEqual([])
		answers({ url: URL_OF_THE_CODE, expires_in: 300, user: LEA, code: "late" })
		await flushPromises()
		expect(asked(`${API}.retire_pairing_codes`)).toEqual([{ codes: ["late"], restaurant: "The Bistro" }])
	})

	it("notices that he has scanned it, and not that he serves on another tablet meanwhile", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
		staff[1] = person(LEA, "Léa Rey", { sessions: 1, last_seen: "2026-10-30 21:00:00", code_used_at: "2026-10-29 18:00:00" })
		const wrapper = open()
		await flushPromises()
		await wrapper.get(lea).trigger("click")
		await flushPromises()

		staff[1] = { ...staff[1], last_seen: "2026-10-30 21:41:00" }
		await vi.advanceTimersByTimeAsync(3_000)
		expect(wrapper.find("[data-test=pairing-qr]").exists()).toBe(true)

		staff[1] = { ...staff[1], sessions: 2, code_used_at: "2026-10-30 21:42:00" }
		await vi.advanceTimersByTimeAsync(3_000)
		await flushPromises()
		expect(wrapper.find("[data-test=pairing-qr]").exists()).toBe(false)
		expect(wrapper.get("[data-test=pairing-done]").text()).toBe("Léa Rey can start.")
		expect(wrapper.get("[data-test='open-on-lea@bistro.example']").text()).toBe("Open on 2 devices")
	})

	it("keeps his new code on the screen when he had just used the one before: the list had not said so yet", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
		const wrapper = open()
		await flushPromises()
		await wrapper.get(lea).trigger("click")
		await flushPromises()

		// He scans it, and another is made for his tablet before the window looks again
		staff[1] = { ...staff[1], sessions: 1, code_used_at: "2026-10-30 21:42:00" }
		await wrapper.get(lea).trigger("click")
		await flushPromises()
		await vi.advanceTimersByTimeAsync(7_000)
		await flushPromises()
		expect(wrapper.find("[data-test=pairing-done]").exists()).toBe(false)
		expect(wrapper.find("[data-test=pairing-qr]").exists()).toBe(true)

		staff[1] = { ...staff[1], sessions: 2, code_used_at: "2026-10-30 21:42:20.512000" }
		await vi.advanceTimersByTimeAsync(3_000)
		await flushPromises()
		expect(wrapper.get("[data-test=pairing-done]").text()).toBe("Léa Rey can start.")
	})

	it("looks at the waiters again only while one of them is waited for", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
		const wrapper = open()
		await flushPromises()
		await vi.advanceTimersByTimeAsync(9_000)
		expect(asked(`${API}.get_staff`)).toEqual([{ restaurant: "The Bistro" }])
		await wrapper.get(lea).trigger("click")
		await flushPromises()
		await vi.advanceTimersByTimeAsync(3_000)
		expect(asked(`${API}.get_staff`)).toHaveLength(2)
	})

	it("signs a lost phone out, once the manager confirms", async () => {
		const wrapper = open()
		await flushPromises()
		const MARC = "marc@bistro.example"
		expect(wrapper.find(`[data-test='person-${LEA}']`).exists()).toBe(false)
		const row = wrapper.get(`[data-test='person-${MARC}']`)
		expect(row.text()).toContain("Open on 2 devices")
		expect(row.text()).toContain("Last seen: date of 2026-10-30 21:00:00")

		await wrapper.get(`[data-test='disconnect-${MARC}']`).trigger("click")
		expect(asked(`${API}.disconnect_staff`)).toEqual([])
		// The computer he works at in the office is signed out as well: the question says so
		expect(wrapper.get(`[data-test='confirm-${MARC}']`).text()).toContain("Sign Marc Favre out everywhere, computers included?")
		staff[2] = { ...staff[2], sessions: 0 }
		await wrapper.get(`[data-test='disconnect-confirm-${MARC}']`).trigger("click")
		await flushPromises()
		expect(asked(`${API}.disconnect_staff`)).toEqual([{ user: MARC, restaurant: "The Bistro" }])
		expect(wrapper.find(`[data-test='person-${MARC}']`).exists()).toBe(false)
	})

	it("no longer says he can start once he is signed out", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
		const wrapper = open()
		await flushPromises()
		await wrapper.get(lea).trigger("click")
		await flushPromises()
		staff[1] = { ...staff[1], sessions: 1, code_used_at: "2026-10-30 21:42:00" }
		await vi.advanceTimersByTimeAsync(3_000)
		expect(wrapper.get("[data-test=pairing-done]").text()).toBe("Léa Rey can start.")

		const marc = wrapper.get("[data-test='disconnect-marc@bistro.example']")
		await marc.trigger("click")
		await wrapper.get("[data-test='disconnect-confirm-marc@bistro.example']").trigger("click")
		await flushPromises()
		expect(wrapper.find("[data-test=pairing-done]").exists()).toBe(true)

		await wrapper.get(`[data-test='disconnect-${LEA}']`).trigger("click")
		staff[1] = { ...staff[1], sessions: 0 }
		await wrapper.get(`[data-test='disconnect-confirm-${LEA}']`).trigger("click")
		await flushPromises()
		expect(wrapper.find("[data-test=pairing-done]").exists()).toBe(false)
		expect(wrapper.get(lea).attributes("aria-pressed")).toBe("false")
	})

	it("says why the site refuses a code, in its words", async () => {
		call.mockImplementation(async (method, params) => {
			if (method === `${API}.create_staff_code`) throw Object.assign(new Error("417"), { messages: ["The account of Léa Rey is switched off."] })
			return answer(method, params)
		})
		const wrapper = open()
		await flushPromises()
		await wrapper.get(lea).trigger("click")
		await flushPromises()
		expect(showError).toHaveBeenCalledWith("The account of Léa Rey is switched off.")
		expect(wrapper.get(lea).attributes("aria-pressed")).toBe("false")
	})
})

describe("giving the till's own address", () => {
	const TILL = `${window.location.origin}/pos`
	let writeText
	beforeEach(() => {
		writeText = vi.fn(async () => {})
		Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
	})

	it("shows it as a code to scan and as a link to send, with nothing to pair: no call, no time limit", async () => {
		const wrapper = open()
		await flushPromises()
		await wrapper.get("[data-test=screen-till]").trigger("click")
		await flushPromises()

		expect(toString).toHaveBeenCalledWith(TILL, expect.objectContaining({ type: "svg" }))
		expect(wrapper.get("[data-test=pairing-qr]").html()).toContain(`data-url="${TILL}"`)
		expect(wrapper.get("[data-test=pairing]").text()).toContain("signs in with their password")
		expect(wrapper.find("[data-test=pairing-time-left]").exists()).toBe(false)
		expect(wrapper.get("[data-test=till-link]").element.value).toBe(TILL)
		expect(wrapper.get("[data-test=till-link]").attributes("readonly")).toBeDefined()
		expect(asked(`${API}.create_pairing_code`)).toEqual([])
	})

	it("copies the link, and says it did or could not", async () => {
		const wrapper = open()
		await flushPromises()
		await wrapper.get("[data-test=screen-till]").trigger("click")
		await flushPromises()
		const button = wrapper.get("[data-test=till-link-copy]")
		expect(button.text()).toBe("Copy the link")
		await button.trigger("click")
		await flushPromises()
		expect(writeText).toHaveBeenCalledWith(TILL)
		expect(button.text()).toBe("Link copied")

		writeText.mockRejectedValue(new Error("NotAllowedError"))
		await button.trigger("click")
		await flushPromises()
		expect(showError).toHaveBeenCalledWith("Could not copy the link.")
		expect(button.text()).toBe("Copy the link")
	})
})
