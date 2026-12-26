/**
 * //// Neoffice — added file (no upstream equivalent). What the house takes off the whole order is on no line of it: the guest's page says it between the lines and what there is
 * //// to pay (26.12.2026, neoffice-maintenance#4306). Without it his phone read two dishes at 5.00 and 9.00 to pay, and no reason why.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? String(s).replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s)
})

const { useGuestOrderStore } = await import("@/stores/guestOrder")
const { default: GuestCheckout } = await import("../GuestCheckout.vue")

const DISHES = ["Cola", "Soup"].map((name) => ({ item_code: name, item_name: name, qty: 1, rate: 5, amount: 5 }))

/** The page of an order as the server says it: each row of its totals, the label and the amount. */
async function theTotals(status) {
	const store = useGuestOrderStore()
	store.token = "e_abc"
	globalThis.fetch = vi.fn(async () => ({
		ok: true,
		json: async () => ({ message: { invoice: "SINV-1", items: DISHES, paid_amount: 0, ...status } }),
	}))
	await store.refreshOrderStatus()
	const page = mount(GuestCheckout, { global: { mocks: { __: globalThis.__ } } })
	return page
		.findAll("[data-bill-total]")
		.map((row) => row.findAll("span").map((span) => span.text().replace(/\s+/g, " ")))
}

beforeEach(() => {
	setActivePinia(createPinia())
	localStorage.clear()
})

describe("the bill on the guest's phone", () => {
	it("says what is off the whole order, between its dishes and what there is to pay", async () => {
		expect(await theTotals({ grand_total: 9, discount_amount: 1 })).toEqual([
			["Subtotal", "CHF 10.00"],
			["Discount", "-CHF 1.00"],
			["Total", "CHF 9.00"],
		])
	})

	it("says the rounding after it", async () => {
		expect(await theTotals({ grand_total: 8.98, discount_amount: 1.02, rounding: 0.02 })).toEqual([
			["Subtotal", "CHF 10.00"],
			["Discount", "-CHF 1.02"],
			["Rounding", "CHF 0.02"],
			["Total", "CHF 9.00"],
		])
	})

	it("is the one line it was where nothing is taken off", async () => {
		expect(await theTotals({ grand_total: 10 })).toEqual([["Subtotal", "CHF 10.00"]])
	})

	it("once paid, the receipt says it too", async () => {
		expect(await theTotals({ grand_total: 9, discount_amount: 1, paid_amount: 9, total_taxes_and_charges: 0.67 })).toEqual([
			["Discount", "-CHF 1.00"],
			["Subtotal", "CHF 8.33"],
			["TVA", "CHF 0.67"],
			["Total", "CHF 9.00"],
		])
	})
})
