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
const answer = (message) => ({ ok: true, status: 200, json: async () => ({ message }) })
const refusal = (text) => ({ ok: false, status: 417, json: async () => ({ exc_type: "ValidationError", _server_messages: JSON.stringify([JSON.stringify({ message: text })]) }) })
/** What the kitchen got: `{ "SOUP": 2 }`. */
const cooked = () => {
	const dishes = {}
	for (const { item_code, qty } of written.values()) dishes[item_code] = (dishes[item_code] || 0) + qty
	return dishes
}
const sends = () => globalThis.fetch.mock.calls.filter(([url]) => url.includes("submit_guest_order"))
const press = () => guest.submitOrder().then(() => "sent", (error) => error.message)

beforeEach(async () => {
	setActivePinia(createPinia())
	written = new Map()
	network = "there"
	globalThis.fetch = vi.fn(async (url, options) => {
		const asked = JSON.parse(options.body)
		if (!url.includes("submit_guest_order")) return answer({ valid: true, mode: "restaurant", table: { name: "T1" }, currency: "CHF" })
		if (network === "cut") throw new TypeError("Failed to fetch")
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
