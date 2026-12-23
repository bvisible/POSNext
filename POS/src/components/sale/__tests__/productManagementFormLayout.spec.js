/**
 * //// Neoffice — added file (no upstream equivalent). The product management form (NeoResto lot 1; product owner, 05.11.2026: « l'image du
 * //// produit, on peut faire ça beaucoup plus petit […] on n'arrive pas à avoir la totalité de l'information »): the picture is a thumbnail
 * //// beside the name, and an item keeps the group it already sits in, even a group node.
 * @vitest-environment node
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const form = readFileSync(path.resolve(__dirname, "../ProductManagement.vue"), "utf8")

//// Neoffice — since 23.12.2026 the picture stands beside the name, at 226 px, and the rest of the form takes the width under them (« optimiser la place […] qu'on n'ait pas à scroller »)
describe("the picture of a product", () => {
	it("is a narrow column beside the name, and small above it on a phone", () => {
		const style = form.slice(form.indexOf("<style"))
		expect(style).toMatch(/\.product-form-picture \{\s*display: block;\s*max-width: 226px;/)
		expect(style).toContain("grid-template-columns: 150px minmax(0, 1fr)")
		expect(style).toContain("grid-template-columns: 226px minmax(0, 1fr)")
		// Upstream gave 1fr to the first column, where the picture stood
		expect(form).not.toContain("minmax(300px,380px)")
	})
})

describe("the group of a product", () => {
	it("is offered even when it is a group node, so that the field is never empty for an item that has one", () => {
		const block = form.slice(form.indexOf("const rawItemGroupOptions"), form.indexOf("const itemGroupOptions"))
		expect(block).toContain("const current = form.value.item_group")
		expect(block).toMatch(/options\.unshift\(\{ label: current, value: current \}\)/)
		// The leaf groups are still the ones listed
		expect(block).toContain(".filter((g) => !Number(g.is_group || 0))")
	})
})
