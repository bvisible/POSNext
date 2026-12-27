/**
 * //// Neoffice — added file (no upstream equivalent). An offer made to one customer (« always 10 % » on her file, a price agreed with one buyer) is hers alone at the till (23.12.2026):
 * //// without the network the till applies the offers itself, and gave it to every customer; the others do not see it named either.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (text, args = []) =>
		(args || []).reduce((out, arg, at) => out.replace(`{${at}}`, arg), text);
});
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(async () => []) }));
vi.mock("@/utils/offline", () => ({ isOffline: () => true }));
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: {
		getCachedOffers: vi.fn(async () => []),
		cacheOffers: vi.fn(async () => undefined),
	},
}));
vi.mock("@/utils/offline/db", () => ({
	getOneTimeRedemptions: vi.fn(async () => []),
	setOneTimeRedemptions: vi.fn(async () => undefined),
	addOneTimeRedemptions: vi.fn(async () => undefined),
}));
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ settings: {} }) }));
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ currentProfile: {} }) }));

const { usePOSOffersStore } = await import("@/stores/posOffers");

const offer = (name, extra = {}) => ({
	name,
	title: name,
	auto: 1,
	apply_on: "Item Code",
	eligible_items: ["CUT"],
	discount_percentage: 10,
	...extra,
});

describe("an offer made to one customer", () => {
	let offers;
	beforeEach(() => {
		setActivePinia(createPinia());
		offers = usePOSOffersStore();
		offers.setAvailableOffers([offer("EVERYBODY"), offer("HERS", { customer: "CUST-1" })]);
		offers.updateCartSnapshot({
			itemCount: 1,
			itemCodes: ["CUT"],
			itemQuantities: { CUT: 1 },
			itemAmounts: { CUT: 75 },
		});
	});
	const given = () => offers.autoEligibleOffers.map((row) => row.name);
	const seen = () => offers.availableOffers.map((row) => row.name);

	it("is given to her, and neither given nor shown to another customer, a walk-in or nobody", async () => {
		expect([given(), seen()]).toEqual([["EVERYBODY"], ["EVERYBODY"]]);

		await offers.loadOneTimeContextForCustomer("CUST-1");
		expect([given(), seen()]).toEqual([
			["EVERYBODY", "HERS"],
			["EVERYBODY", "HERS"],
		]);

		await offers.loadOneTimeContextForCustomer("CUST-2");
		expect(given()).toEqual(["EVERYBODY"]);

		await offers.loadOneTimeContextForCustomer("CUST-1");
		offers.clearOneTimeContext();
		expect([given(), seen()]).toEqual([["EVERYBODY"], ["EVERYBODY"]]);
	});
});
