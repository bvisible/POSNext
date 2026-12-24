//// Neoffice — added file (no upstream equivalent). The item group proposed for an article made from a category of the card (asked on 23.12.2026: « j'ai créé des bières […] j'ai tout laissé dans
//// produits »): the window proposed the site's default group for every article, whatever the category it was made from.
import { describe, expect, it } from "vitest"
import { groupForHeading } from "../dishGroup"

const cat = (label, sub = false) => ({ item_type: "Category", label, is_subcategory: sub })
const dish = (item) => ({ item_type: "Item", item })
const GROUPS = { water: "Soft drinks", juice: "Soft drinks", ipa: "Products", lager: "Draught", genepi: "Products", pear: "Spirits", soup: "Starters" }
const groupOf = (row) => GROUPS[row.item] || ""
const card = () => [cat("Drinks"), dish("water"), dish("juice"), cat("Beers", true), dish("ipa"), cat("Digestifs", true), dish("genepi"), dish("pear"), cat("Snacks", true), cat("Empty")]
const ask = (heading, names = ["Beers", "Soft drinks", "Spirits", "Products"]) => groupForHeading(card(), heading, { names, groupOf, usual: "Products" })

describe("the group proposed for an article made from a category", () => {
	it("is the group that has the name of the category, capitals aside", () => {
		expect(ask(3)).toBe("Beers")
		expect(ask(3, ["BEERS", "Products"])).toBe("BEERS")
	})

	it("is else the group of most of its articles, the site's usual group left aside: it says nothing of the article", () => {
		expect(ask(0)).toBe("Soft drinks")
		expect(ask(5)).toBe("Spirits")
	})

	it("is else the one of the category it stands in", () => {
		expect(ask(8)).toBe("Soft drinks")
	})

	it("is none when nothing says it: the page asks for it", () => {
		expect(ask(9)).toBe("")
		expect(ask(-1)).toBe("")
	})

	it("is one the page offers, never another", () => {
		expect(ask(0, ["Beers", "Products"])).toBe("")
	})
})
