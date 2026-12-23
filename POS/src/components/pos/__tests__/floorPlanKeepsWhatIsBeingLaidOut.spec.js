/**
 * //// Neoffice — added file (no upstream equivalent). The plan's editor on the real store and the real drag: what a person has just done stays where it
 * //// was put while the floor is read again under the hand (asked on 23.12.2026: « quand on bouge ou on modifie la taille d'une table des fois ça revient
 * //// en arrière et on perd ce qu'on vient de faire »), and a table, a station or a room leaves the plan from the plan, with the reason when it cannot.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ref } from "vue"

const toast = vi.hoisted(() => ({ showSuccess: null, showError: null, showInfo: null, handleError: null }))
const gestures = vi.hoisted(() => ({ zoomToFit: null }))
vi.hoisted(() => {
	globalThis.__ = (text, args = []) => args.reduce((out, arg, at) => out.replaceAll(`{${at}}`, arg), text)
})

const call = vi.fn()
vi.mock("@/utils/apiWrapper", () => ({ call: (...args) => call(...args) }))
vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	// The window shows its words and its buttons only while it is open, as the real one does
	Dialog: {
		props: ["modelValue", "options"],
		template: `<section v-if="modelValue" :data-window="options.title"><slot name="body-content" /><slot name="actions" /></section>`,
	},
}))
vi.mock("@/socket", () => ({ initSocket: () => null }))
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }))
vi.mock("@/composables/useCanvasGestures", () => ({
	useCanvasGestures: () => ({
		zoomLevel: ref(1),
		panX: ref(0),
		panY: ref(0),
		transformStyle: ref({}),
		zoomIn: vi.fn(),
		zoomOut: vi.fn(),
		zoomReset: vi.fn(),
		zoomToFit: (gestures.zoomToFit = vi.fn()),
		resetPan: vi.fn(),
		cleanup: vi.fn(),
	}),
}))
vi.mock("@/stores/posSettings", async () => {
	const { reactive } = await import("vue")
	const settings = reactive({ enable_restaurant_mode: 1, restaurant_can: { manage_floor: true } })
	return { usePOSSettingsStore: () => ({ settings }) }
})
vi.mock("@/stores/posCart", () => ({ usePOSCartStore: () => ({}) }))
vi.mock("@/stores/posDrafts", () => ({ usePOSDraftsStore: () => ({}) }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }))
vi.mock("@/utils/offline/db", () => ({ db: {} }))
vi.mock("@/utils/logger", () => ({ logger: { create: () => new Proxy({}, { get: () => vi.fn() }) } }))

const { useRestaurantStore } = await import("@/stores/restaurant")
const { default: FloorPlanEditor } = await import("../FloorPlanEditor.vue")

const HALL = "h4ll"
const TERRACE = "t3rr"
let floor
let wrapper
let store

function table(name, label, area, pos_x) {
	return { name, table_name: label, area, status: "Empty", capacity: 4, shape: "Square", pos_x, pos_y: 40, width: 100, height: 100 }
}

function point(type, x, y) {
	const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, button: 0 })
	Object.defineProperty(event, "pointerId", { value: 1 })
	Object.defineProperty(event, "isPrimary", { value: true })
	return event
}

const tile = (label) => wrapper.findAll('[data-test="table"]').find((t) => t.text().includes(label))
const place = (label) => [tile(label).element.style.left, tile(label).element.style.width]
const sent = (method) => call.mock.calls.filter((c) => c[0].endsWith(method)).map((c) => c[1])
const button = (words, within = wrapper) => within.findAll("button").find((b) => b.text() === words)

/** The server refuses, as frappe-ui tells it: the sentence is in `messages`, the message is a code. */
function refuse(method, sentence) {
	const answer = call.getMockImplementation()
	call.mockImplementation(async (asked, args) => {
		if (asked.endsWith(method)) throw Object.assign(new Error(`${asked} ValidationError`), { messages: [sentence] })
		return answer(asked, args)
	})
}

