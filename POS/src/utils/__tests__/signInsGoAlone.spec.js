//// Neoffice — added file (no upstream equivalent). Who signs in goes alone to the site (28.12.2026: a phone already signed in that opened a new code of the till, on a slow network, was signed out one
//// time out of three and its code was spent). The browser and the site below behave as the real ones do: every answer writes the session its request came with, and deletes a session that has ended.
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { HELD_AT_MOST_MS, signInsGoAlone, WAITS_FOR_OTHERS_MS } from "../signInsGoAlone"

const LOGIN = "/api/method/login"
const CODE = "/api/method/pos_next.api.restaurant_devices.redeem_pairing_code"
const TABLES = "/api/method/pos_next.api.restaurant.get_tables"
const PING = "/api/method/pos_next.api.ping"

/** One browser: its cookie, its site, and the windows that share them. `takes` says how long an answer is on its way (null: it never comes). */
function browser({ takes = {}, signedInAs = "earlier", channels = true } = {}) {
	const alive = new Set(["earlier", "Guest"])
	const jar = { sid: signedInAs }
	const sent = []
	let people = 0
	const open = new Set()
	class Channel {
		constructor(name) {
			this.name = name
			open.add(this)
		}
		postMessage(data) {
			for (const other of open) {
				if (other !== this && other.name === this.name) setTimeout(() => open.has(other) && other.onmessage?.({ data: structuredClone(data) }), 1)
			}
		}
		close() {
			open.delete(this)
		}
	}
	function site(url, { signal } = {}) {
		const path = new URL(url, "https://till.example").pathname
		const came = jar.sid
		let writes = alive.has(came) ? came : null
		if ([LOGIN, CODE].includes(path)) {
			writes = `person ${++people}`
			alive.add(writes)
			if (came !== "Guest") alive.delete(came)
		}
		const request = { path, sid: came, at: Date.now() }
		sent.push(request)
		return new Promise((resolve, reject) => {
			const giveUp = () => reject(signal.reason)
			if (signal?.aborted) return giveUp()
			signal?.addEventListener("abort", giveUp)
			const wait = path in takes ? takes[path] : 50
			if (wait === null) return
			if (wait instanceof Error) return setTimeout(() => reject(wait), 50)
			setTimeout(() => {
				jar.sid = writes
				resolve({ ok: true, path })
			}, wait)
		})
	}
	function aWindow() {
		const target = { location: new URL("https://till.example/pos/"), fetch: vi.fn(site), BroadcastChannel: channels ? Channel : undefined }
		target.own = target.fetch
		target.undo = signInsGoAlone({ target })
		return target
	}
	return { jar, sent, aWindow, shut: (target) => target.undo() }
}
const paths = (sent) => sent.map(({ path }) => path.split(".").pop().split("/").pop())

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe("who signs in goes alone to the site", () => {
	it.each([
		["a phone where somebody was signed in already", "earlier", CODE],
		["a phone where nobody was", "Guest", CODE],
		["a person who types his password", "Guest", LOGIN],
	])("a late answer does not put the session of before back: %s", async (_who, signedInAs, signIn) => {
		const { jar, aWindow } = browser({ signedInAs, takes: { [TABLES]: 2500 } })
		const till = aWindow()
		till.fetch(TABLES)
		till.fetch(signIn, { method: "POST" })
		await vi.advanceTimersByTimeAsync(4000)
		expect(jar.sid).toBe("person 1")
	})

	it("what is asked meanwhile waits, and leaves with the session just opened", async () => {
		const { jar, sent, aWindow } = browser({ takes: { [CODE]: 1000 } })
		const till = aWindow()
		till.fetch(CODE, { method: "POST" })
		await vi.advanceTimersByTimeAsync(500)
		const tables = till.fetch(TABLES)
		await vi.advanceTimersByTimeAsync(300)
		expect(paths(sent)).toEqual(["redeem_pairing_code"])
		await vi.advanceTimersByTimeAsync(1000)
		expect(await tables).toEqual({ ok: true, path: TABLES })
		expect(sent[1].sid).toBe("person 1")
		expect(jar.sid).toBe("person 1")
	})

	it("the offline worker and the other windows of the till wait too, and are waited for", async () => {
		const { jar, sent, aWindow } = browser({ takes: { [PING]: 2000, [CODE]: 500 } })
		const [phone, worker] = [aWindow(), aWindow()]
		worker.fetch(PING)
		await vi.advanceTimersByTimeAsync(100)
		phone.fetch(CODE, { method: "POST" })
		await vi.advanceTimersByTimeAsync(1000)
		worker.fetch(TABLES)
		await vi.advanceTimersByTimeAsync(500)
		expect(paths(sent)).toEqual(["ping"])
		await vi.advanceTimersByTimeAsync(3000)
		expect(paths(sent)).toEqual(["ping", "redeem_pairing_code", "get_tables"])
		expect(sent[2].sid).toBe("person 1")
		expect(jar.sid).toBe("person 1")
	})

	it("a window that opens meanwhile, or a worker that starts, is told", async () => {
		const { jar, sent, aWindow } = browser({ takes: { [CODE]: 1500, [PING]: 3000 } })
		const phone = aWindow()
		phone.fetch(CODE, { method: "POST" })
		await vi.advanceTimersByTimeAsync(500)
		const worker = aWindow()
		await vi.advanceTimersByTimeAsync(20)
		worker.fetch(PING)
		await vi.advanceTimersByTimeAsync(500)
		expect(paths(sent)).toEqual(["redeem_pairing_code"])
		await vi.advanceTimersByTimeAsync(6000)
		expect(sent[1].sid).toBe("person 1")
		expect(jar.sid).toBe("person 1")
	})

	it("a request that hangs does not keep him out, whoever sent it", async () => {
		const { sent, aWindow } = browser({ takes: { [PING]: null } })
		const [phone, worker] = [aWindow(), aWindow()]
		phone.fetch(PING)
		worker.fetch(PING)
		phone.fetch(CODE, { method: "POST" })
		await vi.advanceTimersByTimeAsync(WAITS_FOR_OTHERS_MS - 200)
		expect(paths(sent)).toEqual(["ping", "ping"])
		await vi.advanceTimersByTimeAsync(400)
		expect(paths(sent)).toEqual(["ping", "ping", "redeem_pairing_code"])
	})

	it("a sign-in that never reaches the site lets everybody go, and says so to who asked for it", async () => {
		const lost = new TypeError("Failed to fetch")
		const { sent, aWindow } = browser({ takes: { [LOGIN]: lost } })
		const [phone, worker] = [aWindow(), aWindow()]
		const failed = expect(phone.fetch(LOGIN, { method: "POST" })).rejects.toBe(lost)
		phone.fetch(TABLES)
		await vi.advanceTimersByTimeAsync(50)
		worker.fetch(PING)
		await vi.advanceTimersByTimeAsync(1000)
		await failed
		expect(paths(sent).sort()).toEqual(["get_tables", "login", "ping"])
	})

	it("a window shut while it signed somebody in does not hold the others for ever", async () => {
		const { sent, aWindow, shut } = browser({ takes: { [CODE]: null } })
		const [phone, till] = [aWindow(), aWindow()]
		phone.fetch(CODE, { method: "POST" })
		await vi.advanceTimersByTimeAsync(200)
		shut(phone)
		till.fetch(TABLES)
		await vi.advanceTimersByTimeAsync(HELD_AT_MOST_MS - 1000)
		expect(paths(sent)).toEqual(["redeem_pairing_code"])
		await vi.advanceTimersByTimeAsync(1000)
		expect(paths(sent)).toEqual(["redeem_pairing_code", "get_tables"])
	})

	it("who gives his question up meanwhile hears it at once", async () => {
		const { aWindow } = browser({ takes: { [CODE]: 3000 } })
		const till = aWindow()
		till.fetch(CODE, { method: "POST" })
		await vi.advanceTimersByTimeAsync(200)
		const patience = new AbortController()
		const seen = vi.fn()
		till.fetch(PING, { signal: patience.signal }).catch(seen)
		await vi.advanceTimersByTimeAsync(1000)
		patience.abort(new Error("three seconds"))
		await vi.advanceTimersByTimeAsync(1)
		expect(seen).toHaveBeenCalledWith(patience.signal.reason)
	})

	it("two sign-ins go one after the other", async () => {
		const { jar, sent, aWindow } = browser({ takes: { [CODE]: 1000 } })
		const phone = aWindow()
		phone.fetch(CODE, { method: "POST" })
		phone.fetch(CODE, { method: "POST" })
		await vi.advanceTimersByTimeAsync(900)
		expect(sent).toHaveLength(1)
		await vi.advanceTimersByTimeAsync(3000)
		expect(sent.map(({ sid }) => sid)).toEqual(["earlier", "person 1"])
		expect(jar.sid).toBe("person 2")
	})

	it("a browser without the channel keeps its own window in order", async () => {
		const { jar, aWindow } = browser({ channels: false, takes: { [TABLES]: 2500 } })
		const till = aWindow()
		till.fetch(TABLES)
		till.fetch(CODE, { method: "POST" })
		await vi.advanceTimersByTimeAsync(4000)
		expect(jar.sid).toBe("person 1")
	})

	it("a browser that refuses the channel opens the till all the same", async () => {
		class Refused {
			constructor() {
				throw new DOMException("refused", "SecurityError")
			}
		}
		const fetch = vi.fn(async () => "answered")
		const target = { location: new URL("https://till.example/pos/"), fetch, BroadcastChannel: Refused }
		signInsGoAlone({ target })
		expect(await target.fetch(TABLES)).toBe("answered")
	})

	it("any other day a request leaves at once, as it was asked", () => {
		const { aWindow } = browser()
		const till = aWindow()
		const init = { method: "POST", body: "{}" }
		till.fetch(TABLES, init)
		expect(till.own).toHaveBeenCalledWith(TABLES, init)
	})

	it.each(["../../main.js", "../../workers/offline.worker.js"])("%s loads it first: what it imports next may ask the site for something at once", (file) => {
		const [first] = readFileSync(resolve(__dirname, file), "utf8").match(/^import .*$/m)
		expect(first).toContain("utils/makeWayForSignIns")
	})

	it("the page of another site called « login » is nobody's sign-in", async () => {
		const { sent, aWindow } = browser({ takes: { [TABLES]: 2000 } })
		const till = aWindow()
		till.fetch(TABLES)
		till.fetch(`https://elsewhere.example${LOGIN}`)
		expect(sent).toHaveLength(2)
	})
})
