/**
 * //// Neoffice — added file (no upstream equivalent). The sales kept on this device that the server refused for good are counted apart (24.12.2026): the header goes on saying it until somebody settles them.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, expect, it, vi } from "vitest"

const queue = vi.hoisted(() => {
	globalThis.__ = (s) => s
	return { sales: [], read: 0 }
})
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(async () => null) }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ isEnabled: false, fetchFromNetwork: vi.fn() }) }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn() }) }))
vi.mock("@/utils/logger", () => ({ logger: { create: () => new Proxy({}, { get: () => vi.fn() }) } }))
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: { isOffline: false, getConnectionQuality: () => "good", subscribe: vi.fn() } }))
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: {
		getOfflineInvoiceCount: async () => queue.sales.length,
		getOfflineInvoices: async () => {
			queue.read += 1
			return queue.sales
		},
	},
}))
vi.mock("@/utils/offline/cashMovements", () => ({ getPendingCashMovementCount: async () => 0, syncOfflineCashMovements: vi.fn(), preloadCashMovementDialogData: vi.fn() }))
vi.mock("@/utils/offline", () => new Proxy({ getPendingExpenseCount: async () => 0 }, { get: (known, name) => (name === "then" ? undefined : known[name] ?? vi.fn()), has: () => true }))

const { usePOSSyncStore } = await import("../posSync")
const settled = () => new Promise((resolve) => setTimeout(resolve))

let store
beforeEach(async () => {
	Object.assign(queue, { sales: [], read: 0 })
	setActivePinia(createPinia())
	store = usePOSSyncStore()
	await settled()
})

it("counts the ones it gave up, not those that simply wait", async () => {
	queue.sales = [{ id: 1, sync_failed: false }, { id: 2, sync_failed: true, error: "Already paid." }]

	await store.updatePendingCount()

	expect([store.pendingInvoicesCount, store.refusedSalesCount]).toEqual([2, 1])
})

it("reads no queue when nothing waits", async () => {
	await store.updatePendingCount()

	expect([store.refusedSalesCount, queue.read]).toEqual([0, 0])
})

it("knows it as soon as the last try was refused", async () => {
	queue.sales = [{ id: 2, sync_failed: true }]

	window.dispatchEvent(new CustomEvent("offlineSalesToTell", { detail: [{ sale: "s", refused: "Already paid." }] }))
	await settled()

	expect(store.refusedSalesCount).toBe(1)
})
