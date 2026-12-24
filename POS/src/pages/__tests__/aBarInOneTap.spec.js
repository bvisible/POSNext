/**
 * //// Neoffice — added file (no upstream equivalent). The bar's screen, whole, with the real cards (asked on 24.12.2026): the steps the server gives of each station reach the button of a ticket, one
 * //// tap takes the ticket away, and a screen that is open follows the box "One tap" of "Stations and flows" within the minute, without being reloaded.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())
vi.hoisted(() => {
	globalThis.__ = (text, replace) => (replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text)
})
vi.mock("frappe-ui", () => ({ Button: { template: "<button><slot /></button>" } }))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }) }))
const restaurant = vi.hoisted(() => ({ tillRestaurant: "The Bistro", runnerEnabled: false }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => restaurant }))
vi.mock("@/socket", () => ({ initSocket: () => null }))

const { default: KDS } = await import("../KDS.vue")

const STATIONS_READ = "pos_next.api.restaurant.get_preparation_stations"
const ONE_TAP = ["Pending", "Ready"]
const USUAL = ["Pending", "Preparing", "Ready"]
const station = (name, steps) => ({ name, station_name: name, color: "#2C4FA8", use_runner: 0, steps })
const ticket = (name, stationName) => ({
	name,
	area: "r1",
	restaurant_table: `table-${name}`,
	table_display_name: `T-${name}`,
	kds_status: "Pending",
	creation: "2026-12-24 11:00:00.000000",
	modified: "2026-12-24 11:00:00.000000",
	items: [1, 2].map((index) => ({
		name: `${name}-${index}`,
		item_code: `${name}-ITEM-${index}`,
		item_name: `${name} drink ${index}`,
		qty: 1,
		kds_status: "Pending",
		preparation_station: stationName,
		station_name: stationName,
	})),
})

let stations
let orders
let wrapper
const answers = {
	[STATIONS_READ]: () => stations,
	"pos_next.api.restaurant.get_tables": () => ({ areas: [{ name: "r1", area_name: "Room 1" }], tables: [], stations: [] }),
	"pos_next.api.restaurant.get_kds_orders": () => orders,
}
const titles = () => wrapper.findAll('[data-test="ticket-title"]').map((title) => title.text())
const mainOf = (table) => wrapper.findAll('[data-test="ticket"]').find((card) => card.text().includes(table)).get('[data-test="ticket-main"]')

async function open() {
	wrapper?.unmount()
	wrapper = mount(KDS, { global: { mocks: { __: globalThis.__ } }, attachTo: document.body })
	await flushPromises()
}

beforeEach(async () => {
	vi.useFakeTimers()
	localStorage.clear()
	stations = [station("bar", ONE_TAP), station("kit", USUAL)]
	orders = [ticket("A", "bar"), ticket("B", "kit")]
	call.mockReset()
	call.mockImplementation(async (method) => answers[method]?.() ?? { status: "success" })
	window.history.replaceState({}, "", "/pos/kds")
	restaurant.runnerEnabled = false
	await open()
})
afterEach(() => {
	wrapper.unmount()
	vi.useRealTimers()
})

describe("the bar's screen", () => {
	it("hands a ticket of the bar over in one tap and lets it go, the kitchen's keeps its first step", async () => {
		expect(mainOf("T-A").text()).toBe("Deliver")
		expect(mainOf("T-B").text()).toBe("Start cooking")

		await mainOf("T-A").trigger("click")
		await flushPromises()

		expect(call).toHaveBeenCalledWith("pos_next.api.restaurant.update_kds_status", expect.objectContaining({ invoice_name: "A", status: "Delivered" }))
		expect(titles()).toEqual(["T-B"])
	})

	it("lets it go too when a runner carries the drinks on: they wait for him, no longer for the bar", async () => {
		restaurant.runnerEnabled = true
		stations = [{ ...station("bar", ONE_TAP), use_runner: 1 }]
		orders = [ticket("A", "bar")]
		await open()
		expect(mainOf("T-A").text()).toBe("Mark ready")
		// The ticket of the test before has just left: a tap that follows within the moment is not taken (utils/tapOnTheNextTicket)
		await vi.advanceTimersByTimeAsync(1_000)

		await mainOf("T-A").trigger("click")
		await flushPromises()

		expect(call).toHaveBeenCalledWith("pos_next.api.restaurant.update_kds_status", expect.objectContaining({ invoice_name: "A", status: "Ready" }))
		expect(titles()).toEqual([])
	})

	it("follows the station's box while it stays open, asking at most once a minute", async () => {
		stations = [station("bar", USUAL), station("kit", ONE_TAP)]
		await vi.advanceTimersByTimeAsync(20_000)
		expect(mainOf("T-A").text()).toBe("Deliver")
		await vi.advanceTimersByTimeAsync(60_000)

		expect(mainOf("T-A").text()).toBe("Start cooking")
		expect(mainOf("T-B").text()).toBe("Deliver")
		expect(call.mock.calls.filter(([method]) => method === STATIONS_READ)).toHaveLength(2)
	})

	it("keeps what it knew when the stations cannot be read again", async () => {
		answers[STATIONS_READ] = () => Promise.reject(new Error("no network"))
		await vi.advanceTimersByTimeAsync(90_000)
		expect(mainOf("T-A").text()).toBe("Deliver")

		answers[STATIONS_READ] = () => []
		await vi.advanceTimersByTimeAsync(90_000)
		expect(mainOf("T-A").text()).toBe("Deliver")
		answers[STATIONS_READ] = () => stations
	})
})
