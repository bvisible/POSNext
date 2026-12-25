/**
 * //// Neoffice — added file (no upstream equivalent). The till picks the station of the flow its order takes (22.12.2026).
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())

vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/stores/posSettings", async () => {
	const { reactive } = await import("vue")
	const tillSettings = reactive({ enable_restaurant_mode: 1 })
	return {
		tillSettings,
		usePOSSettingsStore: () => ({ settings: tillSettings }),
	}
})
vi.mock("@/utils/offline/db", () => {
	const table = () => ({ clear: vi.fn(), bulkPut: vi.fn(), put: vi.fn(), toArray: vi.fn(() => []) })
	return {
		db: {
			restaurant_areas: table(),
			restaurant_tables: table(),
			transaction: (...args) => args[args.length - 1](),
		},
	}
})
vi.mock("@/utils/logger", () => ({
	logger: { create: () => new Proxy({}, { get: () => vi.fn() }) },
}))
//// Neoffice — the sound of a guest's alert (the floor notices ring through the shared player; Daniel, 01.11)
const player = vi.hoisted(() => ({ play: vi.fn(() => true) }))
vi.mock("@/utils/alertSoundPlayer", () => ({ playAlertSound: player.play }))


globalThis.__ = (s) => s

import { useRestaurantStore } from "../restaurant"

describe("the till picks the station of the flow its order takes", () => {
	let store
	beforeEach(async () => {
		setActivePinia(createPinia())
		store = useRestaurantStore()
		const k1 = { station: "k1", station_name: "Kitchen", paper_only: 0 }
		const b1 = { station: "b1", station_name: "Bar", paper_only: 1 }
		call.mockResolvedValue({
			items: {},
			groups: { Plats: k1 },
			item_candidates: {},
			group_candidates: { Plats: [k1] },
			stations: { k1, b1 },
			flows: [
				{ name: "S", is_default: 1, is_active: 1, order_type: "Any", tills: [], areas: [], stations: [{ station: "k1" }, { station: "b1" }] },
				{ name: "T", is_default: 0, is_active: 1, order_type: "Any", tills: [], areas: ["terrace"], stations: [{ station: "b1" }] },
				{ name: "A", is_default: 0, is_active: 1, order_type: "Takeaway", tills: [], areas: [], stations: [{ station: "b1" }], default_station: "b1" },
			],
		})
		await store.fetchStationItemsMap()
	})

	it("by the room of the table, and says when the flow sends the dish nowhere", () => {
		expect(store.getStationForItem("burger", "Plats", { area: "hall" }).station_name).toBe("Kitchen")
		expect(store.routeItem("burger", "Plats", { area: "terrace" })).toEqual({ station: null, status: "unrouted" })
	})

	it("by takeaway, with the station of the dishes nobody prepares there", () => {
		expect(store.getStationForItem("burger", "Plats", { takeaway: true }).station).toBe("b1")
		expect(store.getStationForItem("water", "Drinks", {})).toBeNull()
	})

	//// Neoffice — what the row of a dish says on a card (asked on 25.12.2026: « où ça part, peut-être en cuisine »)
	it("says where every flow in service sends a dish, the default one first", async () => {
		const said = (places) => places.map((place) => [place.flow, place.station?.station_name || null])
		const flow = (name, more) => ({ name, flow_name: name, is_default: 0, is_active: 1, order_type: "Any", tills: [], areas: [], stations: [], ...more })
		const card = { ...(await call()), flows: [flow("Service", { is_default: 1, stations: [{ station: "k1" }] }), flow("Terrace", { areas: ["terrace"], stations: [{ station: "b1" }], default_station: "b1" }), flow("Takeaway", { order_type: "Takeaway" }), flow("Winter", { is_active: 0, stations: [{ station: "b1" }] })] }
		call.mockResolvedValue(card)
		await store.fetchStationItemsMap()

		expect(said(store.placesOfADish("burger", "Plats"))).toEqual([["Service", "Kitchen"], ["Terrace", "Bar"], ["Takeaway", null]])

		call.mockResolvedValue({ ...card, flows: [] })
		await store.fetchStationItemsMap()
		expect(said(store.placesOfADish("burger", "Plats"))).toEqual([["", "Kitchen"]])
	})

	//// Neoffice — the box « at the counter, served on the spot » of a station (asked on 25.12.2026)
	it("serves on the spot what is typed at a counter and its station does not see there", async () => {
		const drinks = { station: "b1", station_name: "Bar" }
		const service = { name: "S", is_default: 1, is_active: 1, order_type: "Any", tills: [], areas: [], stations: [{ station: "k1" }, { station: "b1", served_at_counter: 1 }] }
		const terrace = { ...service, name: "T", flow_name: "Terrace", is_default: 0, areas: ["terrace"], stations: [{ station: "k1" }, { station: "b1", served_at_counter: 0 }] }
		const read = await call()
		call.mockResolvedValue({ ...read, group_candidates: { ...read.group_candidates, Boissons: [drinks] }, flows: [service, terrace] })
		await store.fetchStationItemsMap()
		const COUNTER = { area: "hall", takeaway: false, counter: true }
		const coffee = { item_code: "coffee", item_group: "Boissons" }

		expect(store.routeItem("coffee", "Boissons", COUNTER)).toEqual({ station: null, status: "served" })
		expect(store.getStationForItem("burger", "Plats", COUNTER).station).toBe("k1")
		expect(store.isServedOnTheSpot(coffee, COUNTER)).toBe(true)
		expect(store.isServedOnTheSpot({ item_code: "burger", item_group: "Plats" }, COUNTER)).toBe(false)
		// A line put in the cart before the counter was chosen names its station: the site goes by that one, so does the till
		expect(store.isServedOnTheSpot({ ...coffee, preparation_station: "b1" }, COUNTER)).toBe(true)
		expect(store.isServedOnTheSpot({ ...coffee, preparation_station: "k1" }, COUNTER)).toBe(false)
		// A table of the same room, a takeaway, and the counter of a room whose flow says nothing of it
		expect(store.isServedOnTheSpot(coffee, { area: "hall", counter: false })).toBe(false)
		expect(store.isServedOnTheSpot(coffee, { takeaway: true })).toBe(false)
		expect(store.isServedOnTheSpot(coffee, { area: "terrace", counter: true })).toBe(false)
		// The row of a card says who prepares the dish, wherever it is sold
		expect(store.placesOfADish("coffee", "Boissons")[0].station?.station_name).toBe("Bar")
	})

	it("knows a station that works on paper alone whichever way the dish reached it", () => {
		expect(store.isPaperOnly("b1")).toBe(true)
		expect(store.isPaperOnly("k1")).toBe(false)
	})
})
