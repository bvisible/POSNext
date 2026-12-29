/**
 * //// Neoffice — added file (no upstream equivalent). A « Grand Total » percentage coupon takes its share of what is owed
 * //// with the VAT, whether the till prices with or without it; a « Net Total » one keeps the net (neoffice-maintenance#4038).
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CouponDialog from "../CouponDialog.vue";

const server = vi.hoisted(() => {
	globalThis.__ = (s) => s;
	return { apply_on: "Grand Total" };
});

vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<div><slot name='body-content' /><slot /></div>" },
	Input: { template: "<input />" },
	call: vi.fn(async () => ({
		valid: true,
		coupon: {
			coupon_code: "TEN",
			coupon_type: "Promotional",
			discount_type: "Percentage",
			discount_percentage: 10,
			apply_on: server.apply_on,
		},
	})),
	createResource: () => ({ reload: vi.fn() }),
}));
//// Neoffice — CouponDialog takes `call` from `@/utils/apiWrapper` (upstream v3.0.0), which our fork routes through utils/frappeRequest.js (maintenance#1975), not through frappe-ui's `call`
//// that these specs mock: the wrapper is mocked onto the same `call`.
vi.mock("@/utils/apiWrapper", async () => {
	const { call } = await import("frappe-ui");
	return { call };
});

vi.mock("@/utils/promoApi", () => ({
	isPromotionsAppInstalled: () => false,
	promoApi: { getActiveCoupons: () => "x", validateCoupon: () => "x" },
}));
vi.mock("@/stores/posCart", () => ({ usePOSCartStore: () => ({ buildCouponItemsPayload: () => [] }) }));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({
		showSuccess: vi.fn(),
		showError: vi.fn(),
		showWarning: vi.fn(),
	}),
}));
vi.mock("@/composables/useInvoice", () => ({
	useInvoice: () => ({
		calculateDiscountAmount: (d, base) =>
			d.percentage > 0 ? (base * d.percentage) / 100 : d.amount > 0 ? d.amount : 0,
	}),
}));

async function applyTheCoupon(props) {
	const wrapper = mount(CouponDialog, {
		props: { modelValue: true, customer: "Walk-In Customer", company: "Shop", ...props },
		global: { mocks: { __: globalThis.__ } },
	});
	wrapper.vm.$.setupState.couponCode = "TEN";
	await wrapper.vm.$.setupState.applyCoupon();
	return wrapper.emitted("discount-applied")[0][0];
}

const WITH_VAT_IN_PRICES = {
	subtotal: 55.6,
	netTotal: 55.6,
	taxAmount: 4.17,
	grandTotal: 55.6,
	dueBeforeDiscount: 55.6,
};
const WITHOUT_VAT_IN_PRICES = { ...WITH_VAT_IN_PRICES, subtotal: 51.43, netTotal: 51.43 };

describe("a percentage coupon is priced on the base it names", () => {
	beforeEach(() => {
		server.apply_on = "Grand Total";
	});

	it.each([WITH_VAT_IN_PRICES, WITHOUT_VAT_IN_PRICES])("with the VAT", async (till) => {
		const discount = await applyTheCoupon(till);
		expect(discount.amount).toBeCloseTo(5.56, 2);
		expect(discount.base_amount).toBe(55.6);
	});

	it("without the VAT when it says so", async () => {
		server.apply_on = "Net Total";
		const discount = await applyTheCoupon(WITH_VAT_IN_PRICES);
		expect(discount.amount).toBeCloseTo(5.14, 2);
		expect(discount.base_amount).toBeCloseTo(51.43, 2);
	});
});
