/**
 * //// Neoffice — added file (no upstream equivalent). The table in front of the waiter follows the room. A guest orders from his phone and the site tells the tills, once: a till whose
 * //// connection was down at that moment never heard of it. A dead connection is noticed after 45 seconds, and nothing was read again when it came back (seen on a trial, 25.12.2026).
 * //// The real cart, a made-up site.
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const site = vi.hoisted(() => {
	globalThis.__ = (s, args = []) => args.reduce((text, arg, index) => text.replace(`{${index}}`, arg), s)
	return { order: null, asked: [], meanwhile: null, cut: false }
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}))
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, args) => {
		if (!method.endsWith("get_table_order")) return {}
		site.asked.push(args)
		if (site.cut) throw new TypeError("Failed to fetch")
		const answer = structuredClone(site.order)
		await site.meanwhile?.()
		return answer
	}),
}))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ askCoversOnOpen: false }) }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }) }))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))

const { useOpenTableFollowsTheRoom } = await import("../useOpenTableFollowsTheRoom")
const { usePOSCartStore } = await import("@/stores/posCart")

const thePage = readFileSync(path.resolve(__dirname, "../../pages/POSSale.vue"), "utf8")
const T4 = { name: "t4", table_name: "T4", direct_service: 0 }
const SOUP = { name: "r1", item_code: "soup", item_name: "Soup", qty: 1, rate: 10, uom: "Unit", kds_status: "Pending" }
const FRIES = { name: "r2", item_code: "fries", item_name: "Fries", qty: 1, rate: 5, uom: "Unit", kds_status: "Pending" }
/** The order of T4 as the site answers it */
const anOrder = (items, more = {}) => ({ name: "SINV-1", note: 1, notes: [{ note: 1, name: "SINV-1" }], joined_by_row: 1, items, ...more })

let cart, page, till, said, socket
const mounted = () =>
	mount({
		template: "<div />",
		setup: () => useOpenTableFollowsTheRoom({ cartStore: cart, saving: () => till.saving, leaveAlone: () => till.busy, say: (text) => said.push(text) }),
	})
const dishes = () => cart.invoiceItems.map((line) => line.item_code)
const add = (item_code, more = {}) => cart.addItem({ item_code, item_name: item_code, rate: 10, price_list_rate: 10, uom: "Unit", ...more }, 1)

/** T4 as the site has it: its soup is at the kitchen. */
async function openT4(order = anOrder([SOUP])) {
	await cart.clearCart()
	cart.setRestaurantTable(T4)
	cart.replaceAllItems(order.items)
	cart.$patch({ currentDraftId: order.name })
	cart.markChangesSent()
	cart.rememberSentLines()
	cart.rememberTheOrderRead(order)
}
/** The site tells the till that a guest ordered, or paid */
const told = (table = "t4") => window.dispatchEvent(new CustomEvent("pos:guest-order-update", { detail: { table } }))
const pass = (ms = 600) => vi.advanceTimersByTimeAsync(ms)
/** The connection of the till with the site, which says the signals */
function aSocket() {
	const heard = new Map()
	return {
		connected: true,
		on: (event, handler) => heard.set(event, [...(heard.get(event) || []), handler]),
		off: (event, handler) => heard.set(event, (heard.get(event) || []).filter((one) => one !== handler)),
		fire: (event) => (heard.get(event) || []).forEach((handler) => handler()),
		listeners: () => [...heard.values()].flat().length,
	}
}

beforeEach(async () => {
	vi.useFakeTimers()
	setActivePinia(createPinia())
	cart = usePOSCartStore()
	till = { saving: false, busy: false }
	said = []
	socket = aSocket()
	window.frappe = { realtime: socket }
	Object.assign(site, { order: anOrder([SOUP, FRIES]), asked: [], meanwhile: null, cut: false })
	page = mounted()
	await openT4()
})
afterEach(() => {
	page.unmount()
	delete window.frappe
	vi.useRealTimers()
})

