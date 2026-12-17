/**
 * //// Neoffice — added file (no upstream equivalent). The preparation screen as a PANEL over the till (`embedded`, Daniel, 17.12.2026): it reads the station and the restaurant it was
 * //// given, not the till's address; it fills its layer, not the window; it has no switch to the other screens and leaves the tab's title alone; its exit is the ink « Close ».
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())
const restaurantStore = vi.hoisted(() => ({
	tillRestaurant: "The Bistro",
	runnerEnabled: true,
}))

vi.hoisted(() => {
	globalThis.__ = (text, replace) =>
		replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text
})

vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
}))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }),
}))
vi.mock("@/stores/restaurant", () => ({
	useRestaurantStore: () => restaurantStore,
}))
vi.mock("@/socket", () => ({ initSocket: () => null }))

const { default: KDS } = await import("../KDS.vue")


function serve() {
	call.mockReset()
	call.mockImplementation(async (method) => {
		if (method.endsWith("get_kds_orders")) return []
		if (method.endsWith("get_tables")) return { areas: [], tables: [], stations: [] }
		if (method.endsWith("get_preparation_stations"))
			return [{ name: "PS-BAR", station_name: "Bar", restaurant: "The Bistro", color: "#2C4FA8" }, { name: "PS-KIT", station_name: "Kitchen", restaurant: "The Bistro" }]
		return []
	})
}

let opened = []
async function open(props, url = "/pos") {
	window.history.replaceState({}, "", url)
	const wrapper = mount(KDS, { props, global: { mocks: { __: globalThis.__ } }, attachTo: document.body })
	opened.push(wrapper)
	await flushPromises()
	return wrapper
}
beforeEach(() => {
	opened = []
	localStorage.clear()
	document.title = "Till"
	serve()
})
afterEach(() => {
	opened.forEach((wrapper) => wrapper.unmount())
	vi.restoreAllMocks()
})

const askedFor = (suffix) => call.mock.calls.filter(([method]) => method.endsWith(suffix))

describe("the preparation screen as a panel over the till", () => {
	it("reads the station and the restaurant it was given, whatever the till's address says", async () => {
		await open({ embedded: true, station: "PS-BAR", restaurant: "The Bistro" }, "/pos?station=PS-KIT&restaurant=Other")

		expect(askedFor("get_preparation_stations")[0][1]).toMatchObject({ restaurant: "The Bistro", station: "PS-BAR" })
		const orders = askedFor("get_kds_orders").map(([, args]) => args)
		expect(orders.some((args) => args.station === "PS-BAR")).toBe(true)
		expect(orders.some((args) => args.station === "PS-KIT")).toBe(false)
	})

	it("fills its layer and not the window", async () => {
		const wrapper = await open({ embedded: true, station: "PS-BAR", restaurant: "The Bistro" })
		const classes = wrapper.get('[data-test="kitchen-screen"]').classes()

		expect(classes).toContain("h-full")
		expect(classes).not.toContain("h-screen")
	})

	it("ends its bar with the ink « Close » that asks to close, instead of the arrow back to the till", async () => {
		const wrapper = await open({ embedded: true, station: "PS-BAR", restaurant: "The Bistro" })

		expect(wrapper.find('[data-test="back-to-pos"]').exists()).toBe(false)
		const close = wrapper.get('[data-test="close-panel"]')
		expect(close.text()).toContain("Close")

		await close.trigger("click")
		expect(wrapper.emitted("close")).toHaveLength(1)
	})

	it("has no switch to the other screens, and leaves the tab's title to the till", async () => {
		const wrapper = await open({ embedded: true, station: "PS-BAR", restaurant: "The Bistro" })

		expect(wrapper.find('[role="radiogroup"], [data-test="screen-switch"]').exists()).toBe(false)
		expect(wrapper.text()).not.toContain("Runner")
		expect(document.title).toBe("Till")
	})

	it("still lets its user choose another station on its own line", async () => {
		const wrapper = await open({ embedded: true, station: "PS-BAR", restaurant: "The Bistro" })

		expect(wrapper.text()).toContain("Kitchen")
	})

	it("is the same page as before when it is not a panel: the address names the station, the arrow goes back to the till", async () => {
		const wrapper = await open({}, "/pos/kds?station=PS-KIT&restaurant=The%20Bistro")

		expect(askedFor("get_preparation_stations")[0][1]).toMatchObject({ station: "PS-KIT" })
		expect(wrapper.find('[data-test="back-to-pos"]').exists()).toBe(true)
		expect(wrapper.find('[data-test="close-panel"]').exists()).toBe(false)
		expect(wrapper.get('[data-test="kitchen-screen"]').classes()).toContain("h-screen")
	})
})
