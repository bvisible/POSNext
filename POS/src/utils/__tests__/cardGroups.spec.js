/**
 * //// Neoffice — added file (no upstream equivalent). A card with two levels (NeoResto lot 1, product owner, 03.11.2026: « des sous-familles : vin blanc, vin rouge, bière… dans les boissons »):
 * //// the groups the till lays out, the two rows of chips (categories, then the sub-categories of the one chosen), and what a choice or a search keeps.
 */
import { describe, expect, it } from "vitest"
import { categoriesOfCard, categoryChipsOf, colorOfGroup, groupsOfCard, headingColorsOf, liftMenus, subcategoriesOf, visibleGroups, withoutClosedMenus } from "../cardGroups"

const category = (label, extra = {}) => ({ item_type: "Category", label, ...extra })
const sub = (label) => category(label, { is_subcategory: 1 })
const dish = (name, extra = {}) => ({ item_type: "Item", item: name, item_name: name, ...extra })

const CARD = [
	category("Starters"),
	dish("Soup"),
	category("Drinks"),
	sub("Beers"),
	dish("Lager", { service_color: "#E0980F" }),
	dish("Wheat", { service_color: "#E0980F" }),
	sub("Wines"),
	dish("Gamay", { service_color: "#C1372C" }),
	category("Desserts"),
	dish("Tiramisu"),
]

describe("the groups of a card", () => {
	it("are a group per category and per sub-category, in order", () => {
		const groups = groupsOfCard(CARD)

		expect(groups.map((g) => [g.category, g.subcategory ?? null, g.items.length])).toEqual([
			["Starters", null, 1],
			["Drinks", null, 0],
			["Drinks", "Beers", 2],
			["Drinks", "Wines", 1],
			["Desserts", null, 1],
		])
	})

	it("keep a card with no sub-category as it always was", () => {
		const groups = groupsOfCard([category("A"), dish("x"), category("B"), dish("y")])

		expect(groups.map((g) => [g.category, g.items.length])).toEqual([["A", 1], ["B", 1]])
		expect(groups.every((g) => g.subcategory === undefined)).toBe(true)
	})

	it("read a sub-category with no category above it as a category of its own", () => {
		const groups = groupsOfCard([sub("Alone"), dish("x")])

		expect(groups).toEqual([{ category: "Alone", items: [expect.objectContaining({ item: "x" })] }])
	})

	it("carry the dishes that stand before any category", () => {
		const groups = groupsOfCard([dish("Loose"), category("A"), dish("x")])

		expect(groups[0]).toEqual({ category: null, items: [expect.objectContaining({ item: "Loose" })] })
	})
})

describe("the two rows of chips", () => {
	it("are the categories, without the sub-categories", () => {
		expect(categoriesOfCard(CARD)).toEqual(["Starters", "Drinks", "Desserts"])
	})

	it("are, under the category chosen, its sub-categories with the colour of their dishes", () => {
		const groups = groupsOfCard(CARD)

		expect(subcategoriesOf(groups, "Drinks")).toEqual([
			{ label: "Beers", color: "#E0980F" },
			{ label: "Wines", color: "#C1372C" },
		])
		expect(subcategoriesOf(groups, "Starters")).toEqual([])
		expect(subcategoriesOf(groups, null)).toEqual([])
	})

	it("take the colour most of the dishes carry, the dish's own before its family's", () => {
		const group = { items: [dish("a", { custom_color: "#112233" }), dish("b", { service_color: "#445566" }), dish("c", { service_color: "#445566" })] }

		expect(colorOfGroup(group)).toBe("#445566")
		expect(colorOfGroup({ items: [dish("a")] })).toBeNull()
		expect(colorOfGroup({ items: [{ item_type: "Menu", service_color: "#445566" }] })).toBeNull()
	})
})

describe("what the till draws", () => {
	const groups = groupsOfCard(CARD)

	it("is everything while nothing is chosen", () => {
		expect(visibleGroups(groups)).toEqual(groups)
	})

	it("is the category chosen, with its sub-categories, nameless as the chip says it", () => {
		const shown = visibleGroups(groups, { category: "Drinks" })

		expect(shown.map((g) => [g.category, g.subcategory ?? null])).toEqual([[null, null], [null, "Beers"], [null, "Wines"]])
	})

	it("is the sub-category chosen only", () => {
		const shown = visibleGroups(groups, { category: "Drinks", subcategory: "Wines" })

		expect(shown).toHaveLength(1)
		expect(shown[0].items.map((i) => i.item)).toEqual(["Gamay"])
	})

	it("is what the search finds, a group with no dish left out", () => {
		const shown = visibleGroups(groups, { query: "ger" })

		expect(shown.map((g) => g.subcategory)).toEqual(["Beers"])
		expect(shown[0].items.map((i) => i.item)).toEqual(["Lager"])
	})

	it("is nothing for a category that is not on the card", () => {
		expect(visibleGroups(groups, { category: "Cheese" })).toEqual([])
	})
})

