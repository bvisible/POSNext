/**
 * //// Neoffice — added file (no upstream equivalent). « Max Discount Percentage Allowed » holds the discount typed on a line (product owner, 27.12.2026): the window of
 * //// the line refuses it, the cart is asked again before any money is taken, and the sale tells the server which discount was typed (pos_next/line_discount_limit.py).
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

const till = vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? String(s).replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s)
	return { maxDiscountAllowed: 10, allowItemDiscount: true, allowUserToEditRate: true, enableSalesPersons: false, settings: {} }
})
const said = vi.hoisted(() => [])

vi.mock("frappe-ui", () => ({
	Button: { props: ["variant", "disabled"], emits: ["click"], template: "<button :data-variant='variant' :disabled='disabled' @click=\"$emit('click')\"><slot /></button>" },
	FeatherIcon: { props: ["name"], template: "<i :data-icon='name' />" },
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn(), data: null }),
	call: vi.fn(),
}))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: (text) => said.push(text), showWarning: vi.fn(), showInfo: vi.fn() }) }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => till }))
vi.mock("@/stores/posOffers", () => ({ usePOSOffersStore: () => ({ availableOffers: [] }) }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ currentProfile: null }) }))
vi.mock("@/stores/serialNumber", () => ({ useSerialNumberStore: () => ({ returnSerials: vi.fn() }) }))
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn() }))
vi.mock("@/utils/stockValidator", () => ({ getItemStock: vi.fn() }))
vi.mock("@/utils/salesPersonsList", () => ({ loadSalesPersonsForProfile: vi.fn(async () => []) }))
vi.mock("@/utils/offline", () => ({ isOffline: () => true, getCachedItem: vi.fn(async () => null) }))

const { default: EditItemDialog } = await import("../EditItemDialog.vue")
const { lineBeyondTheLimit } = await import("@/utils/lineBeyondTheLimit")
const { useInvoice } = await import("@/composables/useInvoice")

const SOUP = { item_code: "SOUP", item_name: "Soup", rate: 10, price_list_rate: 10, quantity: 1, uom: "Nos", stock_uom: "Nos", discount_percentage: 0, discount_amount: 0 }

/** The window of a line, with what the cashier types in it; what it gives the cart, or nothing when it refuses. */
async function confirm(line, { percentage, amount, rate, quantity } = {}) {
	const wrapper = mount(EditItemDialog, {
		props: { modelValue: true, item: { ...SOUP, ...line }, currency: "CHF" },
		global: { mocks: { __: globalThis.__ }, stubs: { teleport: true, SelectInput: true } },
	})
	const state = wrapper.vm.$.setupState
	if (percentage !== undefined) Object.assign(state, { discountType: "percentage", discountValue: percentage })
	if (amount !== undefined) Object.assign(state, { discountType: "amount", discountValue: amount })
	if (rate !== undefined) state.localRate = rate
	if (quantity !== undefined) state.localQuantity = quantity
	await wrapper.vm.$nextTick()
	state.updateItem()
	return wrapper.emitted("update-item")?.[0][0]
}

beforeEach(() => {
	setActivePinia(createPinia())
	said.length = 0
	Object.assign(till, { maxDiscountAllowed: 10 })
})

