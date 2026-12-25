/**
 * //// Neoffice — added file (no upstream equivalent). A guest's phone whose order had no answer (asked on 24.12.2026, the day after a cut in a full room): he presses « Send Order » again, and
 * //// his dishes were cooked twice when the first press had been written. Each line of his cart has a name, the one its row takes in the order (pos_next/tests/
 * //// test_a_guest_who_presses_twice_orders_once.py): sent again, it is the same line. The server is a small copy of that.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s) => s
})

const { useGuestOrderStore } = await import("../guestOrder")
const { isGivenUpWhenCut } = await import("@/utils/giveUpWhenCut")

const SOUP = { item_code: "SOUP", item_name: "Soup", price: 9.5 }
const BEER = { item_code: "BEER", item_name: "Beer", price: 5 }

let guest
let written
let network
/** Whether the site says what an order has of the lines a phone asks about (25.12.2026). */
let updated
const answer = (message) => ({ ok: true, status: 200, json: async () => ({ message }) })
const refusal = (text) => ({ ok: false, status: 417, json: async () => ({ exc_type: "ValidationError", _server_messages: JSON.stringify([JSON.stringify({ message: text })]) }) })
/** What the kitchen got: `{ "SOUP": 2 }`. */
const cooked = () => {
	const dishes = {}
	for (const { item_code, qty } of written.values()) dishes[item_code] = (dishes[item_code] || 0) + qty
	return dishes
}
const sends = () => globalThis.fetch.mock.calls.filter(([url]) => url.includes("submit_guest_order"))
const press = () => guest.submitOrder().then((said) => (said === false ? "had arrived" : "sent"), (error) => error.message)
const told = () => guest.alreadyOrdered.map(({ item_name, qty }) => `${qty} ${item_name}`)
const settled = () => new Promise((resolve) => setTimeout(resolve))
/** He presses « Send Order », and nobody answers: `how` = "loses the answer" (the site wrote it) or "cut" (it never left). */
async function sentWithoutAnAnswer(how, ...lines) {
	for (const [item, qty] of lines) guest.addToCart(item, qty)
	network = how
	await press()
}

beforeEach(async () => {
	setActivePinia(createPinia())
	written = new Map()
	network = "there"
	updated = true
	globalThis.fetch = vi.fn(async (url, options) => {
		const asked = JSON.parse(options.body)
		if (url.includes("validate_token")) return answer({ valid: true, mode: "restaurant", table: { name: "T1" }, currency: "CHF" })
		if (network === "cut") throw new TypeError("Failed to fetch")
		if (url.includes("get_order_status")) {
			if (network === "loses the answer") throw new TypeError("Failed to fetch")
			const has = JSON.parse(asked.rows || "[]").filter((row) => written.has(row))
			return answer({ invoice: "SINV-1", items: [...written.values()], ...(updated ? { ordered_rows: Object.fromEntries(has.map((row) => [row, written.get(row).qty])) } : {}) })
		}
		if (network === "refuses") return refusal("The kitchen is closed")
		for (const line of JSON.parse(asked.items)) if (!written.has(line.row)) written.set(line.row, line)
		if (network === "loses the answer") throw new TypeError("Failed to fetch")
		return answer({ invoice: "SINV-1", status: "sent_to_kitchen" })
	})
	guest = useGuestOrderStore()
	await guest.validateToken("e_abc")
})
afterEach(() => {
	vi.restoreAllMocks()
})

describe("a guest's order whose answer never came", () => {
	it("is cooked once when he presses again", async () => {
		guest.addToCart(SOUP, 2)
		network = "loses the answer"
		expect(await press()).toBe("Network error. Please try again.")
		expect(guest.error).toBe("Network error. Please try again.")
		expect(guest.cartItemCount).toBe(2)

		network = "there"
		expect(await press()).toBe("sent")
		expect(cooked()).toEqual({ SOUP: 2 })
		expect(guest.cart).toEqual([])
	})

	it("is cooked once when it had not left at all", async () => {
		guest.addToCart(SOUP)
		network = "cut"
		await press()
		network = "there"
		await press()
		expect(cooked()).toEqual({ SOUP: 1 })
	})

	it("goes with what he adds before he presses again: another dish, and one more of the same", async () => {
		guest.addToCart(SOUP)
		network = "loses the answer"
		await press()

		guest.addToCart(BEER)
		guest.addToCart(SOUP)
		guest.updateCartQty(0, 2)
		expect(guest.cartItemCount).toBe(4)
		network = "there"
		await press()
		expect(cooked()).toEqual({ SOUP: 3, BEER: 1 })
	})

	it("may be given up in a cut, as it can be sent again", async () => {
		guest.addToCart(SOUP)
		await press()
		expect(isGivenUpWhenCut(sends()[0][1])).toBe(true)
	})
})

