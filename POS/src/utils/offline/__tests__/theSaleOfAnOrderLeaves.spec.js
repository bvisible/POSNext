/**
 * //// Neoffice — added file (no upstream equivalent). The queue of the sales made without the network sends the one that paid a table's order, or a takeaway, as it has to leave (24.12.2026;
 * //// utils/offline/saleOfAnOrder.js).
 * @vitest-environment jsdom
 */
import { beforeEach, expect, it, vi } from "vitest"

const queue = vi.hoisted(() => [])
const server = vi.hoisted(() => ({ posted: [], number: () => "T-031", answer: () => ({ name: "SINV-1" }) }))

vi.mock("frappe-ui", () => ({ call: vi.fn(), createResource: vi.fn() }))
vi.mock("../serviceStore", () => ({ toSendShelf: null }))
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, args) => {
		if (method.endsWith("get_next_takeaway_number")) return server.number()
		if (method.endsWith("submit_invoice")) {
			server.posted.push(JSON.parse(args.data).invoice)
			return server.answer()
		}
		return { synced: false }
	}),
}))
vi.mock("../offlineState", () => ({ offlineState: { isOffline: false } }))
vi.mock("../db", () => ({
	getSetting: vi.fn(),
	setSetting: vi.fn(),
	db: {
		invoice_queue: {
			filter: (kept) => ({ toArray: async () => queue.filter(kept), delete: async () => {} }),
			update: async (id, change) => Object.assign(queue.find((row) => row.id === id), change),
		},
	},
}))

const { syncOfflineInvoices } = await import("../sync")
const told = []
window.addEventListener("offlineSalesToTell", ({ detail }) => told.push(...detail))

const kept = (id, data) => ({ id, offline_id: `pos_offline_${id}`, synced: false, retry_count: 0, data })
const line = { item_code: "penne", quantity: 1, kds_status: "Waiting" }

beforeEach(() => {
	queue.length = told.length = 0
	Object.assign(server, { posted: [], number: () => "T-031", answer: () => ({ name: "SINV-1" }) })
})

it("the kitchen is asked for the dishes of a table paid a moment ago, and the note of the device stays on the device", async () => {
	queue.push(kept(1, { restaurant_table: "t4", dishes_asked_at: Date.now(), items: [line] }))

	expect(await syncOfflineInvoices()).toMatchObject({ success: 1, failed: 0 })

	expect(server.posted).toMatchObject([{ offline_id: "pos_offline_1", restaurant_table: "t4", kds_status: "Pending", items: [{ qty: 1, kds_status: "Pending" }] }])
	expect(server.posted[0]).not.toHaveProperty("dishes_asked_at")
	expect(queue[0].synced).toBe(true)
})

it("a takeaway whose number cannot be had waits, and does not hold the sales behind it", async () => {
	server.number = () => Promise.reject(new TypeError("Failed to fetch"))
	queue.push(kept(1, { takeaway_number: "T-???", items: [line] }), kept(2, { items: [line] }))

	expect(await syncOfflineInvoices()).toMatchObject({ success: 1, failed: 1 })
	expect(server.posted.map((sale) => sale.offline_id)).toEqual(["pos_offline_2"])

	server.number = () => "T-032"
	await syncOfflineInvoices()
	expect(server.posted[1]).toMatchObject({ offline_id: "pos_offline_1", takeaway_number: "T-032" })
})

it("what others ordered on the table after its bill was paid here is reported with the sale: it is still to be paid", async () => {
	const changed_elsewhere = { added: [{ item_name: "Wine", qty: 1 }], removed: [], note: 2 }
	server.answer = () => ({ name: "SINV-1", changed_elsewhere })
	queue.push(kept(1, { customer: "Walk-in", restaurant_table: "t4", items: [line] }))

	await syncOfflineInvoices()

	expect(told).toEqual([{ sale: "pos_offline_1", customer: "Walk-in", changed_elsewhere }])
})

it("a sale the server refuses says why from the first time, and is reported once: when it is no longer sent by itself", async () => {
	const said = "The order this sale pays was already <b>paid</b> or cancelled."
	server.answer = () => Promise.reject(Object.assign(new Error("submit_invoice OrderNoLongerOpenError"), { status: 417, exc_type: "OrderNoLongerOpenError", messages: [said] }))
	queue.push(kept(1, { customer: "Walk-in", items: [line] }))

	await syncOfflineInvoices()
	expect(queue[0]).toMatchObject({ retry_count: 1, error: "The order this sale pays was already paid or cancelled." })
	expect(queue[0].sync_failed).toBeFalsy()
	expect(told).toEqual([])

	for (let again = 0; again < 3; again++) await syncOfflineInvoices()
	expect(queue[0].sync_failed).toBe(true)
	expect(told).toEqual([{ sale: "pos_offline_1", customer: "Walk-in", refused: "The order this sale pays was already paid or cancelled." }])
})

it("nobody answering is the cut that goes on, not a refusal: the sale is sent again as often as it takes", async () => {
	server.answer = () => Promise.reject(new TypeError("Failed to fetch"))
	queue.push(kept(1, { items: [line] }))

	for (let again = 0; again < 4; again++) expect(await syncOfflineInvoices()).toMatchObject({ failed: 1 })

	expect(queue[0]).toMatchObject({ retry_count: 0, synced: false })
	expect(queue[0].sync_failed).toBeFalsy()
	expect(told).toEqual([])
})
