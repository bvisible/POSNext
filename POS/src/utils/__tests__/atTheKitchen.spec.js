//// Neoffice — added file (no upstream equivalent). What the waiter tells the cook during a cut (24.12.2026).
import { describe, expect, it } from "vitest"
import { atTheKitchen, whatTheKitchenMisses } from "../atTheKitchen"

const options = (...names) => JSON.stringify([{ group: "g", options: names.map((name) => ({ name })) }])
const line = (row, item_name, more = {}) => ({ order_rows: [row], item_code: item_name, item_name, quantity: 1, kds_status: "Pending", ...more })

describe("what the kitchen has not been asked for", () => {
	it("is the whole of an order that never left, a course held back being told apart", () => {
		const lines = [line("a", "Soup", { quantity: 2 }), line("b", "Tart", { kds_status: "Waiting" })]

		expect(whatTheKitchenMisses({}, lines)).toEqual([
			{ row: "a", name: "Soup", qty: 2, extras: [] },
			{ row: "b", name: "Tart", qty: 1, extras: [], held: true },
		])
	})

	it("leaves out the dishes it had before the cut", () => {
		const before = atTheKitchen([line("a", "Soup")])

		expect(whatTheKitchenMisses(before, [line("a", "Soup", { kds_status: "Ready" }), line("b", "Cola")])).toEqual([{ row: "b", name: "Cola", qty: 1, extras: [] }])
	})

	it("holds the course the waiter has just called", () => {
		const before = atTheKitchen([line("a", "Soup"), line("b", "Tart", { kds_status: "Waiting" })])

		expect(whatTheKitchenMisses(before, [line("a", "Soup"), line("b", "Tart")])).toEqual([{ row: "b", name: "Tart", qty: 1, extras: [] }])
	})

	it("says what changed of a dish it has: its number, what goes with it, or that it is no longer wanted", () => {
		const before = atTheKitchen([line("a", "Soup"), line("b", "Beer"), line("c", "Cola", { quantity: 3 }), line("d", "Tart")])
		const now = [
			line("a", "Soup", { quantity: 3 }),
			line("b", "Beer", { posa_item_modifiers: options("Grenadine"), posa_special_instructions: "no ice" }),
			line("c", "Cola"),
		]

		expect(whatTheKitchenMisses(before, now)).toEqual([
			{ row: "a", name: "Soup", qty: 2, extras: [] },
			{ row: "b", name: "Beer", qty: 1, extras: ["Grenadine", "no ice"], changed: true },
			{ row: "c", name: "Cola", qty: 2, extras: [], off: true },
			{ row: "d", name: "Tart", qty: 1, extras: [], off: true },
		])
	})

	it("says nothing of what is served at the counter: whoever typed it makes it (25.12.2026)", () => {
		const lines = [line("a", "Coffee", { served_there: true }), line("b", "Burger")]

		expect(whatTheKitchenMisses({}, lines)).toEqual([{ row: "b", name: "Burger", qty: 1, extras: [] }])
		// One the bar had before the box was ticked is the bar's: it is told of a second one
		expect(whatTheKitchenMisses(atTheKitchen([line("a", "Coffee")]), [line("a", "Coffee", { quantity: 2, served_there: true })])).toEqual([{ row: "a", name: "Coffee", qty: 1, extras: [] }])
	})

	it("says nothing of the free rows of an offer", () => {
		expect(whatTheKitchenMisses({}, [line("a", "Gift", { is_free_item: 1 })])).toEqual([])
	})
})