const menu = (name, extra = {}) => ({
	item_type: "Menu",
	menu: name,
	menu_name: name,
	default_price: 36,
	...extra,
})

describe("the menus lifted out of a card", () => {
	it("leave the category that held only them, its chip too, and are listed once each", () => {
		const rows = [
			category("Menu of the day"),
			menu("Lunch"),
			category("Starters"),
			dish("Soup"),
			category("Specials"),
			menu("Lunch"),
		]

		const { menus, rows: left } = liftMenus(rows)

		expect(menus.map((m) => m.menu)).toEqual(["Lunch"])
		expect(categoriesOfCard(left)).toEqual(["Starters"])
		expect(groupsOfCard(left).map((g) => [g.category, g.items.length])).toEqual([
			["Starters", 1],
		])
	})

	it("keep a category that holds dishes too, without the menu", () => {
		const rows = [category("Mains"), dish("Burger"), menu("Lunch"), dish("Steak")]

		const { menus, rows: left } = liftMenus(rows)

		expect(menus).toHaveLength(1)
		expect(groupsOfCard(left).map((g) => [g.category, g.items.map((i) => i.item)])).toEqual([
			["Mains", ["Burger", "Steak"]],
		])
	})

	it("show only the menus the till can sell now, and drop the others with their category", () => {
		const rows = [
			category("Menu of the day"),
			menu("Lunch"),
			menu("Evening"),
			category("Starters"),
			dish("Soup"),
		]

		const { menus, rows: left } = liftMenus(rows, (row) => row.menu === "Evening")

		expect(menus.map((m) => m.menu)).toEqual(["Evening"])
		expect(categoriesOfCard(left)).toEqual(["Starters"])
	})

	it("leave nothing of a card with no menu on sale: no button, the card as it was", () => {
		const { menus, rows: left } = liftMenus(CARD, () => false)

		expect(menus).toEqual([])
		expect(left).toEqual(CARD)
	})

	it("keep an empty category of the card as the editor left it, since no menu was in it", () => {
		const rows = [category("Empty"), category("Starters"), dish("Soup")]

		expect(categoriesOfCard(liftMenus(rows).rows)).toEqual(["Empty", "Starters"])
	})

	it("keep the head of a category whose sub-categories follow, so they stay under it", () => {
		const rows = [category("Menus"), menu("Lunch"), sub("Kids"), dish("Nuggets")]

		const { rows: left } = liftMenus(rows)

		expect(groupsOfCard(left).map((g) => [g.category, g.subcategory ?? null])).toEqual([
			["Menus", null],
			["Menus", "Kids"],
		])
	})

	it("handle a card without rows", () => {
		expect(liftMenus(undefined)).toEqual({ menus: [], rows: [] })
	})
})

// //// Neoffice — the phone shows the menus of the card as buttons among its dishes: one the till cannot sell now (out of its days or hours) is no button (13.12.2026, tester)
describe("the card of a phone without the menus that cannot be sold now", () => {
	const closed = (name) => ({ item_type: "Menu", menu: name, menu_name: name })
	const open = (row) => row.menu === "Lunch"

	it("keeps a menu the till sells, in place, and drops one it does not", () => {
		const rows = [category("Menus"), closed("Lunch"), closed("Evening"), category("Starters"), dish("Soup")]
		const kept = withoutClosedMenus(rows, open)
		expect(kept.map((row) => row.menu || row.item || row.label)).toEqual(["Menus", "Lunch", "Starters", "Soup"])
	})

	it("drops the category that held only menus the till does not sell", () => {
		const rows = [category("Evening menus"), closed("Evening"), category("Starters"), dish("Soup")]
		const kept = withoutClosedMenus(rows, open)
		expect(kept.map((row) => row.label || row.item)).toEqual(["Starters", "Soup"])
	})

	it("is the card as it was when every menu is sold, and when it has none", () => {
		const rows = [category("Menus"), closed("Lunch"), dish("Soup")]
		expect(withoutClosedMenus(rows, () => true)).toEqual(rows)
		expect(withoutClosedMenus([category("A"), dish("Soup")], () => false)).toEqual([category("A"), dish("Soup")])
		expect(withoutClosedMenus(null)).toEqual([])
	})
})

