//// Neoffice — added file (no upstream equivalent). An offer on the whole ticket and a gift card are two lines wherever a sale is read (neoffice-maintenance#4340, 29.12.2026).
import { beforeAll, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s) => s
})
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn() }))
vi.mock("@/utils/offline/sync", () => ({ getOfflineInvoiceByOfflineId: vi.fn(async () => queued) }))
vi.mock("@/utils/offline/workerClient", () => ({ offlineWorker: { markOfflineInvoicePrinted: vi.fn(async () => {}) } }))
vi.mock("@/utils/offline/offlineReceiptCache", () => ({ getOfflineReceiptPayload: vi.fn(() => null) }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ settings: {} }) }))
vi.mock("frappe-ui", () => ({ call: vi.fn(), createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }) }))

const { asMuchAsTheCardCan, paidByCard, takenByTheHouse } = await import("../paidByCard")
const { hydrateLocalOnlyInvoice, printInvoiceCustom } = await import("../printInvoice")
const { orderToPrint } = await import("../provisionalTicket")
const { sumOf } = await import("../ticketRow")

/** 150.00 with 10.00 off and 40.00 of a card, kept in the queue. A line has its own discount of 5.00. */
const queued = {
	items: [{ item_code: "cut", item_name: "Cut", quantity: 1, rate: 100, amount: 100 }, { item_code: "care", item_name: "Care", quantity: 1, rate: 50, amount: 50, discount_amount: 5 }],
	grand_total: 100, total_discount: 55, discount_amount: 50, posa_gift_card_amount_used: 40, coupon_code: "GC-1", applied_coupon: { isGiftCard: true, code: "GC-1" }, payments: [],
}

describe("what a gift card paid of a sale", () => {
	it("is what the site says of an invoice, or what the card of a sale kept here paid", () => {
		expect([paidByCard({ discount_amount: 50, paid_by_gift_card: 40 }), takenByTheHouse({ discount_amount: 50, paid_by_gift_card: 40 })]).toEqual([40, 10])
		expect([paidByCard(queued), takenByTheHouse(queued)]).toEqual([40, 10])
	})

	it("is nothing for a coupon, whose 15.00 a till of before said in the same field", () => {
		const coupon = { discount_amount: 15, posa_gift_card_amount_used: 15, applied_coupon: { isGiftCard: false } }
		expect([paidByCard(coupon), takenByTheHouse(coupon)]).toEqual([0, 15])
		expect([paidByCard(null), takenByTheHouse(null)]).toEqual([0, 0])
	})

	it("reads a return the same way: its amounts are below zero", () => {
		expect([paidByCard({ discount_amount: -50, paid_by_gift_card: 40 }), takenByTheHouse({ discount_amount: -50, paid_by_gift_card: 40 })]).toEqual([40, 10])
	})

	it("is as much as it holds and as is due, whatever the cashier types: the limit of the till is for what she grants", () => {
		expect(asMuchAsTheCardCan(40, { balance: 60, due: 140 })).toBe(40)
		expect(asMuchAsTheCardCan(80, { balance: 60, due: 140 })).toBe(60)
		expect(asMuchAsTheCardCan(80, { balance: 200, due: 70 })).toBe(70)
		expect(asMuchAsTheCardCan("", { balance: 200, due: 70 })).toBe(0)
		expect(asMuchAsTheCardCan(-5, { balance: 200, due: 70 })).toBe(0)
	})
})

describe("where a sale is read", () => {
	it("the card of the history: the lines, the offer, the gift card", () => {
		const sum = sumOf({ items: [{ item_name: "Cut", qty: 1, amount: 100 }, { item_name: "Care", qty: 1, amount: 50 }], discount_amount: 50, paid_by_gift_card: 40, grand_total: 100 })
		expect([sum.discount, sum.card, sum.added]).toEqual([10, 40, 0])
	})

	it("the paper of the table before she pays", () => {
		const cart = { customer: "C", effectiveHeaderDiscount: 50, paidByTheCard: 40, invoiceItems: [], formatItemsForSubmission: () => [] }
		expect(orderToPrint(cart, null)).toMatchObject({ discount_amount: 50, paid_by_gift_card: 40 })
	})

	it("the paper of a sale of the queue: what is taken off the whole sale, without what is on its lines", async () => {
		const paper = await hydrateLocalOnlyInvoice({ name: "pos_offline_1" })
		expect([paper.discount_amount, paper.paid_by_gift_card, paper.coupon_code]).toEqual([50, 40, null])
	})

	describe("the receipt the browser prints", () => {
		let printed = ""
		beforeAll(() => {
			globalThis.window = globalThis.window || globalThis
			window.open = () => ({ document: { write: (html) => { printed = html }, close: () => {} }, focus: () => {}, print: () => {} })
		})
		const rows = async (sale) => {
			await printInvoiceCustom({ name: "SINV-1", items: [], payments: [], grand_total: 100, ...sale })
			return [...printed.matchAll(/<div class="total-row"[^>]*><span>([^<]*)<\/span><span>([^<]*)<\/span>/g)].map(([, label, amount]) => `${label} ${amount}`)
		}

		it("says them on two lines, and one alone when there is one", async () => {
			expect(await rows({ discount_amount: 50, paid_by_gift_card: 40 })).toEqual(["Additional Discount: -10.00", "Gift Card: -40.00"])
			expect(await rows({ discount_amount: 40, paid_by_gift_card: 40 })).toEqual(["Gift Card: -40.00"])
			expect(await rows({ discount_amount: 10 })).toEqual(["Additional Discount: -10.00"])
		})
	})
})
