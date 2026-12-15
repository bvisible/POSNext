//// Neoffice — added file (no upstream equivalent). The kitchen's receipt on the till (NeoResto lot 1, Daniel, 15.12.2026): an order was sent, no kitchen screen has shown it
//// for longer than the server says, and the waiter is told where he works: a red « Not received » on the table, first of the list. A table every screen has shown, or on
//// a site where no screen is in use (the server says nothing waits), says nothing.
import { describe, expect, it } from "vitest"

globalThis.__ = (text, args) =>
	(args || []).reduce((out, arg, at) => out.replace(`{${at}}`, arg), text)

const { tablesOfTheService, kitchenUnseen, siteClock, ALL_ROOMS } =
	await import("../tablesOfTheService.js")

const ROOM = { name: "r00m1h4sh", area_name: "Salle 1" }
const SITE = "Europe/Zurich"
const WALL = Date.UTC(2026, 9, 31, 19, 58, 0)
const NOW = new Date(WALL - 60 * 60000)
const pad = (n) => String(n).padStart(2, "0")
const serverText = (wall) => {
	const at = new Date(wall)
	return `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())} ${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}:${pad(at.getUTCSeconds())}.123456`
}
// the site's clock as the plan and the list read it: its wall clock written as UTC fields
const WALL_NOW = siteClock(SITE, NOW).wall

// an occupied table whose order left `secondsAgo` seconds ago and that no screen has shown (the server's `kitchen_unseen_since`), or whose lines were all shown (null)
function occupied(
	name,
	label,
	minutesAgo,
	{ unseenSecondsAgo = null, after = 45 } = {},
) {
	return {
		name,
		table_name: label,
		area: ROOM.name,
		status: "Occupied",
		waiting_items_count: 0,
		qr_waiting_count: 0,
		order_summary: {
			item_count: 2,
			opened_at: serverText(WALL_NOW - minutesAgo * 60000),
			opened_by: "LM",
			kds_status: "Pending",
			grand_total: 30,
			kitchen_unseen_since:
				unseenSecondsAgo === null
					? null
					: serverText(WALL_NOW - unseenSecondsAgo * 1000),
			kitchen_unseen_after: after,
		},
	}
}
const list = (tables, runnerOrders = []) =>
	tablesOfTheService({
		tables,
		areas: [ROOM],
		runnerOrders,
		reservations: [],
		now: NOW,
		timezone: SITE,
		room: ALL_ROOMS,
	})

describe("a table whose order the kitchen has not received", () => {
	it("waits the delay the restaurant chose, not a fixed one", () => {
		const waited = (after) =>
			list([occupied("t1", "Table 1", 5, { unseenSecondsAgo: 100, after })])
				.busy[0].badge

		expect(waited(120)).not.toEqual({ text: "Not received", tone: "unseen" })
		expect(waited(90)).toEqual({ text: "Not received", tone: "unseen" })
	})

	it("is never told when the restaurant switched the mark off (0 seconds)", () => {
		const entry = list([
			occupied("t1", "Table 1", 5, { unseenSecondsAgo: 900, after: 0 }),
		]).busy[0]

		expect(entry.tier).not.toBe("unseen")
		expect(entry.badge?.tone).not.toBe("unseen")
	})

	it("is told as « Not received » once the server's delay is over", () => {
		const entries = list([
			occupied("t1", "Table 1", 5, { unseenSecondsAgo: 50 }),
		]).busy

		expect(entries[0].badge).toEqual({ text: "Not received", tone: "unseen" })
		expect(entries[0].tier).toBe("unseen")
	})

	it("says nothing before the delay is over: a screen reads every 15 s, an order is not lost for being sent 20 s ago", () => {
		const entries = list([
			occupied("t1", "Table 1", 5, { unseenSecondsAgo: 20 }),
		]).busy

		expect(entries[0].tier).toBe("occupied")
		expect(entries[0].badge.tone).toBe("neutral")
	})

	it("says nothing where the server says nothing waits (every line shown, or no screen in use)", () => {
		const entries = list([occupied("t1", "Table 1", 5)]).busy

		expect(entries[0].tier).toBe("occupied")
	})

	it("comes first of the list, before dishes ready at the pass and the table seated longest", () => {
		const entries = list(
			[
				occupied("t1", "Table 1", 90),
				occupied("t2", "Table 2", 10),
				occupied("t3", "Table 3", 5, { unseenSecondsAgo: 120 }),
			],
			[
				{
					name: "SINV-t2",
					restaurant_table: "t2",
					items: [{ name: "l0", station_type: "Kitchen" }],
				},
			],
		).busy

		expect(entries.map((entry) => entry.title)).toEqual([
			"Table 3",
			"Table 2",
			"Table 1",
		])
	})

	it("keeps its QR button: the table is still occupied", () => {
		const [entry] = list([
			occupied("t1", "Table 1", 5, { unseenSecondsAgo: 120 }),
		]).busy

		expect(entry.qr).toBe(true)
	})
})

describe("kitchenUnseen: the one rule the list and the plan share", () => {
	it("is false without the server's two words", () => {
		for (const order of [
			null,
			undefined,
			{},
			{ kitchen_unseen_since: null, kitchen_unseen_after: 45 },
			{ kitchen_unseen_since: serverText(WALL_NOW) },
		]) {
			expect(kitchenUnseen(order, WALL_NOW)).toBe(false)
		}
	})

	it("is true just after the delay and false just before it", () => {
		const order = (secondsAgo) => ({
			kitchen_unseen_since: serverText(WALL_NOW - secondsAgo * 1000),
			kitchen_unseen_after: 45,
		})

		expect(kitchenUnseen(order(44), WALL_NOW)).toBe(false)
		expect(kitchenUnseen(order(46), WALL_NOW)).toBe(true)
	})

	it("does not throw on a clock that is not a number", () => {
		expect(
			kitchenUnseen(
				{
					kitchen_unseen_since: serverText(WALL_NOW - 99000),
					kitchen_unseen_after: 45,
				},
				Number.NaN,
			),
		).toBe(false)
	})
})
