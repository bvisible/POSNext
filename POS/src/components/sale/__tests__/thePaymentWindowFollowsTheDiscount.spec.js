/**
 * //// Neoffice — added file (no upstream equivalent). The payment window read the discount only when it opened: a coupon removed
 * //// or replaced inside it left the old figure on screen (neoffice-maintenance#4040). Source reading, like the other specs of
 * //// this dialog (too large to mount here).
 */
import { describe, expect, it } from "vitest";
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

	it("counts a percentage on the subtotal, before the line discounts, as the shops know it", () => {
		const base = dialogSource.match(/const invoiceDiscountBase = computed\(\(\) => (.*)\);/)?.[1];
		expect(base).toBe("Math.max(props.subtotal, 0)");
		expect(dialogSource).toContain("(invoiceDiscountBase.value * localAdditionalDiscount.value) / 100");
		expect(dialogSource).toContain("base: invoiceDiscountBase.value,");
	});
});
