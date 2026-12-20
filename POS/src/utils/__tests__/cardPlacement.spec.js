//// Neoffice — added file (no upstream equivalent). Where a dish goes on a card, and what is done to a heading (asked on 20.12.2026: « quand j'ajoute un article, il me le plante tout au fond », « on peut pas
//// modifier une catégorie, une sous-catégorie »): a dish goes into the category chosen, after its dishes; a heading is renamed, changes level, or is taken off with or without its dishes.
import { describe, expect, it } from "vitest"
import { HEADING_MAX, categoryOf, defaultHeading, endOfOwnDishes, headingNameTaken, headingOf, headingsOf, insertInto, moveToHeading, moveUnder, removeHeading, renameHeading, setHeadingLevel } from "../cardPlacement"

const cat = (label, sub = false) => ({ item_type: "Category", label, is_subcategory: sub })
const dish = (item) => ({ item_type: "Item", item, label: item })
const names = (rows) => rows.map((row) => (row.item_type === "Category" ? `[${row.is_subcategory ? "-" : ""}${row.label}]` : row.item)).join(" ")

// Drinks: water, juice | Wines (sub): red | Food: soup
const card = () => [cat("Drinks"), dish("water"), dish("juice"), cat("Wines", true), dish("red"), cat("Food"), dish("soup")]

describe("the headings a manager chooses among", () => {
	it("are the categories and the sub-categories, in the card's order, a sub-category said under its category", () => {
		expect(headingsOf(card()).map((h) => [h.at, h.text, h.isSub])).toEqual([
			[0, "Drinks", false],
			[3, "Drinks › Wines", true],
			[5, "Food", false],
		])
	})

	it("count a sub-category with no category above it as a category", () => {
		expect(headingsOf([cat("Alone", true), dish("a")])).toEqual([{ at: 0, label: "Alone", isSub: false, parent: "", text: "Alone" }])
	})

	it("are none on a card of dishes alone", () => {
		expect(headingsOf([dish("a"), dish("b")])).toEqual([])
	})
})

describe("the heading a row sits under", () => {
	it("is the nearest one above it, a sub-category's dish under the sub-category", () => {
		const rows = card()
		expect([1, 2].map((at) => headingOf(rows, at))).toEqual([0, 0])
		expect(headingOf(rows, 4)).toBe(3)
		expect(headingOf(rows, 6)).toBe(5)
		expect(headingOf(rows, 0)).toBe(0)
	})

	it("is -1 for a dish before the first heading", () => {
		expect(headingOf([dish("a"), cat("B"), dish("b")], 0)).toBe(-1)
	})
})

describe("adding a dish into a category", () => {
	it("puts it after the dishes the category holds and before its first sub-category, not at the end of the card", () => {
		const rows = card()
		const at = insertInto(rows, 0, dish("tea"))
		expect(at).toBe(3)
		expect(names(rows)).toBe("[Drinks] water juice tea [-Wines] red [Food] soup")
	})

	it("puts it into a sub-category after its dishes", () => {
		const rows = card()
		insertInto(rows, 3, dish("rose"))
		expect(names(rows)).toBe("[Drinks] water juice [-Wines] red rose [Food] soup")
	})

	it("puts it at the end of the last category", () => {
		const rows = card()
		insertInto(rows, 5, dish("pie"))
		expect(names(rows)).toBe("[Drinks] water juice [-Wines] red [Food] soup pie")
	})

	it("puts it into an empty category right under it", () => {
		const rows = [cat("A"), cat("B"), dish("b")]
		insertInto(rows, 0, dish("a"))
		expect(names(rows)).toBe("[A] a [B] b")
	})

	it("puts it at the top of the card when no category is asked, before the first heading, and at the end of a card with none", () => {
		const rows = card()
		insertInto(rows, -1, dish("first"))
		expect(names(rows)).toBe("first [Drinks] water juice [-Wines] red [Food] soup")
		const bare = [dish("a")]
		insertInto(bare, -1, dish("b"))
		expect(names(bare)).toBe("a b")
	})

	it("answers where the dish went", () => {
		expect(endOfOwnDishes(card(), 5)).toBe(7)
		expect(endOfOwnDishes(card(), 0)).toBe(3)
	})
})

