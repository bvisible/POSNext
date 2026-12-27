/**
 * //// Neoffice — added file (no upstream equivalent). A message over an open window takes its own presses (27.12.2026). A window switches off the presses of all the page but itself
 * //// (`pointer-events: none` on the body), the message included: on a phone « No more paper » lay over « Pay CHF 12.50 », and a finger that wanted it gone recorded a payment; its cross did nothing.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from "reka-ui"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { h, ref } from "vue"

vi.hoisted(() => {
	globalThis.__ = (s) => s
})
vi.mock("frappe-ui", () => ({ FeatherIcon: { template: "<span />" } }))
vi.mock("@/composables/useLocale", () => ({ useLocale: () => ({ isRTL: ref(false) }) }))
const { default: Toast } = await import("../Toast.vue")
const { useToast } = await import("@/composables/useToast")

const open = ref(true)
const page = {
	render: () => [
		h(DialogRoot, { open: open.value, "onUpdate:open": (value) => (open.value = value) }, () =>
			h(DialogPortal, () => [h(DialogOverlay), h(DialogContent, { "aria-describedby": undefined }, () => [h(DialogTitle, () => "Finish the payment"), h("button", "Pay")])]),
		),
		h(Toast),
	],
}
let wrapper
const message = () => document.querySelector("[role=status]")
const press = (target) => target.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }))
beforeEach(async () => {
	open.value = true
	wrapper = mount(page, { global: { mocks: { __: globalThis.__ } }, attachTo: document.body })
	useToast().showWarning("No more paper", 10000)
	// The window listens to the presses of the page a moment after it is open
	await new Promise((resolve) => setTimeout(resolve, 5))
	await flushPromises()
})
afterEach(() => {
	useToast().clearAllToasts()
	wrapper.unmount()
})

describe("a message over an open window", () => {
	it("takes its own presses: what it covers is not pressed", () => {
		expect(document.body.style.pointerEvents).toBe("none")
		expect(message().classList).toContain("pointer-events-auto")
	})

	it("leaves the window open, which a press anywhere else beside it closes", async () => {
		press(message())
		await flushPromises()
		expect(open.value).toBe(true)
		press(document.body)
		await flushPromises()
		expect(open.value).toBe(false)
	})

	it("goes at a tap anywhere on it: its cross is 16 px, and the button to press next may be under it", async () => {
		message().querySelector("p").click()
		await flushPromises()
		expect(useToast().showToast.value).toBe(false)
	})

	it("hangs under the header on a phone, where « Pay » is at the bottom, and at the bottom left on a larger screen, beside the cart", () => {
		for (const place of ["top-[60px]", "start-2", "end-2", "md:top-auto", "md:bottom-4", "md:start-4", "md:end-auto", "md:max-w-md"]) expect(message().classList).toContain(place)
		expect(message().classList).not.toContain("bottom-4")
	})

	it("has a cross that says what it does", async () => {
		const cross = message().querySelector("button")
		expect(cross.getAttribute("aria-label")).toBe("Close")
		cross.click()
		expect(useToast().showToast.value).toBe(false)
	})
})
