/**
 * //// Neoffice — added file (no upstream equivalent). « Contact support » in the till's user menu (19.12): the entry sits under
 * //// « Keyboard shortcuts », opens the theme's support window (window.neo_assist.open_request) and shows only once that client
 * //// is loaded and says assistance is set up here, so a till account without desk access never sees it. Its words are
 * //// written in the French catalogue.
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s) => s
})

const root = path.resolve(__dirname, "..")
const page = readFileSync(path.join(root, "pages/POSSale.vue"), "utf8")
const catalogue = (language) => readFileSync(path.resolve(root, `../../pos_next/locale/${language}.po`), "utf8")

// The two helpers of the page, run against a window of the test's choosing
function helpers(win) {
	const start = page.indexOf("function supportAvailable()")
	const end = page.indexOf("\n}\n", page.indexOf("function openSupport()")) + 3
	expect(start).toBeGreaterThan(0)
	return new Function("window", `${page.slice(start, end)}\nreturn { supportAvailable, openSupport }`)(win)
}

describe("the support entry of the till's user menu", () => {
	it("sits right under « Keyboard shortcuts » and above the lock entries", () => {
		const shortcuts = page.indexOf('<span>{{ __("Keyboard shortcuts") }}</span>')
		const support = page.indexOf('<span>{{ __("Contact support") }}</span>')
		const lock = page.indexOf("<TillLockMenuItems />")
		expect(shortcuts).toBeGreaterThan(0)
		expect(support).toBeGreaterThan(shortcuts)
		expect(lock).toBeGreaterThan(support)
	})

	it("is shown only when the theme's client is loaded and says assistance is set up", () => {
		expect(page).toContain('v-if="supportAvailable()"')
		expect(helpers({}).supportAvailable()).toBe(false)
		expect(helpers({ neo_assist: {} }).supportAvailable()).toBe(false)
		expect(helpers({ neo_assist: { available: () => false } }).supportAvailable()).toBe(false)
		expect(helpers({ neo_assist: { available: () => true } }).supportAvailable()).toBe(true)
	})

	it("opens the theme's window, and only when it is there", () => {
		const open_request = vi.fn()
		helpers({ neo_assist: { available: () => true, open_request } }).openSupport()
		expect(open_request).toHaveBeenCalledTimes(1)
		const unavailable = vi.fn()
		helpers({ neo_assist: { available: () => false, open_request: unavailable } }).openSupport()
		expect(unavailable).not.toHaveBeenCalled()
		expect(() => helpers({}).openSupport()).not.toThrow()
	})

	it("is written in French", () => {
		// French only: the till's German and Italian catalogues carry none of the till's menu words yet
		expect(catalogue("fr")).toContain('msgid "Contact support"\nmsgstr "Contacter le support"')
	})
})
