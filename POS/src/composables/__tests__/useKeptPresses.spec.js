/**
 * //// Neoffice — added file (no upstream equivalent). What a cook or a runner presses while the network is cut stays pressed (24.12.2026): it is kept on the tablet, put on what is read, and leaves
 * //// once, line by line, when somebody answers. A line the server has further along is never moved back.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const shelf = vi.hoisted(() => new Map())
const person = vi.hoisted(() => ({ name: "tablet@site" }))
vi.mock("@/utils/offline/serviceStore", () => ({
	answersShelf: { read: async (key) => shelf.get(key), write: async (key, value) => void shelf.set(key, structuredClone(value)) },
}))
vi.mock("@/utils/tabletSession", () => ({ signedInUser: () => person.name }))

const MOVE = "pos_next.api.restaurant.update_item_kds_status"
const CARRY = "pos_next.api.restaurant.mark_items_delivered"
const cut = () => Promise.reject(new TypeError("Failed to fetch"))
const line = (name, status = "Pending") => ({ name, item_code: `ITEM-${name}`, kds_status: status })
const read = (...items) => ({ orders: [{ name: "SINV-1", items }] })
const states = ({ orders }) => orders.flatMap((order) => order.items.map((item) => item.kds_status))

/** A tablet as it is switched on: what it keeps is read again from its own store. */
async function switchedOn(page = "kitchen") {
	vi.resetModules()
	const { useKeptPresses } = await import("../useKeptPresses")
	const presses = useKeptPresses(page)
	await presses.restored()
	return presses
}

let call
let presses
beforeEach(async () => {
	vi.useFakeTimers({ now: new Date("2026-12-24T12:00:00") })
	shelf.clear()
	person.name = "tablet@site"
	call = vi.fn(async () => ({ status: "success" }))
	presses = await switchedOn()
})

describe("a press nobody answered", () => {
	it("is put on what is read, and leaves once: only the lines the cook had in front of him", async () => {
		presses.keep({ order: "SINV-1", rows: ["a", "b"], status: "Ready" })

		const orders = read(line("a"), line("b", "Preparing"), line("added meanwhile"))
		const left = presses.settle(call, [orders])
		expect(states(orders)).toEqual(["Ready", "Ready", "Pending"])

		expect(await left).toBe(true)
		expect(call.mock.calls.map(([method, params]) => [method, params])).toEqual([
			[MOVE, { invoice_name: "SINV-1", item_code: "ITEM-a", status: "Ready", row: "a" }],
			[MOVE, { invoice_name: "SINV-1", item_code: "ITEM-b", status: "Ready", row: "b" }],
		])
		expect(await presses.settle(call, [read(line("a", "Ready"))])).toBe(false)
		expect(call).toHaveBeenCalledTimes(2)
	})

	it("never moves back a line the server has further along, held back or gone", async () => {
		presses.keep({ order: "SINV-1", rows: ["a", "b", "c", "gone"], status: "Preparing" })

		const orders = read(line("a", "Ready"), line("b", "Waiting"), line("c", "Preparing"))
		expect(await presses.settle(call, [orders])).toBe(false)

		expect(states(orders)).toEqual(["Ready", "Waiting", "Preparing"])
		expect(call).not.toHaveBeenCalled()
	})

	it("counts for the last one, when a line was pressed twice", async () => {
		presses.keep({ order: "SINV-1", rows: ["a"], status: "Preparing" })
		presses.keep({ order: "SINV-1", rows: ["a"], status: "Ready" })

		await presses.settle(call, [read(line("a"))])

		expect(call.mock.calls.map(([, params]) => params.status)).toEqual(["Ready"])
	})

	it("waits for the next reading when the network goes again, and what has left does not leave twice", async () => {
		presses.keep({ order: "SINV-1", rows: ["a", "b"], status: "Ready" })
		call.mockResolvedValueOnce({}).mockImplementationOnce(cut)
		await presses.settle(call, [read(line("a"), line("b"))])

		const orders = read(line("a", "Ready"), line("b"))
		await presses.settle(call, [orders])

		expect(states(orders)).toEqual(["Ready", "Ready"])
		expect(call.mock.calls.map(([, params]) => params.row)).toEqual(["a", "b", "b"])
	})

	it("does not leave twice when two readings answer together", async () => {
		presses.keep({ order: "SINV-1", rows: ["a"], status: "Ready" })
		const second = read(line("a"))
		await Promise.all([presses.settle(call, [read(line("a"))]), presses.settle(call, [second])])

		expect(call).toHaveBeenCalledTimes(1)
		expect(states(second)).toEqual(["Ready"])
	})

	it("is dropped when the server refuses it: the next reading says what is", async () => {
		presses.keep({ order: "SINV-1", rows: ["a", "b"], status: "Ready" })
		call.mockRejectedValueOnce(Object.assign(new Error("This line is no longer on the order."), { exc_type: "DoesNotExistError" }))

		expect(await presses.settle(call, [read(line("a"), line("b"))])).toBe(true)
		expect(call.mock.calls.map(([, params]) => params.row)).toEqual(["a", "b"])

		const orders = read(line("a"))
		await presses.settle(call, [orders])
		expect(states(orders)).toEqual(["Pending"])
	})

	it("can be taken back as long as it has not left", async () => {
		const takeBack = presses.keep({ order: "SINV-1", rows: ["a"], status: "Ready" })
		expect(takeBack()).toBe(true)
		const orders = read(line("a"))
		await presses.settle(call, [orders])
		expect(states(orders)).toEqual(["Pending"])
		expect(call).not.toHaveBeenCalled()

		const tooLate = presses.keep({ order: "SINV-1", rows: ["a"], status: "Ready" })
		await presses.settle(call, [read(line("a"))])
		expect(tooLate()).toBe(false)
	})
})

