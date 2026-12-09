/**
 * //// Neoffice — added file (no upstream equivalent). A coupon the server refuses shows the server's words, which the till's
 * //// fetcher puts in `error.messages`, not the URL and the exception class (neoffice-maintenance#4040).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(resolve(__dirname, "../CouponManagement.vue"), "utf8");
const body = source.match(/function parseErrorMessage\(error\) \{[\s\S]*?\n\}/)[0];
const parseErrorMessage = new Function("__", `${body}; return parseErrorMessage;`)((s) => s);

describe("a refused coupon", () => {
	it("says what the server said", () => {
		const error = new Error("/api/method/pos_next.api.promotions.create_coupon ValidationError");
		error.messages = ["Min Amt cannot be greater than Max Amt", "Failed to create coupon: <b>Min Amt</b> cannot be greater than Max Amt"];
		expect(parseErrorMessage(error)).toBe("Failed to create coupon: Min Amt cannot be greater than Max Amt");
	});

	it("keeps the error's own message when the server said nothing", () => {
		expect(parseErrorMessage(new Error("Network error"))).toBe("Network error");
	});
});
