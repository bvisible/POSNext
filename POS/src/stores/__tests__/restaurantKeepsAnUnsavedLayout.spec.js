/**
 * //// Neoffice — added file (no upstream equivalent). A plan being laid out keeps what was just done (asked on 23.12.2026: « quand on bouge ou on
 * //// modifie la taille d'une table des fois ça revient en arrière »). The floor is read again every 30 seconds, and at every signal of the server:
 * //// each reading put the tables back where the server still had them, and the move was lost, then saved lost.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.fn()
vi.mock("@/utils/apiWrapper", () => ({ call: (...args) => call(...args) }))
vi.mock("@/stores/posSettings", async () => {
	const { reactive } = await import("vue")
	const tillSettings = reactive({ enable_restaurant_mode: 1 })
	return { usePOSSettingsStore: () => ({ settings: tillSettings }) }
})
vi.mock("@/utils/offline/db", () => ({ db: {} }))
vi.mock("@/utils/logger", () => ({
	logger: { create: () => new Proxy({}, { get: () => vi.fn() }) },
}))

globalThis.__ = (s) => s

const { useRestaurantStore } = await import("../restaurant")

const WALL = { walls: [{ x1: 0, y1: 0, x2: 200, y2: 0 }], doors: [], windows: [] }

describe("a layout that is not saved yet", () => {
	let store
	let floor
	const table = (name) => store.tables.find((t) => t.name === name)
	const place = (row) => [row.pos_x, row.pos_y, row.width, row.height]
	const sent = (method) => call.mock.calls.filter((c) => c[0].endsWith(method)).map((c) => c[1])

	beforeEach(async () => {
		// The server keeps what it is sent, as the real one does
		floor = {
			areas: [
				{ name: "a1", area_name: "Room", floor_plan_walls: null },
				{ name: "a2", area_name: "Terrace", floor_plan_walls: null },
			],
			tables: [
				{ name: "t1", table_name: "1", area: "a1", status: "Empty", pos_x: 40, pos_y: 40, width: 100, height: 100 },
				{ name: "t2", table_name: "2", area: "a1", status: "Empty", pos_x: 200, pos_y: 40, width: 100, height: 100 },
			],
			stations: [{ name: "s1", station_name: "Bar", area: "a1", pos_x: 0, pos_y: 300, width: 120, height: 60 }],
		}
		setActivePinia(createPinia())
		call.mockReset()
		call.mockImplementation(async (method, args) => {
			if (method.endsWith("get_tables")) return structuredClone(floor)
			if (method.endsWith("save_table_positions"))
				for (const row of JSON.parse(args.positions)) Object.assign(floor.tables.find((t) => t.name === row.name), row)
			return null
		})
		store = useRestaurantStore()
		await store.fetchTables()
	})

	it("keeps a table where it was put when the floor is read again, and takes the rest of what the server says", async () => {
		await store.updateTablePosition("t1", -120, 60, 160, 80)
		floor.tables[0].status = "Occupied"
		floor.tables[1].pos_x = 260

		await store.fetchTables()

		expect(place(table("t1"))).toEqual([-120, 60, 160, 80])
		expect(table("t1").status).toBe("Occupied")
		expect(place(table("t2"))).toEqual([260, 40, 100, 100])
	})

	it("keeps a station where it was put", async () => {
		await store.updateStationPosition("s1", 500, 20, 140, 60)

		await store.fetchTables()

		expect(place(store.floorStations[0])).toEqual([500, 20, 140, 60])
	})

	it("saves what was done, not what the server had", async () => {
		await store.updateTablePosition("t1", -120, 60, 160, 80)
		await store.fetchTables()

		await store.saveAllPositions()

		expect(place(floor.tables[0])).toEqual([-120, 60, 160, 80])
	})

	it("sends only what was touched: another till's change of another table stays", async () => {
		await store.updateTablePosition("t1", -120, 60, 160, 80)
		floor.tables[1].pos_x = 420 // the other till saved meanwhile

		await store.saveAllPositions()

		expect(JSON.parse(sent("save_table_positions")[0].positions)).toEqual([
			{ name: "t1", pos_x: -120, pos_y: 60, width: 160, height: 80 },
		])
	})

	it("sends no table nor station when none was touched", async () => {
		await store.saveAllPositions()
		await store.saveStationPositions()
		expect(sent("save_table_positions")).toEqual([])
		expect(sent("save_station_positions")).toEqual([])
	})

	it("keeps a move made while the save was on its way", async () => {
		await store.updateTablePosition("t1", -120, 60, 160, 80)
		const answer = call.getMockImplementation()
		call.mockImplementation(async (method, args) => {
			if (method.endsWith("save_table_positions")) await store.updateTablePosition("t1", 500, 60, 160, 80)
			return answer(method, args)
		})

		await store.saveAllPositions()
		await store.fetchTables()

		expect(table("t1").pos_x).toBe(500)
	})

	it("says whether something is left to save", async () => {
		expect(store.hasUnsavedLayout()).toBe(false)
		await store.updateStationPosition("s1", 500, 20, 140, 60)
		expect(store.hasUnsavedLayout()).toBe(true)
		await store.saveStationPositions()
		expect(store.hasUnsavedLayout()).toBe(false)
	})

	it("follows the server again once the layout is saved", async () => {
		await store.updateTablePosition("t1", -120, 60, 160, 80)
		await store.saveAllPositions()
		floor.tables[0].pos_x = 300

		await store.fetchTables()

		expect(table("t1").pos_x).toBe(300)
	})

	it("keeps what was done when the save fails", async () => {
		await store.updateTablePosition("t1", -120, 60, 160, 80)
		const answer = call.getMockImplementation()
		call.mockImplementation(async (method, args) => {
			if (method.endsWith("save_table_positions")) throw new Error("no network")
			return answer(method, args)
		})

		await expect(store.saveAllPositions()).rejects.toThrow("no network")
		await store.fetchTables()

		expect(place(table("t1"))).toEqual([-120, 60, 160, 80])
	})

	it("goes back to the server's plan when the changes are given up", async () => {
		await store.updateTablePosition("t1", -120, 60, 160, 80)

		store.discardUnsavedLayout()
		await store.fetchTables()

		expect(place(table("t1"))).toEqual([40, 40, 100, 100])
	})

	it("does not take the old places from a reading that left before the save", async () => {
		await store.updateTablePosition("t1", -120, 60, 160, 80)
		const answer = call.getMockImplementation()
		const before = structuredClone(floor)
		let letItArrive
		call.mockImplementationOnce(() => new Promise((resolve) => { letItArrive = () => resolve(before) }))
		call.mockImplementation(answer)

		const slowReading = store.fetchTables()
		await store.saveAllPositions()
		letItArrive()
		await slowReading

		expect(place(table("t1"))).toEqual([-120, 60, 160, 80])
	})

	it("keeps the walls drawn in a room left for another one, and saves them with the rest", async () => {
		store.updateFloorPlanWalls("a1", WALL)
		await store.fetchTables()
		expect(store.getFloorPlanWalls("a1")).toEqual(WALL)

		await store.saveAllPositions()

		expect(sent("save_floor_plan_walls")).toEqual([{ area: "a1", walls_data: JSON.stringify(WALL) }])
		await store.fetchTables()
		expect(store.getFloorPlanWalls("a1").walls).toEqual([])
	})
})
