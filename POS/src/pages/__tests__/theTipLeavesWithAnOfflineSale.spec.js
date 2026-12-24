/**
 * //// Neoffice — added file (no upstream equivalent). The tip kept in the payment window leaves with the sale, also when the till is offline (neoffice-maintenance#4252, 24.12.2026):
 * //// a customer left CHF 5.00, the queue kept no word of it, and the site booked those 5.00 as change given back: they were in the drawer and nobody was to be given them. The sale
 * //// page is far too big to mount, so the spec reads its source, as pointsLeaveWithAnOfflineSale does; the site reads `tip_amount` on the invoice (pos_next/api/invoices.py submit_invoice).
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

describe("a sale with a tip while the till is offline", () => {
	const offline = blockAfter(page, "if (offlineStore.isOffline)");

	it("is kept in the queue with its tip", () => {
		expect(blockAfter(offline, "const invoiceData =")).toMatch(
			/tip_amount: paymentData\.tip_amount \|\| 0/
		);
	});

	it("is replayed as it was kept, and the site reads the tip on the invoice", () => {
		expect(queue).toMatch(/submit_invoice/);
		expect(site).toMatch(/data\.get\("tip_amount"\) or invoice\.get\("tip_amount"\)/);
	});

	it("prints a paper that says the tip", () => {
		expect(offline).toMatch(/const offlinePrintDoc = paperWithTheTip\(/);
		expect(offline).toMatch(
			/cacheOfflineReceiptPayload\(offlineReceiptName, offlinePrintDoc\)/
		);
	});
});
