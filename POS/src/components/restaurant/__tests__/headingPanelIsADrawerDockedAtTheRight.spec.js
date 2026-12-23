/**
 * //// Neoffice — added file (no upstream equivalent). The panel of a category or a sub-category in the card editor is a drawer docked at the right, like a dish's (design system §6.18, asked
 * //// on 20.12.2026: « il faut faire ça beaucoup plus grand, beaucoup plus visuel […] faire plutôt sur le tiroir »): over a veil, the height of the screen, the way out with Esc, the one ink
 * //// action at its foot, and above the tile pencils like the dish's.
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const here = path.dirname(new URL(import.meta.url).pathname)
const read = (file) => readFileSync(path.join(here, "..", file), "utf8")

describe("the heading panel is a drawer", () => {
	it("is docked at the right over a veil, as wide as the dish's, and above the tile pencils", () => {
		const source = read("CardEditor.vue")
		const from = source.indexOf('data-test="heading-drawer"')
		const drawer = source.slice(from - 140, from + 900)
		expect(drawer).toContain("fixed inset-0")
		expect(drawer).toContain("z-30")
		expect(drawer).toContain("justify-end")
		expect(drawer).toContain('@click="closeHeadingDrawer"')
		expect(drawer).toContain("clamp(860px, 67vw, 960px)")
		expect(source).toContain('event.key !== "Escape" || !headingRow.value')
	})

	it("has its head with the eyebrow and the way to the category above, its structure, and its ink action at the foot", () => {
		const source = read("HeadingPanel.vue")
		expect(source).toContain('data-test="drawer-head"')
		expect(source).toContain("data-heading-trail")
		expect(source).toContain("data-heading-tree")
		expect(source).toContain('data-test="drawer-foot"')
		expect(source).toContain("#141414")
	})

	it("sets a sub-category in without letting its row out of the column: one width a row, the step on the line that holds it", () => {
		const source = read("HeadingPanel.vue")
		const row = source.slice(source.indexOf('v-for="entry in tree"') - 10, source.indexOf("@click=\"emit('select', entry.at)\""))
		expect(row).toContain(":class=\"entry.isSub ? 'ps-5' : ''\"")
		expect(row.match(/\bw-/g)).toHaveLength(1)
	})

	it("is the only window of a heading: the old small window is gone", () => {
		const source = read("CardEditor.vue")
		expect(source).not.toContain("data-heading-save")
		expect(source).not.toContain("openHeadingWindow")
	})
})

//// Neoffice — the name asked for in the window that adds a heading is taken at each key: the frappe-ui Input only hands its text over when the field is left (found on screen, 20.12.2026)
describe("the window that adds a heading", () => {
	it("takes the name at each key, so that « Add » and the « already on the card » line follow what is typed", () => {
		const source = read("CardEditor.vue")
		const tag = source.slice(source.indexOf('v-model="newCategoryName"') - 20, source.indexOf('v-model="newCategoryName"') + 260)
		expect(tag).toContain('@input="newCategoryName = $event"')
		expect(tag).toContain(':maxlength="HEADING_MAX"')
		expect(source).toContain('data-new-heading-problem')
		expect(source).toContain(':disabled="!newCategoryName || !!newCategoryProblem"')
	})
})

