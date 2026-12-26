/**
 * //// Neoffice — added file (no upstream equivalent). An expense written down without the network waits on the device for whoever signs in there. Any of them could delete it, and the money that had
 * //// left the drawer was then written nowhere: it is its cashier's to delete, or a till manager's (product owner, 26.12.2026). Asked at the queue, whatever window the press comes from.
 * //// The store and the queue are the real ones; the server and the database of the device are not.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, expect, it, vi } from "vitest";

const kept = vi.hoisted(() => {
	globalThis.__ = (s) => s;
	return { expenses: new Map() };
});
const rights = vi.hoisted(() => ({}));
const said = vi.hoisted(() => []);

vi.mock("frappe-ui", () => ({ call: vi.fn(), createResource: vi.fn() }));
vi.mock("dexie", () => import("../../utils/offline/__tests__/inMemoryDexie"));
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method) => {
		if (method.endsWith("create_pos_expense")) throw new Error("Not your open shift");
		return { synced: false };
	}),
}));
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ isEnabled: false, can: rights }) }));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: (words) => said.push(words), showWarning: vi.fn() }),
}));
vi.mock("@/utils/logger", () => ({
	logger: { create: () => new Proxy({}, { get: () => vi.fn() }) },
}));
vi.mock("@/utils/offline/offlineState", () => ({
	offlineState: { isOffline: false, getConnectionQuality: () => "good", subscribe: () => {} },
}));
vi.mock("@/utils/offline/db", () => {
	const table = (rows) => ({
		filter: (wanted) => {
			const found = () => [...rows.values()].filter(wanted);
			return {
				toArray: async () => found().map((row) => ({ ...row })),
				count: async () => found().length,
				delete: async () => {},
			};
		},
		get: async (id) => rows.get(id),
		update: async (id, change) => Object.assign(rows.get(id), change),
		delete: async (id) => rows.delete(id),
	});
	return {
		getSetting: vi.fn(),
		setSetting: vi.fn(),
		db: {
			invoice_queue: table(new Map()),
			cash_movement_queue: table(new Map()),
			expense_queue: table(kept.expenses),
		},
	};
});
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: { getOfflineInvoices: async () => [], getOfflineInvoiceCount: async () => 0 },
}));
vi.mock("@/utils/offline", async () => {
	const real = await import("../../utils/offline/sync");
	return new Proxy(real, {
		get: (known, name) => (name === "then" ? undefined : known[name] ?? vi.fn(async () => ({}))),
		has: () => true,
	});
});

const { usePOSSyncStore } = await import("../posSync");
const { syncFailure } = await import("@/utils/syncFailure");

const ANAS = 1;
const BEAS = 2;
const NOBODYS = 3;
const signedIn = (who) => {
	document.cookie = `user_id=${encodeURIComponent(`${who}@example.com`)}; path=/`;
};

let store;
beforeEach(() => {
	kept.expenses.clear();
	for (const [id, user] of [[ANAS, "ana@example.com"], [BEAS, "bea@example.com"], [NOBODYS, undefined]])
		kept.expenses.set(id, {
			id,
			offline_id: `expense-${id}`,
			user,
			data: { pos_opening_shift: "SHIFT", pos_profile: "Till", expense_account: "Cleaning", amount: 12, mode_of_payment: "Cash", remarks: "Soap" },
			attachments: [],
			timestamp: Date.now(),
			synced: false,
		});
	said.length = 0;
	rights.manage_till_settings = false;
	signedIn("bea");
	setActivePinia(createPinia());
	store = usePOSSyncStore();
});

it("stays on the device when another cashier deletes it, and she reads who can", async () => {
	await expect(store.deleteOfflineExpense(ANAS)).rejects.toThrow(/Only the cashier who wrote it down or a till manager/);

	expect([...kept.expenses.keys()]).toEqual([ANAS, BEAS, NOBODYS]);
	expect(said).toEqual([expect.stringContaining("a till manager")]);
});

it("goes when its cashier deletes it, and so does one that names nobody", async () => {
	await store.deleteOfflineExpense(BEAS);
	// Written down before the queue kept who did it
	await store.deleteOfflineExpense(NOBODYS);

	expect([...kept.expenses.keys()]).toEqual([ANAS]);
	expect(store.pendingExpensesCount).toBe(1);
});

it("goes when a till manager deletes it", async () => {
	rights.manage_till_settings = true;
	signedIn("maud");
	await store.deleteOfflineExpense(ANAS);

	expect(kept.expenses.has(ANAS)).toBe(false);
	expect(said).toEqual([]);
});

// « Sync » sends all that waits, a colleague's too: the window that says one was refused offered « Delete Expense »
it("is not offered for deletion to another cashier by the window of a failed sending", async () => {
	const failures = async () => {
		const { errors } = await store.syncAllPending({ askedByAPerson: true });
		return Object.fromEntries(errors.map((one) => [one.expenseId, syncFailure(one, one.offlineId, "Not your open shift")]));
	};
	let { [ANAS]: ofAna, [BEAS]: ofBea } = await failures();
	expect(ofAna.data.failedExpenseId).toBeFalsy();
	expect(ofAna.message).toMatch(/Not your open shift.*Only the cashier who wrote it down or a till manager/s);
	expect(ofAna.message).not.toContain("remove it");
	expect(ofBea.data.failedExpenseId).toBe(BEAS);
	expect(ofBea.message).toContain("remove it");

	rights.manage_till_settings = true;
	signedIn("maud");
	({ [ANAS]: ofAna } = await failures());
	expect(ofAna.data.failedExpenseId).toBe(ANAS);
});

it("leaves a sale that failed as it was", () => {
	const { data, message } = syncFailure({ invoiceId: 7, customer: "Someone" }, "Someone", "No stock");
	expect(data).toEqual({ failedInvoiceId: 7, failedExpenseId: undefined });
	expect(message).toBe("Failed to sync {0}\n\n{1}\n\nYou can review or remove it from the offline queue if needed.");
});
