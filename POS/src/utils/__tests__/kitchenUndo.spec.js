/**
 * //// Neoffice — added file (no upstream equivalent). The five seconds in which a mis-tap on « Ready » or « Deliver » can be taken back (NeoResto lot 1, task 38a-2,
 * //// ruling 112): WHAT is put back, read without a screen. Each dish that moved goes back to the state it had, one call per item.
 */
import { describe, expect, it, vi } from "vitest"
import {
	dishesToPutBack,
	dishState,
	linesToMove,
	moveParams,
	putBack,
	putBackCalls,
	UNDOABLE_STATUSES,
} from "@/utils/kitchenUndo"

describe("the dishes to put back", () => {
	it("are the ones that moved, each in the state it had before", () => {
		const dishes = [
			{ item_code: "A", kds_status: "Ready" },
			{ item_code: "B", kds_status: "Ready" },
			{ item_code: "C", kds_status: "Ready" },
		]

		expect(
			dishesToPutBack([
				{
					invoice: "SINV-1",
					dishes,
					before: ["Preparing", "Ready", "Pending"],
				},
			]),
		).toEqual([
			{ invoice: "SINV-1", item_code: "A", status: "Preparing" },
			{ invoice: "SINV-1", item_code: "C", status: "Pending" },
		])
	})

	it("leave out a dish with no item code or no state before: there is nothing to say about it", () => {
		const dishes = [
			{ kds_status: "Ready" },
			{ item_code: "B", kds_status: "Ready" },
		]

		expect(
			dishesToPutBack([
				{ invoice: "SINV-1", dishes, before: ["Preparing", undefined] },
			]),
		).toEqual([])
	})

	it("put the lines of one item back together, to the state of the first: the server moves them together", () => {
		const dishes = [
			{ item_code: "A", kds_status: "Ready" },
			{ item_code: "A", kds_status: "Ready" },
		]

		expect(
			dishesToPutBack([
				{ invoice: "SINV-1", dishes, before: ["Preparing", "Pending"] },
			]),
		).toEqual([{ invoice: "SINV-1", item_code: "A", status: "Preparing" }])
	})

	it("keep an item of two invoices apart", () => {
		const moves = ["SINV-1", "SINV-2"].map((invoice) => ({
			invoice,
			dishes: [{ item_code: "A", kds_status: "Delivered" }],
			before: ["Ready"],
		}))

		expect(dishesToPutBack(moves).map((entry) => entry.invoice)).toEqual([
			"SINV-1",
			"SINV-2",
		])
	})

	it("say nothing when nothing is given", () => {
		expect(dishesToPutBack()).toEqual([])
		expect(dishesToPutBack([{ invoice: "SINV-1" }])).toEqual([])
	})
})

describe("the calls that put them back", () => {
	const entries = [
		{ invoice: "SINV-1", item_code: "A", status: "Preparing" },
		{ invoice: "SINV-1", item_code: "B", status: "Ready" },
	]

	it("are one per item, to update_item_kds_status, which moves back as well as forward", () => {
		expect(putBackCalls(entries)).toEqual([
			[
				"pos_next.api.restaurant.update_item_kds_status",
				{ invoice_name: "SINV-1", item_code: "A", status: "Preparing" },
			],
			[
				"pos_next.api.restaurant.update_item_kds_status",
				{ invoice_name: "SINV-1", item_code: "B", status: "Ready" },
			],
		])
	})

	it("are sent in order, and stop at the first refusal by throwing", async () => {
		const call = vi.fn(async (method, params) => {
			if (params.item_code === "A") throw new Error("refused")
		})

		await expect(putBack(call, entries)).rejects.toThrow("refused")
		expect(call).toHaveBeenCalledTimes(1)
	})
})

describe("what is worth an undo", () => {
	it("is a dish that became ready or delivered, not one that was started", () => {
		expect(UNDOABLE_STATUSES).toEqual(["Ready", "Delivered"])
	})
})


