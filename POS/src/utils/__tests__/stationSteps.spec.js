/**
 * //// Neoffice — added file (no upstream equivalent). A dish goes through the steps its flow gives the station where it is, then on to the next station (asked on 21 and 22.12.2026, built on
 * //// 25.12): what the main button says next, how far a dish is, and what a press makes of it on the screen at once. The place of a dish on its way is the server's rule: one table for both.
 */
import { readFileSync } from "node:fs"
import { beforeAll, describe, expect, it } from "vitest"

beforeAll(() => {
	globalThis.__ = (text, replace) => (replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text)
})

const { bring, handsOnTo, isBehind, linesAt, nextStep, placeOf, stationOf, stationsFor, stepBefore, stepWord, stepsOf } = await import("../stationSteps")

const { cases } = JSON.parse(readFileSync(new URL("../../../../pos_next/tests/station_way_cases.json", import.meta.url), "utf8"))

const KITCHEN = { name: "kit", station_name: "Kitchen", steps: ["Pending", "Preparing", "Ready"], use_runner: 1 }
const GRILL = { name: "grill", station_name: "Grill", steps: ["Pending", "Marinating", "Grilling", "Ready"], use_runner: 1, next: "plate", next_label: "Plating" }
const PLATING = { name: "plate", station_name: "Plating", steps: ["Pending", "Preparing", "Ready"], use_runner: 1 }
const BAR = { name: "bar", station_name: "Bar", steps: ["Pending", "Ready"], use_runner: 0 }
const STATIONS = [KITCHEN, GRILL, PLATING, BAR]
const dish = (kds_status, preparation_station = "kit", extra = {}) => ({ name: "ROW-1", item_code: "A", qty: 1, kds_status, preparation_station, ...extra })
const at = (step, station = "grill") => dish("Preparing", station, { kds_step: step })

describe("the place of a dish on the way of its station", () => {
	it.each(cases)("$name", ({ steps, status, step, place }) => {
		expect(placeOf({ kds_status: status, kds_step: step }, { steps })).toBe(place)
	})

	it("is the usual way where an older server does not say the steps", () => {
		expect(stepsOf(undefined)).toEqual(["Preparing"])
		expect(stepsOf({ name: "x" })).toEqual(["Preparing"])
		expect(placeOf(dish("Ready"), undefined)).toBe(2)
	})

	it("says whether a press still moves a dish: never backward, never one the waiter holds back", () => {
		expect(isBehind(at("Marinating"), { status: "Preparing", step: "Grilling" }, GRILL)).toBe(true)
		expect(isBehind(at("Grilling"), { status: "Preparing", step: "Marinating" }, GRILL)).toBe(false)
		expect(isBehind(at("Grilling"), { status: "Ready" }, GRILL)).toBe(true)
		expect(isBehind(dish("Waiting"), { status: "Ready" }, KITCHEN)).toBe(false)
		expect(isBehind(dish(undefined), { status: "Ready" }, KITCHEN)).toBe(false)
	})
})

describe("the stations as the flow of an order has them", () => {
	it("are the screen's, with what the flow of this order says of each", () => {
		const order = { ways: { kit: { steps: ["Pending", "Ready"], use_runner: 0, next: null, next_label: null } } }
		const [kitchen, grill] = stationsFor(order, STATIONS)
		expect(kitchen).toEqual({ ...KITCHEN, steps: ["Pending", "Ready"], use_runner: 0, next: null, next_label: null })
		expect(grill).toEqual(GRILL)
		expect(KITCHEN.steps).toHaveLength(3)
	})

	it("hold one the screen does not know, where a dish finishes", () => {
		const order = { ways: { gone: { steps: ["Pending", "Ready"], use_runner: 1 } } }
		expect(stationOf(dish("Pending", "gone"), stationsFor(order, STATIONS))).toEqual({ name: "gone", steps: ["Pending", "Ready"], use_runner: 1 })
	})

	//// It takes no step but the usual one: asked for another, it would answer « in preparation », and the button would ask for it for ever
	it("are the screen's for an order of an older server, with the two usual presses, or one", () => {
		expect(stationsFor({}, STATIONS).map((station) => [station.name, stepsOf(station)])).toEqual([
			["kit", ["Preparing"]],
			["grill", ["Preparing"]],
			["plate", ["Preparing"]],
			["bar", []],
		])
		expect(stationsFor(undefined, undefined)).toEqual([])
	})
})

