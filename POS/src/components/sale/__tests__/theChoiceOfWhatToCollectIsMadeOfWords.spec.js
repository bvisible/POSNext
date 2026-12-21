/**
 * //// Neoffice — added file (no upstream equivalent). « To collect » in the cash block is ONE line made of words (All, 1/2, 1/3, 1/4, Part,
 * //// Split) with the amount collected at its right, the currency written there once; « Part » turns the figure into the field, « Split » (a
 * //// restaurant) opens ÷2 ÷3 ÷4 N on the same line and a running split replaces it (asked on 2026-12-20 and 2026-12-21, idea B of the board
 * //// explorations/cash-window-one-line).
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { describe, expect, it } from "vitest"
import CashPartChoice from "../CashPartChoice.vue"

const __ = (s) => s
const ON = "till-collect__chip--on"

function line(props = {}) {
	return mount(CashPartChoice, {
		props: { modelValue: "", remaining: 7660, due: 7660, currency: "CHF", ...props },
		global: { mocks: { __ } },
	})
}
const words = (w) => w.findAll(".till-collect__line > button").map((b) => b.text())
const by = (w, name) => w.get(`[data-test="${name}"]`)

describe("what to collect in the cash block", () => {
	it("says All, 1/2, 1/3, 1/4 and Part, and the amount collected at the right with the currency once", () => {
		const w = line()
		expect(words(w)).toEqual(["All", "1/2", "1/3", "1/4", "Part"])
		expect(by(w, "cash-part-figure").text()).toBe("76.60")
		expect(w.get(".till-collect__amount small").text()).toBe("CHF")
		expect(w.find('[data-test="cash-part-input"]').exists()).toBe(false)
		expect(by(w, "cash-part-all").classes()).toContain(ON)
	})

	it("a restaurant till has no divisions: its bill is split on the line, with « Split »", () => {
		expect(words(line({ restaurant: true }))).toEqual(["All", "Part", "Split"])
	})

	it("1/3 of 76.60 is 25.55, rounded to 5 centimes, and its figure shows once the dialog has taken it", async () => {
		const w = line()
		await w.findAll('[data-test="cash-part-share"]')[1].trigger("click")
		expect(w.emitted("update:modelValue").pop()).toEqual(["25.55"])
		await w.setProps({ modelValue: "25.55", due: 2555 })
		expect(by(w, "cash-part-figure").text()).toBe("25.55")
		expect(w.findAll('[data-test="cash-part-share"]')[1].classes()).toContain(ON)
		expect(by(w, "cash-part-all").classes()).not.toContain(ON)
	})

	it("Part turns the figure into the field, empty, and what is typed goes to the dialog: no second field to fill", async () => {
		const w = line()
		await by(w, "cash-part-other").trigger("click")
		const field = by(w, "cash-part-input")
		expect(field.element.value).toBe("")
		expect(w.find('[data-test="cash-part-figure"]').exists()).toBe(false)
		await field.setValue("20")
		expect(w.emitted("update:modelValue").pop()).toEqual(["20"])
		expect(by(w, "cash-part-other").classes()).toContain(ON)
		expect(w.get(".till-collect__amount small").text()).toBe("CHF")
	})

	it("All, or the dialog starting over, brings the whole back and closes the field", async () => {
		const w = line()
		await by(w, "cash-part-other").trigger("click")
		w.vm.reset()
		await w.vm.$nextTick()
		expect(w.emitted("update:modelValue").pop()).toEqual([""])
		expect(w.find('[data-test="cash-part-input"]').exists()).toBe(false)
		expect(by(w, "cash-part-all").classes()).toContain(ON)
	})
})

describe("splitting the bill on the same line", () => {
	it("« Split » asks the dialog to open ÷2 ÷3 ÷4 N, and to close them again", async () => {
		const w = line({ restaurant: true })
		await by(w, "split-toggle").trigger("click")
		expect(w.emitted("split-open").pop()).toEqual([true])
		await w.setProps({ splitOpen: true })
		expect(by(w, "split-toggle").attributes("aria-expanded")).toBe("true")
		await by(w, "split-toggle").trigger("click")
		expect(w.emitted("split-open").pop()).toEqual([false])
	})

	it("shows ÷2 ÷3 ÷4 and the N field in place of the figure while open, and starts a split with one of them", async () => {
		const w = line({ restaurant: true, splitOpen: true })
		expect(w.findAll('[data-test="split-choice"]').map((b) => b.text())).toEqual(["÷2", "÷3", "÷4"])
		expect(w.find('[data-test="cash-part-figure"]').exists()).toBe(false)
		await w.findAll('[data-test="split-choice"]')[1].trigger("click")
		expect(w.emitted("split").pop()).toEqual([3])
		const count = by(w, "split-count")
		count.element.value = "7"
		await count.trigger("change")
		expect(w.emitted("split").pop()).toEqual([7])
		expect(count.element.value).toBe("")
	})

	it("another choice closes the ÷ choices", async () => {
		const w = line({ restaurant: true, splitOpen: true })
		await by(w, "cash-part-all").trigger("click")
		expect(w.emitted("split-open").pop()).toEqual([false])
		await by(w, "cash-part-other").trigger("click")
		expect(w.emitted("split-open").pop()).toEqual([false])
	})

	const running = (props = {}) =>
		line({ restaurant: true, splitting: true, splitIndex: 0, splitCount: 3, splitAmount: 22.5, ...props })

	it("a running split is one card: 1/3 − 22.50 + per person ✕, in ink, on the same line, with the currency once", () => {
		const w = running()
		// the pieces are laid out by the flex row, not by spaces in the text
		expect(by(w, "split-running").text()).toBe("1/3−22.50+per personCHF ✕")
		expect(w.find('[data-test="cash-part-all"]').exists()).toBe(false)
		expect(w.find('[data-test="split-toggle"]').exists()).toBe(false)
		expect(w.html()).not.toMatch(/blue/)
	})

	it("its bar grows with the people who have paid", () => {
		expect(running({ splitIndex: 1 }).get(".till-collect__bar i").attributes("style")).toContain("33.33")
	})

	it("− and + move the share by one, ✕ stops the split", async () => {
		const w = running()
		await by(w, "split-minus").trigger("click")
		expect(w.emitted("adjust-split").pop()).toEqual([-1])
		await by(w, "split-plus").trigger("click")
		expect(w.emitted("adjust-split").pop()).toEqual([1])
		await by(w, "split-stop").trigger("click")
		expect(w.emitted("stop-split")).toHaveLength(1)
	})

	it("the share can be typed: a click opens the field, Enter hands it to the dialog once", async () => {
		const w = running()
		await by(w, "split-amount").trigger("click")
		const field = by(w, "split-amount-input")
		field.element.value = "30"
		await field.trigger("keyup.enter")
		await field.trigger("blur")
		expect(w.emitted("set-split-amount")).toHaveLength(1)
		expect(w.find('[data-test="split-amount-input"]').exists()).toBe(false)
	})
})
