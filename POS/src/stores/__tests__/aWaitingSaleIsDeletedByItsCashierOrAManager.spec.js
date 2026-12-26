/**
 * //// Neoffice — added file (no upstream equivalent). A sale made without the network waits on the device for whoever signs in there. Any of them could delete it: the cash was in the drawer, with no
 * //// invoice and no trace. It is its cashier's to delete, or a till manager's (product owner, 26.12.2026), as an expense is. Asked at the queue, whatever window the press comes from.
 * //// The store and the queue are the real ones; the server and the database of the device are not.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, expect, it, vi } from "vitest";

const queue = vi.hoisted(() => {
	globalThis.__ = (s) => s;
	return new Map();
});
const rights = vi.hoisted(() => ({}));
const said = vi.hoisted(() => []);

vi.mock("frappe-ui", () => ({ call: vi.fn(), createResource: vi.fn() }));
vi.mock("dexie", () => import("../../utils/offline/__tests__/inMemoryDexie"));
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method) => {
		if (method.endsWith("submit_invoice")) throw new Error("Not enough stock");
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
		delete: async (id) => void rows.delete(id),
	});
	return {
		getSetting: vi.fn(),
		setSetting: vi.fn(),
		db: { invoice_queue: table(queue), cash_movement_queue: table(new Map()), expense_queue: table(new Map()) },
	};
});
vi.mock("@/utils/offline/workerClient", () => {
	const waiting = async () => [...queue.values()].filter((row) => !row.synced && !row.superseded);
	return {
		offlineWorker: {
			getOfflineInvoices: waiting,
			getOfflineInvoiceCount: async () => (await waiting()).length,
			// The worker does what it is asked to: it cannot read who is signed in
			deleteOfflineInvoice: async (id) => void queue.delete(id),
			supersedeOfflineInvoice: async (id) => void Object.assign(queue.get(id), { superseded: true }),
		},
	};
});
vi.mock("@/utils/offline", async () => {
	const real = await import("../../utils/offline/sync");
	return new Proxy(real, {
		get: (known, name) => (name === "then" ? undefined : known[name] ?? vi.fn(async () => ({}))),
		has: () => true,
	});
});

const { usePOSSyncStore } = await import("../posSync");
const { syncFailure } = await import("@/utils/syncFailure");
const { toReplaceOfflineInvoice } = await import("@/utils/offline/sync");
const { offlineState } = await import("@/utils/offline/offlineState");

const ANAS = 1;
const BEAS = 2;
const NOBODYS = 3;
const signedIn = (who) => {
	document.cookie = `user_id=${encodeURIComponent(`${who}@example.com`)}; path=/`;
};

let store;
beforeEach(() => {
	queue.clear();
	for (const [id, user] of [[ANAS, "ana@example.com"], [BEAS, "bea@example.com"], [NOBODYS, undefined]])
		queue.set(id, {
			id,
			offline_id: `sale-${id}`,
			user,
			data: { customer: "Walk-in", items: [{ item_code: "brush", quantity: 1 }], grand_total: 12.5 },
			timestamp: Date.now(),
			synced: false,
			retry_count: 0,
		});
	said.length = 0;
	localStorage.clear();
	rights.manage_till_settings = false;
	signedIn("bea");
	setActivePinia(createPinia());
	store = usePOSSyncStore();
});

it("stays on the device when another cashier deletes it, and she reads who can", async () => {
	await expect(store.deleteOfflineInvoice(ANAS)).rejects.toThrow(/Only the cashier who made this sale or a till manager/);

	expect([...queue.keys()]).toEqual([ANAS, BEAS, NOBODYS]);
	expect(said).toEqual([expect.stringContaining("a till manager can change it or delete it")]);
});

it("goes when its cashier deletes it", async () => {
	await store.deleteOfflineInvoice(BEAS);

	expect([...queue.keys()]).toEqual([ANAS, NOBODYS]);
	expect(store.pendingInvoicesCount).toBe(2);
	expect(said).toEqual([]);
});

// Made before the queue kept who did it (26.12.2026): anybody could call it hers
it("is a till manager's alone when it names nobody", async () => {
	await expect(store.deleteOfflineInvoice(NOBODYS)).rejects.toThrow(/does not say who made it.*only a till manager/);
	expect(queue.has(NOBODYS)).toBe(true);

	rights.manage_till_settings = true;
	signedIn("maud");
	await store.deleteOfflineInvoice(NOBODYS);
	expect(queue.has(NOBODYS)).toBe(false);
});

// Its session has one cashier: she is still the one who made it, as long as the device has that session open
it("is its cashier's too when it names nobody, while its session is open", async () => {
	queue.get(NOBODYS).data.posa_pos_opening_shift = "SHIFT-OF-BEA";
	const has = (name, user) => localStorage.setItem("pos_shift_data", JSON.stringify({ pos_opening_shift: { name, user } }));
	has("SHIFT-OF-BEA", "ana@example.com");
	await expect(store.deleteOfflineInvoice(NOBODYS)).rejects.toThrow(/only a till manager/);
	has("ANOTHER-SHIFT", "bea@example.com");
	await expect(store.deleteOfflineInvoice(NOBODYS)).rejects.toThrow(/only a till manager/);

	has("SHIFT-OF-BEA", "bea@example.com");
	await store.deleteOfflineInvoice(NOBODYS);
	expect(queue.has(NOBODYS)).toBe(false);
});

it("goes when a till manager deletes it", async () => {
	rights.manage_till_settings = true;
	signedIn("maud");
	await store.deleteOfflineInvoice(ANAS);

	expect(queue.has(ANAS)).toBe(false);
	expect(said).toEqual([]);
});

// In a cut the device goes by the right it was told last; one it was never told is no right
it("asks the same in a cut: the right the device knows, and none when it knows none", async () => {
	offlineState.isOffline = true;
	try {
		await store.deleteOfflineInvoice(BEAS);
		rights.manage_till_settings = undefined;
		await expect(store.deleteOfflineInvoice(ANAS)).rejects.toThrow(/a till manager can change it or delete it/);
		await expect(store.deleteOfflineInvoice(NOBODYS)).rejects.toThrow(/only a till manager/);

		rights.manage_till_settings = true;
		await store.deleteOfflineInvoice(ANAS);
		await store.deleteOfflineInvoice(NOBODYS);
		expect(queue.size).toBe(0);
	} finally {
		offlineState.isOffline = false;
	}
});

// « Sync » sends all that waits, a colleague's too: the window that says one was refused offers « Delete Invoice »
it("is not offered for deletion to another cashier by the window of a failed sending", async () => {
	const failures = async () => {
		const { errors } = await store.syncAllPending({ askedByAPerson: true });
		return Object.fromEntries(errors.map((one) => [one.invoiceId, syncFailure(one, one.customer, "Not enough stock")]));
	};
	let { [ANAS]: ofAna, [BEAS]: ofBea, [NOBODYS]: ofNobody } = await failures();
	expect(ofAna.data.failedInvoiceId).toBeFalsy();
	expect(ofAna.message).toMatch(/Not enough stock.*Only the cashier who made this sale or a till manager/s);
	expect(ofAna.message).not.toContain("remove it");
	expect(ofBea.data.failedInvoiceId).toBe(BEAS);
	expect(ofBea.message).toContain("remove it");
	expect(ofNobody.data.failedInvoiceId).toBeFalsy();
	expect(ofNobody.message).toMatch(/only a till manager can change it or delete it/s);

	rights.manage_till_settings = true;
	signedIn("maud");
	({ [ANAS]: ofAna, [NOBODYS]: ofNobody } = await failures());
	expect(ofAna.data.failedInvoiceId).toBe(ANAS);
	expect(ofNobody.data.failedInvoiceId).toBe(NOBODYS);
});

// The one that takes its place is booked, or kept, in between: the right is asked before, and what waits is marked after (26.12.2026)
it("gives its place to another sale for its cashier, or for the one who had the right when she took it in hand", async () => {
	await expect(toReplaceOfflineInvoice(ANAS)).rejects.toThrow(/Only the cashier who made this sale or a till manager can change it/);
	await expect(toReplaceOfflineInvoice(ANAS, { takenBy: "maud@example.com" })).rejects.toThrow(/a till manager can change it/);
	await expect(toReplaceOfflineInvoice(NOBODYS)).rejects.toThrow(/does not say who made it.*only a till manager can change it/);

	const replacesHers = await toReplaceOfflineInvoice(BEAS);
	expect(queue.get(BEAS).superseded).toBeUndefined();
	await replacesHers("SINV-1");
	expect(queue.get(BEAS)).toMatchObject({ superseded: true, replaced_by: "SINV-1" });

	signedIn("maud");
	await (await toReplaceOfflineInvoice(ANAS, { takenBy: "maud@example.com" }))("SINV-2");
	expect(queue.get(ANAS)).toMatchObject({ superseded: true, replaced_by: "SINV-2" });
	await store.updatePendingCount();
	expect(store.pendingInvoicesCount).toBe(1);
});
