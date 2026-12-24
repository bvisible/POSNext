/**
 * //// Neoffice — added file (no upstream equivalent). A dish with no description in the card editor offers
 * //// « Add a description », which opens the article's page (its description is printed under the dish on the card; one place to
 * //// change an article since 23.12.2026); the designer says where the text under a dish comes from (asked 18.12.2026).
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const here = path.dirname(new URL(import.meta.url).pathname)
const read = (file) => readFileSync(path.join(here, "..", file), "utf8")

describe("where a dish's description is written", () => {
	it("the card editor offers it only to whoever may edit items, on a dish that has none", () => {
		const source = read("CardEditor.vue")
		const button = source.match(/<button[^>]*data-test="add-description"[\s\S]*?<\/button>/)
		expect(button).not.toBeNull()
		const opening = source.slice(source.lastIndexOf("<button", source.indexOf('data-test="add-description"')))
		expect(opening).toContain("v-else-if")
		expect(opening).toContain("canEditArticles")
		expect(opening).toContain("@click.stop=\"openArticle(item.item)\"")
	})

	it("the article page has the Description field", () => {
		expect(read("../sale/ProductManagement.vue")).toContain('data-test="product-description"')
	})

	it("the designer says where the text under a dish comes from", () => {
		expect(read("MenuSettings.vue")).toContain("The text under a dish is its article's description")
	})
})
