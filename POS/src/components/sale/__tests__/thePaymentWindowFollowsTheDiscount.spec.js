/**
 * //// Neoffice — added file (no upstream equivalent). The payment window read the discount only when it opened: a coupon removed
 * //// or replaced inside it left the old figure on screen (neoffice-maintenance#4040). Source reading, like the other specs of
 * //// this dialog (too large to mount here).
 */
import { describe, expect, it } from "vitest";
import { capInvoiceDiscount } from "@/utils/manualDiscount";
import dialogSource from "../PaymentDialog.vue?raw";

describe("the payment window follows the discount of the cart", () => {
	it("reads it again when the cart changes it while the window is open", () => {
		const watcher = dialogSource.match(
			/watch\(\n\t\(\) => props\.additionalDiscount,[\s\S]*?\n\);/
		)?.[0];
		expect(watcher).toBeTruthy();
		expect(watcher).toContain("if (!props.modelValue) return;");
		expect(watcher).toContain("localAdditionalDiscount.value = next;");
	});

	describe("a percentage typed on the whole sale counts on what the lines still cost", () => {
		// The window's own computation, read from its source and run on a cart
		const body = dialogSource.match(/const invoiceDiscountBase = computed\((\(\) => [\s\S]*?)\);\n\n/)?.[1];
		const baseOf = (subtotal, items) => new Function("props", `return (${body})();`)({ subtotal, items });
		const typed = (value, base, more = {}) =>
			capInvoiceDiscount({ value, base, isPercentage: true, maxDiscount: 0, ...more }).amount;

		it("takes 8.00, not 10.00, off an article of 100.00 already 20 % off: 72.00 to pay, as an invoice of the desk", () => {
			const base = baseOf(100, [{ price_list_rate: 100, discount_percentage: 20, discount_amount: 20 }]);
			expect(base).toBe(80);
			expect(typed(10, base)).toBe(8);
			expect(base - typed(10, base)).toBe(72);
		});

		it("changes nothing on a sale without a line discount", () => {
			const base = baseOf(100, [{ price_list_rate: 100 }, { price_list_rate: 0, discount_amount: null }]);
			expect(typed(10, base)).toBe(10);
		});

		it("only counts the lines that are discounted, and never goes below zero", () => {
			expect(baseOf(150, [{ discount_amount: 20 }, { discount_amount: 0 }])).toBe(130);
			expect(baseOf(100, [{ discount_amount: "100.00" }])).toBe(0);
			expect(baseOf(100, [{ discount_amount: 120 }])).toBe(0);
		});

		it("holds an amount typed to the limit of the till on the same total", () => {
			const base = baseOf(100, [{ discount_amount: 20 }]);
			expect(typed(30, base, { isPercentage: false, maxDiscount: 20 })).toBe(16);
		});

		it("is what the figure on screen and the amount sent are both counted on", () => {
			expect(dialogSource).toContain("(invoiceDiscountBase.value * localAdditionalDiscount.value) / 100");
			expect(dialogSource).toContain("base: invoiceDiscountBase.value,");
		});
	});
});
