/**
 * //// Neoffice — added file (no upstream equivalent). The payment of a table says what the till read of its order (24.12.2026): changed at another device since, the server refuses it
 * //// and the bill is read again, instead of the guest paying a bill that leaves out the dishes the other waiter added, or wiping them.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const server = vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? `${s} ${args.join(" ")}` : s)
	return { sent: [], refuseThePayment: false, refusals: [], changedElsewhere: null }
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: (options) => {
		const url = options?.url ?? ""
		const submit = vi.fn(async (params) => {
			server.sent.push({ url, params: structuredClone(params) })
			if (url.endsWith("submit_invoice") && server.refuseThePayment) {
				throw Object.assign(new Error("not enough stock"), { exc_type: "ValidationError" })
			}
			if (url.endsWith("submit_invoice") && server.refusals.length) {
				throw Object.assign(new Error("refused"), { exc_type: server.refusals.shift() })
			}
			if (url.endsWith("update_invoice")) {
				return { name: "SINV-T1", grand_total: 21.5, ...(server.changedElsewhere ? { changed_elsewhere: server.changedElsewhere } : {}) }
			}
			if (url.endsWith("submit_invoice")) return { name: "SINV-T1" }
			return { items: [], free_items: [], applied_pricing_rules: [], discount_amount: 0 }
		})
		return { submit, reload: vi.fn(), fetch: vi.fn() }
	},
}))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn() }),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }),
}))

const { usePOSCartStore } = await import("../posCart")

const dish = (code, more = {}) => ({ item_code: code, item_name: code, rate: 10, price_list_rate: 10, uom: "Nos", stock_uom: "Nos", conversion_factor: 1, ...more })
const drafts = () => server.sent.filter((call) => call.url.endsWith("update_invoice")).map((call) => call.params.data)
const payments = () => server.sent.filter((call) => call.url.endsWith("submit_invoice")).map((call) => call.params)

let cart
beforeEach(() => {
	server.sent = []
	Object.assign(server, { refuseThePayment: false, refusals: [], changedElsewhere: null })
	setActivePinia(createPinia())
	cart = usePOSCartStore()
	cart.setRestaurantTable({ name: "t1", table_name: "T1" })
	cart.addItem(dish("SOUP", { kds_status: "Delivered", stored_rows: ["row-soup"] }), 2)
	cart.customer = "CUST-1"
	cart.rememberTheOrderRead({ name: "SINV-T1", joined_by_row: 1, items: [{ name: "row-soup", qty: 2 }] })
})

// The key of a checkout outlives the store: it ends with the cart
afterEach(() => cart.clearCart())

describe("the payment of a table", () => {
	it("says what was read of the order, and the row of each line", async () => {
		await cart.submitInvoice()

		const [draft] = drafts()
		expect(draft.read_order).toMatchObject({ rows: { "row-soup": 2 }, customer: "CUST-1", restaurant_table: "t1" })
		expect(draft.items.map((line) => [line.item_code, line.order_rows])).toEqual([["SOUP", ["row-soup"]]])
	})

	it("names the order it settles, so that one paid or moved at another device is not looked for on the table", async () => {
		cart.$patch({ currentDraftId: "SINV-T1" })

		await cart.submitInvoice()

		expect(drafts()[0].pays_order).toBe("SINV-T1")
		// The server refuses a sale that names two documents
		expect(drafts()[0]).not.toHaveProperty("name")
	})

	it("is the same payment when Pay is pressed again on the same cart: one draft, one key", async () => {
		cart.addItem(dish("COLA"), 1)
		server.refuseThePayment = true
		await cart.submitInvoice().catch(() => {})
		await cart.submitInvoice().catch(() => {})

		expect(drafts()).toHaveLength(1)
		const keys = payments().map((payment) => payment.data.client_request_id)
		expect(keys).toHaveLength(2)
		expect(new Set(keys).size).toBe(1)
	})

	it("is measured, once the cart was changed, against the order the first try wrote", async () => {
		cart.addItem(dish("COLA"), 1)
		server.refuseThePayment = true
		await cart.submitInvoice().catch(() => {})
		const [cola] = drafts()[0].items.at(-1).order_rows

		cart.removeItem("COLA", "Nos")
		await cart.submitInvoice().catch(() => {})

		expect(drafts()).toHaveLength(2)
		expect(drafts()[1].items.map((line) => line.item_code)).toEqual(["SOUP"])
		// The cola the first try wrote is known: taken off here, it is not taken for a dish somebody else added
		expect(drafts()[1].read_order.rows).toEqual({ "row-soup": 2, [cola]: 1 })
	})

	it("names the total the draft answered, so that a bill changed in between is not submitted", async () => {
		await cart.submitInvoice()

		expect(payments()[0].data.draft_total).toBe(21.5)
	})

	it("writes the bill again, once and under the same key, when it changed before the submit", async () => {
		server.refusals = ["OrderChangedError"]

		const sale = await cart.submitInvoice()

		expect(sale.name).toBe("SINV-T1")
		expect(drafts()).toHaveLength(2)
		expect(new Set(payments().map((payment) => payment.data.client_request_id)).size).toBe(1)
	})

	it("is refused when the bill changed again: the waiter reads it", async () => {
		server.refusals = ["OrderChangedError", "OrderChangedError"]

		await expect(cart.submitInvoice()).rejects.toMatchObject({ exc_type: "OrderChangedError" })
	})

	it("says that a terminal has already taken the money, and hands over what stays on the table", async () => {
		const changed = { added: [{ item_name: "Coffee", qty: 1 }], removed: [], note: 2 }
		server.changedElsewhere = changed
		cart.$patch({ payments: [{ mode_of_payment: "Card", amount: 20, type: "Card", is_locked: true, intent_name: "PI-1" }] })

		const sale = await cart.submitInvoice()

		expect(drafts()[0].read_order.charged).toBe(1)
		expect(sale.changed_elsewhere).toEqual(changed)
	})

	it("does not say it of the cash the waiter has just typed", async () => {
		cart.$patch({ payments: [{ mode_of_payment: "Cash", amount: 20, type: "Cash" }] })

		await cart.submitInvoice()

		expect(drafts()[0].read_order).not.toHaveProperty("charged")
	})

	it("says nothing at a shop's till, whose sale nobody shares", async () => {
		await cart.clearCart()
		cart.addItem(dish("TEA"), 1)
		cart.customer = "CUST-1"

		await cart.submitInvoice()

		expect(drafts()[0]).not.toHaveProperty("read_order")
		expect(drafts()[0]).not.toHaveProperty("pays_order")
		expect(drafts()[0].items[0]).not.toHaveProperty("order_rows")
		expect(payments()[0].data).not.toHaveProperty("draft_total")
	})
})
