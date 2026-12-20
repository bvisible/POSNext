//// Neoffice — added file (no upstream equivalent). The routing rule of a dish by the area of its table.
import { describe, expect, it } from "vitest"
import { routeDish } from "../stationRouting"

const down = { station: "kitchen-down", areas: ["ground"] }
const up = { station: "kitchen-up", areas: ["upstairs"] }
const all = { station: "kitchen-all", areas: [] }

describe("routeDish", () => {
	it("says no_station when no station prepares the dish", () => {
		expect(routeDish([], "ground")).toEqual({ station: null, status: "no_station" })
	})
	it("serves every area from a station that names none", () => {
		expect(routeDish([all], "ground").station).toBe(all)
		expect(routeDish([all], null).station).toBe(all)
	})
	it("sends the dish to the kitchen of its area", () => {
		expect(routeDish([down, up], "upstairs").station).toBe(up)
		expect(routeDish([down, up], "ground").station).toBe(down)
	})
	it("prefers a station that names the area over one that serves all", () => {
		expect(routeDish([all, up], "upstairs").station).toBe(up)
	})
	it("reports a dish that no station serves for its area as unrouted", () => {
		expect(routeDish([down], "terrace")).toEqual({ station: null, status: "unrouted" })
	})
	it("takes the first station when the dish has no table", () => {
		expect(routeDish([down, up], null).station).toBe(down)
	})
})
