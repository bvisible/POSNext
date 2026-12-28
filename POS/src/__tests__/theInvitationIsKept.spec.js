/**
 * //// Neoffice — added file (no upstream equivalent). Chrome offers to install the till ONCE per page, about half a second after it opens, whatever the page is doing (measured on 28.12.2026: 0.2 to 0.6 s,
 * //// a tablet's program runs after). The page keeps that invitation from its very first line, for the screen that shows the offer later.
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const html = readFileSync(path.resolve(__dirname, "../../index.html"), "utf8")
const head = html.slice(0, html.indexOf("</head>"))
const script = [...head.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, body]) => body).find((body) => body.includes("beforeinstallprompt"))

describe("the browser's invitation to install the till", () => {
	it("is kept by the head of the page, before its program", () => {
		expect(script).toBeDefined()
		expect(html.indexOf("beforeinstallprompt")).toBeLessThan(html.indexOf('type="module"'))

		new Function(script)()
		const event = new Event("beforeinstallprompt", { cancelable: true })
		window.dispatchEvent(event)

		expect(window.posInstallInvitation).toBe(event)
		// Chrome shows no band of its own, on a page of a customer either
		expect(event.defaultPrevented).toBe(true)
	})

	it("holds nothing the server's template would read as its own", () => {
		expect(script).not.toMatch(/\{\{|\{%|\{#/)
	})
})
