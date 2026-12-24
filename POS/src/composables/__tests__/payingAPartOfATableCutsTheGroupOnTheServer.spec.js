/**
 * @vitest-environment jsdom
 */
//// Neoffice — added file (no upstream equivalent). Paying a part of a restaurant table's ticket (composables/useTableSelection.js): the ticked lines are asked of the
//// server by their place on the ticket, the group they land on is put in front of the waiter, nothing is moved when nothing or everything is ticked, a refusal leaves the
//// waiter on a ticket read again, and closing the payment window unpaid sends the lines back to the group they came from.
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { usePOSSelectionStore } from "@/stores/posSelection"
import { picksForTheServer } from "@/utils/selectionPayment"
import { useTableSelection } from "../useTableSelection"

// The translation function the page provides: the words as written, the {0} filled
globalThis.__ = (text, args) => (args ? text.replace(/\{(\d+)\}/g, (_match, index) => args[index]) : text)

const calls = []
let answer
const network = vi.hoisted(() => ({ isOffline: false }))
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: network }))
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, params) => {
		calls.push({ method, params })
		if (answer instanceof Error) throw answer
		return answer
	}),
}))

// A line of the order the server holds: it has been through a send, so it carries a kitchen status
const line = (over = {}) => ({ item_code: "A", item_name: "A", uom: "Nos", quantity: 1, rate: 10, amount: 10, kds_status: "Pending", ...over })
const table = { name: "T5" }

function setup(rows) {
	setActivePinia(createPinia())
	const selection = usePOSSelectionStore()
	const cartStore = { invoiceItems: rows, restaurantTable: table, currentDraftId: "SINV-1", restaurantNote: 1 }
	const openTable = vi.fn(async () => true)
	const showError = vi.fn()
	const showWarning = vi.fn()
	selection.enter()
	return { selection, cartStore, openTable, showError, showWarning, ...useTableSelection({ cartStore, selectionStore: selection, openTable, showError, showWarning }) }
}

beforeEach(() => {
	localStorage.clear()
	calls.length = 0
	network.isOffline = false
	answer = { message: { invoice: "SINV-2", note: 2, from_note: 1, deleted: false } }
})

describe("what the server is asked to move", () => {
	it("each ticked line by its place, item and units; everything ticked is no cut", () => {
		const rows = [line({ item_code: "SOUP" }), line({ item_code: "BEER", quantity: 3 }), line({ item_code: "TART" })]
		const ticked = { SOUP: 1, BEER: 2 }

		const part = picksForTheServer(rows, (row) => ticked[row.item_code] || 0)
		const all = picksForTheServer(rows, (row) => row.quantity)

		expect(part.picks).toEqual([
			{ pos: 1, item_code: "SOUP", qty: 1 },
			{ pos: 2, item_code: "BEER", qty: 2 },
		])
		expect(part.everything).toBe(false)
		expect(all.everything).toBe(true)
	})

	it("a line that cannot be ticked keeps the ticket from being whole", () => {
		const rows = [line({ item_code: "SOUP" }), line({ item_code: "MENU", menu_group: "g1" })]

		expect(picksForTheServer(rows, (row) => row.quantity).everything).toBe(false)
	})
})