describe("moving a dish to another category", () => {
	it("takes it from below to the end of a category above, and from above to the end of one below", () => {
		const up = card()
		expect(moveToHeading(up, 6, 0)).toBe(3)
		expect(names(up)).toBe("[Drinks] water juice soup [-Wines] red [Food]")
		const down = card()
		expect(moveToHeading(down, 1, 5)).toBe(6)
		expect(names(down)).toBe("[Drinks] juice [-Wines] red [Food] soup water")
	})

	it("leaves a dish that is already under that heading where it is", () => {
		const rows = card()
		expect(moveToHeading(rows, 1, 0)).toBe(-1)
		expect(names(rows)).toBe(names(card()))
	})

	it("does not move a heading", () => {
		const rows = card()
		expect(moveToHeading(rows, 3, 5)).toBe(-1)
	})
})

describe("the heading a dish added without a word goes into", () => {
	it("is the one the selected row sits under, else the last heading, else none", () => {
		expect(defaultHeading(card(), 4)).toBe(3)
		expect(defaultHeading(card(), null)).toBe(5)
		expect(defaultHeading([dish("a")], null)).toBe(-1)
	})
})

describe("a heading renamed", () => {
	it("takes its new name, and the category the till opens on follows it", () => {
		const c = { items: card(), default_category: "Food" }
		expect(renameHeading(c, 5, " Kitchen ")).toBe(true)
		expect(c.items[5].label).toBe("Kitchen")
		expect(c.default_category).toBe("Kitchen")
	})

	it("is refused an empty name or the same one", () => {
		const c = { items: card(), default_category: "" }
		expect(renameHeading(c, 0, "  ")).toBe(false)
		expect(renameHeading(c, 0, "Drinks")).toBe(false)
		expect(renameHeading(c, 1, "x")).toBe(false)
	})
})

describe("a heading changing level", () => {
	it("turns a category into a sub-category of the category above it, and the opening category is given up", () => {
		const c = { items: card(), default_category: "Food" }
		expect(setHeadingLevel(c, 5, true)).toBe(true)
		expect(c.items[5].is_subcategory).toBe(true)
		expect(c.default_category).toBe("")
	})

	it("turns a sub-category into a category", () => {
		const c = { items: card(), default_category: "" }
		expect(setHeadingLevel(c, 3, false)).toBe(true)
		expect(headingsOf(c.items).map((h) => h.text)).toEqual(["Drinks", "Wines", "Food"])
	})

	it("keeps the first category a category: nothing is above it", () => {
		const c = { items: card(), default_category: "" }
		expect(setHeadingLevel(c, 0, true)).toBe(false)
		expect(c.items[0].is_subcategory).toBe(false)
	})
})

describe("a heading taken off the card", () => {
	it("leaves its dishes under the heading above, and the sub-categories of a category stand alone", () => {
		const c = { items: card(), default_category: "" }
		expect(removeHeading(c, 0, false)).toBe(1)
		expect(names(c.items)).toBe("water juice [Wines] red [Food] soup")
	})

	it("leaves the dishes of a sub-category in its category", () => {
		const c = { items: card(), default_category: "" }
		expect(removeHeading(c, 3, false)).toBe(1)
		expect(names(c.items)).toBe("[Drinks] water juice red [Food] soup")
	})

	it("takes the group with it when asked: a category with its sub-categories, a sub-category alone", () => {
		const whole = { items: card(), default_category: "" }
		expect(removeHeading(whole, 0, true)).toBe(5)
		expect(names(whole.items)).toBe("[Food] soup")
		const sub = { items: card(), default_category: "" }
		expect(removeHeading(sub, 3, true)).toBe(2)
		expect(names(sub.items)).toBe("[Drinks] water juice [Food] soup")
	})

	it("forgets the category the till opens on when it is the one removed", () => {
		const c = { items: card(), default_category: "Food" }
		removeHeading(c, 5, false)
		expect(c.default_category).toBe("")
	})

	it("takes nothing off for a dish", () => {
		const c = { items: card(), default_category: "" }
		expect(removeHeading(c, 1, true)).toBe(0)
		expect(c.items).toHaveLength(7)
	})
})

