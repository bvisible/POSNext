/**
 * //// Neoffice — added file (no upstream equivalent). A service flow while it is drawn (asked on 22.12.2026: "I already have a flow, then all of a sudden I want to add something in the
 * //// middle: how does it go?"; built on 25.12): a station put after another, or between two, takes the way the dishes had; taken out again, it gives that way back.
 */
import { describe, expect, it } from "vitest"
import { draftOf, feedersOf, goOnTo, isChanged, isUnder, mayBeNext, mayTakeOver, moveStation, placed, problemOf, removeStation, sayReady } from "../serviceFlowDraft"

const USUAL = ["Pending", "Preparing", "Ready"]
const row = (station, ready = "Runner", via = null) => ({ station, ready, via, steps: USUAL })
const flowOf = (...stations) => ({ name: "F1", flow_name: "Service", is_default: 1, is_active: 1, stations })
const drawn = (...stations) => draftOf(flowOf(...stations))
const way = (draft) => draft.stations.map(({ station, ready, via }) => [station, ready, via].filter(Boolean).join(" "))
const station = (name, more = {}) => ({ name, label: name, type: "Other", active: 1, paper_only: 0, steps: ["Pending", "Ready"], ...more })
const PLATING = station("Plating")

describe("a station the dishes go on to", () => {
	it("stands right after the one that hands them on, and takes over the way they had", () => {
		const draft = drawn(row("Kitchen", "Pass", "The pass"), row("Bar", "Till"))
		goOnTo(draft, 0, PLATING)

		expect(way(draft)).toEqual(["Kitchen Station Plating", "Plating Pass The pass", "Bar Till"])
		expect(draft.stations[1].steps).toEqual(["Pending", "Ready"])
	})

	it("put between two, hands the dishes on to where they went", () => {
		const draft = drawn(row("Kitchen", "Station", "Check"), row("Check", "Till"), row("Bar"))
		goOnTo(draft, 0, PLATING)

		expect(way(draft)).toEqual(["Kitchen Station Plating", "Plating Station Check", "Check Till", "Bar Runner"])
	})

	it("that already has its place keeps its own way: a second station hands on to it", () => {
		const draft = drawn(row("Kitchen", "Station", "Plating"), row("Plating", "Till"), row("Grill"))
		goOnTo(draft, 2, PLATING)

		expect(way(draft)).toEqual(["Kitchen Station Plating", "Plating Till", "Grill Station Plating"])
		expect(feedersOf(draft, "Plating").map((one) => one.station)).toEqual(["Kitchen", "Grill"])
	})

	it("that has its place elsewhere comes between the two it is put between", () => {
		const draft = drawn(row("Plating", "Till"), row("Kitchen", "Station", "Check"), row("Check"))
		goOnTo(draft, 1, PLATING)

		expect(way(draft)).toEqual(["Kitchen Station Plating", "Plating Station Check", "Check Runner"])
	})

	it("taken out, gives its way back to those that handed their dishes on to it", () => {
		const draft = drawn(row("Kitchen", "Station", "Plating"), row("Plating", "Station", "Check"), row("Check", "Till"))
		removeStation(draft, 1)
		expect(way(draft)).toEqual(["Kitchen Station Check", "Check Till"])
		removeStation(draft, 1)
		expect(way(draft)).toEqual(["Kitchen Till"])
	})

	it("is left where it is when the dishes stop going on to it", () => {
		const draft = drawn(row("Kitchen", "Station", "Plating"), row("Plating", "Till"))
		sayReady(draft.stations[0], "Runner", [])
		expect(way(draft)).toEqual(["Kitchen Runner", "Plating Till"])
	})

	it("chosen, then left for a pass: the pass is a pass, never the station chosen before", () => {
		const draft = drawn(row("Kitchen", "Station", "Plating"), row("Plating"))
		sayReady(draft.stations[0], "Pass", [{ name: "The pass" }])
		expect(way(draft)[0]).toBe("Kitchen Pass The pass")
	})

	it("can be changed for another of the flow, or skipped, but never for one the dishes come from", () => {
		const draft = drawn(row("Kitchen", "Station", "Plating"), row("Plating", "Station", "Check"), row("Check"), row("Bar"))
		const stations = ["Kitchen", "Plating", "Check", "Bar", "Grill"].map((name) => station(name))
		const offered = (at) => mayBeNext(draft, at, stations).map(({ name }) => name)

		expect(offered(0)).toEqual(["Plating", "Check", "Bar"])
		expect(offered(1)).toEqual(["Check", "Bar"])
	})

	it("is never offered where the dishes could not go: itself, a pass, on paper, out of service, or one they come from", () => {
		const draft = drawn(row("Kitchen", "Station", "Plating"), row("Plating"), row("Bar"))
		const stations = [
			station("Kitchen"),
			PLATING,
			station("Bar"),
			station("Grill"),
			station("The pass", { type: "Pass" }),
			station("Pizza", { paper_only: 1 }),
			station("Terrace bar", { active: 0 }),
		]
		const offered = (at) => mayTakeOver(draft, at, stations).map(({ name }) => name)

		expect(offered(0)).toEqual(["Bar", "Grill"])
		expect(offered(1)).toEqual(["Bar", "Grill"])
		expect(offered(2)).toEqual(["Kitchen", "Plating", "Grill"])
	})

	it("a loop drawn by nobody does not turn for ever", () => {
		const draft = drawn(row("Kitchen", "Station", "Plating"), row("Plating", "Station", "Kitchen"))
		expect(mayTakeOver(draft, 0, [PLATING, station("Bar")]).map(({ name }) => name)).toEqual(["Bar"])
	})
})

