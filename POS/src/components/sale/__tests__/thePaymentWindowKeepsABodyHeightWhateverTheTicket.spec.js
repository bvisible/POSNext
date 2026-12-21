/**
 * //// Neoffice — added file (no upstream equivalent). Asked on 2026-12-21 on a restaurant tablet: with one article on the ticket the window
 * //// shrank to its content and the cash block was crammed (« ça fait tout entasser »). On a desktop layout the body of the payment window
 * //// now keeps a minimum height (640 px, or the most the window allows when it is shorter) whatever the ticket; a long ticket scrolls
 * //// inside the left column, which already did. The number is the design system's (cash-tender.contract.json « sizes.window_min_body_height »).
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(join(process.cwd(), "src/components/sale/PaymentDialog.vue"), "utf8");

describe("the body of the payment window", () => {
	it("keeps a minimum height of 640 px on a desktop layout, within what the window allows", () => {
		expect(source).toMatch(/minHeight:\s*isMobileView\s*\?\s*undefined\s*:\s*`min\(640px,\s*\$\{paymentBodyMaxHeight\}\)`/);
	});
});

const contractPath = join(homedir(), "GitHub/neoffice-design-system/components/forms/cash-tender.contract.json");
describe.skipIf(!existsSync(contractPath))("the design system's contract", () => {
	it("names the same minimum", () => {
		const sizes = JSON.parse(readFileSync(contractPath, "utf8")).sizes;
		expect(sizes.window_min_body_height).toBe(640);
	});
});