async function editor({ edit = true } = {}) {
	wrapper = mount(FloorPlanEditor, {
		attachTo: document.body,
		global: { stubs: { FloorPlanWalls: true }, mocks: { __: globalThis.__ } },
	})
	await flushPromises()
	wrapper.vm.canvasRef.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 800 })
	if (edit) await wrapper.vm.toggleEditMode()
	await flushPromises()
}

beforeEach(() => {
	localStorage.clear()
	localStorage.setItem("pos_selected_area", HALL)
	for (const name of Object.keys(toast)) toast[name] = vi.fn()
	floor = {
		areas: [
			{ name: HALL, area_name: "Hall", floor_plan_walls: null },
			{ name: TERRACE, area_name: "Terrace", floor_plan_walls: null },
		],
		tables: [table("t1", "T-1", HALL, 40), table("t2", "T-2", HALL, 200), table("t41", "T-41", TERRACE, 40), table("t42", "T-42", TERRACE, 200)],
		stations: [{ name: "s1", station_name: "Bar", area: HALL, pos_x: 0, pos_y: 300, width: 120, height: 60 }],
	}
	call.mockReset()
	call.mockImplementation(async (method, args) => {
		if (method.endsWith("get_tables")) return structuredClone(floor)
		if (method.endsWith("delete_table")) {
			floor.tables = floor.tables.filter((t) => t.name !== args.name)
			return { status: "success", outcome: "deleted" }
		}
		if (method.endsWith("delete_area")) {
			floor.tables = floor.tables.filter((t) => t.area !== args.name)
			floor.areas = floor.areas.filter((a) => a.name !== args.name)
			return { status: "success", outcome: "deleted" }
		}
		return []
	})
	setActivePinia(createPinia())
	store = useRestaurantStore()
})
afterEach(() => wrapper?.unmount())

describe("a table being moved", () => {
	it("stays under the hand when the floor is read again before it is let go", async () => {
		await editor()
		tile("T-1").element.dispatchEvent(point("pointerdown", 60, 60))
		document.dispatchEvent(point("pointermove", 360, 60))
		await flushPromises()
		expect(place("T-1")).toEqual(["340px", "100px"])

		await store.fetchTables()
		await flushPromises()
		expect(place("T-1")).toEqual(["340px", "100px"])

		document.dispatchEvent(point("pointermove", 460, 60))
		await flushPromises()
		expect(place("T-1")).toEqual(["440px", "100px"])
		document.dispatchEvent(point("pointerup", 460, 60))
		await store.fetchTables()
		await flushPromises()
		expect(place("T-1")).toEqual(["440px", "100px"])
	})

	it("is still where it was put when another table is changed, added or deleted", async () => {
		await editor()
		tile("T-1").element.dispatchEvent(point("pointerdown", 60, 60))
		document.dispatchEvent(point("pointermove", 360, 60))
		document.dispatchEvent(point("pointerup", 360, 60))
		await flushPromises()

		wrapper.vm.openEditTableDialog(floor.tables[1])
		await wrapper.vm.handleEditTable()
		await flushPromises()

		expect(place("T-1")).toEqual(["340px", "100px"])
	})

	it("goes back to its place when the changes are given up", async () => {
		await editor()
		vi.stubGlobal("confirm", () => false)
		tile("T-1").element.dispatchEvent(point("pointerdown", 60, 60))
		document.dispatchEvent(point("pointermove", 360, 60))
		document.dispatchEvent(point("pointerup", 360, 60))
		await wrapper.vm.cancelEditMode()
		await flushPromises()

		expect(wrapper.vm.isEditMode).toBe(false)
		expect(place("T-1")).toEqual(["40px", "100px"])
		vi.unstubAllGlobals()
	})
})

