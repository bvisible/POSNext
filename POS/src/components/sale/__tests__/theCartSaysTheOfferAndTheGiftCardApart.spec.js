/**
 * //// Neoffice — added file (no upstream equivalent). The cart says on two lines what the house takes off and what a gift card pays (neoffice-maintenance#4340, 29.12.2026): « Customer saves »
 * //// counted the money of the card, and named it as the cause of the offer.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { nextTick } from "vue"
import { beforeEach, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? String(s).replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s)
})
vi.mock("@/stores/customerPackages", () => ({
	covers: () => false,
	useCustomerPackagesStore: () => ({ usable: false, available: false, packages: [], load: vi.fn(), anyCovers: () => false }),
}))
vi.mock("@/components/sale/UsePackageDialog.vue", () => ({ default: { template: "<div />" } }))
vi.mock("frappe-ui", () => ({
	FeatherIcon: { props: ["name"], template: "<i :data-icon='name' />" },
	call: vi.fn(async () => ({ valid: true })),
	createResource: () => ({ submit: vi.fn(async () => ({})), fetch: vi.fn(), reload: vi.fn(), data: null }),
}))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn() }) }))
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ cartLifo: true, allowSalesOrder: false, allowItemDiscount: true, shouldEnforceStockValidation: () => false, settings: {} }),
}))
vi.mock("@/stores/customerSearch", () => ({
	useCustomerSearchStore: () => ({ allCustomers: [], frequentCustomers: [], loadAllCustomers: vi.fn(), loadCustomerHistory: vi.fn(), trackCustomerSelection: vi.fn() }),
}))
vi.mock("@/stores/itemSearch", () => ({ useItemSearchStore: () => ({ allItems: [] }) }))
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(async () => []) }))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))
vi.mock("@/utils/offline/workerClient", () => ({ offlineWorker: {} }))

const { usePOSCartStore } = await import("@/stores/posCart")
const { default: InvoiceCart } = await import("../InvoiceCart.vue")

const CARD = { name: "Card", code: "GC-1", percentage: 0, amount: 40, base_amount: 150, isGiftCard: true, availableBalance: 40, remainingBalance: 0, coupon: { is_gift_card: true, balance: 40 } }
const TEN = { name: "Ten", code: "TEN", percentage: 0, amount: 15, base_amount: 150, coupon: { coupon_code: "TEN" } }

let cart
beforeEach(() => {
	setActivePinia(createPinia())
	cart = usePOSCartStore()
	cart.posProfile = "POS-1"
	cart.addItem({ item_code: "cut", item_name: "cut", rate: 150, price_list_rate: 150, uom: "Nos", stock_uom: "Nos", conversion_factor: 1 })
})
const settled = async () => {
	for (let i = 0; i < 4; i++) await nextTick()
}
const shown = async () => {
	await settled()
	const wrapper = mount(InvoiceCart, {
		props: { items: cart.invoiceItems, customer: null, subtotal: cart.subtotal, taxAmount: 0, discountAmount: cart.totalDiscount, grandTotal: cart.grandTotal, currency: "CHF", posProfile: "POS-1", appliedOffers: [] },
		global: { mocks: { __: globalThis.__ }, stubs: { teleport: true } },
	})
	const text = wrapper.text().replace(/\s+/g, " ")
	const card = wrapper.find("[data-testid=paid-by-gift-card]")
	return { wrapper, saves: text.match(/Customer saves ?(TEN|GC-1)? ?−\D*([\d.]+)/)?.slice(1) ?? null, card: card.exists() ? card.text().replace(/\s+/g, " ") : null, rows: wrapper.findAll("[data-testid=discount-breakdown-row]").map((row) => row.text()) }
}

it("an offer and a gift card: 10.00 saved, and 40.00 of the card", async () => {
	cart.applyDiscountToCart(CARD)
	cart.$patch({ ruleHeaderDiscount: 10 })
	const { saves, card, rows } = await shown()
	expect(saves).toEqual([undefined, "10.00"])
	expect(card).toMatch(/^Gift Card ?GC-1 ?−\D*40\.00$/)
	expect(rows).toEqual([])
})

it("a gift card alone saves nothing", async () => {
	cart.applyDiscountToCart(CARD)
	const { saves, card } = await shown()
	expect(saves).toBe(null)
	expect(card).toMatch(/40\.00$/)
})

it("a coupon is a saving, as before", async () => {
	cart.applyDiscountToCart(TEN)
	const { saves, card, rows } = await shown()
	expect(saves).toEqual(["TEN", "15.00"])
	expect(card).toBe(null)
	expect(rows).toHaveLength(1)
})

it("the cross of its line takes the card off, and leaves the offer", async () => {
	cart.applyDiscountToCart(CARD)
	cart.$patch({ ruleHeaderDiscount: 10 })
	const { wrapper } = await shown()
	await wrapper.find("[data-testid=paid-by-gift-card] button").trigger("click")
	await settled()
	expect([cart.appliedCoupon, cart.grandTotal]).toEqual([null, 140])
})