describe("the window of a line, at a till limited to 10 %", () => {
	it("takes 10 %, in percent and in amount, and says that it was typed", async () => {
		expect(await confirm({}, { percentage: 10 })).toMatchObject({ discount_percentage: 10, discount_source: "manual_discount" })
		expect(await confirm({}, { amount: 1 })).toMatchObject({ discount_amount: 1, discount_source: "manual_discount" })
		expect(said).toEqual([])
	})

	it("refuses more, in percent and in amount, and says why", async () => {
		expect(await confirm({}, { percentage: 11 })).toBeUndefined()
		expect(await confirm({}, { percentage: 50 })).toBeUndefined()
		expect(await confirm({ quantity: 2 }, { amount: 5 })).toBeUndefined()
		expect(said).toEqual([
			"Discount of 11.00% exceeds maximum allowed discount of 10%",
			"Discount of 50.00% exceeds maximum allowed discount of 10%",
			"Discount of 25.00% exceeds maximum allowed discount of 10%",
		])
	})

	it("counts a price lowered by hand and a discount together", async () => {
		expect(await confirm({}, { rate: 9.5, percentage: 10 })).toBeUndefined()
		expect(said).toEqual(["Discount of 14.50% exceeds maximum allowed discount of 10%"])
	})

	it("measures an article with no price of its own from the price typed for it", async () => {
		const voucher = { rate: 0, price_list_rate: 0 }

		expect(await confirm(voucher, { rate: 50, percentage: 50 })).toBeUndefined()
		expect(await confirm(voucher, { rate: 50 })).toMatchObject({ rate: 50 })
	})

	it("leaves the discount a line came with alone when another thing is changed, and never calls it typed", async () => {
		const fromAnOrder = { discount_percentage: 50, discount_amount: 5 }

		const changed = await confirm(fromAnOrder, { quantity: 3 })

		expect(changed).toMatchObject({ quantity: 3, discount_percentage: 50, discount_source: "" })
		expect(await confirm(fromAnOrder, { percentage: 60 })).toBeUndefined()
	})

	it("is no limit at 0", async () => {
		till.maxDiscountAllowed = 0

		expect(await confirm({}, { percentage: 50 })).toMatchObject({ discount_percentage: 50 })
		expect(await confirm({}, { percentage: 100 })).toMatchObject({ discount_percentage: 100 })
	})
})

describe("the cart, before any money is taken", () => {
	const typed = (more) => ({ ...SOUP, discount_source: "manual_discount", ...more })

	it("names the first line whose typed discount is beyond the limit", () => {
		const cart = [SOUP, typed({ discount_percentage: 10 }), typed({ item_name: "Steak", discount_percentage: 50 })]

		expect(lineBeyondTheLimit(cart, 10)).toBe("Steak · Discount of 50.00% exceeds maximum allowed discount of 10%")
		expect(lineBeyondTheLimit(cart, 50)).toBeNull()
		expect(lineBeyondTheLimit(cart, 0)).toBeNull()
	})

	it("sees an amount that weighs more since the line has fewer units", () => {
		const off = { discount_mode: "amount", discount_amount: 2, discount_percentage: 10 }

		expect(lineBeyondTheLimit([typed({ quantity: 2, ...off })], 10)).toBeNull()
		expect(lineBeyondTheLimit([typed({ quantity: 1, ...off })], 10)).toContain("20.00%")
	})

	it("leaves every discount that nobody typed", () => {
		const half = { discount_percentage: 50 }
		const given = [
			{ ...SOUP, ...half, pricing_rules: ["PRLE-1"] },
			typed({ ...half, pricing_rules: "PRLE-1" }),
			{ ...SOUP, ...half, discount_source: "coupon" },
			{ ...SOUP, ...half },
			typed({ discount_percentage: 100, posa_is_offered: 1 }),
			typed({ discount_percentage: 100, customer_package: "Ten sessions" }),
			typed({ discount_percentage: 100, is_free_item: 1 }),
		]

		expect(lineBeyondTheLimit(given, 10)).toBeNull()
	})

	it("is asked by the page on both ways out of the cart: the payment and « Validate »", () => {
		const page = readFileSync(path.resolve(__dirname, "../../../pages/POSSale.vue"), "utf8")
		const body = (name) => page.slice(page.search(new RegExp(`function ${name}\\(`))).split("\n}\n")[0]

		expect(body("aDiscountIsBeyondTheLimit")).toMatch(/lineBeyondTheLimit\(cartStore\.invoiceItems, settingsStore\.maxDiscountAllowed\)/)
		expect(body("handleProceedToPayment")).toMatch(/if \(aDiscountIsBeyondTheLimit\(\)\) return;/)
		expect(body("handleSendToKitchen")).toMatch(/if \(aDiscountIsBeyondTheLimit\(\)\) \{\s*putBack\?\.\(\);\s*return false;/)
	})
})

describe("what the sale tells the server", () => {
	it("says of each line what gave its discount", () => {
		const sale = useInvoice()
		sale.invoiceItems.value = [{ ...SOUP, discount_percentage: 10, discount_source: "manual_discount" }, { ...SOUP }]

		expect(sale.formatItemsForSubmission(sale.invoiceItems.value).map((row) => row.discount_source)).toEqual(["manual_discount", ""])
	})
})
