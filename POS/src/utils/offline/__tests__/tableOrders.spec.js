/**
 * //// Neoffice — added file (no upstream equivalent). The open orders of the tables, kept on the device so that a table opens without the network (24.12.2026).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// The device's memory is given by each test: no database here
vi.mock("../serviceStore", () => ({ ordersShelf: null }))

const { keepTheOrders, openedFromTheDevice } = await import("../tableOrders")

/** The device's memory, as serviceStore keeps it. */
function aShelf(rows = []) {
	const kept = new Map(rows.map((row) => [row.name, row]))
	return {
		kept,
		heardAt: null,
		heard: async function (at) {
			this.heardAt = at
		},
		stamps: async () => Object.fromEntries([...kept.values()].map(({ name, stamp }) => [name, stamp])),
		keep: async (open, orders) => {
			for (const name of [...kept.keys()]) if (!(name in open)) kept.delete(name)
			for (const [name, { table, answer }] of Object.entries(orders)) kept.set(name, { name, table, answer, stamp: open[name], at: Date.now() })
		},
		ofTable: async (table) => [...kept.values()].filter((row) => row.table === table),
	}
}

const order = (name, note = 1, more = {}) => ({
	name,
	note,
	note_name: null,
	items: [{ name: `${name}-1`, item_code: "soup", qty: 1 }],
	covers: 2,
	notes: [{ name, note, note_name: null, covers: 2, items_count: 1, grand_total: 10, kds_status: "Pending" }],
	joined_by_row: 1,
	...more,
})

describe("the orders kept on the device", () => {
	let shelf, asked, answers, keeper
	beforeEach(() => {
		vi.useFakeTimers({ now: new Date("2026-12-24T12:00:00") })
		shelf = aShelf()
		asked = []
		answers = [{ open: { A: "s1" }, orders: { A: { table: "t1", answer: order("A") } }, more: false }]
		keeper = keepTheOrders({
			shelf,
			ask: vi.fn(async (known) => {
				asked.push(known)
				const answer = answers.length > 1 ? answers.shift() : answers[0]
				if (answer instanceof Error) throw answer
				return answer
			}),
		})
	})
	afterEach(() => {
		keeper.stop()
		vi.useRealTimers()
	})

	it("are asked for once after a burst of readings of the floor, with what the device has", async () => {
		for (let n = 0; n < 12; n++) keeper.askSoon()
		expect(asked).toEqual([])

		await vi.advanceTimersByTimeAsync(2000)
		expect(asked).toEqual([{}])
		expect([...shelf.kept.keys()]).toEqual(["A"])

		keeper.askSoon()
		await vi.advanceTimersByTimeAsync(2500)
		expect(asked).toHaveLength(1)
		await vi.advanceTimersByTimeAsync(8000)
		expect(asked).toEqual([{}, { A: "s1" }])
	})

	it("are asked for again until every order is there", async () => {
		answers = [
			{ open: { A: "s1", B: "s2" }, orders: { A: { table: "t1", answer: order("A") } }, more: true },
			{ open: { A: "s1", B: "s2" }, orders: { B: { table: "t2", answer: order("B") } }, more: false },
		]

		await keeper.askNow()

		expect(asked).toEqual([{}, { A: "s1" }])
		expect([...shelf.kept.keys()]).toEqual(["A", "B"])
	})

	it("are known to be the last ones each time the server has told them all, changed or not", async () => {
		await keeper.askNow()
		expect(shelf.heardAt).toBe(Date.now())

		vi.setSystemTime(new Date("2026-12-24T12:18:00"))
		answers = [{ open: { A: "s1" }, orders: {}, more: false }]
		await keeper.askNow()
		expect(shelf.heardAt).toBe(new Date("2026-12-24T12:18:00").getTime())

		// Cut before the last of them: what is there is as old as it was
		vi.setSystemTime(new Date("2026-12-24T12:20:00"))
		answers = [{ open: { A: "s1", B: "s2" }, orders: { B: { table: "t2", answer: order("B") } }, more: true }, new TypeError("Failed to fetch")]
		await keeper.askNow()
		expect(shelf.heardAt).toBe(new Date("2026-12-24T12:18:00").getTime())
	})

	it("are forgotten once paid or cancelled", async () => {
		await keeper.askNow()
		answers = [{ open: {}, orders: {}, more: false }]

		await keeper.askNow()

		expect(shelf.kept.size).toBe(0)
	})

	it("stay as they are when the server does not answer", async () => {
		await keeper.askNow()
		answers = [new TypeError("Failed to fetch")]

		await expect(keeper.askNow()).resolves.toBeUndefined()

		expect([...shelf.kept.keys()]).toEqual(["A"])
	})

	it("are not asked for twice at a time", async () => {
		const both = [keeper.askNow(), keeper.askNow()]
		await Promise.all(both)

		expect(asked).toHaveLength(1)
	})
})

