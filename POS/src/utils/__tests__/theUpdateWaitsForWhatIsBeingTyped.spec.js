/**
 * //// Neoffice — added file (no upstream equivalent). The installed till stays open for days and takes a new version by itself, once it is at rest. About thirty of its windows say no role:
 * //// an expense, a booking or a card being written was lost to the update (28.12.2026).
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const cart = vi.hoisted(() => ({ invoiceItems: [] }))
vi.mock("@/stores/posCart", () => ({ usePOSCartStore: () => cart }))
vi.mock("@/utils/offline/sync", () => ({ isOffline: () => false, getOfflineInvoiceCount: async () => 0 }))

const reload = vi.fn()
/** A page that runs the version 1 while the site holds the version 2: the update looks after thirty seconds, then every ten. */
async function open() {
	vi.resetModules()
	const { setupTillAutoUpdate } = await import("../tillAutoUpdate")
	setupTillAutoUpdate()
	await vi.advanceTimersByTimeAsync(31_000)
}
const aWhile = () => vi.advanceTimersByTimeAsync(11_000)
const type = (field, value) => {
	field.value = value
	field.dispatchEvent(new Event("input", { bubbles: true }))
}

beforeEach(() => {
	vi.useFakeTimers()
	vi.stubGlobal("location", { ...window.location, reload })
	vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ version: "another" }) })))
	sessionStorage.clear()
	document.body.innerHTML = ""
})
afterEach(() => {
	vi.useRealTimers()
	vi.unstubAllGlobals()
	reload.mockReset()
})

describe("the till takes its new version", () => {
	it("at rest, within ten seconds", async () => {
		await open()
		await aWhile()
		expect(reload).toHaveBeenCalledOnce()
	})

	it("not while something is being written in a window that says no role, and as soon as it is closed", async () => {
		document.body.innerHTML = '<div class="fixed inset-0" id="expense"><input id="reason" /></div>'
		await open()
		type(document.getElementById("reason"), "Pain")
		await aWhile()
		await aWhile()
		expect(reload).not.toHaveBeenCalled()

		document.getElementById("expense").remove()
		await aWhile()
		expect(reload).toHaveBeenCalledOnce()
	})

	it.each([
		["a window nobody wrote in", '<div class="fixed inset-0"><input value="1" /></div>', null],
		["the lock, whose code was wrong and is empty again", '<div class="fixed inset-0"><input id="field" /></div>', ""],
		["a search left in the page", '<div><input id="field" /></div>', "bière"],
	])("does not wait for %s", async (_what, page, typed) => {
		document.body.innerHTML = page
		await open()
		if (typed !== null) type(document.getElementById("field"), typed)
		await aWhile()
		expect(reload).toHaveBeenCalledOnce()
	})
})
