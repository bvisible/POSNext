/**
 * //// Neoffice — added file (no upstream equivalent). The queue of the sales made without the network sends the one that paid a table's order, or a takeaway, as it has to leave (24.12.2026;
 * //// utils/offline/saleOfAnOrder.js).
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const queue = vi.hoisted(() => {
	globalThis.__ = (s) => s
	return []
})
const server = vi.hoisted(() => ({ posted: [], number: () => "T-031", answer: () => ({ name: "SINV-1" }), booked: null }))

vi.mock("frappe-ui", () => ({ call: vi.fn(), createResource: vi.fn() }))
vi.mock("dexie", () => import("./inMemoryDexie"))
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, args) => {
		if (method.endsWith("get_next_takeaway_number")) return server.number()
		if (method.endsWith("submit_invoice")) {
			server.posted.push(JSON.parse(args.data).invoice)
			return server.answer()
		}
		return server.booked || { synced: false }
	}),
}))
vi.mock("../offlineState", () => ({ offlineState: { isOffline: false } }))
vi.mock("../db", () => ({
	getSetting: vi.fn(),
	setSetting: vi.fn(),
	db: {
		invoice_queue: {
			filter: (kept) => ({ toArray: async () => queue.filter(kept), delete: async () => {} }),
			get: async (id) => structuredClone(queue.find((row) => row.id === id)),
			update: async (id, change) => Object.assign(queue.find((row) => row.id === id), change),
		},
	},
}))

const { syncOfflineInvoices } = await import("../sync")
const { takeInHand } = await import("../saleInHand")
const { errorFromAnswer } = await import("@/utils/frappeRequest")
const { sessionEnded } = await import("@/utils/sessionEnded")
const { itIsSettled, toGiveBack } = await import("../moneyToGiveBack")
const told = []
window.addEventListener("offlineSalesToTell", ({ detail }) => told.push(...detail))
const booked = []
window.addEventListener("offlineSalesBooked", ({ detail }) => booked.push(...detail))

const kept = (id, data) => ({ id, offline_id: `pos_offline_${id}`, synced: false, retry_count: 0, data })
const line = { item_code: "penne", quantity: 1, kds_status: "Waiting" }

beforeEach(async () => {
	queue.length = told.length = booked.length = 0
	Object.assign(server, { posted: [], number: () => "T-031", answer: () => ({ name: "SINV-1" }), booked: null })
	for (const { sale } of [...toGiveBack.value]) await itIsSettled(sale)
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

it("a sale that left while its cashier was signed out was not refused: it waits for him to sign in again", async () => {
	server.answer = () => {
		sessionEnded.value = true
		throw Object.assign(new Error("Not Permitted"), { exc_type: "PermissionError", status: 403, messages: ["Not Permitted"] })
	}
	queue.push(kept(1, { items: [line] }))
	for (let again = 0; again < 4; again++) expect(await syncOfflineInvoices()).toMatchObject({ failed: 1 })
	expect(told).toEqual([])
	expect(queue[0].sync_failed).toBeFalsy()

	sessionEnded.value = false
	server.answer = () => ({ name: "SINV-1" })
	expect(await syncOfflineInvoices()).toMatchObject({ success: 1 })
})

/** An answer of the site as Frappe writes it: the words of a refusal are in `_server_messages`, never in the message of the error. */
const answered = (status, exc_type, said) =>
	Promise.reject(errorFromAnswer("submit_invoice", { status }, JSON.stringify({ exc_type, exc: '["Traceback"]', ...(said ? { _server_messages: JSON.stringify([JSON.stringify({ message: said })]) } : {}) })))

it.each([
	["a deadlock", () => answered(500, "QueryDeadlockError")],
	["a login that expired", () => answered(401, "AuthenticationError")],
	["a person who may not send this sale", () => answered(403, "PermissionError", "Not permitted")],
])("%s refuses no sale: it says why it stays, and is sent again", async (_what, answer) => {
	server.answer = answer
	queue.push(kept(1, { items: [line] }))

	for (let again = 0; again < 4; again++) expect(await syncOfflineInvoices()).toMatchObject({ failed: 1 })

	expect(queue[0]).toMatchObject({ retry_count: 0, error: expect.stringMatching(/./) })
	expect(queue[0].sync_failed).toBeFalsy()
	expect(told).toEqual([])
	server.answer = () => ({ name: "SINV-1" })
	expect(await syncOfflineInvoices()).toMatchObject({ success: 1 })
})

