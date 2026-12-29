//// Neoffice — added file (no upstream equivalent). The receipt of a sale the site does not know yet says the tip as the booked invoice will: a line of its own, in the total (neoffice-maintenance#4252).
//// It read 25.00 to pay, 30.00 paid, and not a word of the 5.00. Printed again after a reload, it is built from the queue, which holds the tip and the points.
import { beforeEach, describe, expect, it, vi } from "vitest";

const queued = vi.fn();

vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn() }));
vi.mock("@/utils/offline/offlineReceiptCache", () => ({ getOfflineReceiptPayload: () => null }));
vi.mock("@/utils/offline/sync", () => ({
	getOfflineInvoiceByOfflineId: (...args) => queued(...args),
}));
vi.mock("@/utils/offline/workerClient", () => ({ offlineWorker: {} }));
vi.mock("@/utils/qzTray", () => ({ printHTML: vi.fn() }));
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ settings: {} }) }));
vi.stubGlobal("__", (text) => text);

const { hydrateLocalOnlyInvoice } = await import("../printInvoice");
const { paperWithTheTip } = await import("../tillTips");

const sale = {
	items: [
		{ item_code: "BRUSHING", item_name: "Brushing", qty: 1, rate: 25, price_list_rate: 25 },
	],
	payments: [{ mode_of_payment: "Cash", amount: 30 }],
	grand_total: 25,
	change_amount: 0,
};

describe("paperWithTheTip", () => {
	const paper = { items: sale.items, grand_total: 25, paid_amount: 30 };

	it("says the tip on a line of its own, and counts it in the total", () => {
		const said = paperWithTheTip(paper, 5, "Tip");

		expect(
			said.items.map((line) => [line.item_name, line.quantity, line.price_list_rate])
		).toEqual([
			["Brushing", undefined, 25],
			["Tip", 1, 5],
		]);
		expect(said.grand_total).toBe(30);
		expect(said.paid_amount).toBe(30);
	});

	it("keeps the cents of a tip", () => {
		expect(paperWithTheTip({ items: [], grand_total: 24.7 }, 0.3, "Tip").grand_total).toBe(25);
	});

	it("leaves a paper with no tip as it is", () => {
		for (const none of [0, null, undefined, -2])
			expect(paperWithTheTip(paper, none, "Tip")).toBe(paper);
	});
});

describe("a receipt printed again from the queue", () => {
	beforeEach(() => queued.mockReset());
	const again = () => hydrateLocalOnlyInvoice({ name: "pos_offline_1" });

	it("says the tip of the sale", async () => {
		queued.mockResolvedValue({ ...sale, tip_amount: 5 });

		const paper = await again();

		expect(paper.items.map((line) => line.item_name)).toEqual(["Brushing", "Tip"]);
		expect([
			paper.grand_total,
			paper.paid_amount,
			paper.outstanding_amount,
			paper.status,
		]).toEqual([30, 30, 0, "Paid"]);
	});

	it("counts the points as paid, as the first paper did", async () => {
		queued.mockResolvedValue({
			...sale,
			payments: [{ mode_of_payment: "Cash", amount: 21 }],
			loyalty: { loyalty_amount: 4, loyalty_points: 80 },
		});

		const paper = await again();

		expect([paper.grand_total, paper.outstanding_amount, paper.status]).toEqual([
			25,
			0,
			"Paid",
		]);
	});

	it("says its total in the other currency the till took when it was sold", async () => {
		const inEuros = [{ currency: "EUR", symbol: "€", amount: 26.9, rate: 0.93 }];
		queued.mockResolvedValue({ ...sale, in_currencies: inEuros });
		expect((await again()).in_currencies).toEqual(inEuros);

		// A sale queued before the till said it
		queued.mockResolvedValue(sale);
		expect((await again()).in_currencies).toEqual([]);
	});

	it("never says the code of a gift card, which is money, and says the one of a coupon", async () => {
		queued.mockResolvedValue({ ...sale, coupon_code: "GC-1", applied_coupon: { isGiftCard: true } });
		expect((await again()).coupon_code).toBeNull();

		queued.mockResolvedValue({ ...sale, coupon_code: "TEN", applied_coupon: { code: "TEN" } });
		expect((await again()).coupon_code).toBe("TEN");
	});

	it("still says what a sale owes", async () => {
		queued.mockResolvedValue({ ...sale, payments: [{ mode_of_payment: "Cash", amount: 10 }] });

		const paper = await again();

		expect([
			paper.items.length,
			paper.grand_total,
			paper.outstanding_amount,
			paper.status,
		]).toEqual([1, 25, 15, "Unpaid"]);
	});
});
