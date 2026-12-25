/**
 * //// Neoffice — added file (no upstream equivalent). The taxes are the last thing a till reads when it opens, after everything it keeps for a cut: a person who had signed out meanwhile left the
 * //// question to go without a till, and the site refused it (403, 25.12.2026).
 */
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

const submit = vi.fn()

vi.mock("frappe-ui", () => ({
	createResource: () => ({ submit, fetch: vi.fn(), reload: vi.fn(), data: null }),
	call: vi.fn(),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))
vi.mock("@/stores/serialNumber", () => ({ useSerialNumberStore: () => ({ returnSerials: vi.fn() }) }))

const { useInvoice } = await import("../useInvoice")

const THE_TAXES = [{ account_head: "VAT 8.1", rate: 8.1 }]

describe("the taxes of the till", () => {
	let invoice
	beforeEach(() => {
		setActivePinia(createPinia())
		submit.mockReset().mockResolvedValue(THE_TAXES)
		invoice = useInvoice()
	})

	it("are read for the till that is open", async () => {
		expect(await invoice.loadTaxRules("P1")).toEqual(THE_TAXES)
		expect(submit).toHaveBeenCalledWith({ pos_profile: "P1" })
	})

	it("are not asked for without a till, and those of the till before are let go", async () => {
		await invoice.loadTaxRules("P1")
		submit.mockClear()

		expect(await invoice.loadTaxRules(undefined)).toEqual([])
		expect(submit).not.toHaveBeenCalled()
	})
})
