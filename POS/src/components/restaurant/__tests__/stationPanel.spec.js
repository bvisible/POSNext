/**
 * //// Neoffice — added file (no upstream equivalent). The screen of a station as a panel over the till (Daniel, 17.12.2026): it hands the station and the
 * //// restaurant to the preparation screen as an EMBEDDED one, and it closes by the screen's own « Close », by Esc, and by the strip of the till.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { afterEach, describe, expect, it, vi } from "vitest"
import { defineComponent, h } from "vue"

vi.hoisted(() => {
	globalThis.__ = (text) => text
})

// The preparation screen is its own page with its own suite: here it is a stand-in that shows what it was given and can ask to close
vi.mock("@/pages/KDS.vue", () => ({
	default: defineComponent({
		props: { embedded: Boolean, station: String, restaurant: String },
		emits: ["close"],
		setup(props, { emit }) {
			return () =>
				h("div", { "data-test": "kds-stand-in", "data-embedded": String(props.embedded), "data-station": props.station, "data-restaurant": props.restaurant }, [
					h("button", { "data-test": "kds-close", onClick: () => emit("close") }, "Close"),
				])
		},
	}),
}))

const { default: StationPanel } = await import("../StationPanel.vue")

let wrapper
const open = (props = { station: "PS-BAR", restaurant: "RESTO-1" }) => {
	wrapper = mount(StationPanel, { props, attachTo: document.body, global: { mocks: { __: globalThis.__ } } })
	return wrapper
}
afterEach(() => {
	wrapper?.unmount()
	document.body.innerHTML = ""
})
const panel = () => document.body.querySelector('[data-test="station-panel"]')

describe("the screen of a station over the till", () => {
	it("shows the preparation screen as an embedded one, of the station and the restaurant it was given", () => {
		open()
		const screen = document.body.querySelector('[data-test="kds-stand-in"]')

		expect(panel().getAttribute("role")).toBe("dialog")
		expect(screen.dataset.embedded).toBe("true")
		expect(screen.dataset.station).toBe("PS-BAR")
		expect(screen.dataset.restaurant).toBe("RESTO-1")
	})

	it("closes when the screen asks to close", () => {
		open()
		document.body.querySelector('[data-test="kds-close"]').click()

		expect(wrapper.emitted("close")).toHaveLength(1)
	})

	it("closes with Esc", () => {
		open()
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))

		expect(wrapper.emitted("close")).toHaveLength(1)
	})

	it("leaves Esc to what inside already took it", () => {
		open()
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true, bubbles: true }))
		const taken = new KeyboardEvent("keydown", { key: "Escape", cancelable: true })
		taken.preventDefault()
		window.dispatchEvent(taken)

		expect(wrapper.emitted("close")).toHaveLength(1)
	})

	it("closes with a press on the strip of the till that is left", () => {
		open()
		document.body.querySelector('[data-test="station-panel-strip"]').click()

		expect(wrapper.emitted("close")).toHaveLength(1)
	})

	it("stops listening to Esc once it is gone", () => {
		open()
		wrapper.unmount()
		const spy = vi.fn()
		window.addEventListener("keydown", spy)
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
		window.removeEventListener("keydown", spy)

		expect(spy).toHaveBeenCalled()
		expect(wrapper.emitted("close")).toBeUndefined()
		wrapper = undefined
	})
})
