/**
 * //// Neoffice — added file (no upstream equivalent). « Validate » says what the till had read of the table's order and which row each line stands for (24.12.2026), so that the
 * //// server joins this waiter's changes to what the others did meanwhile. Two waiters with the same table open wiped each other's dishes.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

const answer = vi.hoisted(() => ({ value: null }))

vi.hoisted(() => {
	globalThis.__ = (s) => s
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}))
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(async () => answer.value) }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ askCoversOnOpen: false }) }))
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))

const { useOpenTable } = await import("../useOpenTable")
const { usePOSCartStore } = await import("@/stores/posCart")

const TABLE = { name: "t1", table_name: "T1", status: "Occupied" }
const PROFILE = { customer: "Walk-in", company: "Inn", currency: "CHF" }
const ORDER = {
	name: "SINV-0001",
	joined_by_row: 1,
	customer: "Dupont",
	covers: 2,
	beeper: null,
	note: 1,
	notes: [{ note: 1, name: "SINV-0001" }],
	items: [
		{ name: "row-wine", item_code: "wine", item_name: "Wine", qty: 2, rate: 29, uom: "Unit", kds_status: "Pending" },
		{ name: "row-soup", item_code: "soup", item_name: "Soup", qty: 1, rate: 12, uom: "Unit", kds_status: "Waiting" },
	],
}
const cola = { item_code: "cola", item_name: "Cola", rate: 5, uom: "Unit" }

let cart
const saved = () => cart.buildOfferEvaluationPayload(PROFILE, { keepUndecided: true, sharedOrder: true })
const names = (payload) => payload.items.map((line) => [line.item_code, line.qty, line.order_rows])

beforeEach(async () => {
	setActivePinia(createPinia())
	cart = usePOSCartStore()
	answer.value = structuredClone(ORDER)
	await useOpenTable().openTable(TABLE)
})

describe("a table's order saved by the till", () => {
	it("says what was read of the order", () => {
		expect(saved().read_order).toEqual({
			rows: { "row-wine": 2, "row-soup": 1 },
			customer: "Dupont",
			restaurant_table: "t1",
			restaurant_note: 1,
			restaurant_covers: 2,
			restaurant_beeper: null,
		})
	})

	it("names the row of each line, and gives a line added here a name it keeps", () => {
		cart.addItem(cola, 1)

		const [wine, soup, added] = names(saved())
		const [, , again] = names(saved())

		expect(wine).toEqual(["wine", 2, ["row-wine"]])
		expect(soup).toEqual(["soup", 1, ["row-soup"]])
		expect(added[2]).toEqual([expect.stringMatching(/^[a-z0-9]{12}$/)])
		expect(again[2]).toEqual(added[2])
	})

	it("goes on saying what was read when the waiter changes the people, the customer or a quantity", () => {
		cart.setRestaurantCovers(5)
		cart.setCustomer({ name: "Durand", customer_name: "Durand" })

		const payload = saved()

		expect([payload.restaurant_covers, payload.customer]).toEqual([5, "Durand"])
		expect([payload.read_order.restaurant_covers, payload.read_order.customer]).toEqual([2, "Dupont"])
	})

	it("has read what the server holds, not what the waiter counted before a guest's order came in", () => {
		cart.setRestaurantCovers(4)
		cart.setRestaurantBeeper(7)

		cart.rememberTheOrderRead({ ...structuredClone(ORDER), covers: null, beeper: null })

		expect(saved()).toMatchObject({ restaurant_covers: 4, restaurant_beeper: 7 })
		expect(saved().read_order).toMatchObject({ restaurant_covers: null, restaurant_beeper: null })
	})

	it("counts both rows when two of the same dish, not sent yet, are one line of the cart", async () => {
		answer.value.items = [
			{ name: "row-a", item_code: "soup", item_name: "Soup", qty: 1, rate: 12, uom: "Unit", kds_status: "Waiting" },
			{ name: "row-b", item_code: "soup", item_name: "Soup", qty: 2, rate: 12, uom: "Unit", kds_status: "Waiting" },
		]
		await useOpenTable().openTable(TABLE)

		expect(names(saved())).toEqual([["soup", 3, ["row-a", "row-b"]]])
	})

	it("gives a new name to the units taken out of a line, whose row stays with the rest", () => {
		const apart = cart.takeUnitsForOptions(cart.invoiceItems[0], 1)
		expect(apart.quantity).toBe(1)

		const [wine, option] = names(saved())

		expect(wine).toEqual(["wine", 1, ["row-wine"]])
		expect(option[2]).toEqual([expect.stringMatching(/^[a-z0-9]{12}$/)])
	})

	it("never hands the row of a line to the one more unit ordered from it", () => {
		cart.updateItemQuantity("wine", 3, "Unit", cart.invoiceItems[0])

		const lines = names(saved())
		const rows = lines.flatMap(([, , own]) => own)

		expect(new Set(rows).size).toBe(rows.length)
		expect(lines.filter(([code]) => code === "wine").map(([, qty]) => qty)).toEqual([2, 1])
	})

	it("says nothing of the order to the offers, which only price a cart", () => {
		const payload = cart.buildOfferEvaluationPayload(PROFILE)

		expect(payload).not.toHaveProperty("read_order")
		for (const line of payload.items) expect(line).not.toHaveProperty("order_rows")
	})

	it("reads the order it has just written, for a save that follows on the same cart", () => {
		cart.addItem(cola, 1)
		const payload = saved()

		cart.rememberTheOrderSaved(payload)

		const [, , [own]] = names(saved()).map(([, , rows]) => rows)
		expect(saved().read_order.rows).toEqual({ "row-wine": 2, "row-soup": 1, [own]: 1 })
	})
})

describe("an order nobody shares", () => {
	it("is saved as it always was once the cart is cleared", async () => {
		await cart.clearCart()
		cart.addItem(cola, 1)

		expect(saved()).not.toHaveProperty("read_order")
		expect(saved().items[0]).not.toHaveProperty("order_rows")
	})

	it("is saved as it always was with a server that does not join by row", async () => {
		answer.value = structuredClone(ORDER)
		answer.value.joined_by_row = undefined
		await useOpenTable().openTable(TABLE)

		expect(saved()).not.toHaveProperty("read_order")
	})

	it("starts with nothing read at a table that has no order", async () => {
		answer.value = { name: null, items: [], is_new: true, joined_by_row: 1, note: 1, notes: [] }
		await useOpenTable().openTable({ ...TABLE, status: "Empty" })
		cart.addItem(cola, 1)

		expect(saved().read_order).toMatchObject({ rows: {}, restaurant_table: "t1" })
		expect(saved().read_order.customer).toBe("Walk-in")
	})
})
