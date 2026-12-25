/** Offline preload asks for expense dialog data only when the profile allows POS expenses. */
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

const call = vi.fn(async () => null);
const asyncNoop = () => vi.fn(async () => ({}));

vi.mock("@/utils/apiWrapper", () => ({ call }));
//// Neoffice — posSync also preloads the restaurant tables (458d81a9) through the restaurant store,
//// whose import chain pulls frappe-ui's source into vitest; this spec is about expenses only.
vi.mock("@/stores/restaurant", () => ({
	useRestaurantStore: () => ({ isEnabled: false, fetchFromNetwork: vi.fn() }),
}));
//// Neoffice — posSync also counts, sends and preloads the till's drawer movements (NeoResto lot 1, task 15)
//// through a module of ours that opens the offline database; this spec runs without one.
vi.mock("@/utils/offline/cashMovements", () => ({
	getPendingCashMovementCount: vi.fn(async () => 0),
	syncOfflineCashMovements: vi.fn(async () => ({ success: 0, failed: 0, skipped: 0, errors: [] })),
	preloadCashMovementDialogData: vi.fn(async () => true),
	//// Neoffice — semicolons as upstream v3.0.0 writes this file: the merge took its style for the whole spec
}));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn() }),
}));
vi.mock("@/utils/logger", () => ({
	logger: { create: () => new Proxy({}, { get: () => vi.fn() }) },
}));
vi.mock("@/utils/offline/offlineState", () => ({
	offlineState: { isOffline: false, getConnectionQuality: () => "good", subscribe: vi.fn() },
}));
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: new Proxy({}, { get: () => vi.fn(async () => ({})) }),
}));
vi.mock("@/utils/offline", () => ({
	cacheCustomersFromServer: asyncNoop(),
	cachePaymentMethodsFromServer: asyncNoop(),
	cacheSalesPersonsFromServer: asyncNoop(),
	syncOfflineInvoices: asyncNoop(),
	syncOfflineExpenses: asyncNoop(),
	saveOfflineExpense: asyncNoop(),
	getPendingExpenses: vi.fn(async () => []),
	getPendingExpenseCount: vi.fn(async () => 0),
	deleteOfflineExpense: asyncNoop(),
	discardOfflineExpenseAttachments: asyncNoop(),
	cacheExpenseDialogData: asyncNoop(),
	cacheInvoiceHistory: asyncNoop(),
	cacheUnpaidInvoices: asyncNoop(),
	cacheUnpaidSummary: asyncNoop(),
}));

globalThis.__ = (s) => s;

const { usePOSSyncStore } = await import("../posSync");
//// Neoffice — for the tests of a person who leaves meanwhile, below
const { cacheCustomersFromServer, cacheExpenseDialogData, cachePaymentMethodsFromServer, cacheSalesPersonsFromServer } = await import("@/utils/offline");
const { preloadCashMovementDialogData } = await import("@/utils/offline/cashMovements");
const { tellOfASignOut } = await import("@/utils/signOuts");
const EXPENSE_METHOD = "pos_next.api.expenses.get_expense_dialog_data";

describe("posSync offline preload: expense dialog data", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		call.mockClear();
	});

	it("skips the expense call when POS expense is disabled on the profile", async () => {
		await usePOSSyncStore().preloadDataForOffline(
			{ name: "P", posa_allow_pos_expense: 0 },
			"SHIFT-1"
		);

		expect(call.mock.calls.map(([method]) => method)).not.toContain(EXPENSE_METHOD);
	});

	it("loads expense dialog data when POS expense is enabled", async () => {
		await usePOSSyncStore().preloadDataForOffline(
			{ name: "P", posa_allow_pos_expense: 1 },
			"SHIFT-1"
		);

		expect(call.mock.calls.map(([method]) => method)).toContain(EXPENSE_METHOD);
	});
});

//// Neoffice — the person signs out while the till still prepares what it keeps for a cut: the rest was asked in nobody's name, and the site refused it (403, 25.12.2026)
describe("posSync offline preload: the person leaves meanwhile", () => {
	const TILL = { name: "P", posa_allow_pos_expense: 1 };
	const prepare = () => usePOSSyncStore().preloadDataForOffline(TILL, "SHIFT-1");
	const asked = () => call.mock.calls.map(([method]) => method);
	const leavesWhile = (reading) => reading.mockImplementationOnce(async () => (tellOfASignOut(), {}));

	beforeEach(() => {
		setActivePinia(createPinia());
		vi.clearAllMocks();
	});

	it("asks for nothing more, and keeps nothing of what was on its way", async () => {
		leavesWhile(call);

		await prepare();

		expect(asked()).toEqual([EXPENSE_METHOD]);
		expect(cacheExpenseDialogData).not.toHaveBeenCalled();
		expect(preloadCashMovementDialogData).not.toHaveBeenCalled();
		expect(cacheCustomersFromServer).not.toHaveBeenCalled();
	});

	it.each([
		["the ways to pay", cachePaymentMethodsFromServer],
		["the sales persons", cacheSalesPersonsFromServer],
	])("stops as well when she leaves during %s", async (_, reading) => {
		leavesWhile(reading);

		await prepare();

		expect(asked()).toEqual([]);
	});

	it("prepares the till again for who signs in next", async () => {
		leavesWhile(call);
		await prepare();

		await prepare();

		expect(asked()).toContain("pos_next.api.invoices.get_invoices");
		expect(cacheCustomersFromServer).toHaveBeenCalledTimes(1);
	});
});