describe("a line cooked in part is put back exactly (kitchen test of 01.11)", () => {
	const six = (status, ready, delivered) => ({
		item_code: "SIX",
		kds_status: status,
		kds_ready_qty: ready,
		kds_delivered_qty: delivered,
	})

	it("says the state of a line: its status and its two counters", () => {
		expect(dishState(six("Preparing", 4, 1))).toEqual({
			kds_status: "Preparing",
			kds_ready_qty: 4,
			kds_delivered_qty: 1,
		})
		// A line with no counters (a screen of the old server) has the status only
		expect(dishState({ item_code: "A", kds_status: "Ready" })).toEqual({ kds_status: "Ready" })
		expect(dishState(undefined)).toEqual({})
	})

	it("names the counters the line had when the state before is a whole state", () => {
		expect(
			dishesToPutBack([
				{
					invoice: "SINV-1",
					dishes: [six("Ready", 6, 0)],
					before: [dishState(six("Preparing", 2, 0))],
				},
			]),
		).toEqual([
			{ invoice: "SINV-1", item_code: "SIX", status: "Preparing", ready_qty: 2, delivered_qty: 0 },
		])
	})

	it("puts back a move that changed the counters only: four of six made ready leave the line Preparing", () => {
		expect(
			dishesToPutBack([
				{
					invoice: "SINV-1",
					dishes: [six("Preparing", 5, 0)],
					before: [dishState(six("Preparing", 2, 0))],
				},
			]),
		).toEqual([
			{ invoice: "SINV-1", item_code: "SIX", status: "Preparing", ready_qty: 2, delivered_qty: 0 },
		])
	})

	it("puts back a delivery of the cooked units, which leaves the status as it is", () => {
		expect(
			dishesToPutBack([
				{
					invoice: "SINV-1",
					dishes: [six("Preparing", 4, 4)],
					before: [dishState(six("Preparing", 4, 0))],
				},
			]),
		).toEqual([
			{ invoice: "SINV-1", item_code: "SIX", status: "Preparing", ready_qty: 4, delivered_qty: 0 },
		])
	})

	it("leaves a line alone that is in the very state it was in", () => {
		expect(
			dishesToPutBack([
				{ invoice: "SINV-1", dishes: [six("Preparing", 4, 0)], before: [dishState(six("Preparing", 4, 0))] },
			]),
		).toEqual([])
	})

	it("still takes a plain status as the state before, with no counters to name", () => {
		expect(
			dishesToPutBack([{ invoice: "SINV-1", dishes: [six("Ready", 6, 0)], before: ["Preparing"] }]),
		).toEqual([{ invoice: "SINV-1", item_code: "SIX", status: "Preparing" }])
	})

	it("asks the server to restore the counters in the same call that puts the status back", () => {
		const entries = [
			{ invoice: "SINV-1", item_code: "SIX", status: "Preparing", ready_qty: 2, delivered_qty: 0 },
			{ invoice: "SINV-1", item_code: "B", status: "Ready" },
		]

		expect(putBackCalls(entries)).toEqual([
			[
				"pos_next.api.restaurant.update_item_kds_status",
				{
					invoice_name: "SINV-1",
					item_code: "SIX",
					status: "Preparing",
					restore: JSON.stringify({ ready_qty: 2, delivered_qty: 0 }),
				},
			],
			[
				"pos_next.api.restaurant.update_item_kds_status",
				{ invoice_name: "SINV-1", item_code: "B", status: "Ready" },
			],
		])
	})
})