describe("a tablet switched off and on in the cut", () => {
	it("still has the presses, for the person who made them, on that screen, and for one service", async () => {
		presses.keep({ order: "SINV-1", rows: ["a"], status: "Ready" })
		await vi.waitFor(() => expect(shelf.size).toBe(1))

		person.name = "somebody@else"
		const theirs = read(line("a"))
		await (await switchedOn()).settle(call, [theirs])
		expect(states(theirs)).toEqual(["Pending"])

		person.name = "tablet@site"
		const again = read(line("a"))
		await (await switchedOn()).settle(cut, [again])
		expect(states(again)).toEqual(["Ready"])

		const atThePass = read(line("a"))
		await (await switchedOn("runner")).settle(call, [atThePass])
		expect(states(atThePass)).toEqual(["Pending"])

		vi.setSystemTime(new Date("2026-12-24T18:30:00"))
		const evening = read(line("a"))
		await (await switchedOn()).settle(call, [evening])
		expect(states(evening)).toEqual(["Pending"])
	})
})

//// « Undo » stays on the screen for five seconds, and the network may be back within them
describe("a press taken back while the kept ones are leaving", () => {
	it("is the server's to put back once its request has gone", async () => {
		const takeBack = presses.keep({ order: "SINV-1", rows: ["a"], status: "Ready" })
		let answer
		call.mockImplementation(() => new Promise((resolve) => (answer = resolve)))

		const left = presses.settle(call, [read(line("a"))])
		expect(takeBack()).toBe(false)

		answer({ status: "success" })
		expect(await left).toBe(true)
		expect(call).toHaveBeenCalledTimes(1)
	})

	it("does not leave when it was still behind another one", async () => {
		presses.keep({ order: "SINV-1", rows: ["a"], status: "Ready" })
		const takeBack = presses.keep({ order: "SINV-1", rows: ["b"], status: "Ready" })
		call.mockImplementation(async () => {
			expect(takeBack()).toBe(true)
		})

		await presses.settle(call, [read(line("a"), line("b"))])

		expect(call.mock.calls.map(([, params]) => params.row)).toEqual(["a"])
	})

	it("can be taken back again when its request died with the network", async () => {
		const takeBack = presses.keep({ order: "SINV-1", rows: ["a"], status: "Ready" })
		call.mockImplementation(cut)
		await presses.settle(call, [read(line("a"))])
		expect(takeBack()).toBe(true)
	})
})

