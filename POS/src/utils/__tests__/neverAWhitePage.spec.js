/**
 * //// Neoffice — added file (no upstream equivalent). A page that fails while it is drawn leaves a white screen (seen on 24.12.2026: somebody signed in while the site restarted, and the login
 * //// page was gone; a restaurant had called for « un écran blanc » the day before). The till says it, and gives a way out.
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createApp, h, nextTick, reactive } from "vue"

vi.hoisted(() => {
	globalThis.__ = (s) => s
})
const { lookForAWhitePage, neverAWhitePage } = await import("../neverAWhitePage")

const reload = vi.fn()
const said = () => document.querySelector("[data-test=white-page]")
let app, state, root
beforeEach(() => {
	vi.useFakeTimers()
	vi.spyOn(console, "error").mockImplementation(() => {})
	document.body.innerHTML = '<div id="app"></div>'
	root = document.querySelector("#app")
	state = reactive({ why: null, beside: false })
	const Page = { render: () => h("p", state.why ? state.why.messages.join() : "The tables") }
	app = createApp({ render: () => h("div", [h(Page), state.beside ? h("button", "Beside") : null]) })
	neverAWhitePage(app, root, reload)
	app.mount(root)
})
afterEach(() => {
	document.body.innerHTML = ""
	reload.mockClear()
	vi.restoreAllMocks()
	vi.useRealTimers()
})
const wait = async (ms) => {
	await nextTick()
	await vi.advanceTimersByTimeAsync(ms)
}

describe("a page that fails while it is drawn", () => {
	it("is said, with a button that opens it again, when nothing is left on the screen", async () => {
		root.innerHTML = "<div><!----></div>"
		app.config.errorHandler(new TypeError("Cannot read properties of undefined"))
		await wait(3000)

		expect(said().textContent).toContain("This page could not be shown.")
		said().querySelector("button").click()
		expect(reload).toHaveBeenCalledOnce()
	})

	it("still tells the console what failed", async () => {
		state.why = new TypeError("Failed to fetch")
		await wait(3000)

		expect(console.error).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("join") }))
	})

	it("says nothing over a page that still shows something", async () => {
		app.config.errorHandler(new Error("a small corner of the page"))
		await wait(10000)

		expect(said()).toBeNull()
	})

	it("goes as soon as a page is there again", async () => {
		root.innerHTML = ""
		lookForAWhitePage(root, reload)
		await wait(3000)
		expect(said()).not.toBeNull()

		root.innerHTML = "<p>The tables</p>"
		await wait(0)

		expect(said()).toBeNull()
	})

	it("is said once, however many things failed", async () => {
		root.innerHTML = ""
		for (let i = 0; i < 5; i++) app.config.errorHandler(new Error("again"))
		await wait(10000)

		expect(document.querySelectorAll("[data-test=white-page]")).toHaveLength(1)
	})
})
