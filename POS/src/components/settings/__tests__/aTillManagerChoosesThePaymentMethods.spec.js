/**
 * //// Neoffice — added file (no upstream equivalent). A till manager chooses at the till which of the payment methods the office prepared the
 * //// till offers, and which one is the default (asked on 2026-12-22). One line is always the default, as ERPNext asks, and the till's cash
 * //// cannot be taken off, since the closing counts its drawer.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (text, args) => (args ? text.replace(/\{(\d+)\}/g, (_m, i) => args[i]) : text)
})

vi.mock("frappe-ui", () => ({ call: vi.fn() }))

const { default: TillSettingField } = await import("../TillSettingField.vue")

const SETTING = { key: "payments", widget: "payment_methods", label: "Payment methods", help: "", options: [] }
const CHOICES = [
	{ value: "Cash", label: "Espèces", fixed: true },
	{ value: "Card", label: "Card", fixed: false },
	{ value: "Twint", label: "Twint", fixed: false },
]
const CASH_AND_CARD = [
	{ mode_of_payment: "Cash", default: 0 },
	{ mode_of_payment: "Card", default: 1 },
]

function field(props = {}) {
	return mount(TillSettingField, {
		props: { setting: SETTING, choices: CHOICES, modelValue: CASH_AND_CARD, ...props },
		global: { mocks: { __: globalThis.__ } },
	})
}
const line = (wrapper, method) => wrapper.get(`[data-method="${method}"]`)
const cross = (wrapper, method) => line(wrapper, method).get("button")
const sent = (wrapper) => wrapper.emitted("update:modelValue")?.at(-1)[0]

describe("the payment methods of the till", () => {
	it("shows each method with its name, the default one ticked", () => {
		const wrapper = field()

		expect(line(wrapper, "Cash").text()).toContain("Espèces")
		expect(wrapper.findAll("input[type='radio']").map((radio) => radio.element.checked)).toEqual([false, true])
	})

	it("changes the default one, and there is only one", async () => {
		const wrapper = field()

		await line(wrapper, "Cash").get("input").setValue()

		expect(sent(wrapper)).toEqual([
			{ mode_of_payment: "Cash", default: 1 },
			{ mode_of_payment: "Card", default: 0 },
		])
	})

	it("gives the default to the first line left when the default one is taken off", async () => {
		const wrapper = field()

		await cross(wrapper, "Card").trigger("click")

		expect(sent(wrapper)).toEqual([{ mode_of_payment: "Cash", default: 1 }])
	})

	it("offers no cross on the till's cash", () => {
		const wrapper = field()

		expect(cross(wrapper, "Cash").classes()).toContain("invisible")
		expect(cross(wrapper, "Card").classes()).not.toContain("invisible")
	})

	it("adds a method the office prepared, never the default one by itself, and offers only those left", async () => {
		const wrapper = field()
		const select = wrapper.get("select")
		expect(select.findAll("option").map((option) => option.attributes("value"))).toEqual(["", "Twint"])

		await select.setValue("Twint")

		expect(sent(wrapper)).toEqual([...CASH_AND_CARD, { mode_of_payment: "Twint", default: 0 }])
	})

	it("can only be read by whoever may not change it", () => {
		const wrapper = field({ locked: true })

		expect(wrapper.find("select").exists()).toBe(false)
		expect(cross(wrapper, "Card").classes()).toContain("invisible")
		expect(wrapper.findAll("input").every((input) => input.element.disabled)).toBe(true)
	})
})