//// A dish goes through the steps its flow gives the station, then on to the next one (25.12.2026)
describe("a dish that goes from station to station in the cut", () => {
	const ways = {
		grill: { steps: ["Pending", "Marinating", "Grilling", "Ready"], next: "plate", next_label: "Plating" },
		plate: { steps: ["Pending", "Preparing", "Ready"], next: null },
	}
	const dish = (station, status, step = null) => ({ ...line("a", status), preparation_station: station, kds_step: step })
	const reading = (item, station) => ({ orders: [{ name: "SINV-1", items: [item], ways }], station })
	const press = (station, status, step) => presses.keep({ order: "SINV-1", rows: ["a"], status, step, from: { a: station } })
	const asked = () => call.mock.calls.map(([, { station, status, step }]) => [station, status, step])

	it("is done on the screen of the station that handed it on, and to do at the next one on the screen of them all", () => {
		press("grill", "Ready")
		const [all, grill] = [reading(dish("grill", "Preparing")), reading(dish("grill", "Preparing"), "grill")]
		presses.show([all, grill])

		expect(all.orders[0].items[0]).toMatchObject({ kds_status: "Pending", preparation_station: "plate" })
		expect(grill.orders[0].items[0]).toMatchObject({ kds_status: "Delivered", went_to: "plate" })
	})

	it("leaves with the step and the station it was pressed at", async () => {
		press("grill", "Preparing", "Grilling")
		await presses.settle(call, [reading(dish("grill", "Preparing", "Marinating"))])
		expect(call.mock.calls).toEqual([[MOVE, { invoice_name: "SINV-1", item_code: "ITEM-a", row: "a", status: "Preparing", station: "grill", step: "Grilling" }]])

		press("grill", "Preparing", "Grilling")
		expect(await presses.settle(call, [reading(dish("grill", "Preparing", "Grilling"))])).toBe(false)
	})

	it("leaves station by station when it was pressed at both, the last press of each", async () => {
		press("grill", "Preparing", "Marinating")
		press("grill", "Ready")
		press("plate", "Ready")
		const all = reading(dish("grill", "Pending"))
		await presses.settle(call, [all])

		expect(all.orders[0].items[0]).toMatchObject({ kds_status: "Ready", preparation_station: "plate" })
		expect(asked()).toEqual([
			["grill", "Ready", undefined],
			["plate", "Ready", undefined],
		])
	})

	//// The cook pressed at the plating, then looks at the grill again: there the dish is done, which says nothing of where it is
	it("leaves too when the screen now shows the station the dish came from", async () => {
		press("plate", "Ready")
		await presses.settle(call, [reading(dish("plate", "Pending")), reading({ ...dish("grill", "Delivered"), went_to: "plate" }, "grill")])
		expect(asked()).toEqual([["plate", "Ready", undefined]])
	})

	it("is left alone once it has gone on: what was pressed at the station it left says nothing of it", async () => {
		press("grill", "Ready")
		const all = reading(dish("plate", "Pending"))
		expect(await presses.settle(call, [all])).toBe(false)

		expect(all.orders[0].items[0]).toMatchObject({ kds_status: "Pending", preparation_station: "plate" })
		expect(call).not.toHaveBeenCalled()
	})
})

describe("what a runner carried in the cut", () => {
	it("leaves in one request for each order, with its lines", async () => {
		presses.keep({ order: "SINV-1", rows: ["a", "b"], status: "Delivered", carried: { a: 1, b: 2 } })

		const orders = read(line("a", "Ready"), line("b", "Preparing"))
		expect(await presses.settle(call, [orders])).toBe(true)

		expect(states(orders)).toEqual(["Delivered", "Delivered"])
		expect(call.mock.calls).toEqual([[CARRY, { invoice_name: "SINV-1", item_names: '["a","b"]' }]])
	})

	//// The site delivers all the units a line has at the pass: those cooked meanwhile are still to carry, and would have left the screen with the others
	it("does not take along the units that came to the pass meanwhile: the line comes back to him", async () => {
		presses.keep({ order: "SINV-1", rows: ["a", "b"], status: "Delivered", carried: { a: 4, b: 1 } })

		const orders = read({ ...line("a", "Preparing"), qty: 6 }, { ...line("b", "Ready"), qty: 1 })
		expect(await presses.settle(call, [orders])).toBe(true)

		expect(states(orders)).toEqual(["Preparing", "Delivered"])
		expect(call.mock.calls).toEqual([[CARRY, { invoice_name: "SINV-1", item_names: '["b"]' }]])
	})
})

describe("a tablet whose own store fails", () => {
	it("opens all the same, and keeps the presses while the page stays open", async () => {
		shelf.set("tablet@site\nkept presses\nkitchen", { words: "not what was written", at: Date.now() })
		const again = await switchedOn()
		again.keep({ order: "SINV-1", rows: ["a"], status: "Ready" })
		const orders = read(line("a"))
		expect(await again.settle(call, [orders])).toBe(true)
		expect(states(orders)).toEqual(["Ready"])
	})
})
