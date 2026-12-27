/**
 * //// Neoffice — added file (no upstream equivalent). A till that slowed its own site down (reported on 26.12.2026, on a restaurant's busiest day: every press waited).
 * //// The floor reads the network, then starts to listen to the site and to read again every 30 seconds. On a slow site a waiter opens a table before the first answer: the floor
 * //// was gone when it began to listen, nothing was left to stop it, and it went on reading until the page was reloaded. Each table opened too early left one more floor behind:
 * //// 65 of them read the whole restaurant at every change of a table, two hundred thousand requests in a day, and the slower the site, the more were left.
 * //// And a table that changes is one reading, the tables': it was eight, the cards, the menus, the options and the settings with it.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const restaurantStore = vi.hoisted(() => ({}));
const site = vi.hoisted(() => {
	const handlers = new Map();
	return {
		connected: true,
		on: (event, handler) => handlers.set(event, [...(handlers.get(event) || []), handler]),
		off: (event, handler) =>
			handlers.set(
				event,
				(handlers.get(event) || []).filter((kept) => kept !== handler)
			),
		says: (event) => (handlers.get(event) || []).forEach((handler) => handler()),
		listeners: () => [...handlers.values()].flat().length,
		clear: () => handlers.clear(),
	};
});
const asked = vi.hoisted(() => []);

vi.hoisted(() => {
	globalThis.__ = (text) => text;
});
vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<div />" },
}));
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method) => {
		asked.push(method.split(".").pop());
		return [];
	}),
}));
vi.mock("@/socket", () => ({ initSocket: () => site }));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({
		showSuccess: vi.fn(),
		showError: vi.fn(),
		showInfo: vi.fn(),
		handleError: vi.fn(),
	}),
}));
vi.mock("@/composables/useDraggable", () => ({
	useDraggable: () => ({
		handleDragStart: vi.fn(),
		handleResizeStart: vi.fn(),
		destroy: vi.fn(),
	}),
}));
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
}));
vi.mock("@/stores/restaurant", async () => {
	const { reactive } = await import("vue");
	const store = reactive(restaurantStore);
	return { useRestaurantStore: () => store };
});
vi.mock("@/stores/posCart", () => ({ usePOSCartStore: () => ({}) }));
vi.mock("@/stores/posDrafts", () => ({ usePOSDraftsStore: () => ({}) }));
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }));

const { default: FloorPlanEditor } = await import("../FloorPlanEditor.vue");

const HALL = { name: "h4ll", area_name: "Hall" };
// The site's first answer: it comes when the test says so
let answer;
const wholeRestaurant = vi.fn(() => new Promise((resolve) => (answer = resolve)));
const tablesAlone = vi.fn(async () => {});
const polling = vi.fn();

let wrapper;
function openTheFloor() {
	wrapper = mount(FloorPlanEditor, {
		global: { stubs: { FloorPlanWalls: true }, mocks: { __: globalThis.__ } },
	});
	return wrapper;
}

beforeEach(() => {
	vi.useFakeTimers();
	localStorage.clear();
	site.clear();
	asked.length = 0;
	for (const spy of [wholeRestaurant, tablesAlone, polling]) spy.mockClear();
	Object.assign(restaurantStore, {
		can: {},
		areas: [HALL],
		tables: [
			{
				name: "t1",
				table_name: "Table 1",
				area: HALL.name,
				status: "Empty",
				pos_x: 20,
				pos_y: 20,
				width: 100,
				height: 100,
			},
		],
		floorStations: [],
		takeawayOrders: [],
		restaurantStatus: {},
		defaultArea: HALL.name,
		ofTheRestaurant: () => ({}),
		fetchFromNetwork: wholeRestaurant,
		fetchTables: tablesAlone,
		startStatusPolling: polling,
		stopStatusPolling: vi.fn(),
		getFloorPlanWalls: () => ({ walls: [], doors: [], windows: [] }),
		getFloorPlanBg: () => "",
	});
});
afterEach(() => {
	wrapper?.unmount();
	vi.useRealTimers();
});

describe("a floor left before the site has answered", () => {
	it("listens to nothing and asks nothing more, however many were left", async () => {
		for (let table = 0; table < 5; table++) {
			openTheFloor();
			await flushPromises();
			wrapper.unmount();
			answer();
			await flushPromises();
		}
		wrapper = undefined;
		expect(site.listeners()).toBe(0);
		expect(polling).not.toHaveBeenCalled();

		asked.length = 0;
		wholeRestaurant.mockClear();
		for (const event of [
			"table_update",
			"kds_update",
			"takeaway_update",
			"reservation_update",
		])
			site.says(event);
		await vi.advanceTimersByTimeAsync(5 * 60_000);

		expect(asked).toEqual([]);
		expect(wholeRestaurant).not.toHaveBeenCalled();
		expect(tablesAlone).not.toHaveBeenCalled();
	});
});

describe("the floor on the screen", () => {
	it("says that what changes seldom may be a minute old: shown again, it asks for the tables alone (27.12.2026)", async () => {
		openTheFloor();
		answer();
		await flushPromises();

		expect(wholeRestaurant.mock.calls).toEqual([[{ seldomAfterMs: 60_000 }]]);
	});

	it("reads the tables when one changed, not the whole restaurant again", async () => {
		openTheFloor();
		answer();
		await flushPromises();
		expect(wholeRestaurant).toHaveBeenCalledTimes(1);
		tablesAlone.mockClear();

		site.says("table_update");

		expect(tablesAlone).toHaveBeenCalledTimes(1);
		expect(wholeRestaurant).toHaveBeenCalledTimes(1);
	});

	it("lets go of everything once it is left", async () => {
		openTheFloor();
		answer();
		await flushPromises();
		expect(site.listeners()).toBeGreaterThan(0);

		wrapper.unmount();
		wrapper = undefined;
		asked.length = 0;
		tablesAlone.mockClear();
		await vi.advanceTimersByTimeAsync(5 * 60_000);

		expect(site.listeners()).toBe(0);
		expect(asked).toEqual([]);
		expect(tablesAlone).not.toHaveBeenCalled();
	});
});