describe("what the next press says", () => {
	it("is the first step for dishes nobody began, then each step after the other, then nothing: they are done", () => {
		expect(nextStep([dish("Pending", "grill"), dish("Pending", "grill")], STATIONS)).toEqual({ status: "Preparing", step: "Marinating" })
		expect(nextStep([at("Marinating")], STATIONS)).toEqual({ status: "Preparing", step: "Grilling" })
		expect(nextStep([at("Grilling")], STATIONS)).toBeNull()
	})

	it("does not name the usual step, which every server knows", () => {
		expect(nextStep([dish("Pending")], STATIONS)).toEqual({ status: "Preparing", step: undefined })
		expect(nextStep([dish("Preparing")], STATIONS)).toBeNull()
	})

	it("follows the least advanced of the dishes begun, and brings up the ones nobody began", () => {
		expect(nextStep([at("Marinating"), at("Grilling"), dish("Pending", "grill")], STATIONS).step).toBe("Grilling")
		expect(nextStep([at("Grilling"), dish("Pending", "grill")], STATIONS)).toBeNull()
	})

	it("is the last press beside a dish that is ready, as beside one at its last step", () => {
		expect(nextStep([dish("Ready"), dish("Pending")], STATIONS)).toBeNull()
	})

	//// The menu of a course offers what is left to begin, beside its last press: there the least advanced of ALL its dishes says it
	it("follows the least advanced of all the dishes, begun or not, for the menu of a course", () => {
		const all = { everyDish: true }
		expect(nextStep([at("Grilling"), dish("Pending", "grill")], STATIONS, all).step).toBe("Marinating")
		expect(nextStep([at("Grilling"), at("Marinating")], STATIONS, all).step).toBe("Grilling")
		expect(nextStep([dish("Preparing"), dish("Pending")], STATIONS, all)).toEqual({ status: "Preparing", step: undefined })
		expect(nextStep([dish("Preparing"), dish("Preparing")], STATIONS, all)).toBeNull()
		// The drink of a bar in one tap has no step to begin
		expect(nextStep([dish("Preparing"), dish("Pending", "bar")], STATIONS, all)).toBeNull()
		expect(nextStep([dish("Pending", "bar")], STATIONS, all)).toBeNull()
	})

	it("is nothing at a station in one tap, and where nothing is to cook", () => {
		expect(nextStep([dish("Pending", "bar")], STATIONS)).toBeNull()
		expect(nextStep([dish("Ready"), dish("Delivered"), dish("Waiting")], STATIONS)).toBeNull()
		expect(nextStep([], STATIONS)).toBeNull()
	})

	it("keeps the two usual presses for dishes of stations whose steps differ", () => {
		const mixed = [dish("Pending", "grill"), dish("Pending", "bar"), dish("Pending")]
		expect(nextStep(mixed, STATIONS)).toEqual({ status: "Preparing", step: undefined })
		expect(nextStep([at("Marinating"), dish("Pending", "bar")], STATIONS)).toBeNull()
	})

	it("says where the dishes go on to, when they all go there", () => {
		expect(handsOnTo([dish("Pending", "grill"), at("Grilling")], STATIONS)).toMatchObject({ next: "plate", next_label: "Plating" })
		expect(handsOnTo([dish("Pending", "grill"), dish("Pending", "bar")], STATIONS)).toBeNull()
		expect(handsOnTo([dish("Pending")], STATIONS)).toBeNull()
		expect(handsOnTo([dish("Delivered", "grill")], STATIONS)).toBeNull()
	})

	it("has a way back, one step at a time", () => {
		expect(stepBefore(at("Grilling"), STATIONS)).toEqual({ status: "Preparing", step: "Marinating" })
		expect(stepBefore(at("Marinating"), STATIONS)).toEqual({ status: "Pending" })
		expect(stepBefore(dish("Preparing"), STATIONS)).toEqual({ status: "Pending" })
	})

	it("writes the step of a dish in progress, when it has a name of its own", () => {
		expect(stepWord(at("Grilling"), STATIONS)).toBe("Grilling")
		expect(stepWord(at(null), STATIONS)).toBe("Marinating")
		expect(stepWord(dish("Preparing"), STATIONS)).toBe("")
		expect(stepWord(dish("Pending", "grill"), STATIONS)).toBe("")
	})
})