describe("cutting the group before the payment", () => {
	it("moves the ticked lines, reads the group they land on and remembers where they came from", async () => {
		const ctx = setup([line({ item_code: "SOUP" }), line({ item_code: "BEER", quantity: 3 })])
		ctx.selection.toggle(ctx.cartStore.invoiceItems[0])

		const opens = await ctx.cutTheTicket()

		expect(opens).toBe(true)
		expect(calls).toEqual([
			{ method: "pos_next.api.restaurant.move_lines_to_note", params: { invoice: "SINV-1", picks: [{ pos: 1, item_code: "SOUP", qty: 1 }] } },
		])
		expect(ctx.openTable).toHaveBeenCalledWith(table, { note: 2 })
		expect(ctx.selection.tableSplit).toEqual({ invoice: "SINV-2", note: 2, fromNote: 1, table })
		expect(ctx.selection.active).toBe(false)
	})

	it("refuses to cut while a line added since the circles were turned on is not sent, and keeps the ticks", async () => {
		const ctx = setup([line({ item_code: "SOUP" }), line({ item_code: "BEER" })])
		ctx.selection.toggle(ctx.cartStore.invoiceItems[0])
		ctx.cartStore.invoiceItems.push(line({ item_code: "SALAD", kds_status: undefined }))

		expect(await ctx.cutTheTicket()).toBe(false)

		expect(calls).toEqual([])
		expect(ctx.showWarning).toHaveBeenCalledWith("Send the new lines to the kitchen first, then choose what to pay")
		expect(ctx.selection.active).toBe(true)
		expect(ctx.selection.isPicked(ctx.cartStore.invoiceItems[0])).toBe(true)
		expect(ctx.cartStore.invoiceItems).toHaveLength(3)
	})

	it("refuses to cut while a sent dish taken off since is not told to the kitchen", async () => {
		const ctx = setup([line({ item_code: "SOUP" }), line({ item_code: "BEER" })])
		ctx.selection.toggle(ctx.cartStore.invoiceItems[0])
		ctx.cartStore.removedSentLines = [line({ item_code: "TART" })]

		expect(await ctx.cutTheTicket()).toBe(false)

		expect(calls).toEqual([])
		expect(ctx.showWarning).toHaveBeenCalledTimes(1)
	})

	it("moves nothing when nothing is ticked: the whole group is paid as always", async () => {
		const ctx = setup([line({ item_code: "SOUP" }), line({ item_code: "BEER" })])

		expect(await ctx.cutTheTicket()).toBe(true)

		expect(calls).toEqual([])
		expect(ctx.selection.tableSplit).toBe(null)
		expect(ctx.selection.active).toBe(false)
	})

	it("moves nothing when every line is ticked", async () => {
		const ctx = setup([line({ item_code: "SOUP" }), line({ item_code: "BEER", quantity: 2 })])
		ctx.cartStore.invoiceItems.forEach((row) => ctx.selection.toggle(row))

		expect(await ctx.cutTheTicket()).toBe(true)

		expect(calls).toEqual([])
		expect(ctx.selection.tableSplit).toBe(null)
	})

	it("a refusal tells the waiter why, reads the ticket again and does not open the payment", async () => {
		const ctx = setup([line({ item_code: "SOUP" }), line({ item_code: "BEER" })])
		ctx.selection.toggle(ctx.cartStore.invoiceItems[0])
		const refusal = new Error("refused")
		refusal._server_messages = JSON.stringify([JSON.stringify({ message: "The ticket changed: tick the lines again" })])
		answer = refusal

		expect(await ctx.cutTheTicket()).toBe(false)

		expect(ctx.showError).toHaveBeenCalledWith("The ticket changed: tick the lines again")
		expect(ctx.openTable).toHaveBeenCalledWith(table, { note: 1 })
		expect(ctx.selection.tableSplit).toBe(null)
		expect(ctx.selection.active).toBe(false)
	})

	it("without the network says that it needs it, and pays nothing: the ticks stay for when it is back", async () => {
		const ctx = setup([line({ item_code: "SOUP" }), line({ item_code: "BEER" })])
		ctx.selection.toggle(ctx.cartStore.invoiceItems[0])
		network.isOffline = true

		expect(await ctx.cutTheTicket()).toBe(false)

		expect(calls).toEqual([])
		expect(ctx.showWarning).toHaveBeenCalledWith("Paying a part of the table needs the network. Take the whole bill, or wait until it is back.")
		expect(ctx.selection.isPicked(ctx.cartStore.invoiceItems[0])).toBe(true)
	})

	it("says the same when the network dies on the way", async () => {
		const ctx = setup([line({ item_code: "SOUP" }), line({ item_code: "BEER" })])
		ctx.selection.toggle(ctx.cartStore.invoiceItems[0])
		answer = new TypeError("Failed to fetch")

		expect(await ctx.cutTheTicket()).toBe(false)

		expect(ctx.showWarning).toHaveBeenCalledTimes(1)
		expect(ctx.showError).not.toHaveBeenCalled()
		expect(ctx.openTable).not.toHaveBeenCalled()
		expect(ctx.selection.active).toBe(true)
	})

	it("of an order the server does not have yet is no cut, and does not pay the whole of it instead", async () => {
		const ctx = setup([line({ item_code: "SOUP" }), line({ item_code: "BEER" })])
		ctx.cartStore.currentDraftId = null
		ctx.selection.toggle(ctx.cartStore.invoiceItems[0])

		expect(await ctx.cutTheTicket()).toBe(false)

		expect(ctx.showWarning).toHaveBeenCalledWith("Send the new lines to the kitchen first, then choose what to pay")
	})

	it("a second call while the first is on its way changes nothing", async () => {
		const ctx = setup([line({ item_code: "SOUP" }), line({ item_code: "BEER" })])
		ctx.selection.toggle(ctx.cartStore.invoiceItems[0])

		const [first, second] = await Promise.all([ctx.cutTheTicket(), ctx.cutTheTicket()])

		expect(first).toBe(true)
		expect(second).toBe(false)
		expect(calls.length).toBe(1)
	})
})

describe("giving the lines back", () => {
	it("sends every line of the group made for the payment back to the group it came from and reads that group", async () => {
		const ctx = setup([line({ item_code: "SOUP" })])
		ctx.selection.tableSplit = { invoice: "SINV-2", note: 2, fromNote: 1, table }
		answer = { message: { invoice: "SINV-1", note: 1, from_note: 2, deleted: true } }

		await ctx.giveTheLinesBack()

		expect(calls).toEqual([
			{ method: "pos_next.api.restaurant.move_lines_to_note", params: { invoice: "SINV-2", picks: "all", to_note: 1 } },
		])
		expect(ctx.openTable).toHaveBeenCalledWith(table, { note: 1 })
		expect(ctx.selection.tableSplit).toBe(null)
		expect(ctx.selection.hasAPart).toBe(false)
	})

	it("when the lines cannot go back they stay on their group, and the waiter is told", async () => {
		const ctx = setup([line({ item_code: "SOUP" })])
		ctx.selection.tableSplit = { invoice: "SINV-2", note: 2, fromNote: 1, table }
		answer = new Error("down")

		await ctx.giveTheLinesBack()

		expect(ctx.showWarning).toHaveBeenCalled()
		expect(ctx.openTable).toHaveBeenCalledWith(table, { note: 2 })
		expect(ctx.selection.tableSplit).toBe(null)
	})

	it("does nothing when no group was made", async () => {
		const ctx = setup([line()])

		await ctx.giveTheLinesBack()

		expect(calls).toEqual([])
	})
})

