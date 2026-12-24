/**
 * //// Neoffice — added file (no upstream equivalent). The runner's tablet switched off and on while the network is cut (asked on 24.12.2026): it shows the dishes it last read as ready and
 * //// says at what time that was, as the kitchen's does (aKitchenScreenOpensInACut.spec.js), and neither of the two is given the other's tickets.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())
const shelf = vi.hoisted(() => new Map())
vi.hoisted(() => {
	globalThis.__ = (text, replace) => (replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text)
})
vi.mock("frappe-ui", () => ({ Button: { template: "<button><slot /></button>" } }))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }) }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ tillRestaurant: "The Bistro", runnerEnabled: true, fetchRestaurantSettings: async () => {} }) }))
vi.mock("@/socket", () => ({ initSocket: () => null }))
vi.mock("@/utils/offline/serviceStore", () => ({
	answersShelf: { read: async (key) => shelf.get(key), write: async (key, value) => void shelf.set(key, structuredClone(value)) },
}))
// The band follows the readings of this screen; what the browser's own probe says of the network is not the matter here
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: { isOffline: false, subscribe: () => () => {} } }))

const { default: Runner } = await import("../Runner.vue")
const { default: KDS } = await import("../KDS.vue")

const ready = (name) => ({
	name,
	area: "r1",
	restaurant_table: `table-${name}`,
	table_display_name: `T-${name}`,
	kds_status: "Ready",
	creation: "2026-12-24 11:00:00.000000",
	modified: "2026-12-24 11:00:00.000000",
	items: [{ name: `${name}-1`, item_name: "Dish", qty: 1, kds_status: "Ready", preparation_station: "kit", station_name: "The kitchen", station_color: "#4A6B8F" }],
})

// What the restaurant is made of: read again from the device when the server is away (utils/keptAnswers.js)
const GIVEN_BY_THE_DEVICE = new Set(["pos_next.api.restaurant.get_preparation_stations", "pos_next.api.restaurant.get_tables"])
let orders
let reached
let wrapper
const answers = {
	"pos_next.api.restaurant.get_preparation_stations": () => [{ name: "kit", station_name: "The kitchen", use_runner: 1 }],
	"pos_next.api.restaurant.get_tables": () => ({ areas: [{ name: "r1", area_name: "Room 1" }, { name: "r2", area_name: "Terrace" }], tables: [], stations: [] }),
	"pos_next.api.restaurant.get_runner_orders": () => orders,
	"pos_next.api.restaurant.get_kds_orders": () => [],
}
const cards = () => wrapper.findAll('[data-test="card"]').map((card) => card.text())
const band = () => wrapper.find('[data-test="server-link-band"]')

async function open(page = Runner, address = "/pos/runner") {
	wrapper?.unmount()
	window.history.replaceState({}, "", address)
	const RunnerOrderCard = { props: ["card"], template: '<div data-test="card">{{ card.title }}</div>' }
	wrapper = mount(page, { global: { stubs: { RunnerOrderCard }, mocks: { __: globalThis.__, $router: { push: vi.fn() } } }, attachTo: document.body })
	await flushPromises()
}

beforeEach(() => {
	vi.useFakeTimers({ now: new Date("2026-12-24T11:05:00") })
	localStorage.clear()
	shelf.clear()
	document.cookie = "user_id=tablet%40site; path=/"
	reached = true
	orders = [ready("A"), ready("B")]
	call.mockReset()
	call.mockImplementation(async (method, asked) => {
		if (!reached && !GIVEN_BY_THE_DEVICE.has(method)) throw new TypeError("Failed to fetch")
		return answers[method]?.(asked || {}) ?? { status: "success" }
	})
})
afterEach(() => {
	wrapper.unmount()
	vi.useRealTimers()
})

describe("the runner's screen opened again while the server cannot be reached", () => {
	it("shows the dishes that were ready, and says when it read them", async () => {
		await open()
		expect(cards()).toHaveLength(2)
		reached = false
		vi.setSystemTime(new Date("2026-12-24T11:20:00"))

		await open()

		expect(cards()).toHaveLength(2)
		expect(wrapper.text()).toContain("Terrace")
		expect(band().text()).toMatch(/Last update at .*05/)
	})

	it("goes back to what the server says as soon as it answers", async () => {
		await open()
		reached = false
		await open()

		orders = [ready("C")]
		reached = true
		await vi.advanceTimersByTimeAsync(35_000)

		expect(cards()).toEqual([expect.stringContaining("C")])
		expect(band().exists()).toBe(false)
	})

	it("is not given to the kitchen's screen of the same tablet, nor the other way round", async () => {
		await open()
		await open(KDS, "/pos/kds")
		reached = false

		await open(KDS, "/pos/kds")
		expect(wrapper.findAll('[data-test="ticket"]')).toHaveLength(0)

		await open()
		expect(cards()).toHaveLength(2)
	})
})
