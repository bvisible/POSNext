/**
 * //// Neoffice — added file (no upstream equivalent). An expense paid from the drawer without the network and turned down in passing leaves by itself, at the pace of the sales and of the cash
 * //// movements (25.12.2026): it used to wait for the next cut, to keep the shift from closing meanwhile, and after three failures nothing sent it any more, not even the person who asked for it.
 * //// The store and the queues are the real ones; the server, the database of the device and the state of the network are not.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const kept = vi.hoisted(() => {
	globalThis.__ = (s) => s;
	return { sales: [], movements: [], expenses: [] };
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
		if (method.endsWith("check_offline_expense_synced")) {
			const entry = server.booked.get(args.offline_id);
			return { synced: Boolean(entry), journal_entry: entry || null };
		}
		const isASale = method.endsWith("submit_invoice");
		if (!isASale && !/create_(cash_entry|pos_expense)$/.test(method)) return null;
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
			toArray: async () => kept[name].filter(wanted).map((row) => ({ ...row })),
			count: async () => kept[name].filter(wanted).length,
			delete: async () => {},
		}),
		get: async (id) => ({ ...kept[name].find((row) => row.id === id) }),
		add: async (row) => kept[name].push({ ...row, id: kept[name].length + 1 }),
		update: async (id, change) =>
			Object.assign(
				kept[name].find((row) => row.id === id),
				change
			),
	});
	return {
		getSetting: vi.fn(),
		setSetting: vi.fn(),
		db: {
			invoice_queue: table("sales"),
			cash_movement_queue: table("movements"),
			expense_queue: table("expenses"),
		},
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
	const real = await import("../../utils/offline/sync");
	return new Proxy(real, {
		get: (known, name) =>
			name === "then" ? undefined : known[name] ?? vi.fn(async () => ({})),
		has: () => true,
	});
});

const { errorFromAnswer } = await import("@/utils/frappeRequest");
const { sessionEnded } = await import("@/utils/sessionEnded");
const { saveOfflineExpense } = await import("@/utils/offline/sync");
const { usePOSSyncStore } = await import("../posSync");

const MINUTE = 60 * 1000;
const ANNA = "anna@example.com";
const BEN = "ben@example.com";
const signIn = (user) => {
	document.cookie = `user_id=${encodeURIComponent(user)}; path=/`;
};
const row = (id, name, more) => ({
	id,
	offline_id: `${name}-${id}`,
	user: ANNA,
	timestamp: Date.now(),
	synced: false,
	retry_count: 0,
	...more,
});
const anExpense = (id, more = {}) =>
	row(id, "expense", {
		data: {
			pos_opening_shift: "SHIFT-1",
			pos_profile: "Till",
			expense_account: "Cleaning",
			amount: 12,
			mode_of_payment: "Cash",
			remarks: "Soap",
		},
		attachments: [],
		...more,
	});
const aMovement = (id) =>
	row(id, "cash", { data: { direction: "in", amount: 50 }, attachment: null, refused: false });
const aSale = (id) =>
	row(id, "sale", { data: { items: [{ item_code: "brush", quantity: 1 }] } });
const aReceipt = (name) => ({ name, type: "image/png", size: 4, blob: new Blob(["ink!"]) });

// Like the server: the entry of an offline id is made once, and given back to whoever asks again
const books = (id) => {
	if (!server.booked.has(id)) server.booked.set(id, `BOOKED-${server.booked.size + 1}`);
	const name = server.booked.get(id);
	return { name, journal_entry: name };
};
const says = (exc_type, words) =>
	JSON.stringify({
		exc_type,
		exc: '["Traceback"]',
		_server_messages: words && JSON.stringify([JSON.stringify(words)]),
	});
const refuses = (status, exc_type, words) => () => {
	throw errorFromAnswer("create_pos_expense", { status }, says(exc_type, words));
};
const aDeadlock = refuses(500, "QueryDeadlockError");
const isBroken = refuses(500, "ImportError");
const overTheLimit = refuses(417, "ValidationError", { message: "Over the limit of the shift" });

let store;
const theNetworkIs = async (back) => {
	network.isOffline = !back;
	network.tell({ isOffline: !back, quality: "good" });
	await vi.advanceTimersByTimeAsync(0);
};

beforeEach(async () => {
	vi.useFakeTimers();
	for (const queue of Object.values(kept)) queue.length = 0;
	Object.assign(server, { asked: [], answer: books, booked: new Map() });
	network.isOffline = false;
	sessionEnded.value = false;
	signIn(ANNA);
	setActivePinia(createPinia());
	store = usePOSSyncStore();
	await vi.advanceTimersByTimeAsync(0);
	await theNetworkIs(false);
});
afterEach(() => {
	vi.clearAllTimers();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it("leaves by itself a moment later, with nothing else waiting, and the shift can then be closed", async () => {
	kept.expenses.push(anExpense(1), anExpense(2));
	server.answer = aDeadlock;
	await theNetworkIs(true);
	expect(store.pendingExpensesCount).toBe(2);
	expect(vi.getTimerCount()).toBe(1);

	server.answer = books;
	await vi.advanceTimersByTimeAsync(MINUTE);

	expect(kept.expenses.map((e) => e.server_journal_entry)).toEqual(["BOOKED-1", "BOOKED-2"]);
	expect(store.pendingExpensesCount).toBe(0);
	expect(vi.getTimerCount()).toBe(0);
});

it("leaves after the sales and the cash movements, by the same timer", async () => {
	kept.sales.push(aSale(1));
	kept.movements.push(aMovement(1));
	kept.expenses.push(anExpense(1));
	server.answer = aDeadlock;
	await theNetworkIs(true);
	expect(vi.getTimerCount()).toBe(1);
	server.asked.length = 0;

	server.answer = books;
	await vi.advanceTimersByTimeAsync(MINUTE);

	expect(server.asked).toEqual(["sale-1", "cash-1", "expense-1"]);
	expect(store.totalPendingCount).toBe(0);
	expect(vi.getTimerCount()).toBe(0);
});

it("is never given up for a server that is broken, however long and however often the network comes back", async () => {
	kept.expenses.push(anExpense(1));
	server.answer = isBroken;
	for (let cuts = 0; cuts < 10; cuts++) {
		await theNetworkIs(false);
		await theNetworkIs(true);
	}
	server.asked.length = 0;
	await vi.advanceTimersByTimeAsync(120 * MINUTE);

	// Less and less often
	expect(server.asked.length).toBeGreaterThan(20);
	expect(server.asked.length).toBeLessThan(35);

	server.answer = books;
	await vi.advanceTimersByTimeAsync(10 * MINUTE);
	expect(kept.expenses[0]).toMatchObject({ synced: true, server_journal_entry: "BOOKED-1" });
	expect(vi.getTimerCount()).toBe(0);
});

it("leaves although an older version of the till had given it up after three failures", async () => {
	kept.expenses.push(anExpense(1, { retry_count: 3, sync_failed: true, error: "ImportError" }));
	await theNetworkIs(true);

	expect(kept.expenses[0]).toMatchObject({ synced: true, server_journal_entry: "BOOKED-1" });
});

it("is not sent again by itself once the server refused it, but is when a person asks for it", async () => {
	kept.expenses.push(anExpense(1));
	server.answer = overTheLimit;
	await theNetworkIs(true);
	expect(kept.expenses[0]).toMatchObject({ refused: true, error: "Over the limit of the shift" });
	expect(vi.getTimerCount()).toBe(0);

	// The limit is raised meanwhile
	server.answer = books;
	await vi.advanceTimersByTimeAsync(120 * MINUTE);
	await theNetworkIs(false);
	await theNetworkIs(true);
	expect(server.asked).toEqual(["expense-1"]);
	expect(store.pendingExpensesCount).toBe(1);

	const { success } = await store.syncAllPending({ askedByAPerson: true });
	expect(success).toBe(1);
	expect(kept.expenses[0]).toMatchObject({ synced: true, refused: false });
	expect(store.pendingExpensesCount).toBe(0);
});

it("is not refused while the server is still writing it", async () => {
	kept.expenses.push(anExpense(1));
	server.answer = refuses(417, "ValidationError", {
		title: "SYNC_IN_PROGRESS",
		message: "Cette dépense est en cours de traitement.",
	});
	await theNetworkIs(true);
	await vi.advanceTimersByTimeAsync(10 * 1000);
	expect(kept.expenses[0].refused).toBeFalsy();

	server.answer = books;
	await vi.advanceTimersByTimeAsync(MINUTE);
	expect(kept.expenses[0].synced).toBe(true);
});

it("makes one entry when the answer was lost", async () => {
	kept.expenses.push(anExpense(1));
	server.answer = (id) => {
		books(id);
		throw errorFromAnswer("create_pos_expense", { status: 504 }, "<html>504</html>");
	};
	await theNetworkIs(true);
	expect(store.pendingExpensesCount).toBe(1);
	// Nobody answered: nothing is said against it
	expect(kept.expenses[0].error).toBeFalsy();

	server.answer = books;
	await vi.advanceTimersByTimeAsync(MINUTE);

	expect(server.booked.size).toBe(1);
	expect(kept.expenses[0]).toMatchObject({ synced: true, server_journal_entry: "BOOKED-1" });
});

it("is its cashier's: another one's session does not send it by itself, and cannot make it refused", async () => {
	vi.setSystemTime(Date.now());
	await saveOfflineExpense(anExpense(1).data, [], { maximum_expense_amount: 100 });
	expect(kept.expenses[0].user).toBe(ANNA);
	server.answer = refuses(417, "ValidationError", { message: "Only your own open shift" });
	signIn(BEN);
	await theNetworkIs(true);
	await vi.advanceTimersByTimeAsync(60 * MINUTE);
	expect(server.asked).toEqual([]);

	// Ben presses « Synchronize »: he is told why, and Anna's expense is as it was
	const { failed, errors } = await store.syncAllPending({ askedByAPerson: true });
	expect([failed, errors[0].error.messages[0]]).toEqual([1, "Only your own open shift"]);
	expect(kept.expenses[0].refused).toBeFalsy();
	expect(kept.expenses[0].error).toBeFalsy();

	server.answer = books;
	signIn(ANNA);
	await store.syncAllPending();
	expect(kept.expenses[0].synced).toBe(true);
});

it("waits in a cut, and while its cashier is signed out", async () => {
	kept.expenses.push(anExpense(1));
	server.answer = aDeadlock;
	await theNetworkIs(true);
	server.asked.length = 0;

	await theNetworkIs(false);
	await vi.advanceTimersByTimeAsync(30 * MINUTE);
	expect(server.asked).toEqual([]);

	// The session ends during the very request: the visitor is refused, not the expense
	server.answer = () => {
		document.cookie = "user_id=Guest; path=/";
		sessionEnded.value = true;
		return refuses(403, "PermissionError")();
	};
	await theNetworkIs(true);
	expect(kept.expenses[0].refused).toBeFalsy();
	server.asked.length = 0;
	await vi.advanceTimersByTimeAsync(30 * MINUTE);
	expect(server.asked).toEqual([]);

	server.answer = books;
	signIn(ANNA);
	sessionEnded.value = false;
	await vi.advanceTimersByTimeAsync(0);
	expect(kept.expenses[0].synced).toBe(true);
});

it("sends its receipts again, and them only, once it is booked", async () => {
	const answers = [
		{ ok: true, status: 200, json: async () => ({ message: { name: "FILE-1" } }) },
		{ ok: false, status: 502, json: async () => JSON.parse("<html>502</html>") },
		{ ok: true, status: 200, json: async () => ({ message: { name: "FILE-2" } }) },
	];
	const sent = [];
	vi.stubGlobal("fetch", async (url, { body }) => {
		sent.push(body.get("file").name);
		return answers.shift();
	});
	kept.expenses.push(anExpense(1, { attachments: [aReceipt("a.png"), aReceipt("b.png")] }));
	await theNetworkIs(true);
	expect(kept.expenses[0]).toMatchObject({ synced: false, server_journal_entry: "BOOKED-1" });
	expect(kept.expenses[0].attachments.map((file) => file.name)).toEqual(["b.png"]);

	await vi.advanceTimersByTimeAsync(MINUTE);

	expect(sent).toEqual(["a.png", "b.png", "b.png"]);
	expect(server.asked).toEqual(["expense-1"]);
	expect(kept.expenses[0].synced).toBe(true);
});

it("does not send for ever a receipt the server will not take", async () => {
	let times = 0;
	vi.stubGlobal("fetch", async () => {
		times++;
		const body = says("ValidationError", { message: "No such file here" });
		return { ok: false, status: 417, json: async () => JSON.parse(body) };
	});
	kept.expenses.push(anExpense(1, { attachments: [aReceipt("a.png")] }));
	await theNetworkIs(true);
	await vi.advanceTimersByTimeAsync(120 * MINUTE);

	expect(times).toBe(1);
	expect(kept.expenses[0]).toMatchObject({
		refused: true,
		server_journal_entry: "BOOKED-1",
		error: "No such file here",
	});
	expect(vi.getTimerCount()).toBe(0);
});

it("tells the windows that are open that it has left", async () => {
	const told = [];
	const listen = ({ detail }) => told.push([detail.success, detail.failed]);
	window.addEventListener("offlineExpensesSynced", listen);
	kept.expenses.push(anExpense(1));
	server.answer = aDeadlock;
	await theNetworkIs(true);
	server.answer = books;
	await vi.advanceTimersByTimeAsync(MINUTE);
	window.removeEventListener("offlineExpensesSynced", listen);

	expect(told).toEqual([
		[0, 1],
		[1, 0],
	]);
});
