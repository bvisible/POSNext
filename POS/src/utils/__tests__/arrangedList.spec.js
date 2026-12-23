//// Neoffice — added file (no upstream equivalent). The price list the business arranged, at the till: its order, its titles, its colours, and nothing at all where there is none.
import { describe, expect, it, vi } from "vitest"
import { arrange, labelOf, minutesFor, readList, sectionFor, tileColors, titlesBefore } from "../arrangedList"

vi.hoisted(() => {
	globalThis.__ = (text) => (text === "Others" ? "Autres" : text)
})

const GROUPS = [
	{
		item_group: "Hair",
		label: "Hair",
		child_groups: ["Hair", "Women", "Men"],
		sections: [
			{ label: "", color: "", groups: ["Hair"] },
			{ label: "Women", color: "#ec4899", groups: ["Women", "Women, long hair"] },
			{ label: "Men", color: "#3B82F6", groups: ["Men"] },
		],
		items: { CUT: [2, 45], BLOW: [1, 30], BEARD: [0, 20] },
	},
	{ item_group: "Colour services", label: "Colour", child_groups: ["Colour services"], sections: [{ label: "", color: "#a855f7", groups: ["Colour services"] }], items: {} },
	{ item_group: "=Services", label: "", child_groups: ["Services"], sections: [{ label: "", color: "", groups: ["Services"] }], items: {} },
	{ item_group: "Kitchen", is_group: false, child_groups: [] },
]
const item = (item_code, item_group, more = {}) => ({ item_code, item_name: item_code, item_group, ...more })
const codes = (rows) => rows.map((row) => row.item_code)


describe("a till without a price list", () => {
	it("keeps its groups, its order and its tiles", () => {
		const plain = [{ item_group: "Shoes", child_groups: ["Boots"] }, { item_group: "Hats" }]
		expect(readList(plain)).toBeNull()
		expect(readList(null)).toBeNull()
		const rows = [item("B", "Hats"), item("A", "Shoes")]
		expect(arrange(rows, null)).toBe(rows)
		expect(titlesBefore(rows, null, true)).toEqual({})
		expect(sectionFor(rows[0], null)).toBeNull()
		expect(minutesFor(rows[0], null)).toBe(0)
		expect(labelOf(plain[0])).toBe("Shoes")
	})
})

describe("a till with a price list", () => {
	const list = readList(GROUPS)
	const rows = [
		item("TOWEL", "Kitchen"),
		item("LOOSE", "Services"),
		item("BEARD", "Men"),
		item("ROOTS", "Colour services"),
		item("CUT", "Women"),
		item("PERM", "Women, long hair"),
		item("BLOW", "Women"),
		item("TEA", "Hair"),
	]

	it("puts the articles title after title, by their place, then by name; a group the list does not know comes last", () => {
		expect(codes(arrange(rows, list))).toEqual(["TEA", "BLOW", "CUT", "PERM", "BEARD", "ROOTS", "LOOSE", "TOWEL"])
		expect(codes(rows)[0]).toBe("TOWEL")
	})

	it("says each title once, before its first article", () => {
		const titles = titlesBefore(arrange(rows, list), list, true)
		expect(Object.keys(titles)).toEqual(["TEA", "BLOW", "BEARD", "ROOTS", "LOOSE", "TOWEL"])
		expect(titles.TEA.map((t) => [t.kind, t.label])).toEqual([["category", "Hair"]])
		expect(titles.BLOW.map((t) => [t.kind, t.label, t.color])).toEqual([["sub", "Women", "#EC4899"]])
		expect(titles.ROOTS.map((t) => [t.kind, t.label])).toEqual([["category", "Colour"]])
		expect(titles.LOOSE.map((t) => t.label)).toEqual(["Autres"])
	})

	it("says the sub-categories alone inside one category", () => {
		const hair = arrange(rows, list).slice(0, 5)
		const said = Object.values(titlesBefore(hair, list, false)).flat()
		expect(said.map((t) => t.label)).toEqual(["Women", "Men"])
	})

	it("starts a page in the middle of a category with its title", () => {
		const page = arrange(rows, list).slice(2)
		expect(titlesBefore(page, list, true).CUT.map((t) => t.label)).toEqual(["Hair", "Women"])
	})

	it("names a button by the person's word, and the articles filed nowhere by the till's", () => {
		expect(GROUPS.map(labelOf)).toEqual(["Hair", "Colour", "Autres", "Kitchen"])
	})

	it("says how long a service takes", () => {
		expect(minutesFor(item("CUT", "Women"), list)).toBe(45)
		expect(minutesFor(item("ROOTS", "Colour services"), list)).toBe(0)
	})
})

describe("the colours of a tile", () => {
	it("come from a real colour only: what is typed in a field never reaches the style", () => {
		expect(tileColors("#ec4899")).toEqual({ "--tile-color": "#EC4899", "--tile-edge": "rgba(236, 72, 153, 0.5)", "--tile-tint": "rgba(236, 72, 153, 0.12)" })
		for (const wrong of ["", null, "pink", "#fff", "red;background:url(x)"]) expect(tileColors(wrong)).toEqual({})
	})
})