//// Neoffice — the category a sub-category sits under, and moving it under another (asked on 20.12.2026: « changer de catégorie, de sous-catégorie » from the heading's drawer)
describe("the category of a sub-category", () => {
	it("is the nearest category above it, and none for a category or a dish", () => {
		const rows = card()

		expect(categoryOf(rows, 3)).toBe(0)
		expect(categoryOf(rows, 0)).toBe(-1)
		expect(categoryOf(rows, 1)).toBe(-1)
		expect(categoryOf([cat("Alone", true), dish("a")], 0)).toBe(-1)
	})
})

describe("moving a sub-category under another category", () => {
	it("takes it, with its dishes, to the end of the other category", () => {
		const rows = card()

		expect(moveUnder(rows, 3, 5)).toBe(5)
		expect(names(rows)).toBe("[Drinks] water juice [Food] soup [-Wines] red")
	})

	it("works upwards too, and counts the other category as it was before the move", () => {
		const rows = [cat("Food"), dish("soup"), cat("Drinks"), dish("water"), cat("Wines", true), dish("red")]

		expect(moveUnder(rows, 4, 0)).toBe(2)
		expect(names(rows)).toBe("[Food] soup [-Wines] red [Drinks] water")
	})

	it("puts it after the sub-categories the other category already holds", () => {
		const rows = [cat("Food"), cat("Hot", true), dish("soup"), cat("Drinks"), cat("Wines", true), dish("red")]

		moveUnder(rows, 4, 0)

		expect(names(rows)).toBe("[Food] [-Hot] soup [-Wines] red [Drinks]")
	})

	it("leaves a sub-category already under that category where it is, and refuses what is not a sub-category or a category", () => {
		const rows = card()

		expect(moveUnder(rows, 3, 0)).toBe(-1)
		expect(moveUnder(rows, 0, 5)).toBe(-1)
		expect(moveUnder(rows, 3, 4)).toBe(-1)
		expect(moveUnder(rows, 3, 1)).toBe(-1)
		expect(names(rows)).toBe(names(card()))
	})
})

//// Neoffice — a heading's name is cut to what the card stores, and a name the card already has where the heading stands is refused, capitals and spaces aside (found by the independent test, 20.12.2026)
describe("the name of a heading", () => {
	it("is at most the 140 characters the card stores", () => {
		expect(HEADING_MAX).toBe(140)
	})

	it("is taken when another category has it, whatever its capitals and the spaces round it", () => {
		const rows = card()

		expect(headingNameTaken(rows, "Food", false)).toBe(true)
		expect(headingNameTaken(rows, "  food ", false)).toBe(true)
		expect(headingNameTaken(rows, "DRINKS", false)).toBe(true)
		expect(headingNameTaken(rows, "Snacks", false)).toBe(false)
	})

	it("is taken by a sub-category only under the same category: « Wines » may stand under two categories", () => {
		const rows = card()

		expect(headingNameTaken(rows, "wines", true, "Drinks")).toBe(true)
		expect(headingNameTaken(rows, "Wines", true, "Food")).toBe(false)
		// a sub-category and a category do not clash
		expect(headingNameTaken(rows, "Wines", false)).toBe(false)
		expect(headingNameTaken(rows, "Food", true, "Drinks")).toBe(false)
	})

	it("is not taken by the heading that is being renamed, and an empty name is never taken", () => {
		const rows = card()

		expect(headingNameTaken(rows, "Food", false, "", 5)).toBe(false)
		expect(headingNameTaken(rows, "", false)).toBe(false)
		expect(headingNameTaken(rows, "   ", false)).toBe(false)
	})
})
