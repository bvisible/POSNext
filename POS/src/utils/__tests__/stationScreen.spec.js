import { describe, expect, it } from "vitest"
import { OPENING_ON_THE_TILL, OPENING_SEPARATE, opensOnTheTill } from "../stationScreen"

describe("where the screen of a station opens", () => {
	it("opens on the till when the station says so", () => {
		expect(opensOnTheTill({ screen_opening: OPENING_ON_THE_TILL })).toBe(true)
	})

	it("opens as a screen of its own when the station says so", () => {
		expect(opensOnTheTill({ screen_opening: OPENING_SEPARATE })).toBe(false)
	})

	it("opens on the till by default: a site that has not migrated, an old station, no station", () => {
		expect(opensOnTheTill({})).toBe(true)
		expect(opensOnTheTill({ screen_opening: null })).toBe(true)
		expect(opensOnTheTill({ screen_opening: "" })).toBe(true)
		expect(opensOnTheTill(undefined)).toBe(true)
	})
})
