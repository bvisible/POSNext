/**
 * //// Neoffice — added file (no upstream equivalent). The menus the till sells NOW (gastro menus, layer 2, 13.12.2026): a menu served on
 * //// certain days, or at certain hours, is shown by the till on those days and at those hours only, by the clock of the till; the clock is
 * //// read again at each passage of the minute-by-minute status check, so a menu appears and goes without anyone reloading the till.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const call = vi.hoisted(() => vi.fn());

vi.mock("@/utils/apiWrapper", () => ({ call }));
vi.mock("@/stores/posSettings", async () => {
	const { reactive } = await import("vue");
	const tillSettings = reactive({ enable_restaurant_mode: 1 });
	return {
		tillSettings,
		usePOSSettingsStore: () => ({ settings: tillSettings }),
	};
});
vi.mock("@/utils/offline/db", () => {
	const table = () => ({
		clear: vi.fn(),
		bulkPut: vi.fn(),
		put: vi.fn(),
		toArray: vi.fn(() => []),
	});
	return {
		db: {
			restaurant_areas: table(),
			restaurant_tables: table(),
			transaction: (...args) => args[args.length - 1](),
		},
	};
});
vi.mock("@/utils/logger", () => ({
	logger: { create: () => new Proxy({}, { get: () => vi.fn() }) },
}));

globalThis.__ = (s) => s;

const { useRestaurantStore } = await import("../restaurant");

const API = "pos_next.api.restaurant.";
const EVERY_DAY = {
	name: "M-ALL",
	menu_name: "Menu du jour",
	days: [],
	served_from: "",
	served_to: "",
	min_guests: 0,
};
const WEEKEND_EVENING = {
	name: "M-WE",
	menu_name: "Menu dégustation",
	days: [5, 6, 7],
	served_from: "19:00",
	served_to: "22:00",
	min_guests: 2,
};

// 2026-12-18 is a Friday, 2026-12-14 a Monday
const at = (day, time) => new Date(`2026-12-${day}T${time}:00`);

let store;
beforeEach(() => {
	setActivePinia(createPinia());
	vi.useFakeTimers();
	call.mockReset();
	call.mockImplementation(async (method) => {
		if (method === `${API}get_active_menus`) return [EVERY_DAY, WEEKEND_EVENING];
		if (method === `${API}get_restaurant_status`) return { is_open: true };
		return null;
	});
	store = useRestaurantStore();
});
afterEach(() => vi.useRealTimers());

const names = () => store.servedMenus.map((menu) => menu.name);

describe("the menus the till sells now", () => {
	it("are all the active menus when none of them is served on certain days or hours", async () => {
		call.mockImplementation(async () => [EVERY_DAY]);
		vi.setSystemTime(at(14, "03:00"));
		await store.fetchActiveMenus();
		expect(names()).toEqual(["M-ALL"]);
	});

	it("leave out a menu on a day or at an hour it is not served", async () => {
		await store.fetchActiveMenus();
		vi.setSystemTime(at(14, "20:00")); // Monday evening
		await store.fetchRestaurantStatus();
		expect(names()).toEqual(["M-ALL"]);
		vi.setSystemTime(at(18, "12:00")); // Friday noon
		await store.fetchRestaurantStatus();
		expect(names()).toEqual(["M-ALL"]);
	});

	it("keep a menu on its days within its hours, and the clock is read again at each status check", async () => {
		await store.fetchActiveMenus();
		vi.setSystemTime(at(18, "18:59"));
		await store.fetchRestaurantStatus();
		expect(names()).toEqual(["M-ALL"]);
		vi.setSystemTime(at(18, "19:00"));
		await store.fetchRestaurantStatus();
		expect(names()).toEqual(["M-ALL", "M-WE"]);
		vi.setSystemTime(at(18, "22:01"));
		await store.fetchRestaurantStatus();
		expect(names()).toEqual(["M-ALL"]);
	});

	it("still hold every active menu for what counts the dishes of the menus", async () => {
		await store.fetchActiveMenus();
		vi.setSystemTime(at(14, "20:00"));
		expect(store.activeMenus.map((menu) => menu.name)).toEqual(["M-ALL", "M-WE"]);
	});
});
