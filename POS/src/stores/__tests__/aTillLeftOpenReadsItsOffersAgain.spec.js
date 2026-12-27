//// Neoffice — added file (no upstream equivalent). Upstream reads the list of offers once per page and dates it from there: a till left open since
//// the day before had no offer at all from the first minute of a cut (`offersExpiredOffline`). The list is read again each hour, behind the cart.
/** @vitest-environment jsdom */
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/{(\d+)}/g, (m, n) => args[n]) : s);
});
const net = vi.hoisted(() => ({ offline: false, answer: async () => [] }));
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(() => net.answer()) }));
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}));
vi.mock("@/utils/offline", () => ({ isOffline: () => net.offline }));
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: { cacheOffers: async () => ({ success: true }), getCachedOffers: async () => [] },
}));
vi.mock("@/utils/offline/db", () => ({
	getOneTimeRedemptions: vi.fn(),
	setOneTimeRedemptions: vi.fn(),
	addOneTimeRedemptions: vi.fn(),
}));
vi.mock("@/utils/offerStrategies", () => ({ loadOfferStrategyPlugins: vi.fn(async () => {}) }));
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ currentProfile: {} }) }));
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ settings: {} }) }));

const { usePOSOffersStore } = await import("../posOffers");
const { call } = await import("@/utils/apiWrapper");

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const offer = { name: "PR-1", title: "Buy one", auto: 1, apply_on: "Item Code", eligible_items: ["BUY50"], min_qty: 2 };
const cart = {
	itemCount: 2,
	itemCodes: ["BUY50"],
	subtotal: 100,
	itemQuantities: { BUY50: 2 },
	lines: [{ item_code: "BUY50", quantity: 2, amount: 100 }],
};
const later = (time) => vi.setSystemTime(Date.now() + time);
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("a till left open reads its offers again", () => {
	let offers;
	beforeEach(async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.spyOn(console, "error").mockImplementation(() => {});
		setActivePinia(createPinia());
		offers = usePOSOffersStore();
		net.offline = false;
		net.answer = async () => [offer];
		call.mockClear();
		await offers.ensureOffersFetched("P");
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it("not before the hour: a cart that moves asks nothing", async () => {
		later(59 * MINUTE);
		await offers.ensureOffersFetched("P");
		expect(call).toHaveBeenCalledTimes(1);
	});

	it("after the hour, once, and the cart does not wait for the answer", async () => {
		later(61 * MINUTE);
		let answer;
		net.answer = () => new Promise((resolve) => (answer = resolve));
		expect(await offers.ensureOffersFetched("P")).toBe(true);
		expect(await offers.ensureOffersFetched("P")).toBe(true);
		expect(call).toHaveBeenCalledTimes(2);
		expect(offers.availableOffers.map((o) => o.name)).toEqual(["PR-1"]);

		answer([{ ...offer, name: "PR-2" }]);
		await settled();
		expect(offers.availableOffers.map((o) => o.name)).toEqual(["PR-2"]);
	});

	it("a till open since the day before keeps its offers through a cut", async () => {
		for (let hour = 0; hour < 25; hour++) {
			later(HOUR + MINUTE);
			await offers.ensureOffersFetched("P");
			await settled();
		}
		net.offline = true;
		offers.updateCartSnapshot(cart);
		expect(offers.autoEligibleOffers.map((o) => o.name)).toEqual(["PR-1"]);
	});

	it("a reading that fails leaves the offers in place, and is not asked at every article", async () => {
		later(61 * MINUTE);
		net.answer = async () => {
			throw new TypeError("Failed to fetch");
		};
		await offers.ensureOffersFetched("P");
		await settled();
		await offers.ensureOffersFetched("P");
		expect(call).toHaveBeenCalledTimes(2);
		expect(offers.availableOffers.map((o) => o.name)).toEqual(["PR-1"]);
	});
});
