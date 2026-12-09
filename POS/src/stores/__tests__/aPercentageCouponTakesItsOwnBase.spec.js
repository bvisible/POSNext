/**
 * //// Neoffice — added file (no upstream equivalent). A « Grand Total » percentage coupon takes its share of what is owed
 * //// with the VAT, follows the cart, and leaves nothing behind when removed (neoffice-maintenance#4038).
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? `${s} ${args.join(" ")}` : s);
});
const warned = vi.hoisted(() => vi.fn());
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({
		showSuccess: vi.fn(),
		showError: vi.fn(),
		showWarning: warned,
		showInfo: vi.fn(),
	}),
}));
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }));
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }),
}));

const { usePOSCartStore } = await import("../posCart");
const { shiftState } = await import("@/composables/useShift");

const LINE = {
	item_code: "tea",
	item_name: "Tea",
	rate: 55.6,
	price_list_rate: 55.6,
	uom: "Unit",
	stock_uom: "Unit",
	conversion_factor: 1,
};
const TEN = {
	code: "TEN",
	name: "Ten",
	percentage: 10,
	apply_on: "Grand Total",
	amount: 5.56,
	base_amount: 55.6,
};

describe("a percentage coupon takes its own base", () => {
	beforeEach(() => setActivePinia(createPinia()));

	it("follows the cart up and down", async () => {
		const cart = usePOSCartStore();
		cart.addItem({ ...LINE }, 1);
		cart.applyDiscountToCart({ ...TEN });
		await nextTick();
		expect(cart.additionalDiscount).toBeCloseTo(5.56, 2);
		cart.addItem({ ...LINE }, 1);
		await nextTick();
		expect(cart.additionalDiscount).toBeCloseTo(11.12, 2);
		expect(cart.grandTotal).toBeCloseTo(100.08, 2);
	});

	it("comes back with a held ticket and leaves nothing once removed", async () => {
		const cart = usePOSCartStore();
		cart.addItem({ ...LINE }, 1);
		cart.restoreLineCoupon({ ...TEN });
		await nextTick();
		expect(cart.grandTotal).toBeCloseTo(50.04, 2);
		cart.removeDiscountFromCart();
		await nextTick();
		expect(cart.grandTotal).toBeCloseTo(55.6, 2);
	});

	it("leaves an amount the cashier typed over it alone", async () => {
		const cart = usePOSCartStore();
		cart.addItem({ ...LINE }, 1);
		cart.applyDiscountToCart({ ...TEN });
		// The coupon's own watcher applies it one tick later: let it, before typing over it
		await new Promise((done) => setTimeout(done));
		// An amount typed in the discount field of the payment window
		cart.additionalDiscount = 2;
		cart.rebuildIncrementalCache();
		await nextTick();
		expect(cart.additionalDiscount).toBeCloseTo(2, 2);
		cart.addItem({ ...LINE }, 1);
		await nextTick();
		expect(cart.additionalDiscount).toBeCloseTo(2, 2);
		expect(cart.grandTotal).toBeCloseTo(109.2, 2);
	});

	it("never takes more than its cap, up and down", async () => {
		const cart = usePOSCartStore();
		cart.addItem({ ...LINE }, 1);
		cart.applyDiscountToCart({
			...TEN,
			type: "Percentage",
			coupon: { discount_type: "Percentage", discount_percentage: 10, max_amount: 8 },
		});
		await new Promise((done) => setTimeout(done));
		cart.addItem({ ...LINE }, 1);
		await new Promise((done) => setTimeout(done));
		expect(cart.additionalDiscount).toBeCloseTo(8, 2);
		cart.updateItemQuantity("tea", 1);
		await new Promise((done) => setTimeout(done));
		expect(cart.additionalDiscount).toBeCloseTo(5.56, 2);
	});

	it("leaves the cart once it is under the coupon's minimum", async () => {
		const cart = usePOSCartStore();
		shiftState.value = { ...shiftState.value, pos_profile: { name: "Till", currency: "CHF" } };
		cart.addItem({ ...LINE }, 2);
		cart.applyDiscountToCart({
			...TEN,
			amount: 11.12,
			base_amount: 111.2,
			coupon: { discount_type: "Percentage", discount_percentage: 10, min_amount: 100 },
		});
		await new Promise((done) => setTimeout(done));
		cart.updateItemQuantity("tea", 1);
		await new Promise((done) => setTimeout(done));
		expect(cart.appliedCoupon).toBeNull();
		expect(cart.additionalDiscount).toBe(0);
		expect(cart.grandTotal).toBeCloseTo(55.6, 2);
		// the minimum is said in the till's currency, not in the default one
		expect(warned.mock.calls.at(-1)[0]).toContain("CHF");
	});
});
