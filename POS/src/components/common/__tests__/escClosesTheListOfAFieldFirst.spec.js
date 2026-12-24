/**
 * //// Neoffice — added file (no upstream equivalent). Esc closes the open list of a field, and only it: the article page is a drawer that Esc closes (23.12.2026), and the key went past the list to it.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { afterEach, describe, expect, it, vi } from "vitest"

globalThis.__ = (s) => s
vi.mock("frappe-ui", () => ({ FeatherIcon: { template: "<span />" } }))
const { default: SelectInput } = await import("../SelectInput.vue")

const press = async (wrapper) => {
	document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
	await wrapper.vm.$nextTick()
}

describe("the list of a field", () => {
	const behind = vi.fn()
	afterEach(() => {
		document.removeEventListener("keydown", behind)
		behind.mockReset()
	})

	it("takes Esc while it is open, and leaves it to the window once it is closed", async () => {
		const wrapper = mount(SelectInput, {
			attachTo: document.body,
			props: { modelValue: "a", options: [{ label: "A", value: "a" }, { label: "B", value: "b" }] },
			global: { mocks: { __: globalThis.__ } },
		})
		document.addEventListener("keydown", behind)
		await wrapper.get("button").trigger("click")
		expect(document.querySelector("[role=listbox]")).toBeTruthy()

		await press(wrapper)
		expect(document.querySelector("[role=listbox]")).toBeNull()
		expect(behind).not.toHaveBeenCalled()

		await press(wrapper)
		expect(behind).toHaveBeenCalledTimes(1)
		wrapper.unmount()
	})
})
