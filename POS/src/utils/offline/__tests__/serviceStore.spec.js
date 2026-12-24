/**
 * //// Neoffice — added file (no upstream equivalent). What the device keeps of a restaurant's service (24.12.2026): the copies of the open orders, which an answer asked for earlier must not take
 * //// back in time, and the orders that wait, which two pages of the same till may keep under one table.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("dexie", () => import("./inMemoryDexie"))

const { ordersShelf, serviceDb, toSendShelf } = await import("../serviceStore")

describe("the open orders of the tables", () => {
	const order = (name, dishes, table = "t4") => ({ table, answer: { name, note: 1, items: dishes.map((item_code) => ({ item_code })) } })
	const written = (name, stamp, dishes) => ({ name, stamp, ...order(name, dishes) })
	const dishes = async (table = "t4") => (await ordersShelf.ofTable(table)).map(({ answer }) => answer.items.map((item) => item.item_code))
	const later = () => vi.advanceTimersByTime(1000)

	beforeEach(async () => {
		vi.useFakeTimers({ now: new Date("2026-12-24T12:41:00") })
		await serviceDb.orders.clear()
	})
	afterEach(() => vi.useRealTimers())

	it("are the ones of the last answer: what changed is replaced, what is closed is forgotten", async () => {
		await ordersShelf.keep({ A: "s1", B: "s1" }, { A: order("A", ["soup"]), B: order("B", ["tart"], "t5") }, Date.now())
		later()

		await ordersShelf.keep({ A: "s2" }, { A: order("A", ["soup", "cola"]) }, Date.now())

		expect(await dishes()).toEqual([["soup", "cola"]])
		expect(await dishes("t5")).toEqual([])
		expect(await ordersShelf.stamps()).toEqual({ A: "s2" })
	})

	it("hold what this till has just sent, as the site answered it, though an answer asked for before comes in after it", async () => {
		await ordersShelf.keep({ A: "s1" }, { A: order("A", ["soup"]) }, Date.now())
		later()
		const askedAt = Date.now()
		later()
		await ordersShelf.written(written("A", "s2", ["soup", "cola"]))
		await ordersShelf.written(written("NEW", "s1", ["tart"]))
		later()

		await ordersShelf.keep({ A: "s1" }, { A: order("A", ["soup"]) }, askedAt)

		expect(await dishes()).toEqual([["soup", "cola"], ["tart"]])
		expect(await ordersShelf.stamps()).toEqual({ A: "s2", NEW: "s1" })
		// The next answer is asked for after it: it is the last word again
		await ordersShelf.keep({ A: "s3" }, { A: order("A", ["cola"]) }, Date.now())
		expect(await dishes()).toEqual([["cola"]])
	})

	it("no longer hold one this till has just seen paid, though an answer asked for before still has it open", async () => {
		await ordersShelf.keep({ A: "s1" }, { A: order("A", ["soup"]) }, Date.now())
		later()
		const askedAt = Date.now()
		later()
		await ordersShelf.closed("A")
		expect(await dishes()).toEqual([])

		await ordersShelf.keep({ A: "s1" }, { A: order("A", ["soup"]) }, askedAt)

		expect(await dishes()).toEqual([])
	})
})

describe("the orders that wait to be sent", () => {
	const order = (send, dish, key = "t4:1") => ({ key, at: 1, payload: { send_id: send, items: [{ item_code: dish }] } })
	const kept = async () => (await toSendShelf.all()).map(({ key, payload }) => [key, payload.items[0].item_code])

	beforeEach(() => serviceDb.to_send.clear())

	it("are one for a group of a table: the next one takes the place of the one it goes on from", async () => {
		await toSendShelf.put(order("s1", "soup"))
		await toSendShelf.put(order("s1", "soup"), "s1")
		await toSendShelf.put(order("s2", "tart"), "s1")

		expect(await kept()).toEqual([["t4:1", "tart"]])
	})

	it("but one another page of this till kept there meanwhile is moved beside, not lost", async () => {
		await toSendShelf.put(order("s1", "soup"))

		await toSendShelf.put(order("s9", "beer"))

		expect(await kept()).toEqual([["t4:1", "beer"], ["t4:1|s1", "soup"]])
	})

	it("one that was moved beside is taken off all the same by the page that knew it in its place", async () => {
		await toSendShelf.put(order("s1", "soup"))
		expect(await toSendShelf.put(order("s9", "beer"))).toMatchObject({ key: "t4:1|s1", payload: { send_id: "s1" } })

		await toSendShelf.take("t4:1", "s1")

		expect(await kept()).toEqual([["t4:1", "beer"]])
	})

	it("are taken off one by one: not the one that took the place of the one that has left", async () => {
		await toSendShelf.put(order("s1", "soup"))
		await toSendShelf.put(order("s2", "tart"), "s1")

		await toSendShelf.take("t4:1", "s1")
		expect(await kept()).toEqual([["t4:1", "tart"]])

		await toSendShelf.take("t4:1", "s2")
		expect(await kept()).toEqual([])
	})
})
