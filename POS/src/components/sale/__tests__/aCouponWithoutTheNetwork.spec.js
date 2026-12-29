/**
 * //// Neoffice — added file (no upstream equivalent). A coupon needs the site, which holds it: in a cut the window said « Failed to apply coupon. Please try again. », and the cashier typed the
 * //// code again (25.12.2026).
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { expect, it, vi } from "vitest"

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
