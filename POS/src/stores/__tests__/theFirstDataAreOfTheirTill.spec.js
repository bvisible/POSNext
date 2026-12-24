//// Neoffice — the settings the page read at its opening are those of the till it was opened on (24.12.2026). A cashier who closes a session and opens one on another till, on the same page or in a
//// cut with what the device had kept, was given the first till's settings: a counter till became the restaurant's, or the reverse.
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

const call = vi.hoisted(() => vi.fn());
vi.mock("@/utils/apiWrapper", () => ({ call }));

const { useBootstrapStore } = await import("../bootstrap");
const FIRST = { success: true, site_name: "site", pos_profile: { name: "Restaurant" }, pos_settings: { enable_restaurant_mode: 1 } };

describe("the settings read at the opening of the page", () => {
	let store;
	beforeEach(async () => {
		setActivePinia(createPinia());
		call.mockReset().mockResolvedValue(FIRST);
		store = useBootstrapStore();
		await store.loadInitialData();
	});

	it("are given for the till they were read for, and to who names none", () => {
		expect(store.getPreloadedPOSSettings("Restaurant")).toEqual({ enable_restaurant_mode: 1 });
		expect(store.getPreloadedPOSSettings()).toEqual({ enable_restaurant_mode: 1 });
	});

	it("are not given for another till", () => {
		expect(store.getPreloadedPOSSettings("Counter")).toBeNull();
	});

	it("are read again in place: what was there stays until the server answers, and if it does not", async () => {
		let answer;
		call.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		const again = store.readAgain();
		expect(store.getPreloadedPOSProfile()).toEqual({ name: "Restaurant" });
		answer({ ...FIRST, pos_settings: { enable_restaurant_mode: 0 } });
		await again;
		expect(store.getPreloadedPOSSettings("Restaurant")).toEqual({ enable_restaurant_mode: 0 });
		call.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		await store.readAgain();
		expect(store.getPreloadedPOSSettings("Restaurant")).toEqual({ enable_restaurant_mode: 0 });
	});
});