describe("what is not saved is said", () => {
	it("asks before leaving when a table was only resized", async () => {
		await editor()
		wrapper.vm.onResizePointerDown({ ...point("pointerdown", 140, 140), pointerId: 1, clientX: 140, clientY: 140, preventDefault() {}, stopPropagation() {} }, wrapper.vm.localTables[0], "se")
		document.dispatchEvent(point("pointermove", 200, 140))
		document.dispatchEvent(point("pointerup", 200, 140))
		await flushPromises()

		expect(place("T-1")).toEqual(["40px", "160px"])
		expect(wrapper.vm.isDirty).toBe(true)
	})

	it("stays in the editor, with what was done, when the save fails, and says why", async () => {
		await editor()
		wrapper.vm.isDirty = true
		refuse("save_table_positions", "The server does not answer")

		await wrapper.vm.toggleEditMode()

		expect(wrapper.vm.isEditMode).toBe(true)
		expect(wrapper.vm.isDirty).toBe(true)
		expect(toast.handleError).toHaveBeenCalledWith(expect.objectContaining({ messages: ["The server does not answer"] }), "Failed to save floor plan")
	})

	it("keeps the walls of a room left for another one before saving", async () => {
		await editor()
		const wall = { id: "w1", x1: 0, y1: 0, x2: 200, y2: 0 }
		wrapper.vm.onAddWall(wall)
		expect(wrapper.vm.isDirty).toBe(true)
		wrapper.vm.selectedArea = TERRACE
		await flushPromises()
		wrapper.vm.selectedArea = HALL
		await flushPromises()
		expect(wrapper.vm.localWalls).toEqual([wall])

		wrapper.vm.selectedArea = TERRACE
		await flushPromises()
		await wrapper.vm.toggleEditMode()
		expect(sent("save_floor_plan_walls")).toContainEqual({ area: HALL, walls_data: JSON.stringify({ walls: [wall], doors: [], windows: [] }) })
	})
})

describe("the walls follow the tables", () => {
	// Found on 23.12.2026: a room moved from another device showed its tables at their new place inside the old walls until the page was loaded again
	const MOVED = { walls: [{ id: "w1", x1: 200, y1: 0, x2: 200, y2: 760 }], doors: [], windows: [] }

	it("when the floor is read again in service", async () => {
		await editor({ edit: false })
		floor.areas[0].floor_plan_walls = JSON.stringify(MOVED)
		await store.fetchTables()
		await flushPromises()
		expect(wrapper.vm.localWalls).toEqual(MOVED.walls)
	})

	it("but not under the hand of whoever is drawing", async () => {
		await editor()
		const drawn = { id: "mine", x1: 0, y1: 0, x2: 50, y2: 0 }
		wrapper.vm.onAddWall(drawn)
		floor.areas[0].floor_plan_walls = JSON.stringify(MOVED)
		await store.fetchTables()
		await flushPromises()
		expect(wrapper.vm.localWalls).toEqual([drawn])
	})
})

describe("a plan that goes to the left of its origin", () => {
	it("is shown whole on a device that never saw it", async () => {
		floor.tables[0].pos_x = -160
		await editor({ edit: false })
		expect(gestures.zoomToFit).toHaveBeenCalled()
	})

	it("is left where the person put it, and so is a plan that starts at its origin", async () => {
		await editor({ edit: false })
		expect(gestures.zoomToFit).not.toHaveBeenCalled()
		wrapper.unmount()

		floor.tables[0].pos_x = -160
		localStorage.setItem(`pos_floor_pan_${HALL}`, JSON.stringify({ x: 30, y: 0 }))
		await editor({ edit: false })
		expect(gestures.zoomToFit).not.toHaveBeenCalled()
	})
})