describe("a guest orders from his phone at the table in front of the waiter", () => {
	it("his dish is in the cart, before the line the waiter has not sent yet", async () => {
		add("cola")
		told()
		await pass()

		expect(dishes()).toEqual(["soup", "fries", "cola"])
		expect(cart.invoiceItems.map((line) => line.kds_status || "")).toEqual(["Pending", "Pending", ""])
	})

	it("nothing of it comes to another table the waiter has opened meanwhile, nor to another group of this one", async () => {
		site.meanwhile = async () => {
			await cart.clearCart()
			cart.setRestaurantTable({ name: "t5", table_name: "T5" })
			add("coffee")
		}
		told()
		await pass()
		expect([cart.restaurantTable.name, dishes()]).toEqual(["t5", ["coffee"]])

		// The lowest group of the table, which is the one a guest orders on, opened while the other one was asked for
		await openT4()
		cart.$patch({ restaurantNote: 2 })
		site.order = anOrder([SOUP, FRIES], { note: 2, notes: [{ note: 1, name: "SINV-0" }, { note: 2, name: "SINV-1" }] })
		site.meanwhile = () => cart.$patch({ restaurantNote: 1 })
		told()
		await pass()
		expect(dishes()).toEqual(["soup"])
	})

	it("the people the waiter counted, the beeper he handed over and the two questions, which are on the cart only, are kept; what the site holds wins", async () => {
		cart.setRestaurantCovers(4)
		cart.setRestaurantBeeper(7)
		cart.$patch({ coversAsk: "open", beeperAsk: "open" })
		told()
		await pass()
		expect([cart.restaurantCovers, cart.restaurantBeeper, cart.coversAsk, cart.beeperAsk]).toEqual([4, 7, "open", "open"])

		site.order = anOrder([SOUP, FRIES], { covers: 2, beeper: 9 })
		told()
		await pass()
		expect([cart.restaurantCovers, cart.restaurantBeeper]).toEqual([2, 9])
	})

	it("the group in front of the waiter is the one asked for, and its name comes with it", async () => {
		const notes = [
			{ note: 2, name: "SINV-1" },
			{ note: 3, name: "SINV-3" },
		]
		cart.$patch({ restaurantNote: 2 })
		cart.setRestaurantNotes(notes)
		site.order = anOrder([SOUP, FRIES], { note: 2, note_name: "Terrace", notes })
		told()
		await pass()

		expect(site.asked).toEqual([{ table_name: "t4", note: 2 }])
		expect([dishes(), cart.restaurantNote, cart.restaurantNoteName]).toEqual([["soup", "fries"], 2, "Terrace"])
	})

	it("a guest orders on the lowest group of the table: the cart of a waiter on another one stays as it is, and the list of the groups follows", async () => {
		cart.$patch({ restaurantNote: 2 })
		const notes = [
			{ note: 1, name: "SINV-0" },
			{ note: 2, name: "SINV-1" },
		]
		site.order = anOrder([SOUP], { note: 2, notes })
		add("cola")
		const lines = [...cart.invoiceItems]
		told()
		await pass()

		expect(cart.invoiceItems.every((line, at) => line === lines[at])).toBe(true)
		expect(cart.restaurantNotes.map(({ note, name }) => ({ note, name }))).toEqual(notes)
	})

	it("his dish is at the kitchen: taken off afterwards, it is taken off there", async () => {
		told()
		await pass()
		expect(cart.removedSentLines).toEqual([])
		cart.removeItem("fries")

		expect(cart.removedSentLines).toHaveLength(1)
	})

	it("a dish that was sent and that the waiter is taking off does not come back", async () => {
		cart.removeItem("soup")
		told()
		await pass()

		expect(cart.removedSentLines).toHaveLength(1)
		expect(dishes()).toEqual([])
	})

	it("is read once, whatever the number of times the page was shown: the page before lets go of it", async () => {
		page.unmount()
		page = mounted()
		told()
		await pass()

		expect(site.asked).toEqual([{ table_name: "t4" }])
	})

	it("at another table, is not read here", async () => {
		told("t5")
		await pass()
		await cart.clearCart()
		told(undefined)
		await pass()

		expect(site.asked).toEqual([])
	})

	it("waits for the « Validate » that is on its way: what it carries is on the order read back too, and would be there twice", async () => {
		add("cola")
		till.saving = true
		told()
		await pass(3000)
		expect([site.asked.length, dishes()]).toEqual([0, ["soup", "cola"]])

		till.saving = false
		await pass()
		expect(dishes()).toEqual(["soup", "fries", "cola"])

		// Begun while the site was answering
		await openT4()
		site.meanwhile = () => {
			till.saving = true
			site.meanwhile = null
		}
		told()
		await pass()
		expect(dishes()).toEqual(["soup"])
		till.saving = false
		await pass()
		expect(dishes()).toEqual(["soup", "fries"])
	})

	it("a second order that comes while the first one is read is read too", async () => {
		const coffee = { ...FRIES, name: "r3", item_code: "coffee", item_name: "Coffee" }
		site.meanwhile = () => {
			site.meanwhile = null
			site.order = anOrder([SOUP, FRIES, coffee])
			told()
		}
		told()
		await pass(1300)

		expect(dishes()).toEqual(["soup", "fries", "coffee"])
	})
})

