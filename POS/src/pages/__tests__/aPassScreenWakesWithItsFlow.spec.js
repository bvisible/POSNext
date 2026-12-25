/**
 * //// Neoffice — added file (no upstream equivalent). The pass screen follows the flows (25.12.2026): they say whether the dishes of the restaurant go to a runner or a pass. A tablet standing there before one
 * //// does says where it is said, and wakes by itself: whoever draws the flow at the till is not at the pass to reload it.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { reactive } from "vue"

const call = vi.hoisted(() => vi.fn())
vi.hoisted(() => {
	globalThis.__ = (text, replace) => (replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text)
})
const store = reactive({ tillRestaurant: "The Bistro", runnerEnabled: false, fetchRestaurantSettings: vi.fn() })
vi.mock("frappe-ui", () => ({ Button: { template: "<button><slot /></button>" } }))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }) }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => store }))
vi.mock("@/socket", () => ({ initSocket: () => null }))
vi.mock("@/utils/offline/serviceStore", () => ({ answersShelf: { read: async () => undefined, write: async () => {} } }))
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: { isOffline: false, subscribe: () => () => {} } }))

const { default: Runner } = await import("../Runner.vue")

// What the server says of the restaurant's flows
let flowsHaveARunner
let atThePass
let wrapper
const readings = () => call.mock.calls.filter(([method]) => method.endsWith("get_runner_orders")).length

beforeEach(() => {
	vi.useFakeTimers()
	flowsHaveARunner = false
	atThePass = []
	store.runnerEnabled = false
	store.fetchRestaurantSettings.mockReset()
	store.fetchRestaurantSettings.mockImplementation(async () => {
		store.runnerEnabled = flowsHaveARunner
	})
	call.mockReset()
	call.mockImplementation(async (method) => (method.endsWith("get_runner_orders") ? structuredClone(atThePass) : []))
})
afterEach(() => {
	wrapper.unmount()
	vi.useRealTimers()
})
async function open() {
	window.history.replaceState({}, "", "/pos/runner?restaurant=The+Bistro")
	wrapper = mount(Runner, { global: { stubs: { RunnerOrderCard: true }, mocks: { __: globalThis.__, $router: { push: vi.fn() } } }, attachTo: document.body })
	await flushPromises()
}

describe("the pass screen of a restaurant whose flows stop giving dishes to a runner", () => {
	const soup = { name: "ACC-1", restaurant_table: "t1", table_display_name: "T1", area: "", items: [{ name: "r1", item_name: "Soup", qty: 1, kds_status: "Ready" }] }

	it("says so without being opened again, and reads nothing more", async () => {
		flowsHaveARunner = true
		await open()
		expect(wrapper.find('[data-test="runner-screen"]').exists()).toBe(true)
		flowsHaveARunner = false
		await vi.advanceTimersByTimeAsync(31_000)

		expect(wrapper.text()).toContain("No dish comes to this screen")
		const read = readings()
		await vi.advanceTimersByTimeAsync(65_000)
		expect(readings()).toBe(read)
	})

	it("shows the dishes that still wait there when it is opened after that", async () => {
		atThePass = [soup]
		await open()
		expect(wrapper.find('[data-test="runner-screen"]').exists()).toBe(true)

		atThePass = []
		await vi.advanceTimersByTimeAsync(31_000)
		expect(wrapper.text()).toContain("No dish comes to this screen")
	})

	it("keeps the dishes it still has to carry until the last one has left", async () => {
		flowsHaveARunner = true
		atThePass = [soup]
		await open()
		flowsHaveARunner = false
		await vi.advanceTimersByTimeAsync(31_000)
		expect(wrapper.find('[data-test="runner-screen"]').exists()).toBe(true)

		atThePass = []
		await vi.advanceTimersByTimeAsync(31_000)
		expect(wrapper.text()).toContain("No dish comes to this screen")
	})
})

describe("the pass screen of a restaurant whose flows give no dish to a runner", () => {
	it("says so, and where it is said", async () => {
		await open()

		expect(wrapper.find('[data-test="runner-screen"]').exists()).toBe(false)
		expect(wrapper.text()).toContain("No dish comes to this screen")
		expect(wrapper.text()).toContain("In Stations and flows, have the dishes of a station taken by a runner or put on a pass.")
		await vi.advanceTimersByTimeAsync(65_000)
		expect(readings()).toBe(1)
	})

	it("says nothing before it knows", async () => {
		let answer
		store.fetchRestaurantSettings.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
		await open()
		expect(wrapper.text()).toBe("")

		answer()
		await flushPromises()
		expect(wrapper.text()).toContain("No dish comes to this screen")
	})

	it("wakes by itself once a flow does, and starts once", async () => {
		await open()
		flowsHaveARunner = true
		await vi.advanceTimersByTimeAsync(31_000)

		expect(wrapper.find('[data-test="runner-screen"]').exists()).toBe(true)
		// Once when it was opened, for the dishes that might still wait there
		expect(readings()).toBe(2)
		await vi.advanceTimersByTimeAsync(31_000)
		expect(readings()).toBe(3)
	})

	it("asks nothing more once it is closed", async () => {
		await open()
		wrapper.unmount()
		const asked = store.fetchRestaurantSettings.mock.calls.length
		await vi.advanceTimersByTimeAsync(65_000)

		expect(store.fetchRestaurantSettings).toHaveBeenCalledTimes(asked)
	})
})
