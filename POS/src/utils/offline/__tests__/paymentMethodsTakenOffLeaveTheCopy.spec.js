//// Neoffice — added file (no upstream equivalent). A payment method taken off a till leaves the copy the till sells from offline (asked on 2026-12-22): the copy was
//// only ever added to, so a method removed at the office or at the till was still offered once the connection was lost.
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())
const rows = vi.hoisted(() => new Map())

vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("../offlineState", () => ({ offlineState: {} }))
vi.mock("../db", () => ({
	db: {
		payment_methods: {
			where: (field) => ({
				equals: (value) => ({
					delete: async () => {
						for (const [key, row] of rows) if (row[field] === value) rows.delete(key)
					},
				}),
			}),
			bulkPut: async (list) => {
				for (const row of list) rows.set(row.mode_of_payment, row)
			},
		},
		transaction: async (_mode, _table, work) => work(),
	},
	getSetting: vi.fn(),
	setSetting: vi.fn(),
}))

const { cachePaymentMethodsFromServer } = await import("../cache")

describe("the offline copy of the payment methods", () => {
	beforeEach(() => {
		rows.clear()
		rows.set("Cash", { mode_of_payment: "Cash", pos_profile: "Shop" })
		rows.set("Twint", { mode_of_payment: "Twint", pos_profile: "Shop" })
		rows.set("Hotel", { mode_of_payment: "Hotel", pos_profile: "Reception" })
	})

	it("holds what the till offers now, and leaves the other till's alone", async () => {
		call.mockResolvedValue([{ mode_of_payment: "Cash" }, { mode_of_payment: "Card" }])

		await cachePaymentMethodsFromServer("Shop")

		expect([...rows.values()].filter((row) => row.pos_profile === "Shop").map((row) => row.mode_of_payment)).toEqual(["Cash", "Card"])
		expect(rows.has("Hotel")).toBe(true)
	})

	it("keeps the copy when the server does not answer", async () => {
		call.mockRejectedValue(new Error("offline"))

		await expect(cachePaymentMethodsFromServer("Shop")).rejects.toThrow("offline")

		expect(rows.size).toBe(3)
	})
})
