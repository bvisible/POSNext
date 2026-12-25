/**
 * //// Neoffice — added file (no upstream equivalent). A group of options says whether the till offers it when the dish is ordered (asked on 23.12.2026: a beer
 * //// may take a grenadine, « mais ça vient pas par défaut »). A group that does not is added afterwards, from the pencil of the line.
 */
import { describe, expect, it } from "vitest"
import { asksWhenOrdering, canTakeOptionsForSome, choicesOfALine, groupsAskedWhenOrdering } from "@/utils/optionGroups"

const COOKING = { group_name: "Cooking", required: 1, ask_when_ordering: 1 }
const GRENADINE = { group_name: "Grenadine", required: 0, ask_when_ordering: 0 }

describe("whether a group of options is offered when the dish is ordered", () => {
	it("is what the group says", () => {
		expect(asksWhenOrdering({ ask_when_ordering: 1 })).toBe(true)
		expect(asksWhenOrdering({ ask_when_ordering: true })).toBe(true)
		expect(asksWhenOrdering({ ask_when_ordering: 0 })).toBe(false)
		expect(asksWhenOrdering({ ask_when_ordering: false })).toBe(false)
	})

	it("is yes for a group that does not say, as every group was before the setting existed", () => {
		expect(asksWhenOrdering({ group_name: "Egg", required: 0 })).toBe(true)
		expect(asksWhenOrdering({ ask_when_ordering: null })).toBe(true)
	})

	it("is always yes for a group that must be answered", () => {
		expect(asksWhenOrdering({ required: 1, ask_when_ordering: 0 })).toBe(true)
		expect(asksWhenOrdering({ required: true, ask_when_ordering: false })).toBe(true)
	})

	it("sorts the groups of a dish, and answers none for a dish without options", () => {
		expect(groupsAskedWhenOrdering([COOKING, GRENADINE])).toEqual([COOKING])
		expect(groupsAskedWhenOrdering([GRENADINE])).toEqual([])
		expect(groupsAskedWhenOrdering(undefined)).toEqual([])
	})
})

describe("whether an option may be given to some of the units of a line", () => {
	const beers = { item_code: "BEER", quantity: 2, rate: 6 }

	it("is yes for a plain line of several", () => {
		expect(canTakeOptionsForSome(beers)).toBe(true)
		expect(canTakeOptionsForSome({ ...beers, posa_item_modifiers: "[]" })).toBe(true)
		expect(canTakeOptionsForSome({ ...beers, posa_special_instructions: "no ice" })).toBe(true)
	})

	it("is no for one unit, or for a quantity that is not counted in units", () => {
		expect(canTakeOptionsForSome({ ...beers, quantity: 1 })).toBe(false)
		expect(canTakeOptionsForSome({ ...beers, quantity: 1.5 })).toBe(false)
		expect(canTakeOptionsForSome(null)).toBe(false)
	})

	it("is no for a line that carries options already: they are the whole line's", () => {
		const modifiers = JSON.stringify([{ group: "Grenadine", options: [{ name: "Grenadine" }] }])
		expect(canTakeOptionsForSome({ ...beers, posa_item_modifiers: modifiers })).toBe(false)
	})

	it("is no for a line whose units cannot be told apart by the till", () => {
		expect(canTakeOptionsForSome({ ...beers, posa_is_offered: 1 })).toBe(false)
		expect(canTakeOptionsForSome({ ...beers, is_free_item: 1 })).toBe(false)
		expect(canTakeOptionsForSome({ ...beers, menu_group: "menu-1" })).toBe(false)
		expect(canTakeOptionsForSome({ ...beers, customer_package: "PKG-1" })).toBe(false)
		expect(canTakeOptionsForSome({ ...beers, has_serial_no: 1, serial_no: "A\nB" })).toBe(false)
		// a discount set as an amount is the line's: shared between two lines it would be given twice
		expect(canTakeOptionsForSome({ ...beers, discount_mode: "amount", discount_amount: 2 })).toBe(false)
	})
})

//// Neoffice — asked on 25.12.2026: the name of a group may be corrected, and a line of an open order keeps the one it had
describe("the options chosen on a line, under the name their group has now", () => {
	const group = (group_name, ...names) => ({ group_name, options: names.map((option_name) => ({ option_name })) })
	const chosen = (name, ...names) => ({ group: name, options: names.map((option) => ({ name: option })) })
	const SAUCES = group("Sauces", "Ketchup", "Mayonnaise", "Mustard")
	const EGG = group("Egg", "1 egg", "2 eggs")

	it("are the line's, by group", () => {
		expect(choicesOfALine([chosen("Sauces", "Ketchup", "Mustard"), chosen("Egg", "1 egg")], [SAUCES, EGG])).toEqual({
			Sauces: ["Ketchup", "Mustard"],
			Egg: ["1 egg"],
		})
	})

	it("are found by the options themselves when the group was given another name since", () => {
		expect(choicesOfALine([chosen("Sausse", "Ketchup"), chosen("Egg", "2 eggs")], [SAUCES, EGG])).toEqual({
			Sauces: ["Ketchup"],
			Egg: ["2 eggs"],
		})
	})

	it("stay under the name they have when no group, or more than one, holds them all", () => {
		expect(choicesOfALine([chosen("Sausse", "Ketchup", "Harissa")], [SAUCES, EGG])).toEqual({ Sausse: ["Ketchup", "Harissa"] })
		expect(choicesOfALine([chosen("Sausse", "Ketchup")], [SAUCES, group("Dips", "Ketchup")])).toEqual({ Sausse: ["Ketchup"] })
		expect(choicesOfALine([chosen("Sausse")], [SAUCES])).toEqual({ Sausse: [] })
	})

	it("never take the place of what the line already says for that group", () => {
		expect(choicesOfALine([chosen("Sausse", "Ketchup"), chosen("Sauces", "Mustard")], [SAUCES])).toEqual({ Sausse: ["Ketchup"], Sauces: ["Mustard"] })
	})

	it("are none for a line that says nothing readable, or a dish without options", () => {
		expect(choicesOfALine(null, [SAUCES])).toEqual({})
		expect(choicesOfALine("Ketchup", undefined)).toEqual({})
	})
})
