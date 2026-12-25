//// Neoffice — added file (no upstream equivalent). The flow an order takes and the station of a dish in it: the very cases of the server's rule (test_the_named_service_flows.py).
import { describe, expect, it } from "vitest"
import { chooseFlow, orderPlace, placeDish } from "../stationRouting"

const flow = (name, more = {}) => ({ name, is_default: 0, is_active: 1, order_type: "Any", tills: [], areas: [], stations: [], default_station: null, ...more })
const SERVICE = flow("Service", { is_default: 1 })
const taken = (flows, order) => chooseFlow(flows, order)?.name ?? null

describe("which flow an order takes", () => {
	it("the default takes what no other flow takes", () => {
		const flows = [SERVICE, flow("Terrace", { areas: ["terrace"] })]
		expect(taken(flows, { area: "hall" })).toBe("Service")
		expect(taken(flows, {})).toBe("Service")
		expect(taken(flows, { area: "terrace" })).toBe("Terrace")
	})
	it("takeaway and on site are told apart", () => {
		const flows = [SERVICE, flow("Away", { order_type: "Takeaway" }), flow("Here", { order_type: "On site" })]
		expect(taken(flows, { takeaway: true })).toBe("Away")
		expect(taken(flows, { takeaway: false })).toBe("Here")
	})
	it("the flow that names the most wins, then the oldest", () => {
		const flows = [
			SERVICE,
			flow("Bar till", { tills: ["bar"] }),
			flow("Terrace", { areas: ["terrace"] }),
			flow("Bar till on the terrace", { tills: ["bar"], areas: ["terrace"] }),
		]
		expect(taken(flows, { till: "bar", area: "terrace" })).toBe("Bar till on the terrace")
		expect(taken(flows.slice(0, 3), { till: "bar", area: "terrace" })).toBe("Bar till")
	})
	it("a flow put aside takes nothing, and a restaurant with no flow has none", () => {
		expect(taken([SERVICE, flow("Brunch", { is_active: 0, areas: ["hall"] })], { area: "hall" })).toBe("Service")
		expect(taken([], {})).toBeNull()
	})
	it("the order in the cart says its room and whether it is taken away", () => {
		expect(orderPlace({ restaurantTable: { area: "hall" }, isTakeaway: false })).toEqual({ area: "hall", takeaway: false, counter: false })
		expect(orderPlace({ restaurantTable: null, isTakeaway: true })).toEqual({ area: null, takeaway: true, counter: false })
	})
	it("and whether it is typed at a counter: a table of direct service", () => {
		expect(orderPlace({ restaurantTable: { area: "hall", direct_service: 1 }, isTakeaway: false })).toEqual({ area: "hall", takeaway: false, counter: true })
	})
})

describe("who prepares a dish in a flow", () => {
	const active = ["kitchen", "bar", "grill"]
	const of = (...names) => ({ stations: names.map((station) => ({ station })) })
	const at = (drawn, stations) => {
		const found = placeDish(drawn, { active, ...stations })
		return [found.station, found.status]
	}
	it("the first station of the flow that prepares it", () => {
		const byGroup = ["kitchen", "grill"]
		expect(at(flow("A", of("grill", "kitchen")), { byGroup })).toEqual(["grill", "routed"])
		expect(at(flow("B", of("kitchen", "grill")), { byGroup })).toEqual(["kitchen", "routed"])
	})
	it("a station that names the dish beats one that names its family", () => {
		expect(at(flow("A", of("kitchen", "grill")), { byItem: ["grill"], byGroup: ["kitchen"] })).toEqual(["grill", "routed"])
	})
	it("what nobody prepares goes to the station the flow says, else is served as it is", () => {
		expect(at(flow("A", { ...of("kitchen", "bar"), default_station: "bar" }), {})).toEqual(["bar", "routed"])
		expect(at(flow("A", of("kitchen", "bar")), {})).toEqual([null, "no_station"])
	})
	it("a dish only another flow prepares is said, not lost", () => {
		expect(at(flow("A", of("bar")), { byGroup: ["kitchen"] })).toEqual([null, "unrouted"])
	})
	it("a self-service prepares nothing, and a station out of service receives nothing", () => {
		expect(at(flow("A"), { byGroup: ["kitchen"] })).toEqual([null, "no_station"])
		expect(at(flow("A", of("grill", "kitchen")), { byGroup: ["grill", "kitchen"], active: ["kitchen", "bar"] })).toEqual(["kitchen", "routed"])
	})
	it("at the counter a station whose box is ticked does not see its dishes", () => {
		const bar = { station: "bar", served_at_counter: 1 }
		const drawn = flow("A", { stations: [{ station: "kitchen" }, bar], default_station: "bar" })
		expect(at(drawn, { byGroup: ["bar"], counter: true })).toEqual([null, "served"])
		expect(at(drawn, { byGroup: ["kitchen"], counter: true })).toEqual(["kitchen", "routed"])
		expect(at(drawn, { counter: true })).toEqual([null, "served"])
		expect(at(drawn, { byGroup: ["bar"] })).toEqual(["bar", "routed"])
		expect(at(flow("B", of("kitchen", "bar")), { byGroup: ["bar"], counter: true })).toEqual(["bar", "routed"])
	})
	it("a restaurant with no flow sends a dish to the oldest station that prepares it", () => {
		expect(at(null, { byGroup: ["bar", "grill"] })).toEqual(["bar", "routed"])
		expect(at(null, {})).toEqual([null, "no_station"])
	})
})