describe("a table leaves the plan", () => {
	it("from its own bin, once the person confirmed, and its neighbours stay where they were just put", async () => {
		await editor()
		tile("T-1").element.dispatchEvent(point("pointerdown", 60, 60))
		document.dispatchEvent(point("pointermove", 360, 60))
		document.dispatchEvent(point("pointerup", 360, 60))
		await flushPromises()

		await tile("T-2").find('[data-test="delete-table"]').trigger("click")
		const window = wrapper.find('[data-window="Delete Table"]')
		expect(window.text()).toContain("Delete table T-2?")
		expect(sent("delete_table")).toEqual([])
		await button("Delete", window).trigger("click")
		await flushPromises()

		expect(sent("delete_table")).toEqual([{ name: "t2" }])
		expect(tile("T-2")).toBeUndefined()
		expect(place("T-1")).toEqual(["340px", "100px"])
		expect(wrapper.find('[data-window="Delete Table"]').exists()).toBe(false)
		expect(toast.showSuccess).toHaveBeenCalledWith("Table deleted")
	})

	it("has no bin outside the editor", async () => {
		await editor({ edit: false })
		expect(wrapper.find('[data-test="delete-table"]').exists()).toBe(false)
	})

	it("from the window of its details too", async () => {
		await editor()
		wrapper.vm.openEditTableDialog(floor.tables[1])
		await flushPromises()
		await button("Delete this table").trigger("click")
		await flushPromises()
		expect(wrapper.find('[data-window="Edit Table"]').exists()).toBe(false)
		expect(wrapper.find('[data-window="Delete Table"]').text()).toContain("Delete table T-2?")
	})

	it("stays, with the server's reason, when it is in use", async () => {
		await editor()
		refuse("delete_table", "Table T-2 has an open ticket")
		await tile("T-2").find('[data-test="delete-table"]').trigger("click")
		await button("Delete", wrapper.find('[data-window="Delete Table"]')).trigger("click")
		await flushPromises()

		expect(tile("T-2")).toBeDefined()
		expect(toast.handleError).toHaveBeenCalledWith(expect.objectContaining({ messages: ["Table T-2 has an open ticket"] }), "Failed to delete table")
	})
})

describe("a room leaves the plan", () => {
	const askToDelete = async (name) => {
		wrapper.vm.openDeleteAreaDialog(store.areas.find((a) => a.name === name))
		await flushPromises()
		return wrapper.find('[data-window="Delete Area"]')
	}

	it("with its tables, which the window names", async () => {
		await editor()
		const window = await askToDelete(TERRACE)
		expect(window.text()).toContain("Delete the area Terrace and its 2 tables (T-41, T-42)?")
		await button("Delete", window).trigger("click")
		await flushPromises()

		expect(sent("delete_area")).toEqual([{ name: TERRACE, with_tables: 1 }])
		expect(store.areas.map((a) => a.name)).toEqual([HALL])
		expect(store.tables.map((t) => t.name)).toEqual(["t1", "t2"])
	})

	it("says one table for one, and none for a room that has none", async () => {
		floor.tables = floor.tables.filter((t) => t.name !== "t42")
		await editor()
		expect((await askToDelete(TERRACE)).text()).toContain("Delete the area Terrace and its table T-41?")
		wrapper.unmount()

		floor.tables = floor.tables.filter((t) => t.area !== TERRACE)
		await editor()
		expect((await askToDelete(TERRACE)).text()).toContain("Delete the area Terrace?")
	})

	it("stays, with the server's reason, when something holds it", async () => {
		await editor()
		refuse("delete_area", "The station Bar stands in this room")
		await button("Delete", await askToDelete(TERRACE)).trigger("click")
		await flushPromises()
		expect(store.areas).toHaveLength(2)
		expect(toast.handleError).toHaveBeenCalledWith(expect.objectContaining({ messages: ["The station Bar stands in this room"] }), "Failed to delete area")
	})
})

it("a station that cannot be deleted says why", async () => {
	await editor()
	wrapper.vm.editStation.name = "s1"
	refuse("delete_station", "The station Bar has already prepared dishes")
	await wrapper.vm.handleDeleteStation()
	expect(toast.handleError).toHaveBeenCalledWith(expect.objectContaining({ messages: ["The station Bar has already prepared dishes"] }), "Failed to delete station")
})
