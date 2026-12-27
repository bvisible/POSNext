// @vitest-environment jsdom
//// Neoffice — added file (no upstream equivalent). A till opened again without a network has its offline worker: the browser did not ask the service worker for a script whose address is outside its reach,
//// so the opening waited without an end and no sale could have been kept (24.12.2026, a restaurant's cut of ten minutes).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { WORKER_DOOR, workerAddress, workerDoorRoute } from "../workerDoor"

const FILE = "/assets/pos_next/pos/assets/offline.worker-abc.js"

/** A route as it runs in the service worker: Workbox writes its text there, so nothing around it exists. */
const alone = (route) => new Function(`return (${route.toString()})`)()
const door = (file = FILE) => new URL(`${WORKER_DOOR}?file=${encodeURIComponent(file)}`, "https://shop.test")

describe("the address the page asks for the worker's script", () => {
	it("is in the reach of the service worker that holds the page, and names the built file", () => {
		const { url, fromTheDevice } = workerAddress(FILE, { attempt: 1, held: {} })

		expect(url.startsWith("/pos")).toBe(true)
		expect(new URL(url, "https://shop.test").searchParams.get("file")).toBe(FILE)
		expect(fromTheDevice).toBe(true)
	})

	it("is the file itself when no service worker holds the page", () => {
		expect(workerAddress(FILE, { attempt: 1, held: null })).toEqual({ url: FILE, fromTheDevice: false })
	})

	it("is the file itself at the second attempt: a service worker of an earlier build does not know the door", () => {
		expect(workerAddress(FILE, { attempt: 2, held: {} })).toEqual({ url: FILE, fromTheDevice: false })
		expect(workerAddress(FILE, { attempt: 3, held: {} }).fromTheDevice).toBe(true)
	})
})

describe("the service worker's answer at that address", () => {
	const urlPattern = alone(workerDoorRoute.urlPattern)
	const handler = alone(workerDoorRoute.handler)
	const kept = new Response("the worker")

	beforeEach(() => {
		vi.stubGlobal("caches", { match: vi.fn(async (file, options) => (file === FILE && options?.ignoreSearch ? kept : undefined)) })
		vi.stubGlobal("fetch", vi.fn(async (file) => new Response(`the network's ${file}`)))
	})
	afterEach(() => vi.unstubAllGlobals())

	it("is asked for this address of the shop alone", () => {
		expect(urlPattern({ url: door(), sameOrigin: true })).toBe(true)
		expect(urlPattern({ url: door(), sameOrigin: false })).toBe(false)
		expect(urlPattern({ url: new URL("https://shop.test/pos"), sameOrigin: true })).toBe(false)
	})

	it("is the file the device holds, whatever the revision it is kept under, and the network is not asked", async () => {
		expect(await handler({ url: door() })).toBe(kept)
		expect(fetch).not.toHaveBeenCalled()
	})

	it("is the network's when the device does not hold it", async () => {
		const other = "/assets/pos_next/pos/assets/offline.worker-def.js"

		expect(await (await handler({ url: door(other) })).text()).toBe(`the network's ${other}`)
	})

	it("is nothing for a file that is not one of the till's", async () => {
		for (const file of ["https://elsewhere.test/x.js", "/files/x.js", "/assets/pos_next/pos/../../../files/x.js", ""]) {
			expect((await handler({ url: door(file) })).status).toBe(404)
		}
		expect(fetch).not.toHaveBeenCalled()
	})
})

