//// Neoffice — added file (no upstream equivalent). The e-mail address of a customer who has none, asked while they are there (29.12.2026, neoffice-maintenance#4341).
// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (text, args = []) => (args || []).reduce((out, arg, at) => out.replace(`{${at}}`, arg), text)
})
const till = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock("@/utils/apiWrapper", () => ({ call: till.call }))

const { default: AskForAddress } = await import("../AskForAddress.vue")
const { default: CustomerBrief } = await import("../CustomerBrief.vue")

const WORDS = { title: "No address yet", note: "Ask for it.", field: "E-mail address", save: "Save", noted: "Address saved" }
const SALE = { invoice_name: "INV-1" }
const BRIEF = { customer: "CUST-1", name: "Lea", initials: "L", kind: "", short: "", last: null, since: null, figures: [], before: [], before_shown: 2, all_label: "" }

const give = async (window, email) => {
	await window.get('[data-test="address-field"]').setValue(email)
	await window.get('[data-test="ask-address"]').trigger("submit")
	await flushPromises()
}

describe("the address nobody gave", () => {
	beforeEach(() => {
		till.call.mockReset()
	})

	it("is asked in the words of the site, and written on the file of the customer of the sale", async () => {
		till.call.mockResolvedValue({ message: { email: "lea@example.ch" } })
		const window = mount(AskForAddress, { props: { words: WORDS, target: SALE } })
		expect(window.text()).toContain("No address yet")
		expect(window.get('[data-test="address-save"]').attributes("disabled")).toBeDefined()
		await give(window, " lea@example.ch ")
		expect(till.call.mock.calls).toEqual([
			["pos_next.api.email.note_customer_address", { invoice_name: "INV-1", email: "lea@example.ch" }],
		])
		expect(window.get('[data-test="address-noted"]').text()).toContain("lea@example.ch")
		expect(window.find('[data-test="ask-address"]').exists()).toBe(false)
	})

	it("says the address the file has, never one that was not written", async () => {
		till.call.mockResolvedValue({ message: { email: "first@example.ch" } })
		const window = mount(AskForAddress, { props: { words: WORDS, target: SALE } })
		await give(window, "second@example.ch")
		expect(window.get('[data-test="address-noted"]').text()).toContain("first@example.ch")
		expect(window.text()).not.toContain("second@example.ch")

		till.call.mockResolvedValue({ message: { email: "" } })
		const other = mount(AskForAddress, { props: { words: WORDS, target: SALE } })
		await give(other, "second@example.ch")
		expect(other.find('[data-test="address-noted"]').exists()).toBe(false)
		expect(other.get('[data-test="address-refused"]').text()).toBe("Not Saved")
	})

	it("keeps what was typed when the site refuses it, and says why", async () => {
		till.call.mockImplementation(async () => {
			throw Object.assign(new Error("refused"), { exc_type: "ValidationError", messages: ["lea@ is not a valid Email Address"] })
		})
		const window = mount(AskForAddress, { props: { words: WORDS, target: SALE } })
		await give(window, "lea@")
		expect(window.get('[data-test="address-refused"]').text()).toContain("lea@")
		expect(window.get('[data-test="address-field"]').element.value).toBe("lea@")
	})

	it("starts again for another customer, and an answer that comes late is not hers", async () => {
		let answer
		till.call.mockReturnValue(new Promise((resolve) => (answer = resolve)))
		const window = mount(AskForAddress, { props: { words: WORDS, target: SALE } })
		await give(window, "lea@example.ch")
		await window.setProps({ target: { invoice_name: "INV-2" } })
		answer({ message: { email: "lea@example.ch" } })
		await flushPromises()
		expect(window.find('[data-test="address-noted"]').exists()).toBe(false)
		expect(window.get('[data-test="address-field"]').element.value).toBe("")
	})

	it("is asked on the card of a customer who has none, by a till that is named", () => {
		const card = (props) => mount(CustomerBrief, { global: { mocks: { __ } }, props: { brief: { ...BRIEF, address: WORDS }, posProfile: "Till A", ...props } })
		expect(card().getComponent(AskForAddress).props("target")).toEqual({ pos_profile: "Till A", customer: "CUST-1" })
		expect(card({ compact: true }).findComponent(AskForAddress).exists()).toBe(true)
		expect(card({ posProfile: "" }).findComponent(AskForAddress).exists()).toBe(false)
		expect(card({ brief: { ...BRIEF, address: null } }).findComponent(AskForAddress).exists()).toBe(false)
	})
})
