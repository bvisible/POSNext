/**
 * //// Neoffice — added file (no upstream equivalent). The till picks the station that serves the area of the table (restaurant flow, layer 1).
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

describe("the till picks the station by the area of the table", () => {
	let store
	beforeEach(() => {
		setActivePinia(createPinia())
		store = useRestaurantStore()
		
	})

	it("reads a map that carries no candidates as it always did", () => {
		store.stationGroupsMap = { Plats: { station: "k1" } }
		expect(store.getStationForItem("burger", "Plats", "upstairs")).toEqual({ station: "k1" })
	})

	it("routeItem says unrouted for a group no station serves for the area", () => {
		store.stationGroupCandidates = { Plats: [{ station: "k1", areas: ["ground"] }] }
		expect(store.routeItem("burger", "Plats", "terrace").status).toBe("unrouted")
		expect(store.routeItem("burger", "Plats", "ground").station.station).toBe("k1")
	})
})
