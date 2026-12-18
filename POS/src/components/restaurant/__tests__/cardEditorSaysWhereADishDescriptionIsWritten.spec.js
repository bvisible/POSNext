/**
 * //// Neoffice — added file (no upstream equivalent). A dish with no description in the card editor offers
 * //// « Add a description », which opens the dish's panel on its Description field (the article's description, printed
 * //// under the dish on the card); the designer says where the text under a dish comes from (asked 18.12.2026).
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
		expect(opening).toContain("restaurantStore.can?.edit_items")
		expect(opening).toContain("@click.stop=\"writeDescription(item, idx)\"")
	})

	it("the dish's panel has a Description field the editor can reach", () => {
		expect(read("ItemEditPanel.vue")).toContain('data-test="item-description"')
		expect(read("CardEditor.vue")).toContain('document.querySelector(\'[data-test="item-description"]\')')
	})

	it("the designer says where the text under a dish comes from", () => {
		expect(read("MenuSettings.vue")).toContain("The text under a dish is its article's description")
	})
})
