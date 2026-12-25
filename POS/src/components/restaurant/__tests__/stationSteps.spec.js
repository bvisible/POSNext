/**
 * //// Neoffice — added file (no upstream equivalent). The steps of a station in a flow (validated on 22.12.2026: "the steps, in order; touch one to rename it, take it out or add one"; built on
 * //// 25.12): one chip each from « to do » to « ready », changed where it stands.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { afterEach, describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"

vi.hoisted(() => {
	globalThis.__ = (text, args) => (Array.isArray(args) ? text.replace(/\{(\d+)\}/g, (_, at) => args[at]) : text)
})
const { default: StationSteps } = await import("../StationSteps.vue")

let wrapper
const at = (selector) => wrapper.find(selector)
const all = (selector) => wrapper.findAll(selector)
const words = () => all("[data-step-end], [data-step], [data-step-name]").map((one) => (one.element.tagName === "INPUT" ? one.element.value : one.text()))
// The draft holds the steps: what the chips tell is what they are given back, as in the editor
function open(...between) {
	wrapper = mount(StationSteps, {
		props: { label: "Kitchen", steps: ["Pending", ...between, "Ready"], onChange: (steps) => wrapper.setProps({ steps }) },
		global: { mocks: { __: globalThis.__ } },
		attachTo: document.body,
	})
}
const told = () => (wrapper.emitted("change") || []).at(-1)?.[0]
const type = (text) => at("[data-step-name]").setValue(text)
const enter = () => at("[data-step-name]").trigger("keydown", { key: "Enter" })
const passed = () => new Promise((done) => setTimeout(done, 5))
const press = (kind) => document.body.dispatchEvent(new Event(kind, { bubbles: true }))
const leave = () => at("[data-step-name]").trigger("focusout")
afterEach(() => wrapper?.unmount())

describe("the steps of a station", () => {
	it("are read in order, the usual one in the kitchen's own word", () => {
		open("Preparing", "Check")
		expect(words()).toEqual(["To do", "Preparing", "Check", "Ready"])
		expect(at("[data-one-tap]").exists()).toBe(false)
	})

	it("with nothing between the two ends, one tap hands the ticket over: it is said", () => {
		open()
		expect(words()).toEqual(["To do", "Ready"])
		expect(at("[data-one-tap]").text()).toBe("One tap")
	})

	it("one is added at the end, and takes its name as it is typed", async () => {
		open("Preparing")
		await at("[data-step-add]").trigger("click")
		expect(document.activeElement).toBe(at("[data-step-name]").element)
		expect(told()).toBeUndefined()

		await type("Check of the plate ")
		expect(told()).toEqual(["Pending", "Preparing", "Check of the plate", "Ready"])
		expect(at("[data-step-name]").element.value).toBe("Check of the plate ")
		await enter()
		expect(words()).toEqual(["To do", "Preparing", "Check of the plate", "Ready"])
	})

	it("one added and left without a name is not there", async () => {
		open("Preparing")
		await at("[data-step-add]").trigger("click")
		await leave()
		await passed()
		expect(words()).toEqual(["To do", "Preparing", "Ready"])
		expect(told()).toBeUndefined()
	})

	// Seen on 25.12: the name typed, then "Another station" pressed; the line shrank between the mouse going down and up, and the click was lost
	it("a press elsewhere finds its button where it was: the name closes once the press is over, its click included", async () => {
		open("Preparing")
		await at("[data-step-add]").trigger("click")
		await type("Check")
		press("pointerdown")
		await leave()
		await passed()
		expect(at("[data-step-name]").exists()).toBe(true)

		press("pointerup")
		await nextTick()
		expect(at("[data-step-name]").exists()).toBe(true)
		await passed()
		expect(words()).toEqual(["To do", "Preparing", "Check", "Ready"])
	})

	it("the tap of a finger too, whose press and click come together once it is lifted", async () => {
		open("Preparing")
		await at("[data-step-add]").trigger("click")
		await type("Check")
		press("pointerdown")
		press("pointerup")
		await leave()
		expect(at("[data-step-name]").exists()).toBe(true)
		await passed()
		expect(words()).toEqual(["To do", "Preparing", "Check", "Ready"])
	})

	it("a press on another step opens that one, though the first was emptied", async () => {
		open("Preparing", "Cooking", "Check")
		await all("[data-step]")[0].trigger("click")
		await type("")
		press("pointerdown")
		await leave()
		press("pointerup")
		await all("[data-step]")[1].trigger("click")
		await passed()
		expect(at("[data-step-name]").element.value).toBe("Check")
		expect(told()).toEqual(["Pending", "Cooking", "Check", "Ready"])
		await enter()
		expect(words()).toEqual(["To do", "Cooking", "Check", "Ready"])
	})

	it("a step touched is renamed; emptied, it leaves without taking its neighbours along", async () => {
		open("Preparing", "Cooking", "Check")
		await all("[data-step]")[1].trigger("click")
		expect(at("[data-step-name]").element.value).toBe("Cooking")
		await type("")
		expect(told()).toEqual(["Pending", "Preparing", "Check", "Ready"])
		await type("Plating")
		expect(told()).toEqual(["Pending", "Preparing", "Plating", "Check", "Ready"])
		await type("")
		await enter()
		expect(words()).toEqual(["To do", "Preparing", "Check", "Ready"])
	})

	it("the usual step typed by hand is the usual step, whatever its capitals", async () => {
		open()
		await at("[data-step-add]").trigger("click")
		await type("preparing")
		expect(told()).toEqual(["Pending", "Preparing", "Ready"])
		await enter()
		expect(words()).toEqual(["To do", "Preparing", "Ready"])
	})

	it("a step is taken out, or moved before or after another", async () => {
		open("Preparing", "Cooking", "Check")
		await all("[data-step]")[2].trigger("click")
		expect(at("[data-step-later]").attributes("disabled")).toBeDefined()
		await at("[data-step-earlier]").trigger("click")
		expect(told()).toEqual(["Pending", "Preparing", "Check", "Cooking", "Ready"])
		await at("[data-step-earlier]").trigger("click")
		expect(told()).toEqual(["Pending", "Check", "Preparing", "Cooking", "Ready"])
		expect(at("[data-step-earlier]").attributes("disabled")).toBeDefined()
		expect(at("[data-step-name]").element.value).toBe("Check")
		// Moved, it is drawn again elsewhere: the keyboard stays with it
		await nextTick()
		expect(document.activeElement).toBe(at("[data-step-name]").element)

		await at("[data-step-off]").trigger("click")
		expect(words()).toEqual(["To do", "Preparing", "Cooking", "Ready"])
	})

	it("Escape gives back what was there, and closes nothing else", async () => {
		open("Preparing", "Check")
		const window = vi.fn()
		document.body.addEventListener("keydown", window)
		await all("[data-step]")[1].trigger("click")
		await type("Che")
		await at("[data-step-name]").trigger("keydown", { key: "Escape" })
		document.body.removeEventListener("keydown", window)

		expect(told()).toEqual(["Pending", "Preparing", "Check", "Ready"])
		expect(at("[data-step-name]").exists()).toBe(false)
		expect(window).not.toHaveBeenCalled()
	})

	it("no more are offered than a station takes", async () => {
		open("Preparing", "2", "3", "4", "5")
		expect(at("[data-step-add]").exists()).toBe(true)
		await at("[data-step-add]").trigger("click")
		await type("6")
		await enter()
		expect(at("[data-step-add]").exists()).toBe(false)
	})
})
