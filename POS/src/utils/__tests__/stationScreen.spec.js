//// Neoffice — added file (no upstream equivalent). Where a station's screen opens, when its chip blinks and what waits at each station (Daniel, 17.12.2026).
import { describe, expect, it } from "vitest"
import { kitchenStatusOf } from "../kitchenBands"
import { OPENING_ON_THE_TILL, OPENING_SEPARATE, blinksWhenSomethingWaits, onATouchScreen, opensOnTheTill, screenOpensHere, ticketsWaitingByStation } from "../stationScreen"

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

describe("when the chip of a station blinks", () => {
	it("blinks by default for a station that opens on the till", () => {
		expect(blinksWhenSomethingWaits({})).toBe(true)
		expect(blinksWhenSomethingWaits({ screen_opening: OPENING_ON_THE_TILL, chip_blinks: 1 })).toBe(true)
	})

	it("stays still when the station says so", () => {
		expect(blinksWhenSomethingWaits({ chip_blinks: 0 })).toBe(false)
		expect(blinksWhenSomethingWaits({ chip_blinks: "0" })).toBe(false)
	})

	it("stays still for a station with a screen of its own, which is watched there, and for one that works on paper", () => {
		expect(blinksWhenSomethingWaits({ screen_opening: OPENING_SEPARATE, chip_blinks: 1 })).toBe(false)
		expect(blinksWhenSomethingWaits({ paper_only: 1 })).toBe(false)
		expect(blinksWhenSomethingWaits(null)).toBe(false)
	})
})

describe("the tickets waiting at each station", () => {
	const order = (name, items) => ({ name, items })
	const dish = (station, kds_status) => ({ preparation_station: station, kds_status })

	it("counts the tickets none of whose dishes for the station has begun", () => {
		const orders = [
			order("A", [dish("BAR", "Pending"), dish("KIT", "Preparing")]),
			order("B", [dish("BAR", "Pending")]),
			order("C", [dish("BAR", "Preparing")]),
			order("D", [dish("KIT", "Pending")]),
		]

		expect(ticketsWaitingByStation(orders, ["BAR", "KIT"], kitchenStatusOf)).toEqual({ BAR: 2, KIT: 1 })
	})

	it("counts a ticket once, whatever the number of its dishes, and not at a station it has no dish for", () => {
		const orders = [order("A", [dish("BAR", "Pending"), dish("BAR", "Pending"), dish("BAR", "Pending")])]

		expect(ticketsWaitingByStation(orders, ["BAR", "KIT"], kitchenStatusOf)).toEqual({ BAR: 1, KIT: 0 })
	})

	it("says 0 for every station when nothing was read", () => {
		expect(ticketsWaitingByStation(undefined, ["BAR"], kitchenStatusOf)).toEqual({ BAR: 0 })
		expect(ticketsWaitingByStation([], [], kitchenStatusOf)).toEqual({})
	})

	it("does not count a ticket whose dishes of the station are delivered", () => {
		const orders = [order("A", [dish("BAR", "Delivered")])]

		expect(ticketsWaitingByStation(orders, ["BAR"], kitchenStatusOf)).toEqual({ BAR: 0 })
	})
})

//// Neoffice — the till says where its stations' screens open, and « Automatic » follows the device (Daniel, 20.12.2026): a tablet or the installed app has no tab to
//// open, a computer has tabs.
describe("where a station screen opens from this till", () => {
	const onTheTill = { screen_opening: OPENING_ON_THE_TILL }
	const separate = { screen_opening: OPENING_SEPARATE }

	it("follows the device when the till says Automatic: a panel on a tablet, a tab on a computer", () => {
		expect(screenOpensHere(onTheTill, "Automatic", true)).toBe(true)
		expect(screenOpensHere(onTheTill, "Automatic", false)).toBe(false)
	})

	it("forces the panel or the tab whatever the device is, when the till says so", () => {
		expect(screenOpensHere(onTheTill, "On the till", false)).toBe(true)
		expect(screenOpensHere(onTheTill, "In a tab", true)).toBe(false)
	})

	it("leaves a station with a screen of its own in a tab, whatever the till says", () => {
		expect(screenOpensHere(separate, "On the till", true)).toBe(false)
		expect(screenOpensHere(separate, "Automatic", true)).toBe(false)
	})

	it("keeps the panel while the till says nothing (a site that has not migrated yet)", () => {
		expect(screenOpensHere(onTheTill, undefined, false)).toBe(true)
		expect(screenOpensHere(onTheTill, "", false)).toBe(true)
	})

	it("takes a touch screen or the installed app for a tablet, and a mouse for a computer", () => {
		const win = (coarse, standalone) => ({
			matchMedia: (q) => ({ matches: q.includes("coarse") ? coarse : standalone }),
			navigator: {},
		})
		expect(onATouchScreen(win(true, false))).toBe(true)
		expect(onATouchScreen(win(false, true))).toBe(true)
		expect(onATouchScreen(win(false, false))).toBe(false)
		expect(onATouchScreen({ navigator: {} })).toBe(false)
	})
})
