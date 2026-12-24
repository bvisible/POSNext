/**
 * //// Neoffice — added file (no upstream equivalent). A kitchen tablet switched off and on while the network is cut (asked on 24.12.2026): it shows the tickets it last read, says at what
 * //// time that was, keeps to the station of its address, and goes back to what the server says as soon as it answers.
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
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ tillRestaurant: "The Bistro", runnerEnabled: false }) }))
vi.mock("@/socket", () => ({ initSocket: () => null }))
// The band follows the readings of this screen; what the browser's own probe says of the network is not the matter here
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: { isOffline: false, subscribe: () => () => {} } }))
vi.mock("@/utils/offline/serviceStore", () => ({
	answersShelf: { read: async (key) => shelf.get(key), write: async (key, value) => void shelf.set(key, structuredClone(value)) },
}))

const { default: KDS } = await import("../KDS.vue")
const { kitchenActionLabel } = await import("@/utils/kitchenStatus")

const station = (name) => ({ name, station_name: name === "bar" ? "The bar" : "The kitchen", color: "#2C4FA8", use_runner: 0, steps: ["Pending", "Preparing", "Ready"] })
const ticket = (name, stationName) => ({
	name,
	area: "r1",
	restaurant_table: `table-${name}`,
	table_display_name: `T-${name}`,
	kds_status: "Pending",
	creation: "2026-12-24 11:00:00.000000",
	modified: "2026-12-24 11:00:00.000000",
	items: [{ name: `${name}-1`, item_code: name, item_name: `${name} dish`, qty: 1, kds_status: "Pending", preparation_station: stationName, station_name: stationName }],
})

// What the restaurant is made of: read again from the device when the server is away (utils/keptAnswers.js)
const GIVEN_BY_THE_DEVICE = new Set(["pos_next.api.restaurant.get_preparation_stations", "pos_next.api.restaurant.get_tables"])
let orders
let reached
let wrapper
const answers = {
	"pos_next.api.restaurant.get_preparation_stations": () => [station("bar"), station("kit")],
	"pos_next.api.restaurant.get_tables": () => ({ areas: [{ name: "r1", area_name: "Room 1" }], tables: [], stations: [] }),
	// Copies: what the screen changes on its side is not changed at the server's
	"pos_next.api.restaurant.get_kds_orders": (asked) => structuredClone(orders.filter((order) => !asked.station || order.items[0].preparation_station === asked.station)),
}
const titles = () => wrapper.findAll('[data-test="ticket-title"]').map((title) => title.text())
const band = () => wrapper.find('[data-test="server-link-band"]')

/** The cookie is what the screens read: a screen where nobody is signed in goes to the pairing page. */
const signIn = (person) => {
	document.cookie = `user_id=${encodeURIComponent(person)}; path=/`
}
async function open(address = "/pos/kds") {
	wrapper?.unmount()
	window.history.replaceState({}, "", address)
	wrapper = mount(KDS, { global: { mocks: { __: globalThis.__ } }, attachTo: document.body })
	await flushPromises()
}

beforeEach(() => {
	vi.useFakeTimers({ now: new Date("2026-12-24T11:05:00") })
	localStorage.clear()
	shelf.clear()
	signIn("tablet@site")
	reached = true
	orders = [ticket("A", "bar"), ticket("B", "kit")]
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

describe("a kitchen screen opened again while the server cannot be reached", () => {
	it("shows the tickets it last read, and says when that was", async () => {
		await open()
		reached = false
		vi.setSystemTime(new Date("2026-12-24T11:20:00"))

		await open()

		expect(titles()).toEqual(["T-A", "T-B"])
		expect(band().text()).toMatch(/Last update at .*05/)
		expect(band().text()).not.toContain("Nothing has been read yet.")
	})

	it("keeps to the station of its address, in the cut and once the server is back", async () => {
		await open("/pos/kds?station=bar")
		expect(titles()).toEqual(["T-A"])
		reached = false

		await open("/pos/kds?station=bar")
		expect(titles()).toEqual(["T-A"])
		expect(wrapper.text()).toContain("The bar")

		reached = true
		await vi.advanceTimersByTimeAsync(70_000)
		expect(band().exists()).toBe(false)
		expect(titles()).toEqual(["T-A"])
	})

	it("goes back to what the server says as soon as it answers", async () => {
		await open()
		reached = false
		await open()

		orders = [ticket("C", "kit")]
		reached = true
		await vi.advanceTimersByTimeAsync(20_000)

		expect(titles()).toEqual(["T-C"])
	})

	it("shows nothing of a service of another time, nor of another person", async () => {
		await open()
		reached = false
		vi.setSystemTime(new Date("2026-12-24T18:00:00"))
		await open()
		expect(titles()).toEqual([])
		expect(band().text()).toContain("Nothing has been read yet.")

		vi.setSystemTime(new Date("2026-12-24T11:30:00"))
		signIn("somebody@else")
		await open()
		expect(titles()).toEqual([])
	})
})

//// What is pressed in the cut (composables/useKeptPresses.js): the ticket stays where the cook put it, whatever the screen goes through, and the server is told once it answers.
describe("a ticket pressed on a kitchen screen while the server cannot be reached", () => {
	const button = (title) => wrapper.findAll('[data-test="ticket"]').find((ticket) => ticket.find('[data-test="ticket-title"]').text() === title).get('[data-test="ticket-main"]')
	const moves = () => call.mock.calls.filter(([method]) => method.endsWith("update_item_kds_status")).map(([, params]) => [params.row, params.status])
	/** The server as it is: a line moves when it is asked, and only when it is reached. */
	const theServerMoves = () => {
		answers["pos_next.api.restaurant.update_item_kds_status"] = ({ row, status }) => {
			for (const order of orders) for (const item of order.items) if (item.name === row) item.kds_status = status
			return { status: "success" }
		}
	}
	afterEach(() => delete answers["pos_next.api.restaurant.update_item_kds_status"])

	it("stays pressed, on a screen opened again too, and is sent once when the server is back", async () => {
		theServerMoves()
		await open()
		expect(button("T-B").text()).toBe(kitchenActionLabel("start"))
		reached = false
		await button("T-B").trigger("click")
		await flushPromises()
		expect(button("T-B").text()).toBe(kitchenActionLabel("deliver"))

		await open()
		expect(button("T-B").text()).toBe(kitchenActionLabel("deliver"))
		expect(button("T-A").text()).toBe(kitchenActionLabel("start"))

		reached = true
		call.mockClear()
		await vi.advanceTimersByTimeAsync(40_000)
		expect(moves()).toEqual([["B-1", "Preparing"]])
		expect(orders[1].items[0].kds_status).toBe("Preparing")
		expect(button("T-B").text()).toBe(kitchenActionLabel("deliver"))
	})

	it("does not come back to the screen once delivered, neither in the cut nor after it", async () => {
		theServerMoves()
		orders[1].items[0].kds_status = "Preparing"
		await open()
		reached = false
		await button("T-B").trigger("click")
		await flushPromises()
		expect(titles()).toEqual(["T-A"])
		await vi.advanceTimersByTimeAsync(20_000)
		expect(titles()).toEqual(["T-A"])

		reached = true
		await vi.advanceTimersByTimeAsync(40_000)
		expect(orders[1].items[0].kds_status).toBe("Delivered")
		expect(titles()).toEqual(["T-A"])
	})
})
