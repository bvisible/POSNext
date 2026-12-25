/**
 * //// Neoffice — added file (no upstream equivalent). A waiter who signs out while sales or orders made without the network are still on the device (25.12.2026, seen on screen): the window asked him
 * //// to close his session and said nothing of them, and they leave only once somebody is signed in there again.
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { mount } from "@vue/test-utils"
import { describe, expect, it } from "vitest"
import WaitsForTheNetwork from "../WaitsForTheNetwork.vue"

globalThis.__ = (s, args = []) => s.replace(/\{(\d)\}/g, (_, i) => args[i])
const noticeOf = (count) => mount(WaitsForTheNetwork, { props: { count }, global: { mocks: { __: globalThis.__ } } })

describe("signing out with sales still on the device", () => {
	it("says how many wait, and what makes them leave", () => {
		expect(noticeOf(2).text()).toBe("Waiting for the network on this device: 2. They are sent once somebody signs in here.")
	})

	it("says nothing when nothing waits", () => {
		expect(noticeOf(0).text()).toBe("")
	})

	it("stands in the window of the sign-out, and counts the sales and the orders", () => {
		const page = readFileSync(resolve(__dirname, "../../../pages/POSSale.vue"), "utf8")
		const window = page.slice(page.indexOf("Logout Confirmation Dialog"), page.indexOf("WITH SHIFT OPEN"))
		expect(window).toMatch(/<WaitsForTheNetwork :count="offlineStore\.pendingInvoicesCount \+ ordersToSend\.list\.value\.length" \/>/)
	})
})
