/**
 * //// Neoffice — added file (no upstream equivalent). What a printer lacks, in words (asked on 27.12.2026: « est-ce que ça peut remonter un message pour dire il n'y a plus de papier ? »). The till
 * //// knew it within seconds and showed a red dot of 8 px on an icon, whose words came under a mouse: nobody with a tablet ever read them.
 */
import { describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s)
})

const { afterASale, explained, inAWord, nothingPrints, opensTheDrawer, troubleOf, troublesOf, waitingFor, whyShut } = await import("../printerTrouble")

const READY = { name: "p1", label: "Till", online: 1, paper_empty: 0, paper_low: 0, cover_open: 0, drawer_connected: 1, drawer_seen: 1 }

describe("what a printer lacks", () => {
	it("is nothing when it is ready, or when the till has none", () => {
		expect(troubleOf(READY)).toBe(null)
		expect(troubleOf(null)).toBe(null)
	})

	it("is said by what to do first: switch it on, shut its cover, put paper in", () => {
		expect(troubleOf({ ...READY, paper_low: 1 })).toBe("low")
		expect(troubleOf({ ...READY, paper_empty: 1, paper_low: 1 })).toBe("paper")
		expect(troubleOf({ ...READY, paper_empty: 1, cover_open: 1 })).toBe("cover")
		expect(troubleOf({ ...READY, paper_empty: 1, cover_open: 1, online: 0 })).toBe("off")
	})

	it("is its drawer only when one was plugged in once, no longer is, and the till opens it", () => {
		const pulled = { ...READY, drawer_connected: 0 }
		expect(troubleOf(pulled, { opensDrawer: true })).toBe("drawer")
		expect(troubleOf(pulled, { opensDrawer: false })).toBe(null)
		// A till that never had a drawer, and a printing app that does not say it yet
		expect(troubleOf({ ...pulled, drawer_seen: 0 }, { opensDrawer: true })).toBe(null)
		expect(troubleOf({ ...pulled, drawer_seen: undefined }, { opensDrawer: true })).toBe(null)
	})

	it("stops every ticket, or not", () => {
		expect(["off", "cover", "paper"].every(nothingPrints)).toBe(true)
		expect(["drawer", "low", null, undefined].some(nothingPrints)).toBe(false)
	})
})

describe("what the printers of a till lack", () => {
	const till = (printers, more = {}) => ({ printers, receipt_printer: "p1", open_drawer: "Cash payments", stations: [], ...more })
	const kitchen = { ...READY, name: "p2", label: "Star kitchen", drawer_connected: 0, drawer_seen: 0 }

	it("is nothing without a printer, or without the printing app", () => {
		expect(troublesOf(null)).toEqual([])
		expect(troublesOf({ printers: [{ ...READY, paper_empty: 1 }], receipt_printer: null, stations: [] })).toEqual([])
	})

	it("says the till's own printer, and the drawer it no longer opens", () => {
		expect(troublesOf(till([{ ...READY, paper_empty: 1 }]))).toEqual([{ printer: "p1", label: "Till", trouble: "paper", place: "", receipts: true, drawer: true }])
		expect(troublesOf(till([{ ...READY, paper_empty: 1 }], { open_drawer: "Never" }))[0].drawer).toBe(false)
	})

	it("says the printer of the kitchen, by the name of the station: without paper, the kitchen receives nothing", () => {
		const stations = [{ station: "k", station_name: "Kitchen", printer: "p2", print_at_send: 1 }]
		expect(troublesOf(till([READY, { ...kitchen, paper_empty: 1 }], { stations }))).toEqual([
			{ printer: "p2", label: "Star kitchen", trouble: "paper", place: "Kitchen", receipts: false, drawer: false },
		])
	})

	it("leaves out a station that prints only when somebody asks, unless paper is all it has", () => {
		const onRequest = { station: "k", station_name: "Kitchen", printer: "p2", print_at_send: 0 }
		const printers = [READY, { ...kitchen, online: 0 }]
		expect(troublesOf(till(printers, { stations: [onRequest] }))).toEqual([])
		expect(troublesOf(till(printers, { stations: [{ ...onRequest, paper_only: 1 }] }))).toHaveLength(1)
	})

	it("says a printer once when it serves the till and the kitchen, and a printer nobody uses not at all", () => {
		const stations = [{ station: "k", station_name: "Kitchen", printer: "p1", print_at_send: 1 }]
		const list = troublesOf(till([{ ...READY, paper_empty: 1 }, { ...kitchen, online: 0 }], { stations }))
		expect(list).toHaveLength(1)
		expect(list[0]).toMatchObject({ printer: "p1", receipts: true, place: "" })
	})

	it("lets who sets the printers say that the drawer was taken away for good, and nobody else, nor for another trouble", () => {
		const pulled = { ...READY, drawer_connected: 0 }
		expect(troublesOf(till([pulled], { can_configure: true }))[0]).toMatchObject({ trouble: "drawer", mayBeGone: true })
		expect(troublesOf(till([pulled], { can_configure: false }))[0].mayBeGone).toBeFalsy()
		expect(troublesOf(till([{ ...pulled, paper_empty: 1 }], { can_configure: true }))[0].mayBeGone).toBeFalsy()
	})

	it("says first what stops everything", () => {
		const stations = [{ station: "k", station_name: "Kitchen", printer: "p2", print_at_send: 1 }]
		const list = troublesOf(till([{ ...READY, paper_low: 1 }, { ...kitchen, paper_empty: 1 }], { stations }))
		expect(list.map(({ trouble }) => trouble)).toEqual(["paper", "low"])
	})
})

