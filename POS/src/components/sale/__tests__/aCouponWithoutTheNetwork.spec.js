/**
 * //// Neoffice — added file (no upstream equivalent). A coupon needs the site, which holds it: in a cut the window said « Failed to apply coupon. Please try again. », and the cashier typed the
 * //// code again (25.12.2026).
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { describe, expect, it, vi } from "vitest"

const { call } = vi.hoisted(() => {
	globalThis.__ = (s) => s
	return { call: vi.fn() }
})
vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<div><slot name='body-content' /><slot /></div>" },
	Input: { template: "<input />" },
	createResource: () => ({ reload: vi.fn() }),
}))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/utils/promoApi", () => ({ isPromotionsAppInstalled: () => false, promoApi: { getActiveCoupons: () => "x", validateCoupon: () => "x" } }))
vi.mock("@/stores/posCart", () => ({ usePOSCartStore: () => ({ buildCouponItemsPayload: () => [] }) }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn() }) }))
vi.mock("@/composables/useInvoice", () => ({ useInvoice: () => ({ calculateDiscountAmount: vi.fn() }) }))

const { default: CouponDialog } = await import("../CouponDialog.vue")

it.each([
	["of a cut that it is the network", new TypeError("Failed to fetch"), "The till could not reach the site."],
	["of a site closed for an update the same", Object.assign(new Error("Service Unavailable"), { status: 503, exc_type: "SessionStopped" }), "The till could not reach the site."],
	["of anything else what it always did", new TypeError("coupon is undefined"), "Failed to apply coupon. Please try again."],
])("says %s", async (_what, error, words) => {
	vi.spyOn(console, "error").mockImplementation(() => {})
	call.mockRejectedValue(error)
	const wrapper = mount(CouponDialog, {
		props: { modelValue: true, customer: "Guest", company: "Shop", subtotal: 10, netTotal: 10, taxAmount: 0, grandTotal: 10 },
		global: { mocks: { __: globalThis.__ } },
	})

	wrapper.vm.$.setupState.couponCode = "TEN"
	await wrapper.vm.$.setupState.applyCoupon()

	expect(wrapper.text()).toContain(words)
})

//// Neoffice — the site does not know yet of a sale kept on this device: its coupon was given a second time (29.12.2026, utils/offline/couponsWaiting.js)
describe("a code that is on a sale kept on this device", () => {
	const GIFT_CARD = { coupon_code: "GC-1", coupon_type: "Gift Card", is_gift_card: true, balance: 60 }

	async function typed(code, coupon, leftOf) {
		call.mockResolvedValue({ valid: true, coupon })
		const wrapper = mount(CouponDialog, {
			props: { modelValue: true, customer: "Guest", company: "Shop", subtotal: 150, netTotal: 150, dueBeforeDiscount: 150, taxAmount: 0, grandTotal: 150, leftOf },
			global: { mocks: { __: globalThis.__ } },
		})
		wrapper.vm.$.setupState.couponCode = code
		await wrapper.vm.$.setupState.applyCoupon()
		return wrapper
	}

	it("is refused once nothing is left of it", async () => {
		const leftOf = vi.fn(async () => null)
		const coupon = { coupon_code: "ONCE", maximum_use: 1, used: 0, discount_type: "Percentage", discount_percentage: 10 }

		const wrapper = await typed("once", coupon, leftOf)

		expect(leftOf).toHaveBeenCalledWith(coupon, "once")
		expect(wrapper.text()).toContain("This code is on a sale kept on this device, which the site does not have yet.")
		expect(wrapper.emitted("discount-applied")).toBeUndefined()
	})

	it("pays what is left on it, a gift card", async () => {
		const wrapper = await typed("GC-1", GIFT_CARD, async (card) => ({ ...card, balance: 14.5 }))

		expect(wrapper.emitted("discount-applied")[0][0]).toMatchObject({ amount: 14.5, availableBalance: 14.5, remainingBalance: 0, coupon: GIFT_CARD })
	})

	it("a till that keeps no sale takes the site at its word", async () => {
		const wrapper = await typed("GC-1", GIFT_CARD, undefined)

		expect(wrapper.emitted("discount-applied")[0][0]).toMatchObject({ amount: 60 })
	})
})
