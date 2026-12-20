//// Neoffice — added file (no upstream equivalent). Where a drop lands, told before it is made (asked on 20.12.2026: « on voit pas visuellement assez bien là où on va le poser »).
import { describe, expect, it } from "vitest"
import { landing, moveGroup, moveInto } from "../cardGroupMoves"

const category = (label) => ({ item_type: "Category", label })
const sub = (label) => ({ item_type: "Category", label, is_subcategory: 1 })
const dish = (label) => ({ item_type: "Item", label })

// Starters: Soup, Salad | Mains: Burger, [Pasta: Penne, Linguine], [Fish: Trout] | Drinks: Cola, Beer
const rows = () => [
	category("Starters"),
	dish("Soup"),
	dish("Salad"),
	category("Mains"),
	dish("Burger"),
	sub("Pasta"),
	dish("Penne"),
	dish("Linguine"),
	sub("Fish"),
	dish("Trout"),
	category("Drinks"),
	dish("Cola"),
	dish("Beer"),
]
const at = (list, label) => list.findIndex((row) => row.label === label)
const labels = (list) => list.map((row) => row.label)

// What the move really does, told in the terms of `landing`: the list without the group, then the group put where `at` says
function expectedAfter(list, from, to) {
	const copy = [...list]
	const end = (() => {
		// groupEnd without importing it: the rows the group holds
		const row = list[from]
		if (row.item_type !== "Category") return from + 1
		let e = from + 1
		while (e < list.length && !(list[e].item_type === "Category" && (!list[e].is_subcategory || row.is_subcategory))) e++
		return e
	})()
	const group = copy.splice(from, end - from)
	copy.splice(to > from ? to - group.length : to, 0, ...group)
	return copy
}

describe("where a drop lands", () => {
	it("is where the move really puts the group, for every row dragged onto every other row", () => {
		const base = rows()
		for (let from = 0; from < base.length; from++)
			for (let target = 0; target < base.length; target++) {
				const list = rows()
				const told = landing(list, from, target)
				const moved = moveGroup(list, from, target)
				expect(told !== null, `${base[from].label} on ${base[target].label}`).toBe(moved)
				if (moved) expect(labels(list), `${base[from].label} on ${base[target].label}`).toEqual(labels(expectedAfter(base, from, told.at)))
			}
	})

	it("is where a dish dropped on a heading to be its first really goes", () => {
		const base = rows()
		for (let from = 0; from < base.length; from++)
			for (let target = 0; target < base.length; target++) {
				const list = rows()
				const told = landing(list, from, target, true)
				const moved = moveInto(list, from, target)
				expect(told !== null, `${base[from].label} into ${base[target].label}`).toBe(moved)
				if (moved) expect(labels(list), `${base[from].label} into ${base[target].label}`).toEqual(labels(expectedAfter(base, from, told.at)))
			}
	})

	it("is before the row a dish is dropped on when it comes from below, after it when it comes from above", () => {
		const list = rows()
		expect(landing(list, at(list, "Cola"), at(list, "Soup"))).toEqual({ at: at(list, "Soup") })
		expect(landing(list, at(list, "Soup"), at(list, "Burger"))).toEqual({ at: at(list, "Burger") + 1 })
	})

	it("is the very end of the list when something goes below the last row", () => {
		const list = rows()
		expect(landing(list, at(list, "Soup"), list.length - 1)).toEqual({ at: list.length })
	})

	it("is before the category a category goes up to, and after the whole of the one it goes down to", () => {
		const list = rows()
		expect(landing(list, at(list, "Drinks"), at(list, "Burger"))).toEqual({ at: at(list, "Mains") })
		expect(landing(list, at(list, "Starters"), at(list, "Burger"))).toEqual({ at: at(list, "Drinks") })
	})

	it("is the top of a group for a dish dropped on its heading in the card view", () => {
		const list = rows()
		expect(landing(list, at(list, "Cola"), at(list, "Mains"), true)).toEqual({ at: at(list, "Mains") + 1 })
		expect(landing(list, at(list, "Penne"), at(list, "Pasta"), true)).toBeNull()
	})

	it("is none when nothing would change", () => {
		const list = rows()
		const mains = at(list, "Mains")
		expect(landing(list, mains, mains)).toBeNull()
		expect(landing(list, mains, at(list, "Linguine"))).toBeNull()
		expect(landing(list, 99, 0)).toBeNull()
		expect(landing(list, 0, 99)).toBeNull()
		// A heading never goes into another
		expect(landing(list, mains, at(list, "Drinks"), true)).toBeNull()
	})
})