//// Neoffice — the colour of a heading (asked on 20.12.2026: « il manque encore la couleur » in the window that adds a category)
describe("the colour of a heading", () => {
	const COLOURED = [
		category("Drinks", { color: "#2F7D6D" }),
		dish("Water"),
		sub("Wines"),
		dish("Gamay", { service_color: "#C1372C" }),
		category("Beers", { is_subcategory: 1, color: "#E0980F" }),
		dish("Lager"),
		category("Desserts"),
		dish("Tiramisu"),
	]

	it("is read off each row: a heading's own, a dish's from the heading it stands under", () => {
		expect(headingColorsOf(COLOURED)).toEqual(["#2F7D6D", "#2F7D6D", null, "#2F7D6D", "#E0980F", "#E0980F", null, null])
	})

	it("lets a sub-category with no colour of its own take that of its category, and not a colourless category's neighbour", () => {
		const rows = [category("A", { color: "#2F7D6D" }), sub("A1"), dish("x"), category("B"), sub("B1"), dish("y")]

		expect(headingColorsOf(rows)).toEqual(["#2F7D6D", null, "#2F7D6D", null, null, null])
	})

	it("refuses a colour that is not #RRGGBB, as the till would paint it as a style", () => {
		expect(headingColorsOf([category("A", { color: "red; background: url(x)" }), dish("x")])).toEqual([null, null])
	})

	it("is carried by the group, and by the dishes under it as the colour they take when they have none", () => {
		const groups = groupsOfCard(COLOURED)

		expect(groups.map((g) => [g.category, g.subcategory ?? null, g.color ?? null])).toEqual([
			["Drinks", null, "#2F7D6D"],
			["Drinks", "Wines", null],
			["Drinks", "Beers", "#E0980F"],
			["Desserts", null, null],
		])
		expect(groups[0].items[0].heading_color).toBe("#2F7D6D")
		expect(groups[1].items[0].heading_color).toBe("#2F7D6D")
		expect(groups[2].items[0].heading_color).toBe("#E0980F")
		expect(groups[3].items[0].heading_color).toBeUndefined()
	})

	it("leaves a card with no heading colour as it always was: no key on a group, none on a dish", () => {
		const groups = groupsOfCard(CARD)

		expect(groups.every((g) => !("color" in g))).toBe(true)
		expect(groups.flatMap((g) => g.items).every((item) => !("heading_color" in item))).toBe(true)
	})

	it("comes before the colour of the dishes in the chips and in the group", () => {
		const groups = groupsOfCard([category("Wines", { color: "#2F7D6D" }), dish("Gamay", { service_color: "#C1372C" })])

		expect(colorOfGroup(groups[0])).toBe("#2F7D6D")
		expect(colorOfGroup({ items: [dish("Gamay", { service_color: "#C1372C" })] })).toBe("#C1372C")
	})

	it("is on the first row of chips, a colourless category staying plain", () => {
		expect(categoryChipsOf(COLOURED)).toEqual([
			{ label: "Drinks", color: "#2F7D6D" },
			{ label: "Desserts", color: null },
		])
	})

	it("is on the chip of a sub-category, the one its dishes take from the category above when it has none", () => {
		const groups = groupsOfCard(COLOURED)

		expect(subcategoriesOf(groups, "Drinks")).toEqual([
			{ label: "Wines", color: "#2F7D6D" },
			{ label: "Beers", color: "#E0980F" },
		])
	})
})

//// Neoffice — one order of colours everywhere (asked on 23.12.2026): the dish's own, its heading's, its item group's
describe("the chip of a sub-category with no colour of its own", () => {
	it("takes the colour its dishes show: the one of the category above, before their item group's", () => {
		const groups = groupsOfCard([
			{ item_type: "Category", label: "Drinks", color: "#2F7D6D" },
			{ item_type: "Category", label: "Wines", is_subcategory: 1 },
			{ item_type: "Item", item: "CHASSELAS", service_color: "#C1372C" },
		])

		expect(subcategoriesOf(groups, "Drinks")).toEqual([{ label: "Wines", color: "#2F7D6D" }])
	})
})