describe("a table opened from the device", () => {
	const at = new Date("2026-12-24T11:38:00").getTime()
	const row = (name, note = 1, table = "t1") => ({ name, table, stamp: "s", at, answer: order(name, note) })

	it("shows its order as it was last read, and since when", async () => {
		const opened = await openedFromTheDevice({ name: "t1", status: "Occupied" }, null, { shelf: aShelf([row("A"), row("Z", 1, "t9")]) })

		expect(opened).toMatchObject({ name: "A", covers: 2, joined_by_row: 1, kept_at: at })
		expect(opened.items).toHaveLength(1)
	})

	it("opens on the group asked for, else on the lowest one", async () => {
		const shelf = aShelf([row("B", 2), row("A", 1)])

		expect((await openedFromTheDevice({ name: "t1" }, null, { shelf })).name).toBe("A")
		expect((await openedFromTheDevice({ name: "t1" }, 2, { shelf })).name).toBe("B")
	})

	it("starts a new order at a table that has none, or for a group nobody has opened", async () => {
		const free = await openedFromTheDevice({ name: "t1", status: "Empty" }, null, { shelf: aShelf() })
		expect(free).toMatchObject({ name: null, is_new: true, items: [], note: 1, notes: [], next_note: 1, joined_by_row: 1 })
		expect(free.unknown_order).toBe(false)

		const group = await openedFromTheDevice({ name: "t1", status: "Occupied" }, 2, { shelf: aShelf([row("A")]) })
		expect(group).toMatchObject({ name: null, is_new: true, note: 2, next_note: 2 })
		expect(group.notes.map((note) => note.name)).toEqual(["A"])
		expect(group.unknown_order).toBe(false)
	})

	it("says that a table is seated with an order the device never had", async () => {
		const seated = { name: "t1", status: "Occupied", order_summary: { item_count: 3, notes_count: 1 } }
		expect((await openedFromTheDevice(seated, null, { shelf: aShelf() })).unknown_order).toBe(true)

		// Paid with dishes still to serve: seated, and no open order
		const paid = { name: "t1", status: "Occupied", order_summary: { item_count: 3, notes_count: 0 } }
		expect((await openedFromTheDevice(paid, null, { shelf: aShelf() })).unknown_order).toBe(false)
	})

	it("is the waiter's own copy: what he changes does not change what the device keeps", async () => {
		const shelf = aShelf([row("A")])
		const opened = await openedFromTheDevice({ name: "t1" }, null, { shelf })
		opened.items[0].qty = 9

		expect(shelf.kept.get("A").answer.items[0].qty).toBe(1)
	})

	it("opens as a new order when the device's memory fails", async () => {
		const broken = { ofTable: async () => Promise.reject(new Error("no room")) }

		expect(await openedFromTheDevice({ name: "t1", status: "Empty" }, null, { shelf: broken })).toMatchObject({ is_new: true })
	})
})

describe("a table whose bill was paid here, and whose sale has not left", () => {
	const paid = (order, note = 1) => ({ table: "t1", note, cart: { currentDraftId: order } })
	const at = Date.now()
	const row = (name, note, notes = [name]) => ({ name, table: "t1", at, answer: order(name, note, { notes: notes.map((one, index) => ({ name: one, note: index + 1 })) }) })

	it("opens as a new order for the guests who sit there next, in a group of its own", async () => {
		const next = await openedFromTheDevice({ name: "t1", order_summary: { notes_count: 1 } }, null, { shelf: aShelf([row("A", 1)]), paidHere: [paid("A")] })

		expect(next).toMatchObject({ name: null, is_new: true, items: [], note: 2, notes: [], next_note: 2, unknown_order: false })
	})

	it("opens on the group that is left, which is alone at the table", async () => {
		const opened = await openedFromTheDevice({ name: "t1" }, null, { shelf: aShelf([row("A", 1, ["A", "B"]), row("B", 2, ["A", "B"])]), paidHere: [paid("A")] })

		expect(opened).toMatchObject({ name: "B", note: 2 })
		expect(opened.notes.map((group) => group.name)).toEqual(["B"])
	})

	it("knows by its place an order the server never named", async () => {
		const opened = (paidHere, rows = []) => openedFromTheDevice({ name: "t1" }, null, { shelf: aShelf(rows), paidHere })

		expect((await opened([paid(null, 1)])).note).toBe(2)
		// It had arrived, and nobody answered: the device has read it since under a name it does not know
		expect(await opened([paid(null, 1)], [row("LATER", 1)])).toMatchObject({ name: null, note: 2 })
		// Paid under its name, then other guests at the same place
		expect(await opened([paid("A", 1)], [row("OTHERS", 1)])).toMatchObject({ name: "OTHERS", note: 1 })
	})

	it("does not open again when its own place is asked for", async () => {
		expect(await openedFromTheDevice({ name: "t1" }, 1, { shelf: aShelf([row("A", 1)]), paidHere: [paid("A")] })).toMatchObject({ name: null, note: 2 })
	})
})
