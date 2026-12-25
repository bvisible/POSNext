/**
 * //// Neoffice — added file (no upstream equivalent). A ticket goes through the steps its flow gives the station, then its dishes go on to the next station (asked on 21 and 22.12.2026: « de cette
 * //// dernière action, ça part sur un poste ; de ce poste, ça peut partir sur un autre »; built on 25.12). The main button says the step the press leads to, then where the dishes go; on the screen
 * //// of the station they are done, on the screen of every station they are to do at the next one.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())
const showError = vi.hoisted(() => vi.fn())
const keep = vi.hoisted(() => vi.fn())
vi.hoisted(() => {
	globalThis.__ = (text, replace) => (replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text)
})
vi.mock("frappe-ui", () => ({ createResource: vi.fn(), Button: { template: "<button><slot /></button>" } }))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError }) }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ runnerEnabled: true }) }))
vi.mock("@/composables/useKeptPresses", () => ({ useKeptPresses: () => ({ keep }) }))

const { default: KDSOrderCard } = await import("../KDSOrderCard.vue")
const undo = await import("@/composables/useUndoToast")

const ORDER = "pos_next.api.restaurant.update_kds_status"
const LINE = "pos_next.api.restaurant.update_item_kds_status"
const STATIONS = [
	{ name: "grill", station_name: "Grill", use_runner: 1, steps: ["Pending", "Preparing", "Ready"] },
	{ name: "plate", station_name: "Plating", use_runner: 1, steps: ["Pending", "Preparing", "Ready"] },
]
const WAYS = {
	grill: { steps: ["Pending", "Marinating", "Grilling", "Ready"], use_runner: 1, next: "plate", next_label: "Plating" },
	plate: { steps: ["Pending", "Preparing", "Ready"], use_runner: 1, next: null, next_label: null },
}
const dish = (n, kds_status, kds_step = null, extra = {}) => ({
	name: `ROW-${n}`,
	item_code: `ITEM-${n}`,
	item_name: `Dish ${n}`,
	qty: 1,
	kds_status,
	kds_step,
	kds_batch: 1,
	kds_ready_qty: 0,
	kds_delivered_qty: 0,
	preparation_station: "grill",
	station_name: "Grill",
	service_family: "Main",
	...extra,
})

let clock = 0
let order
let wrapper
function show(items, { station = "grill", ways = WAYS, ...props } = {}) {
	order = { name: "SINV-1", restaurant_table: "T4", table_display_name: "T4", kds_status: "Pending", creation: "2026-12-25 12:00:00", modified: "2026-12-25 12:00:00", items, ways }
	wrapper = mount(KDSOrderCard, {
		props: { order, stations: STATIONS, station, showStationBadge: !station, useRunner: true, ...props },
		attachTo: document.body,
		global: { mocks: { __: globalThis.__ } },
	})
}
const main = () => wrapper.find('[data-test="ticket-main"]')
const pause = () => (clock += 60_000)
async function press() {
	pause()
	await main().trigger("click")
	await settled()
}
const settled = () => new Promise((done) => setTimeout(done))
const states = () => order.items.map((item) => [item.preparation_station, item.kds_status, item.kds_step])
const lines = () => wrapper.findAll('[data-test="ticket-line"]')
const menu = () => wrapper.findAll('[data-test="ticket-line-menu"] button:not([data-test="menu-close"])')
async function openMenu(index = 0) {
	await lines()[index].trigger("click")
	return menu().map((button) => button.text())
}
const choose = async (word) => {
	await menu().find((button) => button.text() === word).trigger("click")
	await settled()
}

beforeEach(() => {
	vi.clearAllMocks()
	call.mockReset().mockResolvedValue({ status: "success" })
	undo.dismissUndo()
	pause()
	vi.spyOn(performance, "now").mockImplementation(() => clock)
	vi.spyOn(Event.prototype, "timeStamp", "get").mockImplementation(() => clock)
})
afterEach(() => {
	wrapper.unmount()
	vi.restoreAllMocks()
})

describe("the main button of a ticket whose station has steps", () => {
	it("says each step in its turn, then where the dishes go, and asks the server for that step at that station", async () => {
		show([dish(1, "Pending"), dish(2, "Pending")])
		const at = JSON.stringify({ "ROW-1": "grill", "ROW-2": "grill" })

		expect(main().text()).toBe("Marinating")
		await press()
		expect(call).toHaveBeenLastCalledWith(ORDER, { invoice_name: "SINV-1", status: "Preparing", step: "Marinating", station: "grill", at })

		expect(main().text()).toBe("Grilling")
		await press()
		expect(call).toHaveBeenLastCalledWith(ORDER, { invoice_name: "SINV-1", status: "Preparing", step: "Grilling", station: "grill", at })

		expect(main().text()).toBe("To Plating")
		await press()
		expect(call).toHaveBeenLastCalledWith(ORDER, { invoice_name: "SINV-1", status: "Ready", station: "grill", at })
	})

	it("leaves the dishes struck through where they were done, with the name of the station they went to", async () => {
		show([dish(1, "Preparing", "Grilling")])
		await press()

		expect(states()).toEqual([["grill", "Delivered", null]])
		expect(order.items[0].went_to).toBe("plate")
		expect(main().exists()).toBe(false)

		wrapper.unmount()
		show([dish(1, "Delivered", null, { went_to: "plate", went_to_name: "Plating" }), dish(2, "Preparing", "Marinating")])
		expect(lines()[1].get('[data-test="ticket-line-went"]').text()).toBe("→ Plating")
		expect(main().text()).toBe("Grilling")
	})

	it("sets them to do at the next station on the screen of every station, whose own steps follow", async () => {
		show([dish(1, "Preparing", "Grilling")], { station: null })
		await press()
		expect(call).toHaveBeenLastCalledWith(ORDER, { invoice_name: "SINV-1", status: "Ready", at: JSON.stringify({ "ROW-1": "grill" }) })

		expect(states()).toEqual([["plate", "Pending", null]])
		expect(main().text()).toBe("Start cooking")
		await press()
		expect(main().text()).toBe("Mark ready")
	})

	it("says where the dishes go at once when nothing stands between, without a runner in the restaurant either", async () => {
		show([dish(1, "Pending")], { ways: { grill: { ...WAYS.grill, steps: ["Pending", "Ready"] } }, useRunner: false })
		expect(main().text()).toBe("To Plating")
	})

	it("takes one tap for one step: the second of a double tap does not skip the next one", async () => {
		show([dish(1, "Pending")])
		pause()
		await main().trigger("click")
		await settled()
		clock += 250
		await main().trigger("click")
		await settled()

		expect(states()).toEqual([["grill", "Preparing", "Marinating"]])
		expect(call).toHaveBeenCalledTimes(1)
	})

	it("leaves its place to the next ticket when its dishes go on: the second of a double tap does not press that one", async () => {
		show([dish(1, "Preparing", "Grilling")])
		await press()
		expect(states()).toEqual([["grill", "Delivered", null]])

		wrapper.unmount()
		show([dish(9, "Pending")])
		order.name = "SINV-2"
		await main().trigger("click")
		await settled()
		expect(states()).toEqual([["grill", "Pending", null]])

		await press()
		expect(states()).toEqual([["grill", "Preparing", "Marinating"]])
	})

	it("tells on each dish the step it is at", () => {
		show([dish(1, "Preparing", "Marinating"), dish(2, "Preparing", "Grilling")])
		expect(wrapper.findAll('[data-test="ticket-line-state"]').map((pill) => pill.text())).toEqual(["Marinating", "Grilling"])
	})
})

describe("the menu of a dish", () => {
	it("offers the next step, where it goes, and the way back one step at a time", async () => {
		show([dish(1, "Preparing", "Marinating"), dish(2, "Preparing", "Grilling")])
		expect(await openMenu(0)).toEqual(["Grilling", "To Plating", "Undo start"])
		expect(await openMenu(1)).toEqual(["To Plating", "Back to Marinating"])
	})

	it("asks for a step back as a move taken back: a press never goes back along the steps", async () => {
		show([dish(1, "Preparing", "Grilling")])
		await openMenu()
		await choose("Back to Marinating")

		expect(states()).toEqual([["grill", "Preparing", "Marinating"]])
		expect(call).toHaveBeenCalledWith(LINE, {
			invoice_name: "SINV-1",
			item_code: "ITEM-1",
			row: "ROW-1",
			status: "Preparing",
			station: "grill",
			restore: JSON.stringify({ step: "Marinating" }),
		})
	})

	it("hands the plates of a line on together: no quantity to pick", async () => {
		show([dish(1, "Preparing", "Grilling", { qty: 3 })])
		await openMenu()
		expect(wrapper.find('[data-test="ticket-line-picker"]').exists()).toBe(false)
		await choose("To Plating")
		expect(call).toHaveBeenCalledWith(LINE, { invoice_name: "SINV-1", item_code: "ITEM-1", row: "ROW-1", status: "Ready", station: "grill" })
	})

	it("offers the same for a whole course", async () => {
		show([dish(1, "Preparing", "Marinating"), dish(2, "Pending")])
		await wrapper.get('[data-test="ticket-section"]').trigger("click")
		const buttons = wrapper.findAll('[data-test="section-menu"] button:not([data-test="menu-close"])')
		expect(buttons.map((button) => button.text())).toEqual(["Marinating", "To Plating"])

		await buttons[0].trigger("click")
		await settled()
		expect(states()).toEqual([
			["grill", "Preparing", "Marinating"],
			["grill", "Preparing", "Marinating"],
		])
		expect(call.mock.calls.map(([, params]) => [params.row, params.step, params.station])).toEqual([["ROW-2", "Marinating", "grill"]])
	})
})

describe("a dish handed on by mistake", () => {
	it("comes back from the next station to the step it had, for five seconds", async () => {
		show([dish(1, "Preparing", "Grilling")])
		await press()
		expect(undo.useUndoToast().offer.value.message).toBe("T4 · To Plating")

		call.mockClear()
		expect(await undo.undoNow()).toBe(true)
		expect(call).toHaveBeenCalledWith(LINE, {
			invoice_name: "SINV-1",
			item_code: "ITEM-1",
			row: "ROW-1",
			status: "Preparing",
			station: "grill",
			restore: JSON.stringify({ ready_qty: 0, delivered_qty: 0, step: "Grilling" }),
		})
	})

	it("stays there once that station has begun it, and the cook is told so in the words of the site", async () => {
		show([dish(1, "Preparing", "Grilling")])
		await press()
		call.mockRejectedValue(Object.assign(new Error("update_item_kds_status"), { exc_type: "ValidationError", messages: ["Plating has already begun this dish: it stays there."] }))
		await undo.undoNow()

		expect(showError).toHaveBeenCalledWith("Plating has already begun this dish: it stays there.")
	})
})

describe("a press the server refuses, or that nobody answers", () => {
	it("is put back whole: the station and the step", async () => {
		call.mockRejectedValue(Object.assign(new Error("Not permitted"), { exc_type: "PermissionError" }))
		show([dish(1, "Preparing", "Grilling")], { station: null })
		await press()

		expect(states()).toEqual([["grill", "Preparing", "Grilling"]])
		expect(order.items[0].station_name).toBe("Grill")
		expect(showError).toHaveBeenCalled()
	})

	it("is kept with its step and the station of each dish, and taken back whole", async () => {
		const takeBack = vi.fn(() => true)
		keep.mockReturnValue(takeBack)
		call.mockRejectedValue(new TypeError("Failed to fetch"))
		show([dish(1, "Preparing", "Marinating")])
		await press()
		expect(keep).toHaveBeenLastCalledWith({ order: "SINV-1", rows: ["ROW-1"], status: "Preparing", step: "Grilling", from: { "ROW-1": "grill" } })

		await press()
		expect(keep).toHaveBeenLastCalledWith({ order: "SINV-1", rows: ["ROW-1"], status: "Ready", step: undefined, from: { "ROW-1": "grill" } })
		expect(states()).toEqual([["grill", "Delivered", null]])

		await undo.undoNow()
		expect(states()).toEqual([["grill", "Preparing", "Grilling"]])
		expect(order.items[0].went_to).toBeUndefined()
		expect(showError).not.toHaveBeenCalled()
	})
})
