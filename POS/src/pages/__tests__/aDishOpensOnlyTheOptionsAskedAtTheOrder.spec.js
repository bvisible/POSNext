/**
 * //// Neoffice — added file (no upstream equivalent). Every way the till adds a dish opens the options asked at the order, and those only (asked on 23.12.2026:
 * //// a beer with an optional grenadine is added without a window). POSSale.vue is too large to mount: its paths are read here, and what they decide with is
 * //// tested in utils/__tests__/anOptionGroupMayWaitToBeAskedFor.spec.js.
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const SOURCE = readFileSync(path.resolve(__dirname, "../POSSale.vue"), "utf8")
const bodyOf = (name) => {
	const start = SOURCE.search(new RegExp(`\\n(async )?function ${name}\\(`))
	expect(start, name).toBeGreaterThan(-1)
	return SOURCE.slice(start, SOURCE.indexOf("\n}\n", start))
}

describe("a dish added at the till", () => {
	it("asks the groups of the order in one place, which every path goes through", () => {
		expect(bodyOf("groupsToAsk")).toContain("groupsAskedWhenOrdering(")
		expect(SOURCE.match(/restaurantStore\.getModifiersForItem\(/g)).toHaveLength(1)
	})

	it("opens the window by itself in one place, told that the dish was just ordered", () => {
		expect(bodyOf("openTheOptionsOf")).toContain("{ atOrder: true }")
		// the one other opening is the pencil's, which shows every option
		expect(SOURCE.match(/itemModifiersRef\.value\.open\(/g)).toHaveLength(2)
		expect(bodyOf("handleOpenModifiers")).toContain("itemModifiersRef.value.open(item)")
	})

	it("does so from the card, the catalogue, a variant and another unit", () => {
		expect(bodyOf("handleCardItemClick").match(/openTheOptionsOf\(/g)).toHaveLength(2)
		expect(SOURCE.match(/openTheOptionsOf\((variant|itemToAdd)\)/g)).toHaveLength(2)
		expect(SOURCE.match(/openTheOptionsOf\(item\)/g).length).toBeGreaterThanOrEqual(4)
	})
})