it("a sale an earlier try is still booking is waited for, and never told as refused", async () => {
	vi.useFakeTimers({ toFake: ["setTimeout"] })
	server.answer = () => answered(417, "ValidationError", "This invoice is currently being processed. Please wait.")
	queue.push(kept(1, { items: [line] }))
	const sending = syncOfflineInvoices()
	await vi.advanceTimersByTimeAsync(2500)
	server.answer = () => ({ name: "SINV-1" })
	await vi.advanceTimersByTimeAsync(2500)
	expect(await sending).toMatchObject({ success: 1 })
	vi.useRealTimers()
	expect(queue[0]).toMatchObject({ synced: true, retry_count: 0 })
})

it("a sale the waiter is correcting stays here, and the ones behind it leave", async () => {
	queue.push(kept(1, { items: [line] }), kept(2, { items: [line] }))
	const letGo = await takeInHand("pos_offline_1")

	expect(await syncOfflineInvoices()).toMatchObject({ success: 1, failed: 0 })
	expect(server.posted.map((sale) => sale.offline_id)).toEqual(["pos_offline_2"])

	letGo()
	await syncOfflineInvoices()
	expect(server.posted.map((sale) => sale.offline_id)).toEqual(["pos_offline_2", "pos_offline_1"])
})

it("a sale replaced by its correction while the ones before it were leaving is not sent any more", async () => {
	queue.push(kept(1, { items: [line] }), kept(2, { items: [line] }))
	server.answer = () => {
		Object.assign(queue[1], { superseded: true })
		return { name: "SINV-1" }
	}

	await syncOfflineInvoices()

	expect(server.posted.map((sale) => sale.offline_id)).toEqual(["pos_offline_1"])
})

it("remembers that a sale may have reached the site, until the site says that it has not booked it", async () => {
	const lost = (more) => Promise.reject(Object.assign(new TypeError("Failed to fetch"), more))
	queue.push(kept(1, { items: [line] }))

	server.answer = () => lost({ notSent: true })
	await syncOfflineInvoices()
	expect(queue[0].tried).toBeFalsy()

	server.answer = () => {
		// Written before it leaves: the page may be closed before the answer comes
		expect(queue[0].tried).toBe(true)
		return lost()
	}
	await syncOfflineInvoices()
	expect(queue[0].tried).toBe(true)

	server.answer = () => answered(417, "ValidationError", "Not enough stock.")
	await syncOfflineInvoices()
	expect(queue[0].tried).toBe(false)
})

