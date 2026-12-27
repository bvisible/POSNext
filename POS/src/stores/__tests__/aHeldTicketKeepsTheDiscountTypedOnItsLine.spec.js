/**
 * //// Neoffice — added file (no upstream equivalent). A discount typed on a line is still there when the ticket put on hold is taken up again, and when a part of a ticket has been paid
 * //// and the rest comes back (27.12.2026): a line held at 54.05 came back at 108.10, while the list of the held tickets said 54.05.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? `${s} ${args.join(" ")}` : s)
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn() }),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }),
}))

const { usePOSCartStore } = await import("../posCart")
const { usePOSSelectionStore } = await import("../posSelection")
const { heldLineTerms } = await import("@/utils/linePriceTerms")
const { default: page } = await import("../../pages/POSSale.vue?raw")

const cut = { item_code: "CUT", item_name: "Cut", rate: 108.1, price_list_rate: 108.1, uom: "Nos", stock_uom: "Nos", conversion_factor: 1 }
const gel = { ...cut, item_code: "GEL", item_name: "Gel", rate: 20, price_list_rate: 20 }

describe("a line the till held aside comes back at the price the cashier gave it", () => {
	let cart
	beforeEach(() => {
		setActivePinia(createPinia())
		localStorage.clear()
		cart = usePOSCartStore()
		cart.forceRefreshOffers = vi.fn()
	})

	/** The changes the window of the line gives for a discount typed there. */
	const type = (line, changes) =>
		cart.updateItemDetails(line.item_code, { discount_source: "manual_discount", is_already_discounted: 0, ...changes }, line.uom, line)
	const line = (code) => cart.invoiceItems.find((row) => row.item_code === code)
	const asStored = (rows) => JSON.parse(JSON.stringify(rows))
	/** What the sale page does with a held ticket: the cart is empty, then each line is added again. */
	const holdAndTakeUpAgain = () => {
		const held = asStored(cart.invoiceItems)
		cart.clearCart()
		for (const row of held) cart.addItem({ ...row, ...heldLineTerms(row), keeps_its_person: true }, row.quantity)
	}

	it("a percentage, and the cart still knows that the cashier typed it", async () => {
		cart.addItem({ ...cut })
		await type(line("CUT"), { discount_percentage: 50, discount_amount: 0 })
		expect(line("CUT").amount).toBe(54.05)

		holdAndTakeUpAgain()

		expect(line("CUT")).toMatchObject({ amount: 54.05, discount_percentage: 50, discount_source: "manual_discount", price_list_rate: 108.1 })
	})

	it("an amount", async () => {
		cart.addItem({ ...cut })
		await type(line("CUT"), { discount_percentage: 0, discount_amount: 11 })
		expect(line("CUT").amount).toBe(97.1)

		holdAndTakeUpAgain()

		expect(line("CUT").amount).toBe(97.1)
	})

	it("a line without a discount stays at its price beside one that has a discount", async () => {
		cart.addItem({ ...cut })
		await type(line("CUT"), { discount_percentage: 50, discount_amount: 0 })
		const held = [...asStored(cart.invoiceItems), { ...cut, quantity: 1, discount_percentage: 0 }]
		cart.clearCart()

		for (const row of held) cart.addItem({ ...row, ...heldLineTerms(row) }, row.quantity)

		expect(cart.invoiceItems.map((row) => row.amount)).toEqual([54.05, 108.1])
	})

	it("what an offer gave is not carried: the offers are worked out again", () => {
		expect(heldLineTerms({ ...cut, discount_percentage: 20, discount_source: "item_level_promotion" })).toEqual({ discount_percentage: 0, carries_price_terms: true })
	})

	it("the sale page takes a held ticket up that way", () => {
		expect(page).toContain("cartStore.addItem({ ...item, ...heldLineTerms(item), keeps_its_person: true }, item.quantity || item.qty || 1);")
	})

	it("the rest of a ticket, once a part of it is paid", async () => {
		cart.addItem({ ...cut })
		cart.addItem({ ...gel })
		await type(line("CUT"), { discount_percentage: 50, discount_amount: 0 })
		const selection = usePOSSelectionStore()
		selection.toggle(line("GEL"))
		expect(selection.begin(cart)).toBe(true)
		cart.clearCart()

		await selection.putBack(cart, { invoice: "INV-1", paid: 20 })

		expect(line("CUT").amount).toBe(54.05)
		expect(selection.notice.rest).toBe(54.05)
	})

	it("some of the units of a line with a percentage off, given up: one line again, at the same discount", async () => {
		cart.addItem({ ...cut }, 2)
		await type(line("CUT"), { discount_percentage: 50, discount_amount: 0 })
		const selection = usePOSSelectionStore()
		selection.toggle(line("CUT"))
		selection.step(line("CUT"), -1)
		selection.begin(cart)

		await selection.putBack(cart)

		expect(cart.invoiceItems.map((row) => [row.quantity, row.amount])).toEqual([[2, 108.1]])
	})

	it("an amount off a line of two units is not taken twice: the unit paid first had it", async () => {
		cart.addItem({ ...cut }, 2)
		await type(line("CUT"), { discount_percentage: 0, discount_amount: 11 })
		const selection = usePOSSelectionStore()
		selection.toggle(line("CUT"))
		selection.step(line("CUT"), -1)
		selection.begin(cart)
		expect(line("CUT").amount).toBe(97.1)
		cart.clearCart()

		await selection.putBack(cart, { invoice: "INV-1", paid: 97.1 })

		expect(line("CUT").amount).toBe(108.1)
	})
})
