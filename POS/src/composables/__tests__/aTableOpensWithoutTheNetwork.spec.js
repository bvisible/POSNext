/**
 * //// Neoffice — added file (no upstream equivalent). A table opens in a cut from the order its device kept, by the path that opens it online (composables/useOpenTable, 24.12.2026).
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

const server = vi.hoisted(() => ({ answer: null, error: null, asked: [] }))
const device = vi.hoisted(() => ({ rows: [] }))

vi.hoisted(() => {
	globalThis.__ = (s, args = []) => args.reduce((text, arg, index) => text.replace(`{${index}}`, arg), s)
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}))
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, args) => {
		server.asked.push([method, args])
		if (server.error) throw server.error
		return structuredClone(server.answer)
	}),
}))
vi.mock("@/utils/offline/serviceStore", () => ({
	ordersShelf: {
		ofTable: async (table) => device.rows.filter((row) => row.table === table),
	},
	toSendShelf: {},
}))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ askCoversOnOpen: true }) }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }) }))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))

const { useOpenTable } = await import("../useOpenTable")
const { usePOSCartStore } = await import("@/stores/posCart")

const CUT = new TypeError("Failed to fetch")
const AT = new Date("2026-12-24T12:38:00").getTime()
const TABLE = { name: "t1", table_name: "T1", status: "Occupied", order_summary: { notes_count: 1 } }
const ORDER = {
	name: "SINV-1",
	customer: "Dupont",
	kds_status: "Pending",
	paid_amount: 0,
	covers: 3,
	beeper: null,
	note: 1,
	note_name: null,
	notes: [{ name: "SINV-1", note: 1 }],
	joined_by_row: 1,
	items: [{ name: "row1", item_code: "soup", item_name: "Soup", qty: 2, rate: 12, uom: "Unit", kds_status: "Pending", service_family: "Starter" }],
}
const kept = (answer = ORDER) => [{ name: answer.name, table: "t1", stamp: "s", at: AT, answer }]

let cart
beforeEach(() => {
	setActivePinia(createPinia())
	cart = usePOSCartStore()
	Object.assign(server, { answer: structuredClone(ORDER), error: null, asked: [] })
	device.rows = []
})

describe("a table opened in a cut", () => {
	it("shows its order as this device last read it, and says since when", async () => {
		server.error = CUT
		device.rows = kept()

		expect(await useOpenTable().openTable(TABLE)).toBe(true)

		expect(cart.invoiceItems.map((line) => [line.item_code, line.quantity, line.kds_status])).toEqual([["soup", 2, "Pending"]])
		expect(cart.currentDraftId).toBe("SINV-1")
		expect(cart.restaurantCovers).toBe(3)
		expect(cart.readFromTheDevice).toEqual({ at: AT })
	})

	it("is saved later as an order that was read: the server joins what the others did meanwhile", async () => {
		server.error = CUT
		device.rows = kept()
		await useOpenTable().openTable(TABLE)

		const payload = cart.buildOfferEvaluationPayload({ name: "Till", customer: "Walk-in" }, { sharedOrder: true })

		expect(payload.read_order).toMatchObject({ rows: { row1: 2 }, customer: "Dupont", restaurant_covers: 3 })
		expect(payload.items[0].order_rows).toEqual(["row1"])
	})

	it("says that the order of a seated table is not on this device, and asks nothing about its people", async () => {
		server.error = CUT

		expect(await useOpenTable().openTable(TABLE)).toBe(true)

		expect(cart.invoiceItems).toEqual([])
		expect(cart.readFromTheDevice).toEqual({ at: null })
		expect(cart.coversAsk).toBeNull()
		// What is added goes to that order: the till says that it had read nothing of it
		cart.addItem({ item_code: "cola", item_name: "Cola", rate: 4, uom: "Unit" }, 1)
		expect(cart.buildOfferEvaluationPayload({ name: "Till", customer: "Walk-in" }, { sharedOrder: true }).read_order.rows).toEqual({})
	})

	it("opens a free table with an empty order, as with the network", async () => {
		server.error = CUT

		expect(await useOpenTable().openTable({ ...TABLE, status: "Empty", order_summary: null })).toBe(true)

		expect(cart.restaurantTable).toMatchObject({ name: "t1" })
		expect(cart.readFromTheDevice).toBeNull()
		expect(cart.coversAsk).not.toBeNull()
	})

	it("does not open a table the server refuses", async () => {
		server.error = Object.assign(new Error("Not permitted"), { status: 403, exc_type: "PermissionError" })
		device.rows = kept()

		expect(await useOpenTable().openTable(TABLE)).toBe(false)
		expect(cart.restaurantTable).toBeNull()
	})
})

describe("a table opened with the network", () => {
	it("comes from the server, and says nothing of the device", async () => {
		device.rows = kept({ ...ORDER, covers: 9 })

		await useOpenTable().openTable(TABLE)

		expect(cart.restaurantCovers).toBe(3)
		expect(cart.readFromTheDevice).toBeNull()
	})

	it("forgets what was said of the table before it", async () => {
		server.error = CUT
		device.rows = kept()
		await useOpenTable().openTable(TABLE)
		server.error = null

		await useOpenTable().openTable({ ...TABLE, name: "t2", table_name: "T2" })
		expect(cart.readFromTheDevice).toBeNull()

		server.error = CUT
		await useOpenTable().openTable(TABLE)
		await cart.clearCart()
		expect(cart.readFromTheDevice).toBeNull()
	})
})
