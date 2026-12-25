/**
 * //// Neoffice — added file (no upstream equivalent). What the window of the options works out before it draws (asked on 25.12.2026: « on voit pas très bien à quel groupe d'articles on attribue
 * //// ces options »): a group is changed on a copy, which « Cancel » throws away; the dishes stand under their group of articles; what a closed row says; what is wrong before it is sent.
 */
import { describe, expect, it } from "vitest"
import { countsOf, draftOf, familiesOf, isChanged, payloadOf, problemOf, proposedOn, tidyAmount, withItsOwn } from "@/utils/optionGroupDraft"

const EGG = {
	name: "Egg",
	group_name: "Egg",
	selection_type: "Single",
	required: 1,
	ask_when_ordering: 0,
	options: [
		{ option_name: "1 egg", price_adjustment: 2, quantity_value: 1, is_default: 1 },
		{ option_name: "2 eggs", price_adjustment: 4.5, quantity_value: 2, is_default: 0 },
	],
	applicable_items: ["R-1", "T-1"],
	applicable_item_names: { "R-1": "Rösti", "T-1": "Cheese toast" },
	applicable_item_groups: [],
}
const DISHES = [
	{ name: "S-1", item_name: "Soup", item_group: "Starters" },
	{ name: "T-1", item_name: "Cheese toast", item_group: "Mains" },
	{ name: "R-1", item_name: "Rösti", item_group: "Mains" },
	{ name: "B-1", item_name: "Beer", item_group: "Drinks" },
]
const groupOf = (code) => DISHES.find((dish) => dish.name === code)?.item_group || ""
const read = (payload) => ({ ...payload, options: JSON.parse(payload.options), applicable_items: JSON.parse(payload.applicable_items), applicable_item_groups: JSON.parse(payload.applicable_item_groups) })

describe("a group of options opened to be changed", () => {
	it("is a copy: nothing written in it reaches the group", () => {
		const draft = draftOf(EGG)
		draft.group_name = "Eggs"
		draft.options[0].option_name = "One egg"
		draft.options.pop()
		draft.dishes.push("S-1")

		expect(EGG.group_name).toBe("Egg")
		expect(EGG.options.map((option) => option.option_name)).toEqual(["1 egg", "2 eggs"])
		expect(EGG.applicable_items).toEqual(["R-1", "T-1"])
	})

	it("sends what it was opened with when nothing is changed, the amounts as numbers", () => {
		expect(read(payloadOf(draftOf(EGG), groupOf))).toEqual({
			name: "Egg",
			group_name: "Egg",
			selection_type: "Single",
			required: 1,
			// A required group is always asked
			ask_when_ordering: 1,
			options: EGG.options,
			applicable_items: ["R-1", "T-1"],
			applicable_item_groups: [],
		})
	})

	it("reads an amount typed with a comma, and shows it to the centime", () => {
		const draft = draftOf(EGG)
		expect(draft.options.map((option) => option.price)).toEqual(["2.00", "4.50"])
		draft.options[0].price = "1,5"
		draft.options[1].counts = "0,2"

		expect(read(payloadOf(draft)).options.map((option) => [option.price_adjustment, option.quantity_value])).toEqual([[1.5, 1], [4.5, 0.2]])
		expect(tidyAmount("1,5")).toBe("1.50")
		expect(tidyAmount("0")).toBe("")
		expect(tidyAmount("two")).toBe("two")
	})

	it("starts empty for a new group: one choice among several names, asked at the order, on no dish", () => {
		const draft = draftOf(null)
		expect(draft).toMatchObject({ name: "", group_name: "", several: false, required: false, asked: true, dishes: [], families: [] })
		expect(draft.options).toEqual([{ option_name: "", price: "", counts: "", is_default: 0 }])
		expect(payloadOf({ ...draft, group_name: "Sauces" })).not.toHaveProperty("name")
	})

	it("drops the rows left empty, and keeps the order of the others", () => {
		const draft = draftOf(EGG)
		draft.options.splice(1, 0, { option_name: " ", price: "", counts: "", is_default: 0 })
		expect(read(payloadOf(draft)).options.map((option) => option.option_name)).toEqual(["1 egg", "2 eggs"])
	})

	it("says a whole group of articles instead of its dishes one by one", () => {
		const draft = draftOf(EGG)
		draft.dishes.push("B-1")
		draft.families.push("Mains")

		expect(read(payloadOf(draft, groupOf))).toMatchObject({ applicable_items: ["B-1"], applicable_item_groups: ["Mains"] })
	})
})

