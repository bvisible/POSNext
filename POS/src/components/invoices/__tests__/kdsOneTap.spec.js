/**
 * //// Neoffice — added file (no upstream equivalent). A bar hands its drinks over in ONE tap, and the ticket goes (asked on 24.12.2026). A station whose steps go straight from "to do" to "ready" has a
 * //// main button that says the last word at once: "Livrer", or "C'est prêt" where a runner carries the dish on. The French comes from the real catalogue (pos_next/locale/fr.po).
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { mount } from "@vue/test-utils"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn(async () => ({ status: "success" })))
const restaurantStore = vi.hoisted(() => ({ runnerEnabled: false }))

vi.mock("frappe-ui", () => ({
	createResource: vi.fn(),
	Button: { props: ["variant"], template: '<button :data-variant="variant"><slot /></button>' },
}))
vi.mock("@/utils/offline/translationCache", () => ({ translationCache: {} }))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }) }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => restaurantStore }))

/** The French of the real catalogue, by msgid (`msgid:context` with one). */
function readCatalogue(file) {
	const messages = {}
	for (const block of readFileSync(file, "utf8").split(/\n\n+/)) {
		const field = (name) => {
			const found = block.match(new RegExp(`^${name} ((?:".*"\\n?)+)`, "m"))
			return found ? found[1].split("\n").map((line) => line.replace(/^"|"$/g, "")).join("").replace(/\\(["\\])/g, "$1") : ""
		}
		const [context, id, text] = [field("msgctxt"), field("msgid"), field("msgstr")]
		if (id && text) messages[context ? `${id}:${context}` : id] = text
	}
	return messages
}

let KDSOrderCard
let undo
let clock
let fingerAt = null
let opened = []
beforeAll(async () => {
	const { translate } = await import("@/utils/translation")
	globalThis.__ = translate
	window.translatedMessages = readCatalogue(path.resolve(__dirname, "../../../../../pos_next/locale/fr.po"))
	undo = await import("@/composables/useUndoToast")
	;({ default: KDSOrderCard } = await import("../KDSOrderCard.vue"))
})
beforeEach(() => {
	restaurantStore.runnerEnabled = false
	call.mockReset()
	call.mockResolvedValue({ status: "success" })
	undo.dismissUndo()
	window.innerWidth = 1280
	window.innerHeight = 800
	// A tablet's clock the test moves: every ticket is a long while after the one of the test before
	clock = (clock || 0) + 60_000
	vi.spyOn(performance, "now").mockImplementation(() => clock)
	// The finger comes down when the page hears of it, unless a test says otherwise
	vi.spyOn(Event.prototype, "timeStamp", "get").mockImplementation(() => fingerAt ?? clock)
	fingerAt = null
})
afterEach(() => {
	for (const wrapper of opened) wrapper.unmount()
	opened = []
	vi.restoreAllMocks()
})

const BAR = { name: "bar", station_name: "Bar", use_runner: 0, steps: ["Pending", "Ready"] }
const KITCHEN = { name: "kit", station_name: "Kitchen", use_runner: 0, steps: ["Pending", "Preparing", "Ready"] }
const drink = (index, status = "Pending", station = "bar", extra = {}) => ({
	name: `ROW-${index}`,
	item_code: `ITEM-${index}`,
	item_name: `Drink ${index}`,
	qty: 1,
	kds_status: status,
	kds_batch: 1,
	preparation_station: station,
	service_family: "Drink",
	...extra,
})
const ticket = (items, extra = {}) => ({
	name: "SINV-1",
	restaurant_table: "T4",
	table_display_name: "T4",
	kds_status: "Pending",
	creation: "2026-12-24 12:00:00",
	modified: "2026-12-24 12:00:00",
	items,
	...extra,
})
function show(order, props = {}) {
	const wrapper = mount(KDSOrderCard, {
		props: { order, stations: [BAR, KITCHEN], station: "bar", showStationBadge: false, useRunner: false, ...props },
		attachTo: document.body,
		global: { mocks: { __: globalThis.__ } },
	})
	opened.push(wrapper)
	return wrapper
}
const main = (wrapper) => wrapper.get('[data-test="ticket-main"]')
const pressed = () => call.mock.calls.filter(([method]) => method.endsWith("update_kds_status")).map(([, params]) => params)
const menuOf = async (wrapper) => {
	await wrapper.get('[data-test="ticket-line"]').trigger("click")
	return wrapper.findAll('[data-test="ticket-line-menu"] button:not([data-test="menu-close"])').map((button) => button.text())
}

describe("a ticket of a station that works in one tap", () => {
	it("says « Livrer » at once, as the ink button, and one press hands over the drinks of that station", async () => {
		const order = ticket([drink(1), drink(2)])
		const wrapper = show(order)

		expect(main(wrapper).text()).toBe("Livrer")
		expect(main(wrapper).attributes("data-variant")).toBe("solid")
		await main(wrapper).trigger("click")

		expect(pressed()).toEqual([{ invoice_name: "SINV-1", status: "Delivered", station: "bar" }])
		expect(order.items.map((item) => item.kds_status)).toEqual(["Delivered", "Delivered"])
	})

	it("can be taken back for five seconds, to where it was: still to do", async () => {
		const wrapper = show(ticket([drink(1)]))
		await main(wrapper).trigger("click")
		await vi.waitFor(() => expect(undo.useUndoToast().offer.value?.message).toContain("T4"))
		call.mockClear()
		await undo.undoNow()

		expect(call).toHaveBeenCalledWith("pos_next.api.restaurant.update_item_kds_status", expect.objectContaining({ status: "Pending" }))
	})

	it("says « C'est prêt » where a runner carries the drink on, and « Remettre » for a takeaway", () => {
		restaurantStore.runnerEnabled = true
		expect(main(show(ticket([drink(1)]), { useRunner: true })).text()).toBe("C'est prêt")
		restaurantStore.runnerEnabled = false
		expect(main(show(ticket([drink(1)], { is_takeaway: 1 }))).text()).toBe("Remettre")
	})

	it("offers no « En préparation » on a drink still to do: that step is not one of the station's", async () => {
		expect(await menuOf(show(ticket([drink(1)])))).toEqual(["Livrer"])
	})

	it("offers none on the head of a family either", async () => {
		const wrapper = show(ticket([drink(1), drink(2)]))
		await wrapper.get('[data-test="ticket-section"]').trigger("click")

		expect(wrapper.findAll('[data-test="section-menu"] button:not([data-test="menu-close"])').map((button) => button.text())).toEqual(["Livrer"])
	})
})

describe("a ticket that keeps its two taps", () => {
	it("is one of a station that prepares", async () => {
		const wrapper = show(ticket([drink(1, "Pending", "kit")]), { station: "kit" })

		expect(main(wrapper).text()).toBe("Commencer")
		expect(await menuOf(wrapper)).toContain("En préparation")
	})

	it("is one that mixes the bar and the kitchen, on a screen that shows every station", () => {
		expect(main(show(ticket([drink(1), drink(2, "Pending", "kit")]), { station: null })).text()).toBe("Commencer")
	})
})

describe("the second tap of a habit", () => {
	const twoTickets = () => [show(ticket([drink(1)])), show(ticket([drink(2)], { name: "SINV-2", table_display_name: "T5" }))]

	it("does not hand over the next ticket, which has just slid under the finger", async () => {
		const [first, next] = twoTickets()
		await main(first).trigger("click")
		clock += 250
		await main(next).trigger("click")

		expect(pressed().map((params) => params.invoice_name)).toEqual(["SINV-1"])
	})

	it("does not either when a busy tablet hears of it late: what counts is when the finger came down (25.12.2026)", async () => {
		const [first, next] = twoTickets()
		await main(first).trigger("click")
		fingerAt = clock + 250
		clock += 2000
		await main(next).trigger("click")

		expect(pressed().map((params) => params.invoice_name)).toEqual(["SINV-1"])
	})

	it("is a tap like another once the ticket had the time to be read", async () => {
		const [first, next] = twoTickets()
		await main(first).trigger("click")
		clock += 700
		await main(next).trigger("click")

		expect(pressed().map((params) => params.invoice_name)).toEqual(["SINV-1", "SINV-2"])
	})
})
