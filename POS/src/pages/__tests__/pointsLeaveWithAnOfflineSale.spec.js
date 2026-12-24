/**
 * //// Neoffice — added file (no upstream equivalent). The points taken off in the payment window leave with the sale, also when the till is offline (24.12.2026): a tester paid CHF 36.00
 * //// and 4.00 in points, the queue kept no word of the points, and the site booked an invoice « Partly Paid » while the customer kept them. The sale page is far too big to mount, so
 * //// the spec reads its source, as saleHandsTheUnitsAndTheRowToTheCart does; the site reads `loyalty` on the invoice (pos_next/api/invoices.py submit_invoice).
 * @vitest-environment node
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (file) => readFileSync(path.resolve(__dirname, file), "utf8");
const page = read("../POSSale.vue");
const queue = read("../../utils/offline/sync.js");
const site = read("../../../../pos_next/api/invoices.py");

/** From the first brace after `mark` to the one that closes it. */
function blockAfter(source, mark) {
	const at = source.indexOf(mark);
	expect(at, `${mark} is in the source`).toBeGreaterThanOrEqual(0);
	const open = source.indexOf("{", at);
	let depth = 0;
	for (let i = open; i < source.length; i++) {
		if (source[i] === "{") depth++;
		else if (source[i] === "}" && --depth === 0) return source.slice(open, i + 1);
	}
	throw new Error(`${mark} does not end`);
}

describe("a sale paid with points while the till is offline", () => {
	const offline = blockAfter(page, "if (offlineStore.isOffline)");

	it("is kept in the queue with its points", () => {
		expect(blockAfter(offline, "const invoiceData =")).toMatch(/loyalty: paymentData\.loyalty \|\| null/);
	});

	it("is replayed as it was kept, and the site reads the points on the invoice", () => {
		expect(queue).toMatch(/submit_invoice/);
		expect(site).toMatch(/data\.get\("loyalty"\) or invoice\.get\("loyalty"\)/);
	});

	it("prints a paper that counts them as paid", () => {
		expect(offline).toMatch(/grandTotal - paidAmount - \(paymentData\.loyalty\?\.loyalty_amount \|\| 0\)/);
		expect(offline).toMatch(/outstanding_amount: stillDue/);
	});

	it("leaves no points on the cart for the next sale: each payment says its own, or none", () => {
		expect(page).toMatch(/cartStore\.setLoyaltyData\(paymentData\.loyalty \|\| null\)/);
		expect(page.match(/setLoyaltyData\(/g)).toHaveLength(1);
	});
});
