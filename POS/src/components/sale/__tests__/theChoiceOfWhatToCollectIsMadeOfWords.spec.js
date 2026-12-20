/**
 * //// Neoffice — added file (no upstream equivalent). « To collect » in the cash block is one choice made of words (All, 1/2, 1/3, 1/4, Other amount),
 * a figure only when what is collected differs from the whole, and the field only behind « Other amount » (asked on 2026-12-20: « c'est plein de chiffres »).
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { describe, expect, it } from "vitest"
import CashPartChoice from "../CashPartChoice.vue"

const __ = (s) => s
const format = (n) => `CHF ${n.toFixed(2)}`

function choice(props = {}) {
	return mount(CashPartChoice, {
		props: { modelValue: "", remaining: 7660, due: 7660, format, ...props },
		global: { mocks: { __ } },
	})
}
const words = (w) => w.findAll("button").map((b) => b.text())

describe("what to collect in the cash block", () => {
	it("says All, 1/2, 1/3, 1/4 and Other amount, and no figure while it is the whole", () => {
		const w = choice()
		expect(words(w)).toEqual(["All", "1/2", "1/3", "1/4", "Other amount"])
		expect(w.find('[data-test="cash-part-figure"]').exists()).toBe(false)
		expect(w.find('[data-test="cash-part-input"]').exists()).toBe(false)
		expect(w.find('[data-test="cash-part-all"]').classes()).toContain("bg-gray-900")
	})

	it("a restaurant till has no divisions: its bill is split its own way", () => {
		expect(words(choice({ restaurant: true }))).toEqual(["All", "Other amount"])
	})

	it("1/3 of 76.60 is 25.55, rounded to 5 centimes, and its figure shows once the dialog has taken it", async () => {
		const w = choice()
		await w.findAll('[data-test="cash-part-share"]')[1].trigger("click")
		expect(w.emitted("update:modelValue").pop()).toEqual(["25.55"])
		await w.setProps({ modelValue: "25.55", due: 2555 })
		expect(w.get('[data-test="cash-part-figure"]').text()).toBe("CHF 25.55")
		expect(w.findAll('[data-test="cash-part-share"]')[1].classes()).toContain("bg-gray-900")
		expect(w.get('[data-test="cash-part-all"]').classes()).not.toContain("bg-gray-900")
	})

	it("Other amount opens the field, empty, and what is typed goes to the dialog", async () => {
		const w = choice()
		await w.get('[data-test="cash-part-other"]').trigger("click")
		const field = w.get('[data-test="cash-part-input"]')
		expect(field.element.value).toBe("")
		await field.setValue("20")
		expect(w.emitted("update:modelValue").pop()).toEqual(["20"])
		expect(w.get('[data-test="cash-part-other"]').classes()).toContain("bg-gray-900")
	})

	it("All, or the dialog starting over, brings the whole back and closes the field", async () => {
		const w = choice()
		await w.get('[data-test="cash-part-other"]').trigger("click")
		w.vm.reset()
		await w.vm.$nextTick()
		expect(w.emitted("update:modelValue").pop()).toEqual([""])
		expect(w.find('[data-test="cash-part-input"]').exists()).toBe(false)
		expect(w.get('[data-test="cash-part-all"]').classes()).toContain("bg-gray-900")
	})
})
