/**
 * //// Neoffice — added file (no upstream equivalent). The floor plan opens the kitchen screen, the pass and the
 * //// takeaway counter in tabs of their own (NeoResto lot 1, task 2). A new tab has no till settings loaded yet,
 * //// so each of them is told the till's restaurant in its address.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ref } from "vue"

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

// The panel over the till is the preparation screen's own page: here a stand-in that shows what it was given
vi.mock("@/components/restaurant/StationPanel.vue", () => ({
	__esModule: true,
	default: {
		props: ["station", "restaurant"],
		emits: ["close"],
		template: '<div data-test="station-panel-stand-in" :data-station="station" :data-restaurant="restaurant"><button data-test="stand-in-close" @click="$emit(\'close\')" /></div>',
	},
}))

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

//// Neoffice — the screen of a station opens as a PANEL over the till by default (Daniel, 17.12.2026): no tab, the till is not left, the panel is told the station and the restaurant
describe("the chip of a station opens its screen over the till", () => {
	let open
	let wrapper
	const BAR = { name: "b4rst4t10n", station_name: "Bar", area: "r0o1m2h3a4", color: "#2C4FA8" }

	async function floorPlan(stations) {
		theStore("The Bistro", stations)
		wrapper = mount(FloorPlanEditor, {
			global: { stubs: { FloorPlanWalls: true }, mocks: { __: globalThis.__ } },
		})
		await flushPromises()
	}
	const chip = () => wrapper.get('[data-test="station-chip"]')
	const panel = () => wrapper.find('[data-test="station-panel-stand-in"]')

	beforeEach(() => {
		open = vi.spyOn(window, "open").mockImplementation(() => null)
	})
	afterEach(() => {
		wrapper?.unmount()
		open.mockRestore()
	})

	it("opens the panel, of the station and the till's restaurant, and no tab, for a station that says nothing", async () => {
		await floorPlan([BAR])
		await chip().trigger("click")
		await flushPromises()

		expect(open).not.toHaveBeenCalled()
		expect(panel().attributes("data-station")).toBe("b4rst4t10n")
		expect(panel().attributes("data-restaurant")).toBe("The Bistro")
	})

	it("opens the panel for a station that says « On the till »", async () => {
		await floorPlan([{ ...BAR, screen_opening: "On the till" }])
		await chip().trigger("click")
		await flushPromises()

		expect(panel().exists()).toBe(true)
		expect(open).not.toHaveBeenCalled()
	})

	it("opens a tab and no panel for a station that has a screen of its own", async () => {
		await floorPlan([{ ...BAR, screen_opening: "Separate screen" }])
		await chip().trigger("click")
		await flushPromises()

		expect(open).toHaveBeenCalledWith("/pos/kds?station=b4rst4t10n&restaurant=The%20Bistro", "_blank")
		expect(panel().exists()).toBe(false)
	})

	it("leaves the plan as it was when the panel is closed", async () => {
		await floorPlan([BAR])
		await chip().trigger("click")
		await flushPromises()
		await wrapper.get('[data-test="stand-in-close"]').trigger("click")

		expect(panel().exists()).toBe(false)
		expect(chip().exists()).toBe(true)
	})
})
