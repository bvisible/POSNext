/**
 * //// Neoffice — added file (no upstream equivalent). The floor plan opens the kitchen screen, the pass and the
 * //// takeaway counter in tabs of their own (NeoResto lot 1, task 2). A new tab has no till settings loaded yet,
 * //// so each of them is told the till's restaurant in its address.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ref } from "vue"
import { call } from "@/utils/apiWrapper"

const restaurantStore = vi.hoisted(() => ({}))

vi.hoisted(() => {
	globalThis.__ = (s) => s
})

vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<div />" },
}))
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(async () => []) }))
vi.mock("@/socket", () => ({ initSocket: () => null }))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }),
}))
vi.mock("@/composables/useDraggable", () => ({
	useDraggable: () => ({ handleDragStart: vi.fn(), handleResizeStart: vi.fn(), destroy: vi.fn() }),
}))
vi.mock("@/composables/useCanvasGestures", () => ({
	useCanvasGestures: () => ({
		zoomLevel: ref(1),
		panX: ref(0),
		panY: ref(0),
		transformStyle: ref({}),
		zoomIn: vi.fn(),
		zoomOut: vi.fn(),
		zoomReset: vi.fn(),
		resetPan: vi.fn(),
		cleanup: vi.fn(),
	}),
}))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => restaurantStore }))
vi.mock("@/stores/posCart", () => ({ usePOSCartStore: () => ({}) }))
vi.mock("@/stores/posDrafts", () => ({ usePOSDraftsStore: () => ({}) }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }))

const { default: FloorPlanEditor } = await import("../FloorPlanEditor.vue")

// A station with a screen of its own: its chip opens a tab (a station without the field opens the panel over the till)
const STATION = { name: "h4sh0f4stn", screen_opening: "Separate screen", station_name: "Kitchen", area: "r0o1m2h3a4", color: "#d68a59" }

function theStore(tillRestaurant, stations = [STATION]) {
	Object.assign(restaurantStore, {
		tillRestaurant,
		areas: [{ name: "r0o1m2h3a4", area_name: "Room 1" }],
		tables: [],
		floorStations: stations,
		takeawayEnabled: true,
		runnerEnabled: true,
		takeawayOrders: [],
		occupiedCountByArea: {},
		totalOccupiedCount: 0,
		hasCardWarning: false,
		restaurantStatus: { warning: null },
		defaultArea: null,
		ofTheRestaurant: () => ({ restaurant: tillRestaurant }),
		fetchFromNetwork: vi.fn(async () => {}),
		fetchTakeawayOrders: vi.fn(async () => {}),
		startStatusPolling: vi.fn(),
		stopStatusPolling: vi.fn(),
		getFloorPlanWalls: () => ({ walls: [], doors: [], windows: [] }),
		getFloorPlanBg: () => "",
	})
}

describe("the tabs the floor plan opens are told the restaurant of the till", () => {
	let open
	let wrapper

	async function floorPlan(tillRestaurant, stations) {
		theStore(tillRestaurant, stations)
		wrapper = mount(FloorPlanEditor, {
			global: { stubs: { FloorPlanWalls: true }, mocks: { __: globalThis.__ } },
		})
		await flushPromises()
	}

	beforeEach(() => {
		open = vi.spyOn(window, "open").mockImplementation(() => null)
	})
	afterEach(() => {
		wrapper?.unmount()
		open.mockRestore()
	})

	it("opens the kitchen screen of a station on the till's restaurant", async () => {
		await floorPlan("The Bistro")

		await wrapper.findAll("span.font-semibold").find((el) => el.text() === "Kitchen").trigger("click")

		expect(open).toHaveBeenCalledWith("/pos/kds?station=h4sh0f4stn&restaurant=The%20Bistro", "_blank")
	})

	it("opens the pass on the till's restaurant", async () => {
		await floorPlan("The Bistro")

		await wrapper.findAll("div").find((el) => el.text().startsWith("Runner")).trigger("click")

		expect(open).toHaveBeenCalledWith("/pos/runner?restaurant=The%20Bistro", "_blank")
	})

	it("opens the takeaway counter on the till's restaurant", async () => {
		await floorPlan("The Bistro")

		await wrapper.findAll("span").find((el) => el.text() === "0/0").trigger("click")

		expect(open).toHaveBeenCalledWith("/pos/takeaway?restaurant=The%20Bistro", "_blank")
	})

	it("opens the pages with no restaurant while the till's settings do not name one", async () => {
		await floorPlan(undefined)

		await wrapper.findAll("span.font-semibold").find((el) => el.text() === "Kitchen").trigger("click")
		await wrapper.findAll("div").find((el) => el.text().startsWith("Runner")).trigger("click")
		await wrapper.findAll("span").find((el) => el.text() === "0/0").trigger("click")

		expect(open.mock.calls.map(([url]) => url)).toEqual([
			"/pos/kds?station=h4sh0f4stn",
			"/pos/runner",
			"/pos/takeaway",
		])
	})
})

//// Neoffice — the screen of a station opens as a PANEL over the till by default (Daniel, 17.12.2026): the plan does not open a tab, it asks the page for the panel, which the page hosts
describe("the chip of a station opens its screen over the till", () => {
	let open
	let wrapper
	const BAR = { name: "b4rst4t10n", station_name: "Bar", area: "r0o1m2h3a4", color: "#2C4FA8" }

	async function floorPlan(stations, props = {}) {
		theStore("The Bistro", stations)
		wrapper = mount(FloorPlanEditor, {
			props,
			global: { stubs: { FloorPlanWalls: true }, mocks: { __: globalThis.__ } },
		})
		await flushPromises()
	}
	const chip = () => wrapper.get('[data-test="station-chip"]')

	beforeEach(() => {
		open = vi.spyOn(window, "open").mockImplementation(() => null)
	})
	afterEach(() => {
		wrapper?.unmount()
		open.mockRestore()
	})

	it("asks for the panel of the station, and opens no tab, for a station that says nothing", async () => {
		await floorPlan([BAR])
		await chip().trigger("click")

		expect(open).not.toHaveBeenCalled()
		expect(wrapper.emitted("open-station")).toEqual([["b4rst4t10n"]])
	})

	it("asks for the panel for a station that says « On the till »", async () => {
		await floorPlan([{ ...BAR, screen_opening: "On the till" }])
		await chip().trigger("click")

		expect(wrapper.emitted("open-station")).toEqual([["b4rst4t10n"]])
		expect(open).not.toHaveBeenCalled()
	})

	it("opens a tab and asks for no panel for a station that has a screen of its own", async () => {
		await floorPlan([{ ...BAR, screen_opening: "Separate screen" }])
		await chip().trigger("click")

		expect(open).toHaveBeenCalledWith("/pos/kds?station=b4rst4t10n&restaurant=The%20Bistro", "_blank")
		expect(wrapper.emitted("open-station")).toBeUndefined()
	})

	it("blinks while a ticket waits at a station that opens on the till, and not otherwise", async () => {
		await floorPlan([BAR], { stationWaiting: { b4rst4t10n: 2 } })
		expect(chip().attributes("data-blinking")).toBe("true")
		wrapper.unmount()

		await floorPlan([BAR], { stationWaiting: { b4rst4t10n: 0 } })
		expect(chip().attributes("data-blinking")).toBeUndefined()
		wrapper.unmount()

		await floorPlan([{ ...BAR, chip_blinks: 0 }], { stationWaiting: { b4rst4t10n: 2 } })
		expect(chip().attributes("data-blinking")).toBeUndefined()
		wrapper.unmount()

		await floorPlan([{ ...BAR, screen_opening: "Separate screen" }], { stationWaiting: { b4rst4t10n: 2 } })
		expect(chip().attributes("data-blinking")).toBeUndefined()
	})

	//// Neoffice — the till says where the screens of its stations open (« Stations screens », Daniel, 20.12.2026)
	it("opens a tab when the till says « In a tab », and a panel when it says « On the till », whatever the device", async () => {
		restaurantStore.stationScreens = "In a tab"
		await floorPlan([BAR])
		await chip().trigger("click")
		expect(open).toHaveBeenCalledWith("/pos/kds?station=b4rst4t10n&restaurant=The%20Bistro", "_blank")
		expect(wrapper.emitted("open-station")).toBeUndefined()
		wrapper.unmount()
		open.mockClear()

		restaurantStore.stationScreens = "On the till"
		await floorPlan([BAR])
		await chip().trigger("click")
		expect(open).not.toHaveBeenCalled()
		expect(wrapper.emitted("open-station")).toEqual([["b4rst4t10n"]])
		delete restaurantStore.stationScreens
	})

	it("follows the device when the till says Automatic: a computer (no touch screen here) gets a tab", async () => {
		restaurantStore.stationScreens = "Automatic"
		await floorPlan([BAR])
		await chip().trigger("click")
		expect(open).toHaveBeenCalledWith("/pos/kds?station=b4rst4t10n&restaurant=The%20Bistro", "_blank")
		delete restaurantStore.stationScreens
	})

	//// Neoffice — the counts on a blinking chip were clay on signal orange and could not be read (Daniel, 20.12.2026)
	it("writes the counts of a blinking chip in white on a dark pill, and keeps the clay pill on a chip that does not blink", async () => {
		const orders = [{ name: "O1", items: [{ preparation_station: "b4rst4t10n", kds_status: "Preparing" }] }]
		call.mockImplementation(async (method) => (method.endsWith("get_kds_orders") ? orders : []))

		await floorPlan([BAR], { stationWaiting: { b4rst4t10n: 2 } })
		const blinking = wrapper.get('[data-test="station-chip-preparing"]')
		expect(blinking.attributes("style")).toContain("rgb(20, 20, 20)")
		expect(blinking.attributes("style")).toContain("color: rgb(255, 255, 255)")
		wrapper.unmount()

		await floorPlan([BAR], { stationWaiting: { b4rst4t10n: 0 } })
		expect(wrapper.get('[data-test="station-chip-preparing"]').attributes("style")).not.toContain("rgb(20, 20, 20)")
		call.mockImplementation(async () => [])
	})
})
