/**
 * //// Neoffice — added file (no upstream equivalent). The strip of the till that says something waits at a station that opens over the till (Daniel, 17.12.2026): one button
 * //// per station with tickets waiting, blinking; not on the floor plan, whose chips blink; and the host of the panel.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { reactive } from "vue"

vi.hoisted(() => {
	globalThis.__ = (text, replace) => (replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text)
})

const restaurantStore = reactive({ isEnabled: true, tillRestaurant: "The Bistro", floorStations: [], ofTheRestaurant: () => ({ restaurant: "The Bistro" }) })
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => restaurantStore }))
const follow = vi.hoisted(() => vi.fn(() => () => {}))
vi.mock("@/utils/followLiveReading", () => ({ followLiveReading: follow }))
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(async () => []) }))
vi.mock("@/socket", () => ({ initSocket: () => null }))
vi.mock("@/components/restaurant/StationPanel.vue", () => ({
	__esModule: true,
	default: { props: ["station", "restaurant"], emits: ["close"], template: '<div data-test="panel" :data-station="station" :data-restaurant="restaurant" />' },
}))

const { default: StationAlerts } = await import("../StationAlerts.vue")
const { useStationWatchStore } = await import("@/stores/stationWatch")

const BAR = { name: "PS-BAR", station_name: "Bar" }
const KITCHEN = { name: "PS-KIT", station_name: "Kitchen", chip_blinks: 0 }
const PRINTER = { name: "PS-OWN", station_name: "Pastry", screen_opening: "Separate screen" }

let wrapper
let watch
// The first reading of the orders (an empty answer) is let through before a test sets the counts it wants
const mountIt = async (props = {}) => {
	wrapper = mount(StationAlerts, { props, global: { mocks: { __: globalThis.__ } } })
	await flushPromises()
	return wrapper
}
beforeEach(() => {
	setActivePinia(createPinia())
	restaurantStore.isEnabled = true
	restaurantStore.floorStations = [BAR, KITCHEN, PRINTER]
	watch = useStationWatchStore()
})
afterEach(() => wrapper?.unmount())

describe("the strip of what waits at the stations", () => {
	it("watches the stations that blink: not the one that says no, not the one with a screen of its own", async () => {
		await mountIt()

		expect(follow).toHaveBeenCalled()
		watch.waiting = { "PS-BAR": 3, "PS-KIT": 4, "PS-OWN": 5 }
		await wrapper.vm.$nextTick()

		const buttons = wrapper.findAll('[data-test="station-alert"]')
		expect(buttons.map((button) => button.attributes("data-station"))).toEqual(["PS-BAR"])
		expect(buttons[0].text()).toBe("Bar: 3 to do")
	})

	it("draws nothing while nothing waits", async () => {
		await mountIt()
		watch.waiting = { "PS-BAR": 0 }
		await wrapper.vm.$nextTick()

		expect(wrapper.find('[data-test="station-alerts"]').exists()).toBe(false)
	})

	it("stays away from the floor plan, whose chips blink", async () => {
		await mountIt({ onTheFloor: true })
		watch.waiting = { "PS-BAR": 3 }
		await wrapper.vm.$nextTick()

		expect(wrapper.find('[data-test="station-alerts"]').exists()).toBe(false)
	})

	it("opens the panel of the station that was pressed, over the till's restaurant", async () => {
		await mountIt()
		watch.waiting = { "PS-BAR": 3 }
		await wrapper.vm.$nextTick()
		await wrapper.get('[data-test="station-alert"]').trigger("click")

		expect(watch.panel).toBe("PS-BAR")
		const panel = wrapper.get('[data-test="panel"]')
		expect(panel.attributes("data-station")).toBe("PS-BAR")
		expect(panel.attributes("data-restaurant")).toBe("The Bistro")
	})

	it("hosts the panel when it is asked for from elsewhere, the floor plan's chip", async () => {
		await mountIt({ onTheFloor: true })
		watch.openPanel("PS-BAR")
		await wrapper.vm.$nextTick()

		expect(wrapper.find('[data-test="panel"]').exists()).toBe(true)
	})

	it("watches nothing where the restaurant is not on", async () => {
		follow.mockClear()
		restaurantStore.isEnabled = false
		await mountIt()

		expect(follow).not.toHaveBeenCalled()
	})
})
