/**
 * //// Neoffice — added file (no upstream equivalent). A dish's panel in the card editor is a drawer docked at the right
 * //// (design system §6.18, asked 18.12.2026): over a veil, the height of the screen, its head with an eyebrow and the
 * //// dish's name, the way out with Esc and the one ink action at its foot.
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const here = path.dirname(new URL(import.meta.url).pathname)
const read = (file) => readFileSync(path.join(here, "..", file), "utf8")

describe("the dish panel is a drawer", () => {
	it("is docked at the right over a veil, and leaving it asks first", () => {
		const source = read("CardEditor.vue")
		const from = source.indexOf('data-test="item-drawer"')
		const drawer = source.slice(from - 120, from + 700)
		expect(drawer).toContain("fixed inset-0")
		expect(drawer).toContain("justify-end")
		expect(drawer).toContain('@click="leaveItem(closeItemPanel)"')
		expect(source).toContain('event.key !== "Escape"')
	})

	it("stands above the tile pencils and badges, which are drawn at z-20 on the card view", () => {
		// The drawer now covers most of the card view: at z-10 the pencils of the tiles showed through it
		const source = read("CardEditor.vue")
		const from = source.indexOf('data-test="item-drawer"')
		expect(source.slice(from - 120, from)).toContain("z-30")
		expect(read("RestaurantCardGrid.vue")).toContain("z-20")
	})

	it("has its ink action at the foot and its eyebrow in the head", () => {
		const source = read("ItemEditPanel.vue")
		expect(source).toContain('data-test="drawer-foot"')
		expect(source).toContain('data-test="drawer-save"')
		expect(source).toContain("#141414")
		expect(source).toContain('data-test="drawer-head"')
	})
})
