/**
 * //// Neoffice — added file (no upstream equivalent). What a till asks its site when a gesture leads back to the floor (asked on 27.12.2026: « pourquoi il y a effectivement ces 140-300 appels par
 * //// minute? […] c'est quoi ces appels qui sont demandés? »). One order validated asked the same eight questions twice: the page read the whole restaurant, and the floor it went back to read it again.
 * //// The tables change at every gesture. The cards, the menus, the options, the families, the stations and the settings do not, and most of them say so themselves when they do.
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/stores/posSettings", async () => {
	const { reactive } = await import("vue")
	const tillSettings = reactive({ enable_restaurant_mode: 1, restaurant: "Auberge" })
	return { tillSettings, usePOSSettingsStore: () => ({ settings: tillSettings }) }
})
vi.mock("@/utils/offline/db", () => {
	const table = () => ({ clear: vi.fn(), bulkPut: vi.fn(), put: vi.fn(), toArray: vi.fn(() => []) })
	return { db: { restaurant_areas: table(), restaurant_tables: table(), transaction: (...args) => args[args.length - 1]() } }
})
vi.mock("@/utils/logger", () => ({ logger: { create: () => new Proxy({}, { get: () => vi.fn() }) } }))
globalThis.__ = (s) => s

const { useRestaurantStore } = await import("../restaurant")
const { tillSettings } = await import("@/stores/posSettings")

const A_MINUTE = 60 * 1000
const FLOOR_AGAIN = { seldomAfterMs: A_MINUTE }
const REST = [
	"get_station_items_map",
	"get_group_families",
	"get_all_product_option_groups",
	"get_active_menus",
	"get_active_cards",
	"get_other_cards",
	"get_restaurant_settings",
]
const asked = () => call.mock.calls.map(([method]) => method.split(".").pop())
const times = (name) => asked().filter((method) => method === name).length
const FLOOR = { areas: [], tables: [{ name: "t1", table_name: "T1", status: "Occupied" }], stations: [] }

let store
// A question the site answers only when the test says so
let held
const holds = (name) => {
	held = null
	call.mockImplementation((method) => {
		if (method.endsWith(name)) return new Promise((resolve) => (held = resolve))
		return Promise.resolve(method.endsWith("get_tables") ? FLOOR : {})
	})
}
const isDone = async (promise) => {
	let done = false
	promise.then(() => (done = true))
	await vi.advanceTimersByTimeAsync(10)
	return done
}

beforeEach(() => {
	vi.useFakeTimers()
	vi.setSystemTime(new Date("2026-12-27T12:00:00"))
	setActivePinia(createPinia())
	tillSettings.restaurant = "Auberge"
	call.mockReset()
	call.mockImplementation(async (method) => (method.endsWith("get_tables") ? FLOOR : {}))
	store = useRestaurantStore()
})
afterEach(() => vi.useRealTimers())

describe("a floor shown again", () => {
	it("asks for the tables alone when the rest was just read", async () => {
		await store.fetchFromNetwork()
		expect(asked()).toEqual(["get_tables", ...REST])
		call.mockClear()

		await store.fetchFromNetwork(FLOOR_AGAIN)

		expect(asked()).toEqual(["get_tables"])
		expect(store.tables.map((table) => table.status)).toEqual(["Occupied"])
	})

	it("reads the rest again once it is a minute old, and does not make the waiter wait for it", async () => {
		await store.fetchFromNetwork()
		await vi.advanceTimersByTimeAsync(A_MINUTE + 1000)
		holds("get_station_items_map")
		call.mockClear()

		expect(await isDone(store.fetchFromNetwork(FLOOR_AGAIN))).toBe(true)

		expect(asked()).toEqual(["get_tables", "get_station_items_map"])
		held({})
		await vi.advanceTimersByTimeAsync(10)
		expect(asked()).toEqual(["get_tables", ...REST])
	})

	it("waits for the rest the first time: the room shown first is one of the settings", async () => {
		holds("get_restaurant_settings")
		const shown = store.fetchFromNetwork(FLOOR_AGAIN)

		expect(await isDone(shown)).toBe(false)
		held({ default_area: "Hall" })
		expect(await isDone(shown)).toBe(true)
	})

	it("asks once for the rest while the answers are on their way: a slow site is not asked again at each table opened", async () => {
		await store.fetchFromNetwork()
		await vi.advanceTimersByTimeAsync(A_MINUTE + 1000)
		holds("get_station_items_map")
		call.mockClear()

		for (let floor = 0; floor < 5; floor++) await store.fetchFromNetwork(FLOOR_AGAIN)

		expect(times("get_tables")).toBe(5)
		expect(times("get_station_items_map")).toBe(1)
	})

	it("asks for the rest again at once when one of the questions was not answered", async () => {
		await store.fetchFromNetwork()
		await vi.advanceTimersByTimeAsync(A_MINUTE + 1000)
		call.mockImplementation(async (method) => {
			if (method.endsWith("get_active_cards")) throw new Error("Failed to fetch")
			return method.endsWith("get_tables") ? FLOOR : {}
		})
		await store.fetchFromNetwork(FLOOR_AGAIN)
		await vi.advanceTimersByTimeAsync(10)
		call.mockClear()

		await store.fetchFromNetwork(FLOOR_AGAIN)
		await vi.advanceTimersByTimeAsync(10)

		expect(times("get_active_cards")).toBe(1)
	})

	it("reads and waits for the rest of another restaurant when the till was given one", async () => {
		await store.fetchFromNetwork()
		tillSettings.restaurant = "Buvette"
		holds("get_restaurant_settings")
		call.mockClear()

		const shown = store.fetchFromNetwork(FLOOR_AGAIN)

		expect(await isDone(shown)).toBe(false)
		expect(asked()).toEqual(["get_tables", ...REST])
	})

	it("does the same on a till whose settings name no restaurant: the site has one", async () => {
		tillSettings.restaurant = undefined

		await store.fetchFromNetwork(FLOOR_AGAIN)
		expect(asked()).toEqual(["get_tables", ...REST])
		call.mockClear()
		await store.fetchFromNetwork(FLOOR_AGAIN)

		expect(asked()).toEqual(["get_tables"])
	})

	it("still reads everything for whoever does not say how old the rest may be", async () => {
		await store.fetchFromNetwork()
		call.mockClear()

		await store.fetchFromNetwork()

		expect(asked()).toEqual(["get_tables", ...REST])
	})
})

describe("the gestures that lead back to the floor", () => {
	const source = (file) => readFileSync(`src/${file}`, "utf8")

	it("read the tables alone from the sale page: an order sent, corrected, cancelled or paid, a course called", () => {
		const page = source("pages/POSSale.vue")

		expect(page.match(/restaurantStore\.fetchTables\(\)/g)).toHaveLength(5)
		// The one that is left: a till opened in a cut, which reads everything from the device
		expect(page.match(/.*restaurantStore\.fetchFromNetwork\(\)/g)).toEqual([expect.stringContaining("offlineStore.isOffline")])
	})

	it("read the tables alone once an order was moved to another table", () => {
		expect(source("composables/useMoveTable.js")).toContain("restaurantStore.fetchTables()")
	})
})
