/**
 * //// Neoffice — added file (no upstream equivalent). The bill of a table is taken in cash while the network is cut (24.12.2026): what its sale says of the order it pays, and what
 * //// becomes of the dishes the kitchen never heard of when the sale leaves.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("../serviceStore", () => ({ toSendShelf: null }))
vi.mock("frappe-ui", () => ({ call: vi.fn(), createResource: vi.fn() }))

const { asItLeaves, NO_NUMBER_YET, saleOf } = await import("../saleOfAnOrder")

const NOW = new Date("2026-12-24T12:41:00")
const MINUTE = 60000
const line = (name, more = {}) => ({ item_code: name, qty: 1, rate: 10, order_rows: [`row-${name}`], kds_status: "", ...more })
const anOrder = ({ payload = {}, cart = {}, kitchenHas = {}, at = NOW.getTime() } = {}) => ({
	at,
	kitchenHas,
	cart: { currentDraftId: null, lines: [], ...cart },
	payload: { restaurant_table: "t4", read_order: { rows: { "row-soup": 1 }, customer: "Guest" }, send_id: "x:s1", kds_status: "Pending", items: [], ...payload },
})

beforeEach(() => vi.useFakeTimers({ now: NOW }))
afterEach(() => vi.useRealTimers())

describe("what the sale of an order says of it", () => {
	it("names the order it pays, and what was read of it: the money is in the drawer", () => {
		const sale = saleOf(anOrder({ cart: { currentDraftId: "SINV-1" }, payload: { restaurant_covers: 3, restaurant_beeper: 7, restaurant_note: 2 } }), [line("soup")])

		expect(sale).toMatchObject({
			pays_order: "SINV-1",
			restaurant_table: "t4",
			restaurant_covers: 3,
			restaurant_beeper: 7,
			restaurant_note: 2,
			read_order: { rows: { "row-soup": 1 }, customer: "Guest", charged: 1 },
		})
	})

	it("of an order the server never had, names none and says where it was: its table, or the key of a takeaway", () => {
		expect(saleOf(anOrder(), [line("soup")])).not.toHaveProperty("pays_order")

		const takeaway = saleOf(anOrder({ payload: { restaurant_table: undefined, read_order: undefined, draft_key: "abc:d1" } }), [line("soup")])
		expect(takeaway.draft_key).toBe("abc:d1")
		expect(takeaway).not.toHaveProperty("read_order")
		expect(takeaway).not.toHaveProperty("restaurant_table")
	})

	it("names itself the last of the saves nobody answered, with the lines as they are sold: its draft is written before it is booked, and may be left by a sale that failed", () => {
		const earlier = { send_id: "a:s1", rows: { "row-soup": 2 } }
		const order = anOrder({ payload: { read_order: { rows: { "row-soup": 1 }, customer: "Guest", tries: [earlier] }, items: [line("soup", { qty: 9 })] } })

		const { read_order: read } = saleOf(order, [line("soup", { qty: 3 }), line("cola")])

		expect(read).toMatchObject({ rows: { "row-soup": 1 }, charged: 1 })
		expect(read.tries).toEqual([earlier, { send_id: "x:s1", rows: { "row-soup": 3, "row-cola": 1 }, customer: "Guest", restaurant_table: "t4" }])
	})

	it("keeps the name the waiter gives its table, to tell him of it once it is booked: the site is not told", async () => {
		const sale = saleOf({ ...anOrder(), label: "T4 (.2)" }, [line("soup")])

		expect(sale.place).toBe("T4 (.2)")
		expect(await asItLeaves(sale, vi.fn())).not.toHaveProperty("place")
	})

	it("carries nothing of the order that is said of a send alone", () => {
		const sale = saleOf(anOrder(), [line("soup")])

		expect(sale).not.toHaveProperty("send_id")
		expect(sale).not.toHaveProperty("kds_status")
	})

	it("says held back the dishes the kitchen was never asked for, and the others as they are", () => {
		const kitchenHas = { "row-soup": { name: "Soup", qty: 1, extras: [] } }

		const sale = saleOf(anOrder({ kitchenHas, at: 5 }), [line("soup", { kds_status: "Delivered" }), line("penne", { kds_status: "Pending" }), line("tart", { kds_status: "Waiting" }), line("cola")])

		expect(sale.items.map((item) => item.kds_status)).toEqual(["Delivered", "Waiting", "Waiting", "Waiting"])
		expect(sale.dishes_asked_at).toBe(5)
	})

	it("asks nothing for an order the kitchen has whole, nor for a gift that came with it", () => {
		const kitchenHas = { "row-soup": { name: "Soup", qty: 1, extras: [] } }

		const sale = saleOf(anOrder({ kitchenHas }), [line("soup", { kds_status: "Ready" }), line("coffee", { is_free_item: 1, order_rows: undefined })])

		expect(sale.items.map((item) => item.kds_status)).toEqual(["Ready", ""])
		expect(sale).not.toHaveProperty("dishes_asked_at")
	})
})

describe("when the sale leaves", () => {
	const sale = { offline_id: "pos_offline_1", dishes_asked_at: NOW.getTime(), items: [{ item_code: "soup", kds_status: "Delivered" }, { item_code: "penne", kds_status: "Waiting" }] }
	const noNumber = vi.fn()

	it("the kitchen is asked for what it never heard of, as « Pay » does with the network", async () => {
		vi.advanceTimersByTime(29 * MINUTE)

		expect(await asItLeaves(sale, noNumber)).toEqual({
			offline_id: "pos_offline_1",
			kds_status: "Pending",
			items: [{ item_code: "soup", kds_status: "Delivered" }, { item_code: "penne", kds_status: "Pending" }],
		})
	})

	it("but not half an hour later: they were eaten, or never made", async () => {
		vi.advanceTimersByTime(31 * MINUTE)

		expect(await asItLeaves(sale, noNumber)).toEqual({ offline_id: "pos_offline_1", items: sale.items })
	})

	it("a takeaway begun without the network gets its number, and does not leave without one", async () => {
		const takeaway = { takeaway_number: NO_NUMBER_YET, items: [] }

		expect(await asItLeaves(takeaway, async () => "T-031")).toEqual({ takeaway_number: "T-031", items: [] })
		await expect(asItLeaves(takeaway, async () => Promise.reject(new TypeError("Failed to fetch")))).rejects.toThrow("Failed to fetch")
	})

	it("any other sale leaves as it was saved", async () => {
		const plain = { takeaway_number: "T-004", items: [{ item_code: "penne", kds_status: "Waiting" }] }

		expect(await asItLeaves(plain, noNumber)).toEqual(plain)
		expect(noNumber).not.toHaveBeenCalled()
	})
})
