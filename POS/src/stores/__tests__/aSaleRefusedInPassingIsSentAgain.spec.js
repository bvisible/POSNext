/**
 * //// Neoffice — added file (no upstream equivalent). A sale made without the network and turned down once in passing, when the network was already back, leaves by itself (25.12.2026): it used
 * //// to stay on the till until the next cut. Seen on 24.12.2026: eight sales left together, a deadlock of the database refused one of them, and nothing sent it again.
 * //// The store and the queue (utils/offline/sync.js) are the real ones; the server, the database of the device and the state of the network are not.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const queue = vi.hoisted(() => {
	globalThis.__ = (s) => s
	return []
})
const server = vi.hoisted(() => ({ posted: [], answer: null, booked: new Set(), notToldOf: null }))
const network = vi.hoisted(() => ({ isOffline: false, tell: () => {}, getConnectionQuality: () => "good", subscribe: (listener) => (network.tell = listener) }))

vi.mock("frappe-ui", () => ({ call: vi.fn(), createResource: vi.fn() }))
vi.mock("dexie", () => import("../../utils/offline/__tests__/inMemoryDexie"))
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, args) => {
		if (!method.endsWith("submit_invoice")) {
			if (server.booked.has(args?.offline_id)) server.notToldOf?.()
			return server.booked.has(args?.offline_id) ? { synced: true, sales_invoice: "SINV-1" } : { synced: false }
		}
		const { offline_id } = JSON.parse(args.data).invoice
		server.posted.push(offline_id)
		return server.answer(offline_id)
	}),
}))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ isEnabled: false }) }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn() }) }))
vi.mock("@/utils/logger", () => ({ logger: { create: () => new Proxy({}, { get: () => vi.fn() }) } }))
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: network }))
vi.mock("@/utils/offline/db", () => ({
	getSetting: vi.fn(),
	setSetting: vi.fn(),
	db: {
		invoice_queue: {
			filter: (kept) => ({ toArray: async () => queue.filter(kept), delete: async () => {} }),
			get: async (id) => structuredClone(queue.find((row) => row.id === id)),
			update: async (id, change) => Object.assign(queue.find((row) => row.id === id), change),
			delete: async (id) => void queue.splice(queue.findIndex((row) => row.id === id), 1),
		},
	},
}))
vi.mock("@/utils/offline/workerClient", () => {
	const waiting = async () => queue.filter((row) => !row.synced && !row.superseded)
	return {
		offlineWorker: {
			getOfflineInvoices: waiting,
			getOfflineInvoiceCount: async () => (await waiting()).length,
			saveOfflineInvoice: async (data) => void queue.push(kept(queue.length + 1, data)),
		},
	}
})
vi.mock("@/utils/offline/signedIn", () => ({ sessionUserId: () => "ana@example.com" }))
vi.mock("@/utils/offline/cashMovements", () => ({ getPendingCashMovementCount: async () => 0, syncOfflineCashMovements: vi.fn(async () => ({})), preloadCashMovementDialogData: vi.fn() }))
vi.mock("@/utils/offline", async () => {
	const { deleteOfflineInvoice, syncOfflineInvoices } = await import("../../utils/offline/sync")
	return new Proxy({ deleteOfflineInvoice, syncOfflineInvoices, getPendingExpenseCount: async () => 0 }, { get: (known, name) => (name === "then" ? undefined : known[name] ?? vi.fn(async () => ({}))), has: () => true })
})

const { errorFromAnswer } = await import("@/utils/frappeRequest")
const { sessionEnded } = await import("@/utils/sessionEnded")
const { usePOSSyncStore } = await import("../posSync")

const MINUTE = 60 * 1000
const kept = (id, data = { items: [{ item_code: "brush", quantity: 1 }] }) => ({ id, offline_id: `sale-${id}`, synced: false, retry_count: 0, timestamp: Date.now(), data })
const books = (offline_id) => {
	server.booked.add(offline_id)
	return { name: `SINV-${offline_id}` }
}
const refuses = (status, exc_type, said) => () => {
	throw errorFromAnswer("submit_invoice", { status }, JSON.stringify({ exc_type, exc: '["Traceback"]', ...(said ? { _server_messages: JSON.stringify([JSON.stringify({ message: said })]) } : {}) }))
}
const aDeadlock = refuses(500, "QueryDeadlockError")
const outOfStock = refuses(417, "ValidationError", "Not enough stock.")

let store
const theNetworkIs = async (back) => {
	network.isOffline = !back
	network.tell({ isOffline: !back, quality: "good" })
	await vi.advanceTimersByTimeAsync(0)
}

beforeEach(async () => {
	vi.useFakeTimers()
	queue.length = 0
	Object.assign(server, { posted: [], answer: books, booked: new Set(), notToldOf: null })
	network.isOffline = false
	sessionEnded.value = false
	setActivePinia(createPinia())
	store = usePOSSyncStore()
	await vi.advanceTimersByTimeAsync(0)
	await theNetworkIs(false)
})
afterEach(() => {
	vi.clearAllTimers()
	vi.useRealTimers()
})

it("leaves by itself a moment later, once, with the network there all along", async () => {
	queue.push(kept(1), kept(2), kept(3))
	server.answer = (sale) => (sale === "sale-2" ? aDeadlock() : books(sale))
	await theNetworkIs(true)
	expect(store.pendingInvoicesCount).toBe(1)

	server.answer = books
	await vi.advanceTimersByTimeAsync(MINUTE)

	expect(store.pendingInvoicesCount).toBe(0)
	expect(server.posted).toEqual(["sale-1", "sale-2", "sale-3", "sale-2"])
	// Nothing waits any more, nothing is looked at any more
	expect(vi.getTimerCount()).toBe(0)
})

it("is sent less and less often while the server goes on failing, and never given up", async () => {
	const sentAt = []
	queue.push(kept(1))
	server.answer = () => {
		sentAt.push(Date.now())
		aDeadlock()
	}
	await theNetworkIs(true)
	await vi.advanceTimersByTimeAsync(60 * MINUTE)

	const waits = sentAt.slice(1).map((at, i) => at - sentAt[i])
	expect(waits[0]).toBeLessThanOrEqual(MINUTE / 2)
	expect(waits[3]).toBeGreaterThan(2 * waits[0])
	expect(Math.max(...waits)).toBeLessThanOrEqual(10 * MINUTE)
	expect(sentAt.length).toBeLessThan(20)
	expect(queue[0]).toMatchObject({ retry_count: 0, synced: false })

	server.answer = books
	await vi.advanceTimersByTimeAsync(10 * MINUTE)
	expect(store.pendingInvoicesCount).toBe(0)
})

it("is left alone after the third refusal of the server, which the till then says", async () => {
	queue.push(kept(1))
	server.answer = outOfStock
	await theNetworkIs(true)

	await vi.advanceTimersByTimeAsync(5 * MINUTE)
	expect([server.posted.length, store.refusedSalesCount]).toEqual([3, 1])

	await vi.advanceTimersByTimeAsync(120 * MINUTE)
	expect(server.posted).toHaveLength(3)
	expect(vi.getTimerCount()).toBe(0)
})

it("does not take along the ones the server refused for good", async () => {
	queue.push({ ...kept(1), retry_count: 3, sync_failed: true }, kept(2))
	server.answer = (sale) => (sale === "sale-1" ? outOfStock() : aDeadlock())
	await theNetworkIs(true)
	// The return of the network sends everything, as it always did
	expect(server.posted).toEqual(["sale-1", "sale-2"])
	server.posted.length = 0

	server.answer = books
	await vi.advanceTimersByTimeAsync(5 * MINUTE)

	expect(server.posted).toEqual(["sale-2"])
	expect([store.pendingInvoicesCount, store.refusedSalesCount]).toEqual([1, 1])
})

it("is not sent twice when the site had booked it before it failed", async () => {
	queue.push(kept(1))
	server.answer = (sale) => {
		books(sale)
		throw errorFromAnswer("submit_invoice", { status: 500 }, "<html>500</html>")
	}
	await theNetworkIs(true)
	expect(store.pendingInvoicesCount).toBe(1)

	await vi.advanceTimersByTimeAsync(MINUTE)

	expect(server.posted).toEqual(["sale-1"])
	expect(queue[0]).toMatchObject({ synced: true, server_invoice: "SINV-1" })
	expect(store.pendingInvoicesCount).toBe(0)
})

it("of a till this cashier has no access to stays and says why, booked or not, and leaves with a colleague who has it (26.12.2026)", async () => {
	const why = "This sale was made at a till this account has no access to. Somebody who works at that till can send it from this device."
	queue.push(kept(1), kept(2))
	server.booked.add("sale-1") // its answer was lost; the other one never arrived
	server.notToldOf = refuses(403, "PermissionError", "Not permitted")
	server.answer = refuses(403, "PermissionError", why)
	await theNetworkIs(true)
	await vi.advanceTimersByTimeAsync(5 * MINUTE)

	expect(queue).toMatchObject([1, 2].map(() => ({ synced: false, retry_count: 0, error: why })))
	expect([store.pendingInvoicesCount, store.refusedSalesCount]).toEqual([2, 0])

	server.notToldOf = null
	server.answer = books
	server.posted.length = 0
	await vi.advanceTimersByTimeAsync(10 * MINUTE)

	expect(server.posted).toEqual(["sale-2"])
	expect(queue.map(({ server_invoice }) => server_invoice)).toEqual(["SINV-1", "SINV-sale-2"])
	expect(store.pendingInvoicesCount).toBe(0)
})

it("waits for the network in a new cut, and starts again at the first pace after it", async () => {
	queue.push(kept(1))
	server.answer = aDeadlock
	await theNetworkIs(true)
	await vi.advanceTimersByTimeAsync(30 * MINUTE)

	await theNetworkIs(false)
	server.posted.length = 0
	await vi.advanceTimersByTimeAsync(30 * MINUTE)
	expect(server.posted).toEqual([])

	await theNetworkIs(true)
	expect(server.posted).toHaveLength(1)
	await vi.advanceTimersByTimeAsync(MINUTE / 2)
	expect(server.posted).toHaveLength(2)
})

it("waits for a cashier who was signed out to sign in again", async () => {
	queue.push(kept(1))
	server.answer = aDeadlock
	await theNetworkIs(true)
	server.posted.length = 0

	sessionEnded.value = true
	await vi.advanceTimersByTimeAsync(30 * MINUTE)
	expect(server.posted).toEqual([])

	server.answer = books
	sessionEnded.value = false
	await vi.advanceTimersByTimeAsync(0)
	expect(store.pendingInvoicesCount).toBe(0)
})

it("leaves too when it was kept with the network already there", async () => {
	await theNetworkIs(true)
	await store.saveInvoiceOffline({ items: [{ item_code: "brush", quantity: 1 }] })
	expect(store.pendingInvoicesCount).toBe(1)

	await vi.advanceTimersByTimeAsync(MINUTE)

	expect(server.posted).toEqual(["sale-1"])
	expect(store.pendingInvoicesCount).toBe(0)
})

it("leaves the window of the sales that wait as well, under the eyes of whoever has it open", async () => {
	queue.push(kept(1))
	server.answer = aDeadlock
	await theNetworkIs(true)
	await store.loadPendingInvoices()
	expect(store.pendingInvoicesList).toHaveLength(1)

	server.answer = books
	await vi.advanceTimersByTimeAsync(MINUTE)

	expect(store.pendingInvoicesList).toEqual([])
	expect(store.isSyncing).toBe(false)
})

it("is not looked for any more once it was deleted here", async () => {
	queue.push({ ...kept(1), user: "ana@example.com" })
	server.answer = aDeadlock
	await theNetworkIs(true)
	await store.deleteOfflineInvoice(1)
	server.posted.length = 0

	await vi.advanceTimersByTimeAsync(30 * MINUTE)

	expect(server.posted).toEqual([])
	expect(vi.getTimerCount()).toBe(0)
})