describe("the order of the stations", () => {
	it("a station moves with those drawn under it, over the whole group beside it", () => {
		const draft = drawn(row("Kitchen", "Station", "Plating"), row("Plating"), row("Bar", "Till"), row("Grill"))
		expect([0, 1, 2, 3].map((at) => isUnder(draft, at))).toEqual([false, true, false, false])

		moveStation(draft, 0, 1)
		expect(draft.stations.map((one) => one.station)).toEqual(["Bar", "Kitchen", "Plating", "Grill"])
		moveStation(draft, 3, -1)
		expect(draft.stations.map((one) => one.station)).toEqual(["Bar", "Grill", "Kitchen", "Plating"])
		moveStation(draft, 0, -1)
		moveStation(draft, 2, 1)
		expect(draft.stations.map((one) => one.station)).toEqual(["Bar", "Grill", "Kitchen", "Plating"])
	})
})

describe("what the draft holds", () => {
	it("a step added is a change; the steps read are a copy of the server's", () => {
		const saved = flowOf(row("Kitchen"))
		const draft = draftOf(saved)
		expect(isChanged(draft, saved)).toBe(false)
		draft.stations[0].steps.splice(1, 0, "Check")
		expect(isChanged(draft, saved)).toBe(true)
		expect(saved.stations[0].steps).toEqual(USUAL)
	})

	it("an older server says no steps: none are made up, none are sent", () => {
		const saved = flowOf({ station: "Kitchen", ready: "Till", via: null })
		expect(draftOf(saved).stations).toEqual([{ station: "Kitchen", ready: "Till", via: null, steps: null }])
		expect(isChanged(draftOf(saved), saved)).toBe(false)
		expect(placed({ name: "Bar" })).toEqual({ station: "Bar", ready: "Runner", via: null, steps: null })
	})

	it("a station placed by hand is told ready as those around it: no runner comes into a restaurant that has none", () => {
		const ready = (...rows) => placed({ name: "Bar" }, rows).ready
		expect(ready(row("Kitchen", "Till"))).toBe("Till")
		expect(ready(row("Kitchen", "Station", "Plating"), row("Plating", "Till"))).toBe("Till")
		expect(ready(row("Kitchen", "Till"), row("Grill", "Pass", "Pass"))).toBe("Runner")
		expect(ready()).toBe("Runner")
	})

	it("a station that hands on to nobody is said before anything is sent", () => {
		expect(problemOf(drawn(row("Kitchen", "Station")))).toBe("next")
		expect(problemOf(drawn(row("Kitchen", "Station", "Plating"), row("Plating")))).toBe(null)
	})
})
