//// Neoffice — added file (no upstream equivalent). Another variant for an appointment already taken (24.12.2026): she booked « short hair » online and comes with long hair.
// The window says what each variant lasts, when it ends and what it costs, what the chosen one runs into, and gives it; it refuses for an appointment the cart already holds.
// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (text, args = []) => (args || []).reduce((out, arg, at) => out.replace(`{${at}}`, arg), text)
})
const lane = vi.hoisted(() => ({
	variantsOf: vi.fn(),
	changeVariant: vi.fn(),
	refusal: { __v_isRef: true, value: "" },
	loadDay: vi.fn(async () => null),
}))
const cart = vi.hoisted(() => ({ appointment: null }))
vi.mock("frappe-ui", () => ({
	Dialog: { props: ["modelValue", "options"], template: '<div v-if="modelValue"><h2>{{ options.title }}</h2><slot name="body-content" /></div>' },
}))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till A", profileCurrency: "CHF" }) }))
vi.mock("@/stores/posCart", () => ({ usePOSCartStore: () => cart }))
vi.mock("@/composables/useAppointment", () => ({ useAppointment: () => lane }))
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: { isOffline: false } }))
vi.mock("@/utils/currency", () => ({ formatCurrency: (amount) => `CHF ${Number(amount).toFixed(2)}` }))

const { useAppointmentsStore } = await import("@/stores/appointments")
const { default: AppointmentVariantDialog } = await import("../AppointmentVariantDialog.vue")

const step = { booking: "BKG-2", label: "Balayage — Short hair", item_code: "BALAYAGE", starts_at: "2026-12-28 09:00:00", sales_person: "Maya", sales_person_name: "Maya", variant: { title: "Length of the hair", label: "Short hair", change: true } }
const appointment = { booking: "BKG-1", customer_name: "Mme Roch", steps: [{ booking: "BKG-1", label: "Wash" }, step] }
const offered = () => ({
	title: "Length of the hair",
	variants: [
		{ name: "short", label: "Short hair", current: true, minutes: 90, ends_at: "2026-12-28 10:30:00", price: 145, over: [], notes: [] },
		{ name: "long", label: "Long hair", current: false, minutes: 150, ends_at: "2026-12-28 11:30:00", price: 245, over: ["Runs 30 min into the appointment of 11:00."], notes: ["Already invoiced: CHF 100 to collect apart."] },
	],
})
const open = (props = {}) => mount(AppointmentVariantDialog, { props: { modelValue: true, appointment, step, ...props }, global: { mocks: { __: globalThis.__ } } })

let store
beforeEach(() => {
	setActivePinia(createPinia())
	cart.appointment = null
	lane.refusal.value = ""
	lane.variantsOf.mockReset().mockImplementation(async () => offered())
	lane.changeVariant.mockReset().mockResolvedValue({ booking: "BKG-2", label: "Long hair" })
	store = useAppointmentsStore()
	vi.spyOn(store, "refresh").mockResolvedValue()
})

describe("the window that gives an appointment another variant", () => {
	it("asks for the step it was opened on, and says of each variant how long, until when and how much", async () => {
		const wrapper = open()
		expect(wrapper.find("[data-test='variant-loading']").exists()).toBe(true)
		await flushPromises()

		expect(lane.variantsOf).toHaveBeenCalledWith("BKG-2")
		expect(wrapper.get("h2").text()).toBe("Length of the hair")
		expect(wrapper.text()).toContain("Mme Roch")
		const long = wrapper.get("[data-test='variant-1']").text()
		expect(long).toContain("Long hair")
		expect(long).toContain("2 h 30, until 11:30")
		expect(long).toContain("CHF 245.00")
		expect(wrapper.get("[data-test='variant-0']").attributes("aria-checked")).toBe("true")
		expect(wrapper.get("[data-test='variant-0']").find("[data-test='variant-current']").exists()).toBe(true)
	})

	it("offers no button for the one it already has, and says what the chosen one runs into before it is pressed", async () => {
		const wrapper = open()
		await flushPromises()
		expect(wrapper.get("[data-test='variant-confirm']").attributes("disabled")).toBeDefined()
		expect(wrapper.find("[data-test='variant-said']").exists()).toBe(false)

		await wrapper.get("[data-test='variant-1']").trigger("click")
		const said = wrapper.get("[data-test='variant-said']").text()
		expect(said).toContain("Runs 30 min into the appointment of 11:00.")
		expect(said).toContain("CHF 100 to collect apart")
		expect(wrapper.get("[data-test='variant-confirm']").attributes("disabled")).toBeUndefined()
	})

	it("gives the variant to the step, reads the agenda again and closes", async () => {
		const wrapper = open()
		await flushPromises()
		await wrapper.get("[data-test='variant-1']").trigger("click")
		await wrapper.get("[data-test='variant-confirm']").trigger("click")
		await flushPromises()

		expect(lane.changeVariant).toHaveBeenCalledWith("BKG-2", "long")
		expect(store.refresh).toHaveBeenCalled()
		expect(wrapper.emitted("update:modelValue").at(-1)).toEqual([false])
		expect(wrapper.emitted("changed")).toHaveLength(1)
	})

	it("stays open when the reservation refuses the change", async () => {
		lane.changeVariant.mockResolvedValue(null)
		const wrapper = open()
		await flushPromises()
		await wrapper.get("[data-test='variant-1']").trigger("click")
		await wrapper.get("[data-test='variant-confirm']").trigger("click")
		await flushPromises()

		expect(store.refresh).not.toHaveBeenCalled()
		expect(wrapper.emitted("update:modelValue")).toBeUndefined()
	})

	it("says why when nothing can be changed", async () => {
		lane.variantsOf.mockImplementation(async () => {
			lane.refusal.value = "This appointment has been billed at the till."
			return null
		})
		const wrapper = open()
		await flushPromises()
		expect(wrapper.get("[data-test='variant-refused']").text()).toContain("billed at the till")
		expect(wrapper.get("[data-test='variant-confirm']").attributes("disabled")).toBeDefined()
	})

	it("changes nothing under a cart that already holds the appointment", async () => {
		cart.appointment = { booking: "BKG-1" }
		const wrapper = open()
		await flushPromises()
		expect(wrapper.get("[data-test='variant-in-the-cart']").text()).toContain("Empty the cart")
		expect(lane.variantsOf).not.toHaveBeenCalled()
		expect(wrapper.get("[data-test='variant-confirm']").attributes("disabled")).toBeDefined()
	})

	it("forgets an answer that comes once it is closed", async () => {
		let answer
		lane.variantsOf.mockImplementation(
			() =>
				new Promise((resolve) => {
					answer = resolve
				}),
		)
		const wrapper = open()
		await wrapper.setProps({ modelValue: false })
		answer(offered())
		await flushPromises()
		lane.variantsOf.mockImplementation(async () => null)
		await wrapper.setProps({ modelValue: true })
		await flushPromises()
		expect(wrapper.find("[data-test='variant-1']").exists()).toBe(false)
	})
})
