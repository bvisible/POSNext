//// Neoffice — added file (no upstream equivalent). A till opened again while its site is closed for an update (25.12.2026): played with the very strategy the service worker runs. The site
//// answers the page too then, and its notice took the place of a till that sells without the network.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { closedSitePage } from "../closedSitePage"

let kept, answered
const page = (words, status = 200) => new Response(words, { status, headers: { "Content-Type": "text/html" } })

beforeEach(() => {
	// As the service worker is built: without the checks and the messages of a development
	vi.stubEnv("NODE_ENV", "production")
	kept = page("the till of this device")
	vi.stubGlobal("self", globalThis)
	vi.stubGlobal("FetchEvent", class {})
	vi.stubGlobal("caches", { match: async () => kept, open: async () => ({ put: async () => {} }) })
	vi.stubGlobal("fetch", async () => answered)
})
afterEach(() => {
	vi.unstubAllEnvs()
	vi.unstubAllGlobals()
})

/** What the browser shows for /pos, or the failure it shows its own page for. */
async function opened() {
	const { NetworkFirst } = await import("workbox-strategies")
	const strategy = new NetworkFirst({ cacheName: "pos-page-cache", networkTimeoutSeconds: 3, plugins: [closedSitePage] })
	const [answering, done] = strategy.handleAll({ request: new Request("https://till.example/pos"), event: { waitUntil: () => {} } })
	const answer = await answering
	const shown = { words: await answer.text(), status: answer.status }
	await done
	return shown
}

describe("a till opened again", () => {
	it.each([
		[503, "the site is closed for an update"],
		[502, "the site starts again"],
		[504, "nobody answers the proxy"],
	])("is the one of the device when the answer is %d: %s", async (status) => {
		answered = page("Back in a moment", status)
		expect(await opened()).toEqual({ words: "the till of this device", status: 200 })
	})

	it("shows the notice of the site where the device keeps no page", async () => {
		kept = undefined
		answered = page("Back in a moment", 503)
		expect(await opened()).toEqual({ words: "Back in a moment", status: 503 })
	})

	it("is the page of the site otherwise, an error of its own included", async () => {
		answered = page("the new till")
		expect(await opened()).toEqual({ words: "the new till", status: 200 })
		answered = page("Not permitted", 403)
		expect(await opened()).toEqual({ words: "Not permitted", status: 403 })
	})

	it("each function stands alone: Workbox writes its text in the service worker", async () => {
		const alone = (name) => new Function(`return ({ ${name}: ${closedSitePage[name]} }).${name}`)()
		const state = {}
		await expect(alone("fetchDidSucceed")({ response: page("", 502), state })).rejects.toThrow()
		expect((await alone("handlerDidError")({ state })).status).toBe(502)
	})
})

it("the service worker opens the till's page that way", async () => {
	const { readFileSync } = await import("node:fs")
	const { resolve } = await import("node:path")
	const config = readFileSync(resolve(__dirname, "../../../../vite.config.js"), "utf8")
	const rule = config.slice(config.indexOf('cacheName: "pos-page-cache"'))
	expect(rule.slice(0, rule.indexOf("cleanupOutdatedCaches"))).toMatch(/^\t+closedSitePage,$/m)
})
