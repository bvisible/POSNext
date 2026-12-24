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
const undoToast = await import("@/composables/useUndoToast")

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
	// Copies: what the screen changes on its side is not changed at the server's
	"pos_next.api.restaurant.get_runner_orders": () => structuredClone(orders),
	"pos_next.api.restaurant.get_kds_orders": () => [],
}
const cards = () => wrapper.findAll('[data-test="card"]').map((card) => card.text())
const band = () => wrapper.find('[data-test="server-link-band"]')

const NamedCard = { props: ["card"], template: '<div data-test="card">{{ card.title }}</div>' }
async function open(page = Runner, address = "/pos/runner", stubs = { RunnerOrderCard: NamedCard }) {
	wrapper?.unmount()
	window.history.replaceState({}, "", address)
	wrapper = mount(page, { global: { stubs, mocks: { __: globalThis.__, $router: { push: vi.fn() } } }, attachTo: document.body })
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

//// What a runner carries in the cut (composables/useKeptPresses.js): it leaves his screen at once and for good, and the server is told once it answers.
describe("a delivery pressed on the runner's screen while the server cannot be reached", () => {
	const { undoNow } = undoToast.useUndoToast()
	const openWithItsCards = () => open(Runner, "/pos/runner", {})
	const titles = () => wrapper.findAll('[data-test="runner-ticket"] [data-test="ticket-title"]').map((title) => title.text())
	const deliver = async (title) => {
		await wrapper.findAll('[data-test="runner-ticket"]').find((ticket) => ticket.get('[data-test="ticket-title"]').text() === title).get('[data-test="ticket-main"]').trigger("click")
		await flushPromises()
	}
	const deliveries = () => call.mock.calls.filter(([method]) => method.endsWith("mark_items_delivered")).map(([, params]) => params)
	/** The server as it is: what is delivered is no longer among what waits at the pass, and it knows it only when it is reached. */
	beforeEach(() => {
		undoToast.dismissUndo()
		answers["pos_next.api.restaurant.mark_items_delivered"] = ({ invoice_name }) => {
			orders = orders.filter((order) => order.name !== invoice_name)
			return { status: "success" }
		}
	})

	it("leaves the screen, does not come back to it when it is opened again, and is told once", async () => {
		await openWithItsCards()
		expect(titles()).toEqual(["T-A", "T-B"])
		reached = false
		await deliver("T-A")
		expect(titles()).toEqual(["T-B"])

		await openWithItsCards()
		expect(titles()).toEqual(["T-B"])

		reached = true
		call.mockClear()
		await vi.advanceTimersByTimeAsync(70_000)
		expect(deliveries()).toEqual([{ invoice_name: "A", item_names: '["A-1"]' }])
		expect(orders.map((order) => order.name)).toEqual(["B"])
		expect(titles()).toEqual(["T-B"])
	})

	it("comes back to the screen when it is taken back, and nobody is told", async () => {
		await openWithItsCards()
		reached = false
		await deliver("T-A")

		expect(await undoNow()).toBe(true)
		wrapper.findComponent({ name: "UndoToast" }).vm.$emit("undone")
		await flushPromises()
		expect(titles()).toEqual(["T-A", "T-B"])

		reached = true
		call.mockClear()
		await vi.advanceTimersByTimeAsync(70_000)
		expect(deliveries()).toEqual([])
		expect(titles()).toEqual(["T-A", "T-B"])
	})
})