describe("the store knows a table's group is waiting for its payment", () => {
	it("a payment can start once, and finishing the group frees the store", () => {
		const ctx = setup([line()])
		ctx.selection.tableSplit = { invoice: "SINV-2", note: 2, fromNote: 1, table }

		expect(ctx.selection.hasAPart).toBe(true)
		expect(ctx.selection.startSale()).toBe(true)
		expect(ctx.selection.startSale()).toBe(false)
		ctx.selection.finishTableSplit()
		expect(ctx.selection.hasAPart).toBe(false)
		expect(ctx.selection.settling).toBe(false)
	})
})

describe("a reload with the payment window open", () => {
	const saved = () => JSON.parse(localStorage.getItem("neo.pos.selection.table") || "null")

	async function cutThenReload() {
		const ctx = setup([line({ item_code: "SOUP" }), line({ item_code: "BEER" })])
		ctx.selection.toggle(ctx.cartStore.invoiceItems[0])
		await ctx.cutTheTicket()
		calls.length = 0
		// The page is reloaded: the stores start again, the device keeps what was written
		return setup([])
	}

	it("writes the cut to the device while the window is open, and forgets it when it is paid or given back", async () => {
		const ctx = setup([line({ item_code: "SOUP" }), line({ item_code: "BEER" })])
		ctx.selection.toggle(ctx.cartStore.invoiceItems[0])
		await ctx.cutTheTicket()

		expect(saved()).toEqual({ invoice: "SINV-2", note: 2, fromNote: 1, table: "T5", paying: false })

		await ctx.giveTheLinesBack()
		expect(saved()).toBe(null)
	})

	it("gives the lines back to their group at the next start, the same way closing the window does", async () => {
		const reloaded = await cutThenReload()
		answer = { message: { invoice: "SINV-1", note: 1, from_note: 1, deleted: true } }

		const left = await reloaded.recoverTheCut()

		expect(calls).toEqual([{ method: "pos_next.api.restaurant.move_lines_to_note", params: { invoice: "SINV-2", picks: "all", to_note: 1 } }])
		expect(left).toEqual({ paying: false, note: 1 })
		expect(saved()).toBe(null)
	})

	it("moves nothing when the payment had been sent (the group may be booked) and only says so", async () => {
		const ctx = setup([line({ item_code: "SOUP" }), line({ item_code: "BEER" })])
		ctx.selection.toggle(ctx.cartStore.invoiceItems[0])
		await ctx.cutTheTicket()
		ctx.selection.startSale()
		calls.length = 0
		const reloaded = setup([])

		const left = await reloaded.recoverTheCut()

		expect(calls).toEqual([])
		expect(left).toEqual({ paying: true, note: 2 })
		expect(saved()).toBe(null)
	})

	it("a payment that did not start after all is no payment sent", async () => {
		const ctx = setup([line({ item_code: "SOUP" }), line({ item_code: "BEER" })])
		ctx.selection.toggle(ctx.cartStore.invoiceItems[0])
		await ctx.cutTheTicket()
		ctx.selection.startSale()
		ctx.selection.giveUpSale()

		expect(saved().paying).toBe(false)
	})

	it("forgets the cut when the server refuses to give the lines back (booked since, or gone)", async () => {
		const reloaded = await cutThenReload()
		const refusal = new Error("refused")
		refusal._server_messages = JSON.stringify([JSON.stringify({ message: "The group is paid" })])
		answer = refusal

		expect(await reloaded.recoverTheCut()).toBe(null)

		expect(saved()).toBe(null)
	})

	it("keeps the cut for the next start when the server did not answer at all", async () => {
		const reloaded = await cutThenReload()
		answer = new Error("Failed to fetch")

		expect(await reloaded.recoverTheCut()).toBe(null)

		expect(saved()).not.toBe(null)
	})

	it("does nothing when the device holds no cut, or when the cut is the one being paid on this very page", async () => {
		const plain = setup([])
		expect(await plain.recoverTheCut()).toBe(null)

		const ctx = setup([line({ item_code: "SOUP" }), line({ item_code: "BEER" })])
		ctx.selection.toggle(ctx.cartStore.invoiceItems[0])
		await ctx.cutTheTicket()
		calls.length = 0
		expect(await ctx.recoverTheCut()).toBe(null)

		expect(calls).toEqual([])
		expect(saved()).not.toBe(null)
	})
})
