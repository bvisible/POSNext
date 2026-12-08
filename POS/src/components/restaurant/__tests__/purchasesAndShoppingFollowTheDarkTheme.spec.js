// //// Neoffice — added file (no upstream equivalent). The two desk pages of the purchases bring their own sheet, drawn for
// //// light paper: every rule that paints a white ground has its dark counterpart (neoffice-maintenance#3624).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const PAGES = ["neoresto_purchases", "neoresto_shopping"];

describe("the purchases and the shopping list follow the dark theme", () => {
	it.each(PAGES)("%s repaints every white ground", (name) => {
		const source = readFileSync(
			resolve(__dirname, `../../../../../pos_next/pos_next/page/${name}/${name}.js`),
			"utf8"
		);
		const light = [...source.matchAll(/"(\.np[ps][^"{]*)\{[^}"]*background:#fff[;}]/g)].map(
			(m) => m[1].trim()
		);
		expect(light.length).toBeGreaterThan(0);
		for (const selector of light) {
			const dark = selector
				.split(",")
				.map((s) => `[data-theme="dark"] ${s.trim()}`)
				.join(",");
			expect(source, selector).toContain(`${dark}{`);
		}
	});
});