describe("the signal was lost: the connection of the till was down when the guest ordered", () => {
	/** The connection was dead, and comes back */
	const back = async () => {
		socket.fire("disconnect")
		socket.fire("connect")
		await pass(0)
	}

	it("the table is read again as soon as it is back, and the waiter is told", async () => {
		add("cola")
		await back()

		expect(dishes()).toEqual(["soup", "fries", "cola"])
		expect(said).toEqual(["Changed at another device meanwhile. Added: 1 × Fries."])
	})

	it("it is read every 30 seconds too, as the floor is: a dead connection is noticed late", async () => {
		await pass(29_900)
		expect(site.asked).toEqual([])
		await pass(200)

		expect(dishes()).toEqual(["soup", "fries"])
	})

	it("nothing moves in the cart when nobody touched the order", async () => {
		site.order = anOrder([SOUP])
		add("cola")
		const lines = [...cart.invoiceItems]
		await back()

		expect(site.asked).toHaveLength(1)
		expect(cart.invoiceItems.every((line, at) => line === lines[at])).toBe(true)
		expect(said).toEqual([])
	})

	it("what a guest has paid from his phone is counted, and told", async () => {
		site.order = anOrder([SOUP], { paid_amount: 4 })
		await back()

		expect(cart.guestPaidAmount).toBe(4)
		expect(said).toEqual(["A guest has paid a part of this bill meanwhile."])
	})

	it("what the waiter has begun on the bill is left alone, a window open over it to begin with", async () => {
		till.busy = true
		await back()
		expect([site.asked.length, dishes()]).toEqual([0, ["soup"]])

		// Opened while the site was answering
		till.busy = false
		site.meanwhile = () => {
			till.busy = true
		}
		await back()
		expect(dishes()).toEqual(["soup"])
	})

	it("a save that nobody answered, and that the site may have, is settled by the next one: read before it, its dish would be there twice", async () => {
		add("cola")
		const [name] = cart.copyOfTheOrder().lines.find((line) => line.item_code === "cola").order_rows
		cart.rememberTheSend({ send_id: "one", read_order: cart.orderRead, items: [{ order_rows: ["r1"], qty: 1 }, { order_rows: [name], qty: 1 }] })
		site.order = anOrder([SOUP, { ...FRIES, name, item_code: "cola", item_name: "cola" }])
		await back()
		expect([dishes(), said]).toEqual([["soup", "cola"], []])

		told()
		await pass()
		expect(dishes()).toEqual(["soup", "cola"])
	})

	it("an answer older than what the cart has read since is dropped", async () => {
		site.meanwhile = () => openT4(anOrder([SOUP, FRIES, { ...FRIES, name: "r3", item_code: "coffee" }]))
		await back()

		expect(dishes()).toEqual(["soup", "fries", "coffee"])
	})

	it("an order paid at another device is left to « Validate » and to Pay, which say so", async () => {
		site.order = anOrder([SOUP, FRIES], { notes: [] })
		await back()

		expect([dishes(), said]).toEqual([["soup"], []])
	})

	it("a table opened with no order takes the one a guest makes there, and never the last one paid at it", async () => {
		await openT4({ ...anOrder([]), name: null, notes: [] })
		add("cola")
		site.order = { ...anOrder([FRIES], { notes: [] }), name: "SINV-OF-YESTERDAY" }
		await back()
		expect(dishes()).toEqual(["cola"])

		site.order = anOrder([FRIES])
		await back()
		expect([dishes(), cart.currentDraftId]).toEqual([["fries", "cola"], "SINV-1"])
	})

	it("a sale begun at the counter is never given the order of somebody else there", async () => {
		await openT4({ ...anOrder([]), name: null, notes: [] })
		cart.setRestaurantTable({ ...T4, direct_service: 1 })
		add("cola")
		await back()

		expect(dishes()).toEqual(["cola"])
	})

	it("a site that does not answer is asked again, and nothing is said of it", async () => {
		site.cut = true
		await back()
		expect([dishes(), said]).toEqual([["soup"], []])

		site.cut = false
		await pass(30_000)
		expect(dishes()).toEqual(["soup", "fries"])
	})

	it("a table opened in a cut no longer says that its order may be an old one, once the site has answered the same", async () => {
		site.order = anOrder([SOUP])
		cart.$patch({ readFromTheDevice: { at: 1 } })
		await back()

		expect(cart.readFromTheDevice).toBe(null)
	})

	it("no table is open, or the page is gone: nothing is read", async () => {
		await cart.clearCart()
		await pass(0)
		await back()
		await pass(60_000)
		expect(site.asked).toEqual([])

		await openT4()
		await pass(0)
		page.unmount()
		expect(socket.listeners()).toBe(0)
		await pass(60_000)
		expect(site.asked).toEqual([])
	})
})