describe("what a press makes of a dish, on the screen at once", () => {
	const brought = (line, move, atOneStation = true) => {
		bring(line, move, STATIONS, atOneStation)
		return line
	}

	it("is the state, and the step when its station has it", () => {
		expect(brought(dish("Pending"), { status: "Preparing" })).toEqual(dish("Preparing"))
		expect(brought(dish("Pending", "grill"), { status: "Preparing", step: "Marinating" })).toEqual(at("Marinating"))
		expect(brought(dish("Pending"), { status: "Preparing", step: "Marinating" })).toEqual(dish("Preparing"))
		expect(brought(dish("Preparing", "kit", { kds_step: "Preparing" }), { status: "Ready" })).toEqual(dish("Ready", "kit", { kds_step: null }))
	})

	it("is back at its last step, called back to the stove", () => {
		expect(brought(dish("Ready", "grill"), { status: "Preparing" })).toEqual(at("Grilling"))
		expect(brought(dish("Ready", "bar", { kds_step: null }), { status: "Preparing" })).toEqual(dish("Preparing", "bar", { kds_step: null }))
	})

	it("says whether it went on to the next station", () => {
		expect(bring(at("Grilling"), { status: "Ready" }, STATIONS, true)).toBe(true)
		expect(bring(dish("Preparing"), { status: "Ready" }, STATIONS, true)).toBe(false)
	})

	it("is done at this station once handed on, and says where it went", () => {
		for (const status of ["Ready", "Delivered"])
			expect(brought(at("Grilling"), { status })).toEqual(dish("Delivered", "grill", { kds_step: null, went_to: "plate", went_to_name: "Plating" }))
	})

	it("is to do at the next one, on the screen of every station", () => {
		expect(brought(at("Grilling"), { status: "Ready" }, false)).toEqual(dish("Pending", "plate", { kds_step: null, station_name: "Plating" }))
	})

	it("is delivered where it stands when it was ready already", () => {
		expect(brought(dish("Ready", "grill"), { status: "Delivered" }, false)).toEqual(dish("Delivered", "grill"))
	})
})

describe("the dishes at a station, each counting from its arrival there", () => {
	const SENT = "2026-12-25 12:00:00.000000"
	const CAME = "2026-12-25 12:09:30.120000"
	const line = (extra = {}) => dish("Pending", "plate", { kds_sent_at: SENT, arrived_at: SENT, ...extra })

	it("are those the station has, as they are when the till sent them there", () => {
		const own = line()
		const order = { items: [own, dish("Pending", "kit")] }
		expect(linesAt(order, "plate")).toEqual([own])
		expect(linesAt(order, "")).toBe(order.items)
		expect(linesAt(undefined, "plate")).toEqual([])
	})

	it("count from the moment another station handed them on", () => {
		const [came] = linesAt({ items: [line({ arrived_at: CAME })] }, "plate")
		expect(came.kds_sent_at).toBe(CAME)
	})

	it("count from the room's call when it comes after, and from nothing before it", () => {
		const CALLED = "2026-12-25 12:20:00.000000"
		const ahead = (extra) => linesAt({ items: [line({ arrived_at: CAME, kds_ahead: 1, ...extra })] }, "plate")[0]
		expect(ahead({ kds_called_at: CALLED }).kds_called_at).toBe(CALLED)
		expect(ahead({ kds_called_at: SENT }).kds_called_at).toBe(CAME)
		expect(ahead({}).kds_called_at).toBeUndefined()
	})
})
