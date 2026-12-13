/**
 * //// Neoffice — added file (no upstream equivalent). What a restaurant chose for its beepers (NeoResto, beepers layer 1, the product owner, 13.12.2026: « pas de bipeur, sur un bouton dans la commande,
 * //// et toujours »): no beepers until the server says a button or an opening, so that a restaurant that never chose, and a server that does not know the setting, are asked nothing. The three
 * //// choices say whether beepers are used at all and whether the till asks the number by itself when a table is opened.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
vi.mock("@/utils/offline/db", () => ({ db: {} }));
vi.mock("@/utils/logger", () => ({
	logger: { create: () => new Proxy({}, { get: () => vi.fn() }) },
}));

globalThis.__ = (s) => s;

const { useRestaurantStore } = await import("../restaurant");

const answered = async (store, settings) => {
	call.mockResolvedValue({ opening_hours: [], ...settings });
	await store.fetchRestaurantSettings();
};

describe("what the restaurant chose for its beepers", () => {
	let store;
	beforeEach(() => {
		setActivePinia(createPinia());
		call.mockReset();
		store = useRestaurantStore();
	});

	it("is no beepers before the server has said anything", () => {
		expect(store.beeperMode).toBe("No beepers");
		expect(store.useBeepers).toBe(false);
		expect(store.beeperAsksOnOpen).toBe(false);
	});

	it("is no beepers when the server answers without the setting", async () => {
		await answered(store, {});

		expect(store.useBeepers).toBe(false);
		expect(store.beeperAsksOnOpen).toBe(false);
	});

	it("is no beepers for a word nobody knows, and for the old tick of the check", async () => {
		for (const value of ["Always", "", null, 1, true, "1"]) {
			await answered(store, { beeper_mode: value });

			expect(store.useBeepers, String(value)).toBe(false);
			expect(store.beeperAsksOnOpen, String(value)).toBe(false);
		}
	});

	it("is used from the header's button only when it says « On a button »", async () => {
		await answered(store, { beeper_mode: "On a button" });

		expect(store.beeperMode).toBe("On a button");
		expect(store.useBeepers).toBe(true);
		expect(store.beeperAsksOnOpen).toBe(false);
	});

	it("is used and asked by itself when it says « When a table is opened »", async () => {
		await answered(store, { beeper_mode: "When a table is opened" });

		expect(store.useBeepers).toBe(true);
		expect(store.beeperAsksOnOpen).toBe(true);
	});
});
