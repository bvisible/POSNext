/**
 * //// Neoffice — added file (no upstream equivalent). What a waiter's phone reads again when it wakes (asked on 20.12.2026: « les pads ne
 * //// se rafraîchissent pas »): the tables alone, in ONE call. `fetchFromNetwork` also reads the cards, the menus and the settings, which is
 * //// seven calls for the status of a table.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.fn()
vi.mock("@/utils/apiWrapper", () => ({ call: (...args) => call(...args) }))
vi.mock("@/stores/posSettings", async () => {
	const { reactive } = await import("vue")
	const tillSettings = reactive({ enable_restaurant_mode: 1 })
	return {
		tillSettings,
		usePOSSettingsStore: () => ({ settings: tillSettings }),
	}
})
vi.mock("@/utils/offline/db", () => ({ db: {} }))
vi.mock("@/utils/logger", () => ({
	logger: { create: () => new Proxy({}, { get: () => vi.fn() }) },
}))

globalThis.__ = (s) => s

const { useRestaurantStore } = await import("../restaurant")

const FLOOR = {
	areas: [{ name: "a1", area_name: "Room" }],
	tables: [{ name: "t1", table_name: "T1", area: "a1", status: "Occupied" }],
	stations: [],
}

describe("the tables read alone", () => {
	let store
	beforeEach(() => {
		setActivePinia(createPinia())
		call.mockReset()
		call.mockImplementation(async (method) => (method.endsWith("get_tables") ? FLOOR : null))
		store = useRestaurantStore()
	})

	it("is one call, and the tables are the ones the server said", async () => {
		await store.fetchTables()
		expect(call).toHaveBeenCalledTimes(1)
		expect(call.mock.calls[0][0]).toBe("pos_next.api.restaurant.get_tables")
		expect(store.tables.map((t) => t.status)).toEqual(["Occupied"])
	})

	it("is what the whole reading starts with, followed by the rest", async () => {
		await store.fetchFromNetwork()
		const methods = call.mock.calls.map((c) => c[0])
		expect(methods[0]).toBe("pos_next.api.restaurant.get_tables")
		expect(methods.length).toBeGreaterThan(1)
		expect(store.tables).toHaveLength(1)
	})
})
