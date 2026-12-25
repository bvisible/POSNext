/**
 * //// Neoffice — added file (no upstream equivalent). A till manager sends the expense a colleague wrote down without the network and that still waits on the device (26.12.2026): that one and no other,
 * //// because somebody pressed. The till never does it by itself, whoever is signed in. The store and the queue are the real ones; the server and the database of the device are not.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, expect, it, vi } from "vitest";

const kept = vi.hoisted(() => {
	globalThis.__ = (s) => s;
	return { expenses: [] };
});
const server = vi.hoisted(() => ({ asked: [], answer: null }));
const network = vi.hoisted(() => ({
	isOffline: false,
	getConnectionQuality: () => "good",
	subscribe: () => {},
}));

vi.mock("frappe-ui", () => ({ call: vi.fn(), createResource: vi.fn() }));
vi.mock("dexie", () => import("../../utils/offline/__tests__/inMemoryDexie"));
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, args) => {
		if (method.endsWith("check_offline_expense_synced")) return { synced: false };
		if (!method.endsWith("create_pos_expense")) return null;
		server.asked.push([args.offline_id, args.pos_opening_shift]);
		return server.answer(args.offline_id);
	}),
}));
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ isEnabled: false }) }));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn() }),
}));
vi.mock("@/utils/logger", () => ({
	logger: { create: () => new Proxy({}, { get: () => vi.fn() }) },
}));
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: network }));
vi.mock("@/utils/offline/db", () => {
	const table = (rows) => ({
		filter: (wanted) => ({
			toArray: async () => rows.filter(wanted).map((row) => ({ ...row })),
			count: async () => rows.filter(wanted).length,
			delete: async () => {},
		}),
		get: async (id) => ({ ...rows.find((row) => row.id === id) }),
		update: async (id, change) =>
			Object.assign(
				rows.find((row) => row.id === id),
				change
			),
	});
	return {
		getSetting: vi.fn(),
		setSetting: vi.fn(),
		db: {
			invoice_queue: table([]),
			cash_movement_queue: table([]),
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
		get: (known, name) =>
			name === "then" ? undefined : known[name] ?? vi.fn(async () => ({})),
		has: () => true,
	});
});

const { errorFromAnswer } = await import("@/utils/frappeRequest");
const { usePOSSyncStore } = await import("../posSync");

const anExpense = (id, user, session) => ({
	id,
	offline_id: `expense-${id}`,
	user,
	data: {
		pos_opening_shift: session,
		pos_profile: "Till",
		expense_account: "Cleaning",
		amount: 12,
		mode_of_payment: "Cash",
		remarks: "Soap",
	},
	attachments: [],
	timestamp: Date.now(),
	synced: false,
	retry_count: 0,
});

let store;
beforeEach(() => {
	document.cookie = "user_id=maud%40example.com; path=/";
	kept.expenses.length = 0;
	kept.expenses.push(
		anExpense(1, "ana@example.com", "SHIFT-ANA"),
		anExpense(2, "ana@example.com", "SHIFT-ANA"),
		{ ...anExpense(3, "maud@example.com", "SHIFT-MAUD"), refused: true }
	);
	Object.assign(server, {
		asked: [],
		answer: (id) => ({ journal_entry: `BOOKED-${id}` }),
	});
	network.isOffline = false;
	setActivePinia(createPinia());
	store = usePOSSyncStore();
});

it("sends the one that was pressed, on the session it was written for, and no other", async () => {
	expect(await store.sendExpense(1)).toMatchObject({ success: 1, failed: 0 });

	expect(server.asked).toEqual([["expense-1", "SHIFT-ANA"]]);
	expect(kept.expenses.map((row) => row.synced)).toEqual([true, false, false]);
	expect(kept.expenses[0].server_journal_entry).toBe("BOOKED-expense-1");
	// What keeps the sessions from closing is counted again at once
	expect(store.pendingExpensesCount).toBe(2);
});

it("gives back why the site refused it, and leaves it to its cashier as it was", async () => {
	server.answer = () => {
		const words = JSON.stringify([JSON.stringify({ message: "Not your open shift" })]);
		const body = JSON.stringify({ exc_type: "ValidationError", _server_messages: words });
		throw errorFromAnswer("create_pos_expense", { status: 417 }, body);
	};
	const { success, errors } = await store.sendExpense(1);

	expect(success).toBe(0);
	expect(errors[0].error.messages[0]).toBe("Not your open shift");
	expect(kept.expenses[0]).toMatchObject({ synced: false, retry_count: 0 });
	expect(kept.expenses[0].refused).toBeFalsy();
});

it("is never done by the till itself", async () => {
	await store.syncAllPending();
	expect(server.asked).toEqual([]);
});
