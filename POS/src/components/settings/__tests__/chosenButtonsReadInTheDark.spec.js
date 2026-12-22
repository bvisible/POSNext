/**
 * //// Neoffice — added file (no upstream equivalent). In the dark theme the till's ink is nearly white: the chosen round button and the ticked box of
 * //// the till's settings were a white dot and a white tick on white, and an empty one was white too, so that nothing told the default payment
 * //// method from the others (seen on 2026-12-23).
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../../index.css"), "utf8")
/** The declarations of the dark rules that apply to an ink control in one state */
function dark(type, checked) {
	document.body.innerHTML = `<div data-theme="dark"><input class="accent-pos-ink" type="${type}" ${checked ? "checked" : ""}></div>`
	const input = document.querySelector("input")
	const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]*\.accent-pos-ink[^{}]*)\{([^}]*)\}/g)]
	return rules.filter(([, selector]) => input.matches(selector.trim())).map(([, , body]) => body).join(" ")
}

describe("the ink controls of the till's settings in the dark theme", () => {
	it.each(["radio", "checkbox"])("draws an empty %s as a dark well with a line", (type) => {
		expect(dark(type, false)).toContain("background-color: var(--pos-panel)")
		expect(dark(type, false)).toContain("border-color: var(--pos-ink-muted)")
	})

	it.each(["radio", "checkbox"])("draws the mark of a chosen %s in the dark colour, on the light ink", (type) => {
		expect(dark(type, true)).toContain("fill='%231c1f26'")
		expect(dark(type, true)).not.toContain("background-color")
	})
})
