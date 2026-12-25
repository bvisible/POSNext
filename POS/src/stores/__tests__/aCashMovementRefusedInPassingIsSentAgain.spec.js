/**
 * //// Neoffice — added file (no upstream equivalent). A cash movement (money put in the drawer, or taken out) made without the network and turned down in passing leaves by itself, at the pace of
 * //// the sales (25.12.2026): it used to wait for the next cut, and to keep the shift from closing meanwhile. What nobody asked for never gives a movement up: the money did move.
 * //// The store and the two queues are the real ones; the server, the database of the device and the state of the network are not.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const kept = vi.hoisted(() => {
	globalThis.__ = (s) => s;
	return { sales: [], movements: [] };
});
const server = vi.hoisted(() => ({ asked: [], answer: null, booked: new Map() }));
const network = vi.hoisted(() => ({
	isOffline: false,
	tell: () => {},
	getConnectionQuality: () => "good",
	subscribe: (listener) => (network.tell = listener),
}));

vi.mock("frappe-ui", () => ({ call: vi.fn(), createResource: vi.fn() }));
vi.mock("dexie", () => import("../../utils/offline/__tests__/inMemoryDexie"));
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, args) => {
		if (method.endsWith("check_offline_invoice_synced"))
			return { synced: server.booked.has(args.offline_id) };
		const isASale = method.endsWith("submit_invoice");
		if (!isASale && !method.endsWith("create_cash_entry")) return null;
		const id = isASale ? JSON.parse(args.data).invoice.offline_id : args.offline_id;
		server.asked.push(id);
		return server.answer(id);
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
	const table = (name) => ({
		filter: (wanted) => ({
			toArray: async () => structuredClone(kept[name].filter(wanted)),
			count: async () => kept[name].filter(wanted).length,
			delete: async () => {},
		}),
		get: async (id) => structuredClone(kept[name].find((row) => row.id === id)),
		update: async (id, change) =>
			Object.assign(
				kept[name].find((row) => row.id === id),
				change
			),
	});
	return {
		getSetting: vi.fn(),
		setSetting: vi.fn(),
		db: { invoice_queue: table("sales"), cash_movement_queue: table("movements") },
	};
});
vi.mock("@/utils/offline/workerClient", () => {
	const waiting = async () => kept.sales.filter((row) => !row.synced);
	return {
		offlineWorker: {
			getOfflineInvoices: waiting,
			getOfflineInvoiceCount: async () => (await waiting()).length,
		},
	};
});
vi.mock("@/utils/offline", async () => {
	const { syncOfflineInvoices } = await import("../../utils/offline/sync");
	return new Proxy(
		{ syncOfflineInvoices, getPendingExpenseCount: async () => 0 },
		{
			get: (known, name) =>
				name === "then" ? undefined : known[name] ?? vi.fn(async () => ({})),
			has: () => true,
		}
	);
});

const { errorFromAnswer } = await import("@/utils/frappeRequest");
const { sessionEnded } = await import("@/utils/sessionEnded");
const { MAX_CASH_MOVEMENT_SERVER_ERRORS, countCashMovementsKeepingTheShiftOpen } = await import(
	"@/utils/offline/cashMovements"
);
const { usePOSSyncStore } = await import("../posSync");

const MINUTE = 60 * 1000;
const ANNA = "anna@example.com";
const aSale = (id) => ({
	id,
	offline_id: `sale-${id}`,
	synced: false,
	retry_count: 0,
	timestamp: Date.now(),
	data: { items: [{ item_code: "brush", quantity: 1 }] },
});
const aMovement = (id, more = {}) => ({
	id,
	offline_id: `cash-${id}`,
	user: ANNA,
	data: {
		pos_opening_shift: "SHIFT-1",
		pos_profile: "Till",
		template_name: "Change",
		direction: "in",
		amount: 50,
		moved_at: Date.now(),
	},
	attachment: null,
	server_journal_entry: null,
	timestamp: Date.now(),
	synced: false,
	refused: false,
	retry_count: 0,
	...more,
});
// Like the server: the entry of an offline id is made once, and given back to whoever asks again
const books = (id) => {
	if (!server.booked.has(id)) server.booked.set(id, `BOOKED-${server.booked.size + 1}`);
	return { name: server.booked.get(id) };
};
const refuses = (status, exc_type) => () => {
	throw errorFromAnswer(
		"create_cash_entry",
		{ status },
		JSON.stringify({ exc_type, exc: '["Traceback"]' })
	);
};
const aDeadlock = refuses(500, "QueryDeadlockError");
const isBroken = refuses(500, "ImportError");
const shiftIsClosed = refuses(417, "ValidationError");

let store;
const theNetworkIs = async (back) => {
	network.isOffline = !back;
	network.tell({ isOffline: !back, quality: "good" });
	await vi.advanceTimersByTimeAsync(0);
};

beforeEach(async () => {
	vi.useFakeTimers();
	kept.sales.length = 0;
	kept.movements.length = 0;
	Object.assign(server, { asked: [], answer: books, booked: new Map() });
	network.isOffline = false;
	sessionEnded.value = false;
	document.cookie = `user_id=${encodeURIComponent(ANNA)}; path=/`;
	setActivePinia(createPinia());
	store = usePOSSyncStore();
	await vi.advanceTimersByTimeAsync(0);
	await theNetworkIs(false);
});
afterEach(() => {
	vi.clearAllTimers();
	vi.useRealTimers();
});

it("leaves by itself a moment later, with no sale waiting, and the shift can then be closed", async () => {
	kept.movements.push(aMovement(1), aMovement(2));
	server.answer = aDeadlock;
	await theNetworkIs(true);
	expect(await countCashMovementsKeepingTheShiftOpen("SHIFT-1")).toBe(2);

	server.answer = books;
	await vi.advanceTimersByTimeAsync(MINUTE);

	// The first one stopped the pass: they reach the server in the order they were made
	expect(server.asked).toEqual(["cash-1", "cash-1", "cash-2"]);
	expect(await countCashMovementsKeepingTheShiftOpen("SHIFT-1")).toBe(0);
	expect(store.pendingCashMovementsCount).toBe(0);
	expect(vi.getTimerCount()).toBe(0);
});

it("leaves with the sales, at the same moment: one timer for both", async () => {
	kept.sales.push(aSale(1));
	kept.movements.push(aMovement(1));
	server.answer = aDeadlock;
	await theNetworkIs(true);
	expect(vi.getTimerCount()).toBe(1);
	server.asked.length = 0;

	server.answer = books;
	await vi.advanceTimersByTimeAsync(MINUTE);

	expect(server.asked.sort()).toEqual(["cash-1", "sale-1"]);
	expect(store.totalPendingCount).toBe(0);
	expect(vi.getTimerCount()).toBe(0);
});

it("leaves beside a sale the server refused for good, which stays where it is", async () => {
	kept.sales.push({ ...aSale(1), retry_count: 3, sync_failed: true });
	kept.movements.push(aMovement(1));
	server.answer = aDeadlock;
	await theNetworkIs(true);
	server.asked.length = 0;

	server.answer = books;
	await vi.advanceTimersByTimeAsync(MINUTE);

	expect(server.asked).toEqual(["cash-1"]);
	expect([store.pendingInvoicesCount, store.pendingCashMovementsCount]).toEqual([1, 0]);
});

it("is never given up by what nobody asked for, however long the server is broken and however often the network comes back", async () => {
	kept.movements.push(aMovement(1));
	server.answer = isBroken;
	for (let cuts = 0; cuts < 2 * MAX_CASH_MOVEMENT_SERVER_ERRORS; cuts++) {
		await theNetworkIs(false);
		await theNetworkIs(true);
		await store.syncAllPending(); // the till opens, a bill is paid: the till sends what waits
	}
	server.asked.length = 0;
	await vi.advanceTimersByTimeAsync(120 * MINUTE);

	expect(kept.movements[0]).toMatchObject({ refused: false, synced: false, retry_count: 0 });
	// Less and less often
	expect(server.asked.length).toBeGreaterThan(20);
	expect(server.asked.length).toBeLessThan(35);

	server.answer = books;
	await vi.advanceTimersByTimeAsync(10 * MINUTE);
	expect(kept.movements[0]).toMatchObject({ synced: true, server_journal_entry: "BOOKED-1" });
	expect(vi.getTimerCount()).toBe(0);
});

it("is given up when a person asked for it as many times as the server failed, as before", async () => {
	kept.movements.push(aMovement(1));
	server.answer = isBroken;
	await theNetworkIs(true);
	for (let presses = 0; presses < MAX_CASH_MOVEMENT_SERVER_ERRORS; presses++) {
		expect(kept.movements[0].refused).toBe(false);
		await store.syncAllPending({ askedByAPerson: true });
	}
	expect(kept.movements[0].refused).toBe(true);
	expect(vi.getTimerCount()).toBe(0);
});

it("is not sent again once the server refused it: its shift is closed", async () => {
	kept.movements.push(aMovement(1));
	server.answer = shiftIsClosed;
	await theNetworkIs(true);
	expect(kept.movements[0].refused).toBe(true);

	server.answer = books;
	await vi.advanceTimersByTimeAsync(120 * MINUTE);

	expect(server.asked).toEqual(["cash-1"]);
	expect(vi.getTimerCount()).toBe(0);
});

it("carries the same id when the answer was lost: the server makes one entry", async () => {
	kept.movements.push(aMovement(1));
	server.answer = (id) => {
		books(id);
		throw errorFromAnswer("create_cash_entry", { status: 504 }, "<html>504</html>");
	};
	await theNetworkIs(true);
	expect(store.pendingCashMovementsCount).toBe(1);

	server.answer = books;
	await vi.advanceTimersByTimeAsync(MINUTE);

	expect(server.asked).toEqual(["cash-1", "cash-1"]);
	expect(server.booked.size).toBe(1);
	expect(kept.movements[0]).toMatchObject({ synced: true, server_journal_entry: "BOOKED-1" });
});

it("leaves the one of another cashier for that person's own session", async () => {
	kept.movements.push(aMovement(1, { user: "ben@example.com" }));
	await theNetworkIs(true);
	await vi.advanceTimersByTimeAsync(60 * MINUTE);

	expect(server.asked).toEqual([]);
	expect(vi.getTimerCount()).toBe(0);
});

it("waits in a cut, and while its cashier is signed out", async () => {
	kept.movements.push(aMovement(1));
	server.answer = aDeadlock;
	await theNetworkIs(true);
	server.asked.length = 0;

	await theNetworkIs(false);
	await vi.advanceTimersByTimeAsync(30 * MINUTE);
	expect(server.asked).toEqual([]);

	await theNetworkIs(true);
	server.asked.length = 0;
	sessionEnded.value = true;
	await vi.advanceTimersByTimeAsync(30 * MINUTE);
	expect(server.asked).toEqual([]);

	server.answer = books;
	sessionEnded.value = false;
	await vi.advanceTimersByTimeAsync(0);
	expect(kept.movements[0].synced).toBe(true);
});