// « Order sent! », said the page, and the bill kept the two soups of which he wanted one (25.12.2026)
describe("a guest who changes his mind about an order nobody answered for", () => {
	it("and wants less of it than the site had received, is told what is ordered, and never that the smaller order was sent", async () => {
		await sentWithoutAnAnswer("loses the answer", [SOUP, 2])
		guest.updateCartQty(0, 1)
		network = "there"

		expect(await press()).toBe("had arrived")
		expect(told()).toEqual(["2 Soup"])
		expect(cooked()).toEqual({ SOUP: 2 })
		expect(guest.cart).toEqual([])
		expect(sends()).toHaveLength(1)
	})

	it("gets what he wants now when nothing had arrived, and is told nothing", async () => {
		await sentWithoutAnAnswer("cut", [SOUP, 2])
		guest.updateCartQty(0, 1)
		network = "there"

		expect(await press()).toBe("sent")
		expect(cooked()).toEqual({ SOUP: 1 })
		expect(told()).toEqual([])
	})

	it("and took a dish off, is told of it with the one he orders in its place", async () => {
		await sentWithoutAnAnswer("loses the answer", [SOUP, 2])
		guest.removeFromCart(0)
		guest.addToCart(BEER)
		network = "there"

		expect(await press()).toBe("sent")
		expect(told()).toEqual(["2 Soup"])
		expect(cooked()).toEqual({ SOUP: 2, BEER: 1 })
	})

	it("and puts back the dish he had taken off, does not have it a third time", async () => {
		await sentWithoutAnAnswer("loses the answer", [SOUP, 2])
		guest.updateCartQty(0, 0)
		guest.addToCart(SOUP)
		expect(guest.cartItemCount).toBe(1)
		network = "there"

		expect(await press()).toBe("had arrived")
		expect(told()).toEqual(["2 Soup"])
		expect(cooked()).toEqual({ SOUP: 2 })
	})

	it("is told at once when the site is there: it was only the answer that got lost", async () => {
		await sentWithoutAnAnswer("loses the answer", [SOUP, 2])
		network = "there"
		guest.updateCartQty(0, 1)
		await settled()

		expect(told()).toEqual(["2 Soup"])
		expect(guest.cart).toEqual([])
		expect(guest.error).toBeNull()
	})

	it("is told of an order that arrives while he sends the smaller one", async () => {
		await sentWithoutAnAnswer("cut", [SOUP, 2])
		const [entry] = guest.cart
		guest.updateCartQty(0, 1)
		network = "there"
		const answered = globalThis.fetch
		globalThis.fetch = vi.fn(async (url, options) => {
			if (url.includes("submit_guest_order")) written.set(entry.row, { row: entry.row, item_code: "SOUP", qty: 2 })
			return answered(url, options)
		})

		await press()
		expect(cooked()).toEqual({ SOUP: 2 })
		expect(told()).toEqual(["2 Soup"])
	})

	it("sends nothing while nobody answers, and keeps what he wants now", async () => {
		await sentWithoutAnAnswer("loses the answer", [SOUP, 2])
		guest.updateCartQty(0, 1)

		expect(await press()).toBe("Network error. Please try again.")
		expect(guest.cartItemCount).toBe(1)
		expect(sends()).toHaveLength(1)
	})

	it("orders as he did at a site that is not updated yet", async () => {
		updated = false
		await sentWithoutAnAnswer("cut", [SOUP, 2])
		guest.updateCartQty(0, 1)
		network = "there"

		expect(await press()).toBe("sent")
		expect(cooked()).toEqual({ SOUP: 1 })
	})
})

describe("an order nobody answered for, once the site is back", () => {
	it("leaves the cart when it had arrived", async () => {
		await sentWithoutAnAnswer("loses the answer", [SOUP, 2])
		guest.addToCart(BEER)
		expect(guest.unanswered).toBe(true)
		network = "there"

		expect(await guest.refreshOrderStatus()).toBe(true)
		expect(guest.cart.map(({ item }) => item.item_name)).toEqual(["Beer"])
		expect(guest.unanswered).toBe(false)
		expect(guest.error).toBeNull()
		expect(told()).toEqual([])
	})

	it("stays in the cart when it had not, to be sent again", async () => {
		await sentWithoutAnAnswer("cut", [SOUP, 2])
		network = "there"

		expect(await guest.refreshOrderStatus()).toBe(false)
		expect(guest.cartItemCount).toBe(2)
		expect(guest.error).toBe("Network error. Please try again.")
	})

	it("is nothing to ask about when every send was answered", async () => {
		network = "there"
		guest.addToCart(SOUP)
		await press()
		expect(guest.unanswered).toBe(false)
		const [, options] = globalThis.fetch.mock.calls.at(-1)
		expect(JSON.parse(options.body)).toEqual({ token: "e_abc" })
	})
})

describe("a guest's order that was refused", () => {
	it("says why, and its lines are his to change: nothing was written", async () => {
		guest.addToCart(SOUP)
		network = "refuses"
		expect(await press()).toBe("The kitchen is closed")

		guest.updateCartQty(0, 2)
		expect(guest.cart).toHaveLength(1)
	})
})

describe("two rounds of the same drink", () => {
	it("are two orders", async () => {
		guest.addToCart(BEER)
		await press()
		guest.addToCart(BEER)
		await press()
		expect(cooked()).toEqual({ BEER: 2 })
	})
})
