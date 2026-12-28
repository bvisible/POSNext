/**
 * //// Neoffice — added file (no upstream equivalent). Each screen of the till says whether something is under way on it (an order, a payment, tickets on the kitchen's screen), so that what
 * //// can wait does (the offer to install the till, 28.12.2026).
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from "vitest"
import { effectScope, ref } from "vue"
import { aWindowIsOpen, atWork, useWork } from "../atWork"

let scopes = []
const screen = (isBusy) => {
	const scope = effectScope()
	scope.run(() => useWork(isBusy))
	scopes.push(scope)
	return scope
}
afterEach(() => {
	for (const scope of scopes) scope.stop()
	scopes = []
	document.body.innerHTML = ""
})

describe("whether something is under way on the till", () => {
	it("is what any of its screens says, as it changes", () => {
		const lines = ref([])
		const tickets = ref(0)
		screen(() => lines.value.length)
		screen(() => tickets.value > 0)
		expect(atWork.value).toBe(false)

		lines.value = ["Rösti"]
		expect(atWork.value).toBe(true)

		tickets.value = 2
		lines.value = []
		expect(atWork.value).toBe(true)
		tickets.value = 0
		expect(atWork.value).toBe(false)
	})

	it("forgets a screen that is left", () => {
		const kitchen = screen(() => true)
		expect(atWork.value).toBe(true)
		kitchen.stop()
		expect(atWork.value).toBe(false)
	})

	it("sees a window open over the page, but not the one named", () => {
		expect(aWindowIsOpen()).toBe(false)
		document.body.innerHTML = '<div role="dialog" id="offer"></div>'
		expect(aWindowIsOpen()).toBe(true)
		expect(aWindowIsOpen({ but: "#offer" })).toBe(false)
		document.body.innerHTML += '<div role="dialog">Close the shift</div>'
		expect(aWindowIsOpen({ but: "#offer" })).toBe(true)
	})

	it("sees the till's own windows that say no role: they cover the whole screen", () => {
		document.body.innerHTML = '<div class="fixed bottom-4 end-4">Saved</div>'
		expect(aWindowIsOpen()).toBe(false)
		document.body.innerHTML = '<div class="fixed inset-0 z-[300]">Split the bill</div>'
		expect(aWindowIsOpen()).toBe(true)
		// Kept in the page while it is closed
		document.querySelector(".fixed").checkVisibility = () => false
		expect(aWindowIsOpen()).toBe(false)
	})
})