//// Neoffice — a dish goes through the steps of a station, then on to the next one (25.12.2026): to a server that says the way of each order (`ways`), a move and its way back name the station the
//// dish was at and the step it had; to an older one they say what they always did
describe("a dish on its way from station to station", () => {
	const ways = { grill: { steps: ["Pending", "Marinating", "Grilling", "Ready"], next: "plate", next_label: "Plating" } }
	const atTheGrill = { name: "r1", item_code: "A", kds_status: "Preparing", kds_step: "Grilling", preparation_station: "grill", station_name: "Grill", kds_ready_qty: 0, kds_delivered_qty: 0 }
	const back = (after, order) => dishesToPutBack([{ invoice: "SINV-1", dishes: [after], before: [dishState(atTheGrill)], ...order }])

	it("has a state that says its step and its station, so that the screen can put it back whole", () => {
		const gone = { ...atTheGrill, kds_status: "Delivered", kds_step: null, went_to: "plate", went_to_name: "Plating" }
		expect(Object.assign(gone, dishState(atTheGrill))).toEqual(atTheGrill)
		const moved = { ...atTheGrill, kds_status: "Pending", kds_step: null, preparation_station: "plate", station_name: "Plating" }
		expect(Object.assign(moved, dishState(atTheGrill))).toEqual(atTheGrill)
	})

	it("is put back at the station it left, at the step it had there", () => {
		const entries = back({ ...atTheGrill, kds_status: "Delivered", kds_step: null, went_to: "plate" }, { ways })
		expect(entries).toEqual([{ invoice: "SINV-1", item_code: "A", row: "r1", status: "Preparing", ready_qty: 0, delivered_qty: 0, station: "grill", step: "Grilling" }])
		expect(putBackCalls(entries)[0][1]).toEqual({
			invoice_name: "SINV-1",
			item_code: "A",
			row: "r1",
			status: "Preparing",
			station: "grill",
			restore: JSON.stringify({ ready_qty: 0, delivered_qty: 0, step: "Grilling" }),
		})
	})

	it("has changed when only its step has, or only its station", () => {
		expect(back({ ...atTheGrill, kds_step: "Marinating" }, { ways })).toHaveLength(1)
		expect(back({ ...atTheGrill, preparation_station: "plate" }, { ways })).toHaveLength(1)
		expect(back({ ...atTheGrill }, { ways })).toEqual([])
	})

	it("asks for its way back with what it had even when it carries no counters: without them the server would take it for a press", () => {
		const [[, params]] = putBackCalls([{ invoice: "SINV-1", item_code: "A", row: "r1", status: "Pending", station: "grill" }])
		expect(params.restore).toBe("{}")
	})

	it("names the station the screen showed it at, and the step the press reaches", () => {
		const [target] = linesToMove([atTheGrill], { ways })
		expect(target).toEqual({ item_code: "A", row: "r1", station: "grill" })
		expect(moveParams("SINV-1", target, "Preparing", "Grilling")).toEqual({ invoice_name: "SINV-1", item_code: "A", row: "r1", status: "Preparing", station: "grill", step: "Grilling" })
	})

	it("says nothing of it to an older server", () => {
		expect(linesToMove([atTheGrill])).toEqual([{ item_code: "A", row: "r1" }])
		expect(putBackCalls(back({ ...atTheGrill, kds_status: "Ready" }, {}))[0][1]).toEqual({
			invoice_name: "SINV-1",
			item_code: "A",
			row: "r1",
			status: "Preparing",
			restore: JSON.stringify({ ready_qty: 0, delivered_qty: 0 }),
		})
	})
})

//// Neoffice — a line is named by its own id (maintenance#2075): two rounds of one dish have a state each
describe("a line that has its id", () => {
	it("is put back alone, by its id, apart from the other round of its dish", () => {
		const dishes = [
			{ name: "r1", item_code: "A", kds_status: "Ready" },
			{ name: "r2", item_code: "A", kds_status: "Ready" },
		]

		const entries = dishesToPutBack([{ invoice: "SINV-1", dishes, before: ["Preparing", "Pending"] }])

		expect(entries).toEqual([
			{ invoice: "SINV-1", item_code: "A", row: "r1", status: "Preparing" },
			{ invoice: "SINV-1", item_code: "A", row: "r2", status: "Pending" },
		])
		expect(putBackCalls(entries).map(([, params]) => params)).toEqual([
			{ invoice_name: "SINV-1", item_code: "A", status: "Preparing", row: "r1" },
			{ invoice_name: "SINV-1", item_code: "A", status: "Pending", row: "r2" },
		])
	})

	it("is moved by its id, one call per line; lines with no id, one call per dish", () => {
		expect(
			linesToMove([
				{ name: "r1", item_code: "A" },
				{ name: "r2", item_code: "A" },
				{ item_code: "B" },
				{ item_code: "B" },
				{},
			]),
		).toEqual([{ item_code: "A", row: "r1" }, { item_code: "A", row: "r2" }, { item_code: "B" }])
	})
})
