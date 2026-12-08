/**
 * //// Neoffice — added file (no upstream equivalent). A gift card travels with a held ticket and is applied again when
 * //// the ticket is taken back (neoffice-maintenance#3236); so does a promotional coupon on the whole cart (#4038).
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? `${s} ${args.join(" ")}` : s);
});
const saved = vi.hoisted(() => []);
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({
		showSuccess: vi.fn(),
		showError: vi.fn(),
		showWarning: vi.fn(),
		showInfo: vi.fn(),
	}),
}));
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }));
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }),
}));
vi.mock("@/utils/draftManager", () => ({
	saveDraft: vi.fn(async (draft) => {
		saved.push(JSON.parse(JSON.stringify(draft)));
		return { draft_id: "DRAFT-1", ...draft };
	}),
	updateDraft: vi.fn(),
	deleteDraft: vi.fn(),
	getAllDrafts: vi.fn(async () => []),
	getDraftsCount: vi.fn(async () => 0),
	getDraftById: vi.fn(),
	clearAllDrafts: vi.fn(),
}));

const { usePOSDraftsStore } = await import("../posDrafts");
const { usePOSCartStore } = await import("../posCart");

const GIFT_CARD = {
	code: "GIFT150",
	name: "Gift card",
	amount: 150,
	base_amount: 76.6,
	isGiftCard: true,
	availableBalance: 150,
};
const LINE = {
	item_code: "tea",
	item_name: "Tea",
	rate: 76.6,
	price_list_rate: 76.6,
	uom: "Unit",
	stock_uom: "Unit",
	conversion_factor: 1,
};

describe("a held ticket keeps its gift card", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		saved.length = 0;
	});

	it("is saved with the card", async () => {
		await usePOSDraftsStore().saveDraftInvoice([LINE], null, "Till", [], null, GIFT_CARD);
		expect(saved[0].applied_coupon).toMatchObject({ code: "GIFT150" });
	});

	it("is saved with a promotional coupon on the whole cart too", async () => {
		const promo = { code: "TEN", percentage: 10, amount: 5.56, base_amount: 51.43, isGiftCard: false };
		await usePOSDraftsStore().saveDraftInvoice([LINE], null, "Till", [], null, promo);
		expect(saved[0].applied_coupon).toMatchObject({ code: "TEN" });
	});

	it("is taken back with the card, capped on what is owed", async () => {
		const cart = usePOSCartStore();
		cart.addItem({ ...LINE }, 1);
		cart.restoreLineCoupon({ ...GIFT_CARD });
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(cart.appliedCoupon).toMatchObject({ code: "GIFT150" });
		expect(cart.additionalDiscount).toBeCloseTo(76.6, 2);
		expect(cart.grandTotal).toBeCloseTo(0, 2);
	});
});