describe("the words of it", () => {
	const own = { label: "Till", place: "", receipts: true, drawer: true }

	it("hold in a word or two on the sign, and in fewer after the name of a station", () => {
		expect(inAWord({ ...own, trouble: "paper" })).toBe("No more paper")
		expect(inAWord({ ...own, trouble: "cover" })).toBe("Printer cover open")
		expect(inAWord({ ...own, trouble: "off" })).toBe("Printer offline")
		expect(inAWord({ ...own, trouble: "drawer" })).toBe("Drawer unplugged")
		expect(inAWord({ ...own, trouble: "low" })).toBe("Little paper left")
		// after the name of a station, which the sign writes: a phone has no room for « Printer » beside the picture of one
		expect(inAWord({ ...own, trouble: "off", place: "Kitchen", receipts: false })).toBe("Offline")
		expect(inAWord({ ...own, trouble: "paper", place: "Kitchen", receipts: false })).toBe("No more paper")
	})

	it("say what to do, that the last receipts come out by themselves, and that the drawer opens with its key", () => {
		const { title, todo } = explained({ ...own, trouble: "paper" })
		expect(title).toBe("No more paper in the printer Till")
		expect(todo).toContain("Put a new roll in")
		expect(todo).toContain("The receipts of the last 15 minutes come out by themselves")
		expect(todo).toContain("open it with its key")
	})

	it("say nothing of a drawer where the till opens none, and that the tickets of a kitchen wait for as long as it takes", () => {
		expect(explained({ ...own, drawer: false, trouble: "paper" }).todo).not.toContain("drawer")
		const { title, todo } = explained({ ...own, receipts: false, drawer: false, place: "Kitchen", label: "Star kitchen", trouble: "paper" })
		expect(title).toBe("No more paper in the printer Star kitchen")
		expect(todo).toContain("What waits comes out by itself")
		expect(todo).not.toContain("15 minutes")
	})

	it("name the cable of the drawer, which has nothing to do with the paper", () => {
		const { title, todo } = explained({ ...own, trouble: "drawer" })
		expect(title).toBe("The cash drawer is no longer plugged into the printer Till")
		expect(todo).toContain("cable")
		expect(todo).toContain("key")
		expect(todo).not.toContain("receipts")
	})

	it("say, for a ticket that waits, what it waits for", () => {
		expect(waitingFor("off", 15)).toBe("Printer offline: the ticket will come out when it is back (15 min)")
		expect(waitingFor("paper", 15)).toBe("No more paper: the ticket will come out once the roll is changed (15 min)")
		expect(waitingFor("cover", 15)).toBe("Printer cover open: the ticket will come out once it is shut (15 min)")
	})

	it("say, after a sale, that no receipt came out, and what opens the drawer; nothing when all went well", () => {
		const said = (trouble, opened, printed = true) => afterASale({ trouble, opened, printed })
		// Seen on a Star mC-Print3 on 27.12.2026: without paper it takes no order at all, and the drawer opened by itself with the new roll
		expect(said("paper", true)).toBe("No more paper: once the roll is changed, the ticket comes out and the drawer opens (15 min). Until then, open it with its key.")
		expect(said("cover", true)).toBe("Printer cover open: once it is shut, the ticket comes out and the drawer opens (15 min). Until then, open it with its key.")
		expect(said("off", true)).toBe("Printer offline: once it is back, the ticket comes out and the drawer opens (15 min). Until then, open it with its key.")
		expect(said("paper", false)).toBe("No more paper: the ticket will come out once the roll is changed (15 min)")
		expect(said("drawer", true)).toBe("The drawer is unplugged: open it with its key.")
		for (const [trouble, opened] of [["drawer", false], ["low", true], [null, true]]) expect(said(trouble, opened)).toBe("")
	})

	it("promise no ticket on a till that prints none by itself, and still say that the drawer stayed shut", () => {
		expect(afterASale({ trouble: "paper", opened: true, printed: false })).toBe("No more paper. The drawer stays shut: open it with its key.")
		expect(afterASale({ trouble: "paper", opened: false, printed: false })).toBe("")
	})

	it("say why the drawer will not open from here", () => {
		expect(whyShut("cover")).toBe("Printer cover open. The drawer stays shut: open it with its key.")
		expect(whyShut("drawer")).toBe("The drawer is unplugged: open it with its key.")
		expect([whyShut("low"), whyShut(null)]).toEqual(["", ""])
	})
})

describe("whether a sale opens the drawer, as the site decides it", () => {
	const paid = (...payments) => ({ payments, change_amount: 0 })
	const card = { mode_of_payment: "Card", type: "Bank", amount: 10 }

	it("always, or never, whatever was paid", () => {
		expect(opensTheDrawer("Always", paid(card))).toBe(true)
		expect(opensTheDrawer("Never", paid({ mode_of_payment: "Cash", type: "Cash", amount: 10 }))).toBe(false)
	})

	it("with the cash that went in or came out", () => {
		expect(opensTheDrawer("Cash payments", paid(card))).toBe(false)
		expect(opensTheDrawer("Cash payments", paid(card, { mode_of_payment: "Espèce", type: "Cash", amount: 5 }))).toBe(true)
		expect(opensTheDrawer("Cash payments", paid({ mode_of_payment: "Espèce", type: "Cash", amount: 0 }))).toBe(false)
		expect(opensTheDrawer("Cash payments", { payments: [card], change_amount: 2 })).toBe(true)
		expect(opensTheDrawer(undefined, paid(card))).toBe(false)
		expect(opensTheDrawer("Cash payments", undefined)).toBe(false)
	})
})