describe("guests who paid from their phone during the cut, before the waiter took the whole bill", () => {
	const PAID = { restaurant_table: "t4", place: "T4", customer: "Walk-in", items: [line], payments: [{ mode_of_payment: "Cash", amount: 48.5 }], change_amount: 0 }
	const TOTALS = { name: "SINV-1", grand_total: 48.5, paid_amount: 68.5, change_amount: 20 }

	it("are to be given back what they paid twice: the waiter is told, and the device keeps it with the name of the table", async () => {
		server.answer = () => TOTALS
		queue.push(kept(1, PAID))

		await syncOfflineInvoices()

		expect(told).toEqual([{ sale: "pos_offline_1", customer: "Walk-in", to_give_back: 20 }])
		expect(toGiveBack.value).toMatchObject([{ sale: "pos_offline_1", invoice: "SINV-1", place: "T4", amount: 20 }])
		// The name the waiter gives his table is the device's alone
		expect(server.posted[0]).not.toHaveProperty("place")
	})

	it("too when the answer of its first send was lost, and the site is found to have booked it", async () => {
		server.booked = { synced: true, sales_invoice: "SINV-1", invoice: TOTALS }
		queue.push(kept(1, PAID))

		expect(await syncOfflineInvoices()).toMatchObject({ skipped: 1 })

		expect(told).toMatchObject([{ sale: "pos_offline_1", to_give_back: 20 }])
		expect(toGiveBack.value).toHaveLength(1)
	})

	it("too when the site refuses it as a second copy: it is asked for the first", async () => {
		server.answer = () => {
			server.booked = { synced: true, sales_invoice: "SINV-1", invoice: TOTALS }
			throw Object.assign(new Error("ValidationError"), { status: 417, exc_type: "ValidationError", messages: ["This invoice has already been synced. Sales Invoice: SINV-1"] })
		}
		queue.push(kept(1, PAID))

		await syncOfflineInvoices()

		expect(queue[0]).toMatchObject({ synced: true, server_invoice: "SINV-1" })
		expect(toGiveBack.value).toMatchObject([{ invoice: "SINV-1", amount: 20 }])
	})

	it("is kept before the sale is taken off what waits: a page closed in between would lose it", async () => {
		const { serviceDb } = await import("../serviceStore")
		server.answer = () => TOTALS
		queue.push(kept(1, PAID))
		const wasSynced = []
		vi.spyOn(serviceDb.to_give_back, "put").mockImplementationOnce(async (entry) => {
			wasSynced.push(queue[0].synced)
			serviceDb.to_give_back.rows.set(entry.sale, entry)
		})

		await syncOfflineInvoices()

		expect(wasSynced).toEqual([false])
		expect(toGiveBack.value).toHaveLength(1)
		expect(queue[0].synced).toBe(true)
	})

	it("nor is an appointment a colleague had collected meanwhile lost: all this till took of it is to be given back (29.12.2026)", async () => {
		const why = "This appointment had already been collected: invoice SINV-0. To give the money back, make a return of invoice SINV-1."
		server.answer = () => ({ ...TOTALS, paid_amount: 48.5, change_amount: 0, collected_before: why })
		queue.push(kept(1, { ...PAID, restaurant_table: undefined, place: undefined, customer: "Lea" }))

		await syncOfflineInvoices()

		expect(told).toEqual([{ sale: "pos_offline_1", customer: "Lea", to_give_back: 48.5 }])
		expect(toGiveBack.value).toMatchObject([{ invoice: "SINV-1", place: "Lea", amount: 48.5, why }])
	})

	it("a bill paid once is told to nobody", async () => {
		server.answer = () => ({ ...TOTALS, paid_amount: 48.5, change_amount: 0 })
		queue.push(kept(1, PAID))

		await syncOfflineInvoices()

		expect(told).toEqual([])
		expect(toGiveBack.value).toEqual([])
	})
})

it("says which invoice each sale has become, for the window still open on it", async () => {
	queue.push(kept(1, { items: [line] }), kept(2, { items: [line] }))
	server.answer = () => ({ name: `SINV-${server.posted.length}` })

	await syncOfflineInvoices()

	expect(booked).toEqual([
		{ sale: "pos_offline_1", invoice: "SINV-1" },
		{ sale: "pos_offline_2", invoice: "SINV-2" },
	])

	booked.length = 0
	server.booked = { synced: true, sales_invoice: "SINV-3" }
	queue.push(kept(3, { items: [line] }))
	await syncOfflineInvoices()
	expect(booked).toEqual([{ sale: "pos_offline_3", invoice: "SINV-3" }])
})

describe("a sale made with a coupon while the till was cut off (29.12.2026)", () => {
	const WHY = "The coupon Welcome had already served elsewhere, on invoice SINV-0."
	const SOLD = { customer: "Lea", coupon_code: "ONCE", applied_coupon: { code: "ONCE", coupon: { used: 0 } }, items: [line] }

	it("leaves with its code; what the device keeps of the coupon for a correction stays here", async () => {
		queue.push(kept(1, SOLD))

		await syncOfflineInvoices()

		expect(server.posted).toMatchObject([{ coupon_code: "ONCE" }])
		expect(server.posted[0]).not.toHaveProperty("applied_coupon")
		expect(told).toEqual([])
	})

	it("is told when the coupon had served elsewhere meanwhile: the sale is booked", async () => {
		server.answer = () => ({ name: "SINV-1", about_its_coupon: WHY })
		queue.push(kept(1, SOLD))

		expect(await syncOfflineInvoices()).toMatchObject({ success: 1, failed: 0 })

		expect(told).toEqual([{ sale: "pos_offline_1", customer: "Lea", about_its_coupon: WHY }])
		expect(queue[0].synced).toBe(true)
	})

	it("and when the site had booked it already, without this till hearing of it", async () => {
		server.booked = { synced: true, sales_invoice: "SINV-1", invoice: { name: "SINV-1", about_its_coupon: WHY } }
		queue.push(kept(1, SOLD))

		await syncOfflineInvoices()

		expect(server.posted).toEqual([])
		expect(told).toEqual([{ sale: "pos_offline_1", customer: "Lea", about_its_coupon: WHY }])
	})
})
