/**
 * //// Neoffice — added file (no upstream equivalent). The words of a sign stay inside the screen (25.12.2026): on a phone the sign « Offline » is in the middle of the header, and its words, which
 * //// hang from its end, began 34 px before the edge.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import TapBubble from "../TapBubble.vue"
import { useToast } from "@/composables/useToast"

vi.hoisted(() => {
	globalThis.__ = (s) => s
})

let wrapper
let place
const words = () => wrapper.find("[data-test=sign-words]")
const open = async (props = {}) => {
	wrapper = mount(TapBubble, { props: { name: "sign", ...props }, slots: { default: "Offline", words: "Since 12:38" }, attachTo: document.body })
	await wrapper.find("button").trigger("click")
}

beforeEach(() => {
	Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 390 })
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function () {
		// As the browser: where the element is drawn, its shift included
		const shift = Number(/translateX\((-?[\d.]+)px\)/.exec(this.style.transform)?.[1] || 0)
		return { left: place.left + shift, right: place.right + shift }
	})
})
afterEach(() => {
	wrapper?.unmount()
	vi.restoreAllMocks()
	delete document.documentElement.clientWidth
})

describe("the words of a sign", () => {
	it("are brought back into the screen when they would begin before its edge", async () => {
		place = { left: -34, right: 254 }
		await open({ atTheEnd: true })
		expect(words().element.getBoundingClientRect()).toEqual({ left: 16, right: 304 })
	})

	it("or end after it", async () => {
		place = { left: 200, right: 488 }
		await open()
		expect(words().element.getBoundingClientRect()).toEqual({ left: 86, right: 374 })
	})

	it("hang from the sign when there is room", async () => {
		place = { left: 40, right: 328 }
		await open()
		expect(words().element.style.transform).toBe("")
	})

	it("are placed again each time they open: the sign may have moved", async () => {
		place = { left: -34, right: 254 }
		await open({ atTheEnd: true })
		await wrapper.find("button").trigger("click")
		place = { left: 40, right: 328 }
		await wrapper.find("button").trigger("click")
		expect(words().element.getBoundingClientRect()).toEqual({ left: 40, right: 328 })
	})

	it("go with Escape, which gives the sign the focus back, and with the focus that leaves them (27.12.2026: they stayed over the till at the keyboard)", async () => {
		place = { left: 40, right: 328 }
		await open()
		await words().trigger("keydown", { key: "Escape" })
		expect(words().exists()).toBe(false)
		expect(document.activeElement).toBe(wrapper.find("button").element)

		await wrapper.find("button").trigger("click")
		await wrapper.find("button").trigger("focusout", { relatedTarget: document.body })
		expect(words().exists()).toBe(false)
	})

	it("take the place of the message that said the same: on a phone it hangs where they do, over their button", async () => {
		place = { left: 40, right: 328 }
		useToast().showWarning("Offline", 10000)
		await open()
		expect(useToast().showToast.value).toBe(false)
	})

	it("stay while the focus goes to a button of theirs, or nowhere: a press on a text focuses nothing", async () => {
		place = { left: 40, right: 328 }
		await open()
		for (const relatedTarget of [words().element, null]) {
			await wrapper.find("button").trigger("focusout", { relatedTarget })
			expect(words().exists()).toBe(true)
		}
	})
})
