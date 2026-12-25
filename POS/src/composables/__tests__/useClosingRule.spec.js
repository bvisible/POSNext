//// Neoffice — added file (no upstream equivalent). What keeps a session open, asked by every way to close one (25.12.2026).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const device = vi.hoisted(() => ({ expenses: 0, movements: {}, sales: 0 }));
const said = vi.hoisted(() => []);
const store = vi.hoisted(() => ({}));
vi.hoisted(() => {
	globalThis.__ = (s) => s;
});
vi.mock("@/stores/posSync", () => ({ usePOSSyncStore: () => store }));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showError: (words) => said.push(words) }),
}));
vi.mock("@/utils/offline/cashMovements", () => ({
	canCloseShiftWithPendingCashMovements: (count) => !(count > 0),
	countCashMovementsKeepingTheShiftOpen: async (session) => device.movements[session] || 0,
}));
const { useClosingRule } = await import("../useClosingRule");

beforeEach(() => {
	Object.assign(device, { expenses: 0, movements: {}, sales: 0 });
	said.length = 0;
	Object.assign(store, {
		isOffline: false,
		pendingExpensesCount: 0,
		hasPendingInvoices: false,
		updatePendingCount: async () =>
			Object.assign(store, {
				pendingExpensesCount: device.expenses,
				hasPendingInvoices: device.sales > 0,
			}),
		syncAllPending: vi.fn(async () => ({ success: 1 })),
	});
});
const mayClose = () => useClosingRule().readyToClose("SHIFT-1");

describe("what keeps a session open", () => {
	it("is an expense that waits on the device, and it is said", async () => {
		device.expenses = 1;
		expect(await mayClose()).toBe(false);
		expect(said).toEqual([expect.stringContaining("Sync or delete pending offline expenses")]);
	});

	it("is a cash movement of that session, not of another one", async () => {
		device.movements = { "SHIFT-1": 1 };
		expect(await mayClose()).toBe(false);
		expect(said).toEqual([
			expect.stringContaining("Sync or delete the cash movements waiting to be sent"),
		]);

		device.movements = { "SHIFT-2": 1 };
		expect(await mayClose()).toBe(true);
	});

	it("is never a sale: it is sent first, and the closing opens whether it left or not", async () => {
		device.sales = 1;
		expect(await mayClose()).toBe(true);
		store.syncAllPending.mockRejectedValue(new Error("down"));
		expect(await mayClose()).toBe(true);
		// No argument: nobody asked for it, no try is counted against what waits
		expect(store.syncAllPending.mock.calls).toEqual([[], []]);
		expect(said).toEqual([]);
	});

	it("sends nothing in a cut, nor when nothing waits", async () => {
		expect(await mayClose()).toBe(true);
		Object.assign(device, { sales: 1 });
		store.isOffline = true;
		expect(await mayClose()).toBe(true);
		expect(store.syncAllPending).not.toHaveBeenCalled();
	});
});

describe("the ways to close a session", () => {
	it("all ask here: a screen that opens the closing window calls the rule", () => {
		const src = path.resolve(__dirname, "../..");
		const screens = readdirSync(src, { recursive: true })
			.filter((file) => file.endsWith(".vue"))
			// Upstream's former home page: no route leads to it
			.filter((file) => file !== path.join("pages", "Home.vue"))
			.filter((file) =>
				/<ShiftClosingDialog/.test(readFileSync(path.join(src, file), "utf8"))
			);

		expect(screens.sort()).toEqual([
			path.join("components", "ShiftOpeningDialog.vue"),
			path.join("pages", "POSSale.vue"),
		]);
		for (const file of screens)
			expect(readFileSync(path.join(src, file), "utf8"), file).toContain("useClosingRule()");
	});
});
