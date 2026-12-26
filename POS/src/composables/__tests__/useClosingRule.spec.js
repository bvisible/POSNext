//// Neoffice — added file (no upstream equivalent). What keeps a session open, asked by every way to close one (25.12.2026).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const device = vi.hoisted(() => ({ expenses: 0, movements: {}, sales: 0, written: [] }));
const rights = vi.hoisted(() => ({}));
const site = vi.hoisted(() => ({ call: null }));
const said = vi.hoisted(() => []);
const store = vi.hoisted(() => ({}));
vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s;
});
vi.mock("@/stores/posSync", () => ({ usePOSSyncStore: () => store }));
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ can: rights }) }));
vi.mock("@/utils/apiWrapper", () => ({ call: (...args) => site.call(...args) }));
vi.mock("@/utils/offline/sync", () => ({ getPendingExpenses: async () => device.written }));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showError: (words) => said.push(words) }),
}));
vi.mock("@/utils/offline/cashMovements", () => ({
	canCloseShiftWithPendingCashMovements: (count) => !(count > 0),
	countCashMovementsKeepingTheShiftOpen: async (session) => device.movements[session] || 0,
	sessionUserId: () => "maud@example.test",
}));
const { useClosingRule } = await import("../useClosingRule");

beforeEach(() => {
	Object.assign(device, { expenses: 0, movements: {}, sales: 0, written: [] });
	rights.manage_till_settings = true;
	site.call = vi.fn(async () => ({
		message: [{ opening_shift: "SHIFT-2", user: "ana@example.test", full_name: "Ana" }],
	}));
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

//// Neoffice — until 26.12.2026 only the colleague could send it, and the manager was told so
describe("an expense of a colleague, which a till manager can send", () => {
	const written = (user, amount) => ({ user, data: { pos_profile: "Till", amount } });

	it("is named to a till manager, with how much: the closing stays shut", async () => {
		Object.assign(device, {
			expenses: 3,
			written: [
				written("ana@example.test", 15),
				written("ana@example.test", 2.5),
				written("maud@example.test", 9),
			],
		});
		expect(await mayClose()).toBe(false);
		expect(said).toHaveLength(1);
		expect(said[0]).toContain("Sync or delete pending offline expenses");
		expect(said[0]).toMatch(/Ana.*17\.50/);
		//// Neoffice — the way there, by the words of the button
		expect(said[0]).toMatch(/send.*« POS Expense »/i);
		expect(said[0]).not.toContain("maud");
		expect(site.call).toHaveBeenCalledWith("pos_next.api.open_shifts.get_open_shifts_roster", {
			pos_profile: "Till",
		});
	});

	it("is never named to a cashier", async () => {
		rights.manage_till_settings = false;
		Object.assign(device, { expenses: 1, written: [written("ana@example.test", 15)] });
		expect(await mayClose()).toBe(false);
		expect(said[0]).not.toMatch(/\bAna\b|ana@|15/);
		expect(site.call).not.toHaveBeenCalled();
	});

	// It is not hers to delete any more (26.12.2026): she was still told to
	it("tells a cashier who can send it or delete it, and to deal with her own", async () => {
		rights.manage_till_settings = false;
		Object.assign(device, { expenses: 1, written: [written("ana@example.test", 15)] });
		expect(await mayClose()).toBe(false);
		expect(said[0]).toMatch(/another cashier.*till manager.*« POS Expense »/s);
		expect(said[0]).not.toContain("Sync or delete");

		device.written.push(written("maud@example.test", 9));
		expect(await mayClose()).toBe(false);
		expect(said[1]).toMatch(/Sync or delete pending offline expenses.*another cashier/s);

		device.written = [written("maud@example.test", 9)];
		expect(await mayClose()).toBe(false);
		expect(said[2]).not.toContain("another cashier");
	});

	it("tells a cashier that one which names nobody is a till manager's to delete", async () => {
		rights.manage_till_settings = false;
		Object.assign(device, { expenses: 1, written: [written(undefined, 15)] });
		expect(await mayClose()).toBe(false);
		expect(said[0]).toMatch(/does not say who wrote it down.*till manager/s);
		expect(said[0]).not.toMatch(/Sync or delete|another cashier/);

		device.written.push(written("maud@example.test", 9));
		expect(await mayClose()).toBe(false);
		expect(said[1]).toMatch(/Sync or delete pending offline expenses.*does not say who wrote it down/s);
	});

	it("says no more than before for the manager's own, nor when the site does not answer", async () => {
		Object.assign(device, { expenses: 1, written: [written("maud@example.test", 9)] });
		await mayClose();
		device.written = [written("ana@example.test", 15)];
		site.call.mockRejectedValue(new Error("down"));
		await mayClose();
		// Without her name, the account she signs in with
		expect(said[0]).toMatch(/closed\.$/);
		expect(said[1]).toMatch(/ana@example\.test.*15\.00/);
	});
});

describe("who it is, when it cannot be known", () => {
	it("keeps no refusal without its reason", async () => {
		Object.assign(device, { expenses: 1, written: null });
		expect(await mayClose()).toBe(false);
		expect(said).toEqual([expect.stringMatching(/^Sync or delete .* closed\.$/)]);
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