describe("the page of the till", () => {
	/** What the page gives: its own words, run on made-up stores */
	const given = (more = {}) => {
		const start = thePage.indexOf("useOpenTableFollowsTheRoom({", thePage.indexOf("<script setup>")) + "useOpenTableFollowsTheRoom(".length
		let end = start
		let depth = 0
		do {
			if (thePage[end] === "{") depth++
			else if (thePage[end] === "}") depth--
			end++
		} while (depth)
		const atRest = {
			openingThePayment: false,
			isSendingToKitchen: { value: false },
			isProcessingPayment: { value: false },
			uiStore: { isAnyDialogOpen: false },
			selectionStore: { active: false, hasAPart: false },
			showWarning: () => {},
			cartStore: { isSubmitting: false, additionalDiscount: 0, appliedCoupon: null, correctedSale: null, ...more.cartStore },
		}
		const scope = { ...atRest, ...more, cartStore: atRest.cartStore }
		return new Function("scope", `with (scope) { return ${thePage.slice(start, end)} }`)(scope)
	}

	it("says when the order is on its way to the site", () => {
		expect(given().saving()).toBe(false)
		for (const busy of [{ openingThePayment: true }, { isSendingToKitchen: { value: true } }, { isProcessingPayment: { value: true } }, { cartStore: { isSubmitting: true } }])
			expect(given(busy).saving(), JSON.stringify(busy)).toBe(true)
	})

	it("says when the waiter has something begun on the bill", () => {
		expect(given().leaveAlone()).toBe(false)
		const begun = [
			{ uiStore: { isAnyDialogOpen: true } },
			{ selectionStore: { active: true } },
			{ selectionStore: { hasAPart: true } },
			{ cartStore: { additionalDiscount: 5 } },
			{ cartStore: { appliedCoupon: { code: "X" } } },
			{ cartStore: { correctedSale: { offlineId: "1" } } },
		]
		for (const one of begun) expect(given(one).leaveAlone(), JSON.stringify(one)).toBe(true)

		// A window that no store knows of, such as the options of a dish
		const window = document.body.appendChild(Object.assign(document.createElement("div"), { role: "dialog" }))
		window.setAttribute("role", "dialog")
		expect(given().leaveAlone()).toBe(true)
		window.remove()
	})

	it("listens to the guests' orders in one place only", () => {
		expect(thePage).not.toContain("pos:guest-order-update")
	})
})