describe("the client of the worker", () => {
	let workers
	let client

	class FakeWorker {
		constructor(url, options) {
			Object.assign(this, { url: String(url), options, posted: [], terminated: false })
			workers.push(this)
		}
		postMessage(message) {
			this.posted.push(message)
		}
		terminate() {
			this.terminated = true
		}
		says(message) {
			this.onmessage?.({ data: message })
		}
	}

	const hold = (controller) => Object.defineProperty(navigator, "serviceWorker", { value: { controller }, configurable: true })

	/** The page loads: the client starts its worker by itself. */
	const openThePage = async ({ held = {} } = {}) => {
		hold(held)
		client = (await import("../workerClient")).offlineWorker
	}

	beforeEach(() => {
		vi.useFakeTimers()
		vi.resetModules()
		workers = []
		vi.stubGlobal("Worker", FakeWorker)
	})
	afterEach(() => {
		vi.useRealTimers()
		vi.unstubAllGlobals()
		delete navigator.serviceWorker
	})

	it("asks for the script through the service worker, as a module of its world", async () => {
		await openThePage()

		expect(workers[0].url).toContain(WORKER_DOOR)
		expect(workers[0].options).toMatchObject({ type: "module" })
	})

	it("does not wait without an end for a script that does not come: the till opens, and the file itself is asked for next", async () => {
		await openThePage()
		const answer = client.isCacheReady()
		await vi.advanceTimersByTimeAsync(8000)

		expect(await answer).toBe(false)
		expect(workers[0].terminated).toBe(true)

		await vi.advanceTimersByTimeAsync(4000)
		expect(workers[1].url).not.toContain(WORKER_DOOR)
	})

	it("leaves alone a worker that has spoken", async () => {
		await openThePage()
		await vi.advanceTimersByTimeAsync(3000)
		workers[0].says({ type: "WORKER_READY", payload: { serverOnline: false } })
		await vi.advanceTimersByTimeAsync(20000)

		expect(workers).toHaveLength(1)
		expect(workers[0].terminated).toBe(false)
	})

	it("leaves the network all the time it needs for the file itself", async () => {
		await openThePage({ held: null })
		await vi.advanceTimersByTimeAsync(20000)

		expect(workers).toHaveLength(1)
		expect(workers[0].terminated).toBe(false)
	})

	it("is started again when the network is back, after it was given up during the cut", async () => {
		await openThePage()
		const { offlineState } = await import("../offlineState")
		for (let i = 0; i < 6 && client.initAttempts < client.maxInitAttempts; i++) {
			workers.at(-1).onerror?.({ message: "no network" })
			await vi.advanceTimersByTimeAsync(20000)
		}
		workers.at(-1).onerror?.({ message: "no network" })
		const before = workers.length
		offlineState.updateState({ serverOnline: false })
		await vi.advanceTimersByTimeAsync(500)
		expect(workers.length).toBe(before)
		offlineState.updateState({ serverOnline: true })
		await vi.advanceTimersByTimeAsync(500)

		expect(workers.length).toBe(before + 1)
	})

	//// Neoffice — a till opened with the service worker of an earlier build: its door is not known (404), the worker is started a second time, and it had none of what the page had told the first one. Without the
	//// page's token every reading of the stock was refused for half an hour (27.12.2026, a restaurant's till).
	describe("started again", () => {
		/** The page's words are lost with the worker: they reject, as they do in the page. */
		const say = (...words) => words.forEach((word) => word.catch(() => {}))
		const crash = async () => {
			workers.at(-1).onerror({ message: "404" })
			await vi.advanceTimersByTimeAsync(4000)
		}
		const told = (worker) => worker.posted.map(({ type, payload }) => [type, payload])

		it("has the page's token, and is not refused the stock", async () => {
			await openThePage()
			say(client.setCSRFToken("token-1"))
			await crash()

			expect(workers).toHaveLength(2)
			expect(told(workers[1])).toEqual([["SET_CSRF_TOKEN", { token: "token-1" }]])
		})

		it("has the last of each word: the renewed token first, then the items to follow at the interval they had, and their refresh", async () => {
			await openThePage()
			say(
				client.configureStockSync({ warehouse: "W", itemCodes: ["A"], intervalMs: 60000 }),
				client.startStockSync(),
				client.setCSRFToken("token-1"),
				client.configureStockSync({ warehouse: "W", itemCodes: ["A", "B"] }),
				client.setCSRFToken("token-2")
			)
			await crash()

			expect(told(workers[1])).toEqual([
				["SET_CSRF_TOKEN", { token: "token-2" }],
				["CONFIGURE_STOCK_SYNC", { warehouse: "W", itemCodes: ["A", "B"], intervalMs: 60000 }],
				["START_STOCK_SYNC", {}],
			])
		})

		it("has how the till shows its variants, and that it was put offline by hand", async () => {
			await openThePage()
			say(client.setShowVariantsAsItems(true), client.setManualOffline(true))
			await crash()

			expect(told(workers[1])).toEqual([
				["SET_SHOW_VARIANTS_AS_ITEMS", { value: true }],
				["SET_MANUAL_OFFLINE", { value: true }],
			])
		})

		it("does not start a refresh the page has stopped", async () => {
			await openThePage()
			say(client.configureStockSync({ warehouse: "W", itemCodes: ["A"] }), client.startStockSync(), client.stopStockSync())
			await crash()

			expect(told(workers[1]).map(([type]) => type)).toEqual(["CONFIGURE_STOCK_SYNC"])
		})

		it("has the token the page has now, not the one a late second try brings back", async () => {
			await openThePage({ held: null })
			say(client.setCSRFToken("token-1"))
			await vi.advanceTimersByTimeAsync(29000)
			say(client.setCSRFToken("token-2"))
			await vi.advanceTimersByTimeAsync(3000)
			expect(told(workers[0]).filter(([, payload]) => payload.token === "token-1")).toHaveLength(2)
			await crash()

			expect(told(workers[1])).toEqual([["SET_CSRF_TOKEN", { token: "token-2" }]])
		})

		it("is told nothing of a sale or of a list: what failed was said to who asked for it", async () => {
			await openThePage()
			say(client.cacheCustomers([{ name: "C" }]), client.searchCachedItems("beer"))
			await crash()

			expect(told(workers[1])).toEqual([])
		})
	})
})
