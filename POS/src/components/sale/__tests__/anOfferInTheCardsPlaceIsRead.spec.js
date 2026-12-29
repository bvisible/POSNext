/**
 * //// Neoffice — added file (no upstream equivalent). An offer on the whole ticket takes the place of a coupon: the cart says so, and the window of the coupons said
 * //// « applied successfully » over it, one message showing at a time. A gift card adds up with the offer, and is applied without a word. Seen on screen, 29.12.2026 (neoffice-maintenance#4340).
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, expect, it, vi } from "vitest"

const { call, said } = vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s)
	return { call: vi.fn(), said: [] }
})
vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<div><slot name='body-content' /><slot /></div>" },
	Input: { template: "<input />" },
	call,
	createResource: () => ({ submit: vi.fn(async () => ({})), reload: vi.fn(), fetch: vi.fn() }),
}))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: (x) => said.push(["success", x]), showWarning: (x) => said.push(["warning", x]), showError: (x) => said.push(["error", x]), showInfo: vi.fn() }),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false, settings: {} }) }))

const { usePOSCartStore } = await import("@/stores/posCart")
const { default: CouponDialog } = await import("../CouponDialog.vue")

const CARD = { coupon_name: "Card", coupon_code: "GC-1", coupon_type: "Gift Card", is_gift_card: true, balance: 40 }
const TEN = { coupon_name: "Ten", coupon_code: "TEN", coupon_type: "Promotional", discount_type: "Percentage", discount_percentage: 10 }

let cart
beforeEach(() => {
	said.length = 0
	setActivePinia(createPinia())
	cart = usePOSCartStore()
	cart.posProfile = "POS-1"
	cart.customer = "CUST-1"
	cart.addItem({ item_code: "cut", item_name: "cut", rate: 150, price_list_rate: 150, uom: "Nos", stock_uom: "Nos", conversion_factor: 1 })
})

/** The code typed in the window, which tells the cart as POSSale.vue does. Returns the message left on screen. */
async function typed(coupon) {
	call.mockResolvedValue({ valid: true, coupon })
	const wrapper = mount(CouponDialog, {
		props: {
			modelValue: true, customer: "CUST-1", company: "Shop", subtotal: 150, netTotal: 150, dueBeforeDiscount: 150, taxAmount: 0, grandTotal: 150,
			onDiscountApplied: (discount) => cart.applyDiscountToCart(discount),
		},
		global: { mocks: { __: globalThis.__ } },
	})
	wrapper.vm.$.setupState.couponCode = coupon.coupon_code
	await wrapper.vm.$.setupState.applyCoupon()
	return said.at(-1)
}

it("under an offer on the whole ticket, a coupon: the last word is the warning", async () => {
	cart.$patch({ ruleHeaderDiscount: 10 })
	expect(await typed(TEN)).toEqual(["warning", "Ten can't be combined with the order discount already applied"])
	expect(cart.couponSetAside).toBe(true)
})

it("under the same offer, a gift card: applied, and no warning", async () => {
	cart.$patch({ ruleHeaderDiscount: 10 })
	expect(await typed(CARD)).toEqual(["success", "GC-1 applied successfully"])
	expect(said.map(([tone]) => tone)).not.toContain("warning")
	expect([cart.couponSetAside, cart.paidByTheCard, cart.grandTotal]).toEqual([false, 40, 100])
})

it.each([["a gift card", CARD, "GC-1"], ["a coupon", TEN, "TEN"]])("%s that takes something off: applied, as before", async (_what, coupon, code) => {
	expect(await typed(coupon)).toEqual(["success", `${code} applied successfully`])
	expect(cart.couponSetAside).toBe(false)
})
