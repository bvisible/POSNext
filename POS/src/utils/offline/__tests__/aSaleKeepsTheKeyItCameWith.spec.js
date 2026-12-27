/**
 * //// Neoffice — added file (no upstream equivalent). A payment the network left in the middle goes on on the device under the key it had begun with (24.12.2026): the site then knows the sale it
 * //// may already have booked. The queue made a new key for every sale it was given, and that one would have been booked twice.
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"

const queue = vi.hoisted(() => [])

vi.mock("frappe-ui", () => ({ call: vi.fn(), createResource: vi.fn() }))
vi.mock("../serviceStore", () => ({ toSendShelf: null }))
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn() }))
vi.mock("../offlineState", () => ({ offlineState: { isOffline: true } }))
vi.mock("../db", () => ({
	getSetting: vi.fn(),
	setSetting: vi.fn(),
	db: { invoice_queue: { add: async (row) => queue.push(row), where: () => ({ equals: (key) => ({ first: async () => queue.find((row) => row.offline_id === key) }) }) }, stock: { get: async () => null, put: async () => {} } },
}))

const { saveOfflineInvoice } = await import("../sync")
const { queuedOfflineId } = await import("../uuid")

/** The same function of the worker, which writes the queue in a till: taken out of its source, for a worker cannot be loaded here. */
function ofTheWorker() {
	const source = readFileSync(path.resolve(__dirname, "../../../workers/offline.worker.js"), "utf8")
	const start = source.indexOf("async function saveOfflineInvoice(")
	const end = source.indexOf("\n}\n", start) + 2
	const byKey = (key) => ({ first: async () => queue.find((row) => row.offline_id === key) })
	const db = { table: () => ({ add: async (row) => queue.push(row), where: () => ({ equals: byKey }) }) }
	return new Function("initDB", "queuedOfflineId", "log", `return ${source.slice(start, end)}`)(async () => db, queuedOfflineId, { info: () => {}, error: () => {} })
}

beforeEach(() => {
	queue.length = 0
})

describe.each([
	["the worker", ofTheWorker()],
	["the page itself", saveOfflineInvoice],
])("%s", (_where, save) => {
	it("keeps the key a sale came with", async () => {
		const kept = await save({ offline_id: "pos_online_1", items: [{ item_code: "soup", qty: 1 }] })

		expect(kept).toMatchObject({ success: true, offline_id: "pos_online_1" })
		expect(queue).toMatchObject([{ offline_id: "pos_online_1", data: { offline_id: "pos_online_1" } }])
	})

	it("gives one to a sale made without the network", async () => {
		const { offline_id: key } = await save({ items: [{ item_code: "soup", qty: 1 }] })

		expect(key).toMatch(/^pos_offline_/)
		expect(queue).toMatchObject([{ offline_id: key, data: { offline_id: key } }])
	})

	// Who may delete it goes by that (whoseExpense.js, 26.12.2026); it is of the row, never of what the site is sent
	it("writes down who made the sale", async () => {
		document.cookie = "user_id=ana%40example.com; path=/"
		await save({ items: [{ item_code: "soup", qty: 1 }] }, "ana@example.com")

		expect(queue).toMatchObject([{ user: "ana@example.com" }])
		expect(queue[0].data).not.toHaveProperty("user")
	})
})

it("the page tells the worker who is signed in, which cannot read it", async () => {
	document.cookie = "user_id=ana%40example.com; path=/"
	const { offlineWorker } = await import("../workerClient")
	const sent = vi.spyOn(offlineWorker, "sendMessage").mockResolvedValue({ success: true })

	await offlineWorker.saveOfflineInvoice({ items: [] })

	expect(sent).toHaveBeenCalledWith("SAVE_INVOICE", { invoiceData: { items: [] }, user: "ana@example.com" })
})
