/**
 * //// Neoffice — added file (no upstream equivalent). The cashier is told at the moment the paper runs out (asked on 27.12.2026): she looks at the printer and at a drawer that does not open, not at
 * //// the header.
 */
import { effectScope, nextTick, reactive } from "vue"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const toast = vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s)
	return { showWarning: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() }
})
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }))
const { usePrinterNotices } = await import("../usePrinterNotices")

const config = (printer = {}) => ({ printers: [{ name: "p1", label: "Till", online: 1, drawer_seen: 1, drawer_connected: 1, ...printer }], receipt_printer: "p1", open_drawer: "Cash payments", stations: [] })
let scope
let store
let notices
const reads = async (value) => {
	store.config = value
	await nextTick()
}
beforeEach(() => {
	vi.clearAllMocks()
	store = reactive({ config: null, receiptTrouble: null, printsOnSubmit: true, lookAgain: vi.fn(), forgetTheDrawer: vi.fn(async () => {}) })
	scope = effectScope()
	notices = scope.run(() => usePrinterNotices(store))
})
afterEach(() => scope.stop())

describe("a printer that starts to lack something", () => {
	it("is told once, with what to do", async () => {
		await reads(config())
		await reads(config({ paper_empty: 1 }))
		expect(toast.showWarning).toHaveBeenCalledTimes(1)
		const [said, stays] = toast.showWarning.mock.calls[0]
		expect(said).toMatch(/^No more paper in the printer Till\. Put a new roll in\./)
		expect(stays).toBeGreaterThanOrEqual(10000)
		await reads(config({ paper_empty: 1 }))
		expect(toast.showWarning).toHaveBeenCalledTimes(1)
	})

	it("is not told again while somebody changes the roll: the cover is opened, then shut", async () => {
		await reads(config())
		await reads(config({ paper_empty: 1 }))
		await reads(config({ paper_empty: 1, cover_open: 1 }))
		await reads(config({ cover_open: 1 }))
		expect(toast.showWarning).toHaveBeenCalledTimes(1)
		await reads(config())
		await reads(config({ paper_empty: 1 }))
		expect(toast.showWarning).toHaveBeenCalledTimes(2)
	})

	it("is told of its drawer too, when its cable is pulled out", async () => {
		await reads(config())
		await reads(config({ drawer_connected: 0 }))
		expect(toast.showWarning.mock.calls[0][0]).toContain("no longer plugged into the printer Till")
	})

	it("is not told when the till is opened on it, nor for a roll that will last a while: the sign says it", async () => {
		await reads(config({ paper_empty: 1 }))
		expect(toast.showWarning).not.toHaveBeenCalled()
		await reads(config())
		await reads(config({ paper_low: 1 }))
		expect(toast.showWarning).not.toHaveBeenCalled()
		await reads(config({ paper_empty: 1, paper_low: 1 }))
		expect(toast.showWarning).toHaveBeenCalledTimes(1)
	})

	it("is not told when the till lost its printers, or another till was opened", async () => {
		await reads(config())
		await reads(null)
		await reads(config({ paper_empty: 1 }))
		expect(toast.showWarning).not.toHaveBeenCalled()
	})
})

describe("a drawer that was taken away for good", () => {
	it("is forgotten at a press, and the till says that it will know the next one", async () => {
		await notices.noMoreDrawer("p1")
		expect(store.forgetTheDrawer).toHaveBeenCalledWith("p1")
		expect(toast.showSuccess.mock.calls).toEqual([["The till says no more about a drawer. It will know the next one you plug in."]])
	})

	it("is not said to be forgotten when the site did not take it", async () => {
		store.forgetTheDrawer.mockRejectedValue(new Error("offline"))
		await notices.noMoreDrawer("p1")
		expect(toast.showSuccess).not.toHaveBeenCalled()
		expect(toast.showError.mock.calls).toEqual([["Failed to save settings"]])
	})
})

describe("a sale that is booked", () => {
	const cash = { payments: [{ mode_of_payment: "Espèce", type: "Cash", amount: 20 }], change_amount: 0 }
	const card = { payments: [{ mode_of_payment: "Carte", type: "Bank", amount: 20 }], change_amount: 0 }

	it("has nothing more to say when its receipt comes out, and the printer is looked at again", () => {
		store.config = config()
		expect(notices.saleBooked(cash)).toBe("")
		expect(store.lookAgain).toHaveBeenCalledTimes(1)
	})

	it("says that no receipt came out, and that the drawer of a cash sale stayed shut", () => {
		store.config = config({ paper_empty: 1 })
		store.receiptTrouble = "paper"
		expect(notices.saleBooked(cash)).toContain("once the roll is changed, the ticket comes out and the drawer opens")
		expect(notices.saleBooked(card)).toBe("No more paper: the ticket will come out once the roll is changed (15 min)")
	})

	it("says it as soon as the printer does, while the window of the sale is there: the roll ended with this receipt", () => {
		store.config = config()
		notices.saleBooked(cash)
		expect(notices.saidAfterTheSale.value).toBe("")
		store.receiptTrouble = "paper"
		expect(notices.saidAfterTheSale.value).toContain("No more paper")
		store.receiptTrouble = null
		expect(notices.saidAfterTheSale.value).toBe("")
	})
})
