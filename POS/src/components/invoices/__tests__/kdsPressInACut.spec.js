/**
 * //// Neoffice — added file (no upstream equivalent). A ticket pressed while nobody answers (24.12.2026): it stays where the cook put it and nothing is said, the press waits on the tablet
 * //// (composables/useKeptPresses.js) and « Undo » takes it off. What the server refuses is put back and said, as before.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())
const showError = vi.hoisted(() => vi.fn())
const keep = vi.hoisted(() => vi.fn())
const takeBack = vi.hoisted(() => vi.fn())
vi.hoisted(() => {
	globalThis.__ = (text, replace) => (replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text)
})
vi.mock("frappe-ui", () => ({ createResource: vi.fn(), Button: { template: "<button><slot /></button>" } }))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError }) }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ runnerEnabled: false }) }))
vi.mock("@/composables/useKeptPresses", () => ({ useKeptPresses: (page) => ({ keep: (press) => keep(page, press) }) }))

const { default: KDSOrderCard } = await import("../KDSOrderCard.vue")
const undo = await import("@/composables/useUndoToast")

const KITCHEN = { name: "kit", station_name: "Kitchen", use_runner: 0, steps: ["Pending", "Preparing", "Ready"] }
const dish = (n, status, extra = {}) => ({ name: `ROW-${n}`, item_code: `ITEM-${n}`, item_name: `Dish ${n}`, qty: 1, kds_status: status, kds_batch: 1, preparation_station: "kit", service_family: "Main", ...extra })
let order
let wrapper
let clock = 0
function show(...items) {
	order = { name: "SINV-1", restaurant_table: "T4", table_display_name: "T4", kds_status: "Pending", creation: "2026-12-24 12:00:00", modified: "2026-12-24 12:00:00", items }
	wrapper = mount(KDSOrderCard, {
		props: { order, stations: [KITCHEN], station: "kit", showStationBadge: false, useRunner: false },
		attachTo: document.body,
		global: { mocks: { __: globalThis.__ } },
	})
}
const states = () => order.items.map((item) => item.kds_status)
const press = () => wrapper.get('[data-test="ticket-main"]').trigger("click")
const settled = () => vi.waitFor(() => expect(call).toHaveBeenCalled()).then(() => new Promise((done) => setTimeout(done)))

const cut = () => Promise.reject(new TypeError("Failed to fetch"))
beforeEach(() => {
	vi.clearAllMocks()
	call.mockImplementation(cut)
	keep.mockReturnValue(takeBack)
	takeBack.mockReturnValue(true)
	undo.dismissUndo()
	vi.spyOn(performance, "now").mockImplementation(() => (clock += 60_000))
	vi.spyOn(Event.prototype, "timeStamp", "get").mockImplementation(() => (clock += 60_000))
})
afterEach(() => {
	wrapper.unmount()
	vi.restoreAllMocks()
})

describe("a ticket pressed while nobody answers", () => {
	it("stays where the cook put it, and its lines wait on the tablet", async () => {
		show(dish(1, "Pending"), dish(2, "Pending"), dish(3, "Waiting"))
		await press()
		await settled()

		expect(states()).toEqual(["Preparing", "Preparing", "Waiting"])
		expect(keep.mock.calls).toEqual([["kitchen", { order: "SINV-1", rows: ["ROW-1", "ROW-2"], status: "Preparing" }]])
		expect(showError).not.toHaveBeenCalled()
	})

	it("offers « Undo » as with the network, which takes the press off the tablet and asks nobody", async () => {
		show(dish(1, "Preparing"))
		await press()
		await settled()
		expect(states()).toEqual(["Delivered"])
		expect(undo.useUndoToast().offer.value.message).toContain("T4")

		call.mockClear()
		expect(await undo.undoNow()).toBe(true)
		expect(takeBack).toHaveBeenCalled()
		expect(states()).toEqual(["Preparing"])
		expect(call).not.toHaveBeenCalled()
	})

	it("is put back at the server when the press has left meanwhile", async () => {
		show(dish(1, "Preparing"))
		await press()
		await settled()
		takeBack.mockReturnValue(false)
		call.mockReset().mockResolvedValue({ status: "success" })

		expect(await undo.undoNow()).toBe(true)
		expect(call.mock.calls.map(([, params]) => [params.row, params.status])).toEqual([["ROW-1", "Preparing"]])
	})

	it("goes for one dish, and for a whole course, pressed in their menu", async () => {
		show(dish(1, "Pending"), dish(2, "Pending"))
		await wrapper.get('[data-test="ticket-line"]').trigger("click")
		await wrapper.get('[data-test="ticket-line-menu"] button:not([data-test="menu-close"])').trigger("click")
		await settled()
		expect(states()).toEqual(["Preparing", "Pending"])
		expect(keep.mock.calls).toEqual([["kitchen", { order: "SINV-1", rows: ["ROW-1"], status: "Preparing" }]])
		expect(showError).not.toHaveBeenCalled()
	})
})

describe("what the server refuses", () => {
	it("is put back, and said", async () => {
		call.mockImplementation(async () => {
			throw Object.assign(new Error("Not permitted"), { exc_type: "PermissionError" })
		})
		show(dish(1, "Pending"))
		await press()
		await settled()

		expect(states()).toEqual(["Pending"])
		expect(keep).not.toHaveBeenCalled()
		expect(showError).toHaveBeenCalled()
	})
})
