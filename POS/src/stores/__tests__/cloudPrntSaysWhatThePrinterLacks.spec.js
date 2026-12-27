/**
 * //// Neoffice — added file (no upstream equivalent). The till's store of its printers (asked on 27.12.2026): it says what they lack, it looks again just after a ticket (the roll ends on a ticket, not
 * //// between two), and it looks often while somebody is at the printer, for a few minutes only.
 */
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const site = vi.hoisted(() => {
	globalThis.__ = (s) => s
	return { printer: {}, asked: [], receipt: "p1" }
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async (method, args) => {
		site.asked.push(method.split(".").pop())
		if (method.endsWith("forget_the_drawer")) Object.assign(site.printer, { drawer_seen: 0, forgotten: args.printer })
		if (method.endsWith("get_till_printing")) return { printers: [{ name: "p1", label: "Till", online: 1, ...site.printer }], receipt_printer: site.receipt, auto_print: 1, open_drawer: "Cash payments", stations: [] }
		return { success: true }
	}),
}))
const { useCloudPrntStore } = await import("../cloudPrnt")

const SECOND = 1000
let store
const readings = () => site.asked.filter((name) => name === "get_till_printing").length
beforeEach(() => {
	vi.useFakeTimers()
	setActivePinia(createPinia())
	Object.assign(site, { printer: {}, asked: [], receipt: "p1" })
	store = useCloudPrntStore()
})
afterEach(() => {
	store.stop()
	vi.useRealTimers()
})
const opened = async () => {
	store.follow("Till 1")
	await vi.advanceTimersByTimeAsync(0)
	site.asked.length = 0
}

describe("the till's store of its printers", () => {
	it("says what its receipt printer lacks", async () => {
		await opened()
		expect([store.troubles, store.receiptTrouble]).toEqual([[], null])
		site.printer = { paper_empty: 1 }
		await store.load("Till 1")
		expect(store.receiptTrouble).toBe("paper")
		expect(store.troubles.map(({ trouble }) => trouble)).toEqual(["paper"])
	})

	it("says no more of a drawer that was taken away for good", async () => {
		site.printer = { drawer_seen: 1, drawer_connected: 0 }
		await opened()
		expect(store.receiptTrouble).toBe("drawer")
		await store.forgetTheDrawer("p1")
		expect(site.asked).toEqual(["forget_the_drawer", "get_till_printing"])
		expect(site.printer.forgotten).toBe("p1")
		expect(store.receiptTrouble).toBe(null)
	})

	it("reads the printer twice a minute while all is well, and no more", async () => {
		await opened()
		await vi.advanceTimersByTimeAsync(120 * SECOND)
		expect(readings()).toBe(4)
	})

	it("looks again twice after a ticket, once the printer has had the time to say that its roll is over", async () => {
		await opened()
		store.lookAgain()
		await vi.advanceTimersByTimeAsync(2 * SECOND)
		expect(readings()).toBe(0)
		await vi.advanceTimersByTimeAsync(10 * SECOND)
		expect(readings()).toBe(2)
		await vi.advanceTimersByTimeAsync(10 * SECOND)
		expect(readings()).toBe(2)
	})

	it("looks again by itself after a receipt printed on request and after the bill of a table", async () => {
		await opened()
		await store.printReceipt("INV-1")
		await vi.advanceTimersByTimeAsync(12 * SECOND)
		expect(readings()).toBe(2)
		await store.printProvisionalTicket({})
		await vi.advanceTimersByTimeAsync(12 * SECOND)
		expect(readings()).toBeGreaterThanOrEqual(4)
	})

	it("counts two tickets in a row as one look", async () => {
		await opened()
		store.lookAgain()
		await vi.advanceTimersByTimeAsync(1 * SECOND)
		store.lookAgain()
		await vi.advanceTimersByTimeAsync(12 * SECOND)
		expect(readings()).toBe(2)
	})

	it("reads every five seconds while there is something to put right at the printer, so that the sign goes with the new roll", async () => {
		await opened()
		site.printer = { paper_empty: 1 }
		await store.load("Till 1")
		site.asked.length = 0
		await vi.advanceTimersByTimeAsync(20 * SECOND)
		expect(readings()).toBeGreaterThanOrEqual(4)
		site.printer = {}
		await vi.advanceTimersByTimeAsync(5 * SECOND)
		expect(store.receiptTrouble).toBe(null)
		site.asked.length = 0
		await vi.advanceTimersByTimeAsync(60 * SECOND)
		expect(readings()).toBe(2)
	})

	it("goes back to twice a minute after three minutes: nobody is at the printer", async () => {
		await opened()
		site.printer = { paper_empty: 1 }
		await store.load("Till 1")
		await vi.advanceTimersByTimeAsync(185 * SECOND)
		site.asked.length = 0
		await vi.advanceTimersByTimeAsync(60 * SECOND)
		expect(readings()).toBe(2)
	})

	it("hurries again for the roll that ends while the drawer has been unplugged for days", async () => {
		site.printer = { drawer_seen: 1, drawer_connected: 0 }
		await opened()
		await vi.advanceTimersByTimeAsync(300 * SECOND)
		site.printer = { drawer_seen: 1, drawer_connected: 0, paper_empty: 1 }
		await store.load("Till 1")
		expect(store.receiptTrouble).toBe("paper")
		site.printer = { drawer_seen: 1, drawer_connected: 0 }
		await vi.advanceTimersByTimeAsync(5 * SECOND)
		expect(store.receiptTrouble).toBe("drawer")
	})

	it("does not hurry for a printer that is off, nor for a roll that will last a while", async () => {
		await opened()
		for (const printer of [{ online: 0 }, { paper_low: 1 }]) {
			site.printer = printer
			await store.load("Till 1")
			site.asked.length = 0
			await vi.advanceTimersByTimeAsync(60 * SECOND)
			expect(readings()).toBe(2)
		}
	})

	it("asks nothing once the page is left, whatever was planned", async () => {
		await opened()
		site.printer = { paper_empty: 1 }
		await store.load("Till 1")
		store.lookAgain()
		store.stop()
		site.asked.length = 0
		await vi.advanceTimersByTimeAsync(60 * SECOND)
		expect(readings()).toBe(0)
		store.lookAgain()
		await vi.advanceTimersByTimeAsync(60 * SECOND)
		expect(readings()).toBe(0)
	})

	it("asks nothing more on a till without such a printer", async () => {
		site.receipt = null
		await opened()
		store.lookAgain()
		await vi.advanceTimersByTimeAsync(12 * SECOND)
		expect(readings()).toBe(0)
	})
})
