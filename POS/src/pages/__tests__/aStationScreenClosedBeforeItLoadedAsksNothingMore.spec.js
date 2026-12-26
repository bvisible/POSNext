/**
 * //// Neoffice — added file (no upstream equivalent). The screen of a station that opens over the till (the bar's) is closed with one press: closed before its stations had answered, it
 * //// began to listen to the site after it was gone, and went on reading the orders at every signal and every 15 seconds until the page was reloaded (asked on 26.12.2026, with the floor
 * //// that did the same: components/pos/__tests__/aFloorLeftBeforeItLoadedAsksNothingMore.spec.js).
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
	};
});
const asked = vi.hoisted(() => []);
const stations = vi.hoisted(() => ({ answer: null }));

vi.hoisted(() => {
	globalThis.__ = (text) => text;
});
vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	FeatherIcon: { template: "<i />" },
}));
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn((method) => {
		asked.push(method.split(".").pop());
		if (method.endsWith("get_preparation_stations"))
			return new Promise((resolve) => (stations.answer = resolve));
		return Promise.resolve(
			method.endsWith("get_tables") ? { areas: [], tables: [], stations: [] } : []
		);
	}),
}));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }),
}));
vi.mock("@/stores/restaurant", () => ({
	useRestaurantStore: () => ({
		tillRestaurant: "The Bistro",
		runnerEnabled: false,
		fetchRestaurantSettings: async () => {},
	}),
}));
vi.mock("@/socket", () => ({ initSocket: () => site }));

const { default: KDS } = await import("../KDS.vue");

let wrapper;
const openTheBar = () => {
	wrapper = mount(KDS, {
		props: { embedded: true, station: "BAR", restaurant: "The Bistro" },
		global: { mocks: { __: globalThis.__ } },
	});
};

beforeEach(() => {
	vi.useFakeTimers();
	asked.length = 0;
});
afterEach(() => {
	wrapper?.unmount();
	vi.useRealTimers();
});

describe("the screen of a station closed before the site has answered", () => {
	it("listens to nothing and asks nothing more", async () => {
		openTheBar();
		await flushPromises();
		wrapper.unmount();
		wrapper = undefined;
		stations.answer([{ name: "BAR", station_name: "Bar", restaurant: "The Bistro" }]);
		await flushPromises();
		expect(site.listeners()).toBe(0);

		asked.length = 0;
		site.says("kds_update");
		await vi.advanceTimersByTimeAsync(5 * 60_000);

		expect(asked).toEqual([]);
	});

	it("follows the site while it is open, and stops when it is closed", async () => {
		openTheBar();
		await flushPromises();
		stations.answer([{ name: "BAR", station_name: "Bar", restaurant: "The Bistro" }]);
		await flushPromises();
		expect(site.listeners()).toBeGreaterThan(0);
		asked.length = 0;
		site.says("kds_update");
		expect(asked).toContain("get_kds_orders");

		wrapper.unmount();
		wrapper = undefined;

		expect(site.listeners()).toBe(0);
	});
});