describe("whether something is changed", () => {
	const changed = (change) => {
		const draft = draftOf(EGG)
		change(draft)
		return isChanged(draft, EGG)
	}

	it("is no for a group just opened, or brought back to what it was", () => {
		expect(changed(() => {})).toBe(false)
		expect(changed((draft) => (draft.options[0].price = "2"))).toBe(false)
		// A dish taken off then given again stands elsewhere in the list
		expect(changed((draft) => (draft.dishes = ["T-1", "R-1"]))).toBe(false)
		expect(changed((draft) => draft.options.push({ option_name: "", price: "", counts: "", is_default: 0 }))).toBe(false)
	})

	it.each([
		["the name", (draft) => (draft.group_name = "Eggs")],
		["one choice or several", (draft) => (draft.several = true)],
		["required", (draft) => (draft.required = false)],
		["a choice's name", (draft) => (draft.options[1].option_name = "Two eggs")],
		["a choice's supplement", (draft) => (draft.options[1].price = "5")],
		["a supplement that is no number", (draft) => (draft.options[1].price = "five")],
		["what a choice counts", (draft) => (draft.options[1].counts = "")],
		["a choice taken out", (draft) => draft.options.pop()],
		["the order of the choices", (draft) => draft.options.reverse()],
		["a dish", (draft) => draft.dishes.pop()],
		["a whole group of articles", (draft) => draft.families.push("Mains")],
	])("is yes for %s", (_what, change) => expect(changed(change)).toBe(true))

	it("is yes for a new group as soon as something is written in it", () => {
		const draft = draftOf(null)
		expect(isChanged(draft, null)).toBe(false)
		draft.options[0].option_name = "Ketchup"
		expect(isChanged(draft, null)).toBe(true)
	})
})

describe("what is wrong before it is sent", () => {
	const problem = (change) => {
		const draft = draftOf(EGG)
		change(draft)
		return problemOf(draft)
	}

	it("is nothing in a group as it was", () => expect(problem(() => {})).toBe(""))
	it("is a group without a name", () => expect(problem((draft) => (draft.group_name = "  "))).toBe("name"))
	it("is a group with nothing to choose: the till would open an empty window at the order", () => {
		expect(problem((draft) => (draft.options = []))).toBe("nothing")
		expect(problemOf({ ...draftOf(null), group_name: "Sauces" })).toBe("nothing")
	})
	it("is a supplement nobody can tick, for want of a name", () => {
		expect(problem((draft) => draft.options.push({ option_name: "", price: "2", counts: "", is_default: 0 }))).toBe("choice")
	})
	it("is an amount that is no number, or a count below zero", () => {
		expect(problem((draft) => (draft.options[0].price = "two"))).toBe("amount")
		expect(problem((draft) => (draft.options[0].counts = "-1"))).toBe("amount")
		// A choice may lower the price of the dish
		expect(problem((draft) => (draft.options[0].price = "-1.50"))).toBe("")
	})
})

describe("the dishes under their group of articles", () => {
	it("keep the order the card gives the groups, and stand there by name", () => {
		expect(familiesOf(DISHES).map((family) => [family.name, family.dishes.map((dish) => dish.item_name)])).toEqual([
			["Starters", ["Soup"]],
			["Mains", ["Cheese toast", "Rösti"]],
			["Drinks", ["Beer"]],
		])
	})

	it("come after the groups of articles the options are given to already, a group given whole with no dish on the card too", () => {
		expect(familiesOf(DISHES, { dishes: ["B-1"], families: ["Gifts"] }).map((family) => family.name)).toEqual(["Drinks", "Gifts", "Starters", "Mains"])
	})

	it("come with a group of articles named beside them, at the end, and once", () => {
		expect(familiesOf(DISHES, {}, ["Shop", "Mains"]).map((family) => family.name)).toEqual(["Starters", "Mains", "Drinks", "Shop"])
	})

	it("count the dishes a group has that the site did not list, by the name the group knows", () => {
		expect(withItsOwn(DISHES, EGG)).toEqual(DISHES)
		expect(withItsOwn([], { applicable_items: ["R-1", "OLD"], applicable_item_names: { "R-1": "Rösti" } })).toEqual([
			{ name: "R-1", item_name: "Rösti", item_group: "" },
			{ name: "OLD", item_name: "OLD", item_group: "" },
		])
		expect(withItsOwn(DISHES, null)).toEqual(DISHES)
	})
})

describe("what a closed row says of the dishes", () => {
	it("is each dish by the name it has now, sorted", () => {
		expect(proposedOn(EGG, groupOf)).toEqual({ everyDish: false, families: [], dishes: ["Cheese toast", "Rösti"] })
	})

	it("is the whole group of articles once, not its dishes again", () => {
		expect(proposedOn({ ...EGG, applicable_items: ["R-1", "B-1"], applicable_item_names: { "R-1": "Rösti", "B-1": "Beer" }, applicable_item_groups: ["Mains"] }, groupOf)).toEqual({ everyDish: false, families: ["Mains"], dishes: ["Beer"] })
	})

	it("is the code of a dish that has no name any more, and nothing for a group on no dish", () => {
		expect(proposedOn({ applicable_items: ["OLD"] }).dishes).toEqual(["OLD"])
		expect(proposedOn({})).toEqual({ everyDish: false, families: [], dishes: [] })
		expect(proposedOn({ apply_to_all_items: 1 }).everyDish).toBe(true)
	})
})

describe("what a choice counts", () => {
	it.each([
		[undefined, 0],
		[0, 0],
		[1, 0],
		[2, 2],
		["3", 3],
		["0,2", 0.2],
		["", 0],
		["two", 0],
	])("%s is said as %s dishes, one being no news", (typed, said) => expect(countsOf(typed)).toBe(said))
})
