/**
 * //// Neoffice — added file (no upstream equivalent). In the floor plan editor with the select tool, a press on a
 * //// table reaches the table, not the invisible hit area of a wall, a door or a window laid under it; a press
 * //// elsewhere ends the selection of a wall; Backspace typed in a field of a window deletes no wall (found by the
 * //// tester on osiris, 18.12.2026).
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ref } from "vue"

const restaurantStore = vi.hoisted(() => ({}))
const toast = vi.hoisted(() => ({}))
const gestures = vi.hoisted(() => ({ zoomToFit: null, zoomReset: null }))

vi.hoisted(() => {
	globalThis.__ = (s) => s
})

vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<div />" },
}))
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(async () => []) }))
vi.mock("@/socket", () => ({ initSocket: () => null }))
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }))
vi.mock("@/composables/useDraggable", () => ({
	useDraggable: () => ({
		handleDragStart: vi.fn(),
		handleResizeStart: vi.fn(),
		destroy: vi.fn(),
	}),
}))
vi.mock("@/composables/useCanvasGestures", () => ({
	useCanvasGestures: () => ({
		zoomLevel: ref(0.8),
		panX: ref(0),
		panY: ref(0),
		transformStyle: ref({}),
		zoomIn: vi.fn(),
		zoomOut: vi.fn(),
		zoomReset: (gestures.zoomReset = vi.fn()),
		zoomToFit: (gestures.zoomToFit = vi.fn()),
		resetPan: vi.fn(),
		cleanup: vi.fn(),
	}),
}))
vi.mock("@/stores/restaurant", () => ({
	useRestaurantStore: () => restaurantStore,
}))
vi.mock("@/stores/posCart", () => ({ usePOSCartStore: () => ({}) }))
vi.mock("@/stores/posDrafts", () => ({ usePOSDraftsStore: () => ({}) }))
vi.mock("@/stores/posShift", () => ({
	usePOSShiftStore: () => ({ profileName: "Till" }),
}))

const { call } = await import("@/utils/apiWrapper")
const { default: FloorPlanEditor } = await import("../FloorPlanEditor.vue")

const ROOM = "r0o1m2h3a4"
const TABLE = {
	name: "t4b1e0h4sh",
	table_name: "T1",
	area: ROOM,
	capacity: 4,
	shape: "Square",
	status: "Empty",
	pos_x: 10,
	pos_y: 20,
	width: 100,
	height: 100,
}

function theStore() {
	Object.assign(restaurantStore, {
		can: { manage_floor: true },
		tillRestaurant: "The Bistro",
		areas: [{ name: ROOM, area_name: "Room 1" }],
		tables: [TABLE],
		floorStations: [],
		takeawayEnabled: false,
		runnerEnabled: false,
		takeawayOrders: [],
		occupiedCountByArea: {},
		totalOccupiedCount: 0,
		hasCardWarning: false,
		restaurantStatus: { warning: null },
		defaultArea: null,
		ofTheRestaurant: () => ({ restaurant: "The Bistro" }),
		addTable: vi.fn(async () => {}),
		fetchFromNetwork: vi.fn(async () => {}),
		fetchTakeawayOrders: vi.fn(async () => {}),
		startStatusPolling: vi.fn(),
		stopStatusPolling: vi.fn(),
		getFloorPlanWalls: () => ({ walls: [], doors: [], windows: [] }),
		getFloorPlanBg: () => "",
	})
}


describe("The floor plan editor with the select tool", () => {
	let wrapper
	const walls = { clearSelection: vi.fn(), deleteSelected: vi.fn(), cancelDraw: vi.fn() }

	async function editor() {
		wrapper = mount(FloorPlanEditor, {
			attachTo: document.body,
			global: {
				stubs: {
					FloorPlanWalls: { template: "<i />", setup: (_, { expose }) => expose(walls) },
				},
				mocks: { __: globalThis.__ },
			},
		})
		await flushPromises()
		wrapper.vm.isEditMode = true
		await flushPromises()
		return wrapper
	}

	beforeEach(() => {
		Object.assign(toast, { showSuccess: vi.fn(), showError: vi.fn(), handleError: vi.fn() })
		Object.values(walls).forEach((fn) => fn.mockClear())
		theStore()
	})
	afterEach(() => wrapper?.unmount())

	it("puts the tables above the walls layer, and only them catch the pointer", async () => {
		await editor()
		const table = wrapper.find('[data-test="table"]')
		expect(table.classes()).toContain("pointer-events-auto")
		expect(table.element.parentElement.classList.contains("pointer-events-none")).toBe(true)
		expect(table.element.parentElement.style.zIndex).toBe("2")
	})

	it("hands the layer back to the walls when a drawing tool is chosen", async () => {
		await editor()
		wrapper.vm.wallTool = "wall"
		await flushPromises()
		const table = wrapper.find('[data-test="table"]')
		expect(table.classes()).not.toContain("pointer-events-auto")
		expect(table.element.parentElement.classList.contains("pointer-events-none")).toBe(false)
	})

	it("ends the selection of a wall when a table is pressed, or the empty plan", async () => {
		await editor()
		await wrapper.find('[data-test="table"]').trigger("pointerdown")
		expect(walls.clearSelection).toHaveBeenCalledTimes(1)

		await wrapper.find('[data-test="floor-canvas"]').trigger("pointerdown")
		expect(walls.clearSelection).toHaveBeenCalledTimes(2)
	})

	it("deletes the selected wall with Backspace, but not while a field of a window has the keyboard", async () => {
		await editor()
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace" }))
		expect(walls.deleteSelected).toHaveBeenCalledTimes(1)

		const field = document.createElement("input")
		document.body.appendChild(field)
		field.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true }))
		field.remove()
		expect(walls.deleteSelected).toHaveBeenCalledTimes(1)
	})

	it("takes the background image off the room for good, with a button of its own", async () => {
		restaurantStore.getFloorPlanBg = () => "/files/room.jpg"
		restaurantStore.saveFloorPlanBg = vi.fn(async () => {})
		await editor()
		const button = wrapper.find('[data-test="remove-floor-bg"]')
		expect(button.exists()).toBe(true)

		await button.trigger("click")
		await flushPromises()

		expect(restaurantStore.saveFloorPlanBg).toHaveBeenCalledWith(expect.any(String), "")
		expect(wrapper.find('[data-test="remove-floor-bg"]').exists()).toBe(false)
	})

	it("« 100 % » keeps the plan centred (base scale, same centring as « Fit to screen »), it does not jump to the corner", async () => {
		await editor()
		const button = wrapper.findAll("button").find((b) => b.text() === "80%")
		expect(button).toBeTruthy()
		await button.trigger("click")

		expect(gestures.zoomToFit).toHaveBeenCalledTimes(1)
		const [box, options] = gestures.zoomToFit.mock.calls[0]
		expect(box.width).toBeGreaterThan(0)
		expect(options).toMatchObject({ min: 1, max: 1, margin: 0 })
		expect(gestures.zoomReset).not.toHaveBeenCalled()
	})
})
