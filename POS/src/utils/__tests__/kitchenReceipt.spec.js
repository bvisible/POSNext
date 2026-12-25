//// Neoffice — added file (no upstream equivalent). What a kitchen screen tells the server about the lines it displays (NeoResto lot 1, Daniel, 15.12.2026): each line that
//// left for the kitchen, once; a call that failed is told again at the next reading; a line held back is not told.
import { describe, expect, it, vi } from "vitest"
import { createKitchenReceipt, linesToAcknowledge } from "../kitchenReceipt.js"

const order = (name, ...lines) => ({
	name,
	items: lines.map(([line, sentAt]) => ({ name: line, kds_sent_at: sentAt })),
})

describe("which lines are told", () => {
	it("those that left for the kitchen, not the ones held back, and not the ones already told", () => {
		const orders = [
			order("S1", ["a", "2026-12-15 19:00:00"], ["b", null]),
			order("S2", ["c", "2026-12-15 19:01:00"]),
		]

		expect(linesToAcknowledge(orders, new Set(["c"]))).toEqual(["a"])
	})

	it("copes with a reading that has no items, or no orders", () => {
		expect(linesToAcknowledge(null, new Set())).toEqual([])
		expect(
			linesToAcknowledge(
				[{ name: "S1" }, { name: "S2", items: null }],
				new Set(),
			),
		).toEqual([])
	})
})

//// Neoffice — a dish another station hands on has been shown by no screen of the one it reaches (25.12.2026)
describe("a dish that goes on to the next station", () => {
	const SENT = "2026-12-25 12:00:00.000000"
	const at = (station, arrived, extra = {}) => [{ name: "S1", items: [{ name: "a", kds_sent_at: SENT, preparation_station: station, arrived_at: arrived, ...extra }] }]

	it("is told again there, once; the station it left has nothing more to say of it", async () => {
		const call = vi.fn(async () => ({ stamped: 1 }))
		const receipt = createKitchenReceipt({ call, station: () => "" })
		await receipt.acknowledge(at("grill", SENT))
		await receipt.acknowledge(at("grill", SENT))
		await receipt.acknowledge(at("plate", "2026-12-25 12:09:00.000000"))
		await receipt.acknowledge(at("plate", "2026-12-25 12:09:00.000000"))
		await receipt.acknowledge(at("grill", "", { went_to: "plate" }))

		expect(call.mock.calls.map(([, params]) => params.rows)).toEqual([JSON.stringify(["a"]), JSON.stringify(["a"])])
	})
})

describe("the receipt of a screen", () => {
	const orders = [
		order("S1", ["a", "2026-12-15 19:00:00"], ["b", "2026-12-15 19:00:00"]),
	]

	it("names each line once, however many readings show it", async () => {
		const call = vi.fn(async () => ({ stamped: 2 }))
		const receipt = createKitchenReceipt({ call, station: () => "Grill" })

		await receipt.acknowledge(orders)
		await receipt.acknowledge(orders)
		await receipt.acknowledge(orders)

		expect(call).toHaveBeenCalledTimes(1)
		expect(call).toHaveBeenCalledWith(
			"pos_next.api.kitchen_events.acknowledge_kitchen_screen",
			{
				rows: JSON.stringify(["a", "b"]),
				station: "Grill",
			},
		)
	})

	it("names a line that arrives later, and only that one", async () => {
		const call = vi.fn(async () => ({ stamped: 1 }))
		const receipt = createKitchenReceipt({ call, station: () => "" })

		await receipt.acknowledge(orders)
		await receipt.acknowledge([
			...orders,
			order("S2", ["c", "2026-12-15 19:05:00"]),
		])

		expect(call).toHaveBeenCalledTimes(2)
		expect(call.mock.calls[1][1].rows).toBe(JSON.stringify(["c"]))
		// no station named: the screen shows them all
		expect(call.mock.calls[1][1].station).toBeUndefined()
	})

	it("does not count a call that failed as made: the next reading names the lines again", async () => {
		const call = vi
			.fn()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({ stamped: 2 })
		const receipt = createKitchenReceipt({ call, station: () => "" })

		await receipt.acknowledge(orders)
		await receipt.acknowledge(orders)
		await receipt.acknowledge(orders)

		expect(call).toHaveBeenCalledTimes(2)
	})

	it("asks nothing when there is nothing to tell, and never twice at once", async () => {
		let release
		const call = vi.fn(
			() =>
				new Promise((resolve) => {
					release = resolve
				}),
		)
		const receipt = createKitchenReceipt({ call, station: () => "" })

		await receipt.acknowledge([])
		expect(call).not.toHaveBeenCalled()

		const first = receipt.acknowledge(orders)
		await receipt.acknowledge(orders)
		expect(call).toHaveBeenCalledTimes(1)
		release({ stamped: 2 })
		await first
	})
})
