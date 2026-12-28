/**
 * //// Neoffice — added file (no upstream equivalent). The Back of a phone closes the installed till, and the dishes typed and not validated went with it (seen on a simulated phone on 28.12.2026):
 * //// while an order, a payment or a window is under way the till stays, by the piece that keeps a waiter's phone in the app (composables/useStayInTheApp.js).
 */
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const page = readFileSync("src/pages/POSSale.vue", "utf8")
const block = (start) => page.slice(page.indexOf(start), page.indexOf(");", page.indexOf(start)) + 2).replace(/\s+/g, " ")

describe("the Back of a phone in the till", () => {
	it("leaves neither an order, a payment nor an open window, nor a waiter's locked phone", () => {
		expect(block("const isUnderWay = computed(")).toContain("isLocked.value || uiStore.isAnyDialogOpen || orderIsUnderWay(cartStore.restaurantTable, cartStore.invoiceItems)")
		expect(page).toContain("useStayInTheApp(() => waiterLock.locked.value || isUnderWay.value);")
		expect(page).toContain("useWork(() => uiStore.isLoading || isUnderWay.value);")
	})
})
