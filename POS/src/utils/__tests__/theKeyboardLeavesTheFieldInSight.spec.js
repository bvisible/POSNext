//// Neoffice — added file (no upstream equivalent). On an Android tablet the keyboard on the screen covered the lower half of the till:
//// the amounts to count, the change and the cash withdrawal were typed blind (asked on 26.12.2026). Chrome shrinks the page above the
//// keyboard, and brings the field being typed in sight, only when the page asks for it in its viewport line.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const page = readFileSync(fileURLToPath(new URL("../../../index.html", import.meta.url)), "utf-8");

describe("the till's page and the keyboard on the screen", () => {
	const viewport = page.match(/<meta name="viewport" content="([^"]*)"/)?.[1] || "";
	const asks = viewport.split(",").map((part) => part.trim());

	it("asks the browser to shrink the page above the keyboard", () => {
		expect(asks).toContain("interactive-widget=resizes-content");
	});

	it("keeps the rest of its viewport line: the device's width, and a zoom the cashier may use", () => {
		expect(asks).toContain("width=device-width");
		expect(asks).toContain("user-scalable=yes");
	});
});
