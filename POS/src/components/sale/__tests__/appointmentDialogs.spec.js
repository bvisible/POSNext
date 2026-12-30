//// Neoffice — added file (no upstream equivalent). The dialogs of the gestures of a salon (NeoSalon, step 2, lot G4; product owner, 10.11.2026).
// Move: prefilled, the planning lane says whether it fits before the button is pressed, the customer is warned (box ticked). Cancel: the reason, the box ticked only for a
// customer who cancels, what she paid is said. New: the customer, the services with their options, a free slot the reservation offers, then the booking.
// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (text, args = []) => (args || []).reduce((out, arg, at) => out.replace(`{${at}}`, arg), text)
})
const lane = vi.hoisted(() => ({
	checkMove: vi.fn(async () => ({ ok: true, why: "" })),
	move: vi.fn(async () => ({ booking: "BKG-1" })),
	cancel: vi.fn(async () => ({ booking: "BKG-1", state: "cancelled", refunded: 0, to_refund: 0 })),
	services: vi.fn(async () => []),
	slots: vi.fn(async () => []),
	calendarOf: vi.fn(async () => null),
	book: vi.fn(async () => ({ booking: "BKG-9" })),
	briefOf: vi.fn(async () => null),
	sentenceOf: vi.fn(async () => ""),
	loadDay: vi.fn(async () => null),
	call: vi.fn(async () => []),
	addToCache: vi.fn(async () => undefined),
	customersOfNumber: vi.fn(async () => []),
	validNumber: true,
	toast: { showInfo: vi.fn(), showWarning: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() },
}))

vi.mock("frappe-ui", () => ({
	Dialog: { props: ["modelValue", "options"], template: '<div v-if="modelValue"><h2>{{ options.title }}</h2><slot name="body-content" /></div>' },
}))
// The window of a new appointment is the till's drawer (23.12.2026), tested by its own spec: here its three places
vi.mock("../../NeoDrawer.vue", () => ({
	default: {
		props: ["modelValue", "title", "eyebrow", "cardStays", "narrow"],
		template: '<div v-if="modelValue"><h2>{{ title }}</h2><slot /><aside data-test="drawer-card"><slot name="card-head" /><slot name="card" /></aside><footer><slot name="foot" /></footer></div>',
	},
}))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till A", profileCurrency: "CHF" }) }))
vi.mock("@/composables/useAppointment", () => ({ useAppointment: () => lane }))
vi.mock("@/composables/useToast", () => ({ useToast: () => lane.toast }))
vi.mock("@/stores/customerSearch", () => ({ useCustomerSearchStore: () => ({ addCustomerToCache: lane.addToCache }) }))
// The till's customer form is tested by its own specs: here it is a stand-in that shows what it was opened with and hands back a customer
vi.mock("../CustomerFormDialog.vue", () => ({
	default: {
		name: "CustomerFormDialog",
		props: ["modelValue", "posProfile", "initialName", "customer"],
		emits: ["update:modelValue", "customer-created"],
		template: '<div v-if="modelValue" data-test="customer-form"><span data-test="customer-form-name">{{ initialName }}</span><span data-test="customer-form-till">{{ posProfile }}</span></div>',
	},
}))
vi.mock("@/components/common/PhoneField.vue", () => ({
	default: {
		props: ["modelValue"],
		emits: ["update:modelValue"],
		methods: { check: () => lane.validNumber, focus: () => undefined },
		template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
	},
}))
vi.mock("@/utils/apiWrapper", () => ({ call: lane.call }))
// The day « today » is the 10th of November 2026 for these specs (the days of the strip that are gone are not offered, neoffice-maintenance#3160): the real clock would move them
const clock = vi.hoisted(() => ({ today: "2026-11-10" }))
vi.mock("@/utils/appointments", async (original) => ({ ...(await original()), todayOf: () => clock.today }))
const network = vi.hoisted(() => ({ isOffline: false }))
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: network }))
vi.mock("@/utils/currency", () => ({ formatCurrency: (amount) => `CHF ${Number(amount).toFixed(2)}` }))

const { useAppointmentsStore } = await import("@/stores/appointments")
const { useSetAsideStore } = await import("@/stores/setAside")
const { default: MoveAppointmentDialog } = await import("../MoveAppointmentDialog.vue")
const { default: CancelAppointmentDialog } = await import("../CancelAppointmentDialog.vue")
const { default: NewAppointmentDialog } = await import("../NewAppointmentDialog.vue")

const appointment = (extra = {}) => ({
	key: "BKG-1",
	booking: "BKG-1",
	customer: "CUST-1",
	customer_name: "Mme Roch",
	starts_at: "2026-11-10 14:00:00",
	ends_at: "2026-11-10 15:30:00",
	steps: [{ label: "Balayage", item_code: "BALAYAGE", sales_person: "Maya", sales_person_name: "Maya" }],
	paid_amount: 0,
	...extra,
})
const person = (name, extra = {}) => ({ key: name, sales_person: name, sales_person_name: name, status: "present", periods: [["09:00", "17:00"]], ...extra })
//// Neoffice — the boxes that tell the customer (TellCustomer.vue, 30.12.2026): `[["tell-sms", ticked], …]`
const ticks = (wrapper) => wrapper.findAll("input[data-test^='tell-']").map((box) => [box.attributes("data-test"), box.element.checked])

const mountWith = (component, props) => mount(component, { props, global: { mocks: { __: globalThis.__ } } })

let store
beforeEach(() => {
	clock.today = "2026-11-10"
	setActivePinia(createPinia())
	Object.values(lane).forEach((fn) => fn.mockClear?.())
	Object.values(lane.toast).forEach((fn) => fn.mockClear())
	lane.checkMove.mockResolvedValue({ ok: true, why: "" })
	lane.move.mockResolvedValue({ booking: "BKG-1" })
	lane.cancel.mockResolvedValue({ booking: "BKG-1", state: "cancelled", refunded: 0, to_refund: 0 })
	store = useAppointmentsStore()
	store.day = "2026-11-10"
	store.capabilities = { check_move: true, move: true, cancel: true, book: true }
	store.people = [person("Luc"), person("Maya"), person("Camille"), person("Sonia", { status: "on_leave" })]
	vi.spyOn(store, "refresh").mockResolvedValue()
})
afterEach(() => vi.useRealTimers())

describe("the move dialog", () => {
	const open = () => mountWith(MoveAppointmentDialog, { modelValue: true, appointment: appointment() })

	it("opens on the appointment's own person, day and hour, with the customer to be warned", () => {
		const wrapper = open()

		expect(wrapper.get("[data-test='move-person']").element.value).toBe("Maya")
		expect(wrapper.get("[data-test='move-day']").element.value).toBe("2026-11-10")
		expect(wrapper.get("[data-test='move-time']").element.value).toBe("14:00")
		expect(ticks(wrapper)).toEqual([["tell-sms", true], ["tell-email", true]])
	})

	//// Neoffice — a box for each way there is, ticked beforehand (30.12.2026): one of them may be unticked and the other left
	it("offers a box for each way that will leave, and no other", () => {
		const opened = (told_by) => ticks(mountWith(MoveAppointmentDialog, { modelValue: true, appointment: appointment({ told_by }) }))

		expect(opened({ email: false, sms: true })).toEqual([["tell-sms", true]])
		expect(opened({ email: true, sms: false })).toEqual([["tell-email", true]])
		// a site that does not say, an agenda kept from before
		expect(opened(undefined)).toEqual([["tell-sms", true], ["tell-email", true]])
	})

	it("asks for the ways left ticked", async () => {
		for (const [unticked, notify] of [["tell-email", "sms"], ["tell-sms", "email"]]) {
			lane.move.mockClear()
			const wrapper = open()
			await wrapper.get(`[data-test='${unticked}']`).setValue(false)
			await wrapper.get("[data-test='move-confirm']").trigger("click")
			await flushPromises()
			expect(lane.move.mock.calls[0][2].notify).toBe(notify)
		}
	})

	it("says to tell the customer oneself where nothing leaves, and offers no box", () => {
		const wrapper = mountWith(MoveAppointmentDialog, {
			modelValue: true,
			appointment: appointment({ noted: { name: "Daniela Rey", phone: "+41790416207", email: "" }, told_by: { email: false, sms: false } }),
		})

		expect(ticks(wrapper)).toEqual([])
		expect(wrapper.get("[data-test='tell-nothing']").text()).toContain("tell the customer yourself")
	})

	// NeoSalon B', 16.11: an appointment dropped on another person or hour in the agenda opens this window on what the drop proposes
	it("opens on the person and the hour a drop in the agenda proposes, and asks whether it fits", async () => {
		vi.useFakeTimers()
		const wrapper = mountWith(MoveAppointmentDialog, {
			modelValue: true,
			appointment: appointment(),
			proposal: { person: "Camille", day: "2026-11-10", time: "16:30" },
		})
		await vi.advanceTimersByTimeAsync(350)
		await flushPromises()

		expect(wrapper.get("[data-test='move-person']").element.value).toBe("Camille")
		expect(wrapper.get("[data-test='move-time']").element.value).toBe("16:30")
		expect(lane.checkMove).toHaveBeenCalledWith("BKG-1", "2026-11-10 16:30:00", "Camille")
	})

	//// Neoffice — past the notice the business asks of a customer (27.12.2026): the window says it, the cashier still moves the appointment
	it("says that the customer could no longer move it alone, and lets the cashier do it", async () => {
		vi.useFakeTimers()
		lane.checkMove.mockResolvedValue({ ok: true, why: "", late: "A customer moves up to 24 hours before." })
		const wrapper = mountWith(MoveAppointmentDialog, { modelValue: true, appointment: appointment(), proposal: { person: "Camille", day: "2026-11-10", time: "16:30" } })
		await vi.advanceTimersByTimeAsync(350)
		await flushPromises()
		expect(wrapper.get("[data-test='move-late']").text()).toBe("A customer moves up to 24 hours before.")

		lane.checkMove.mockResolvedValue({ ok: true, why: "" })
		await wrapper.get("[data-test='move-time']").setValue("16:45")
		await vi.advanceTimersByTimeAsync(350)
		await flushPromises()
		expect(wrapper.find("[data-test='move-late']").exists()).toBe(false)
	})

	//// Neoffice — a person may take her own time for a service (23.12.2026): the window says how long it lasts with her, before the button
	it("says how long it lasts with the person it goes to, and what it lasted when that changes", async () => {
		vi.useFakeTimers()
		lane.checkMove.mockResolvedValue({ ok: true, why: "", ends_at: "2026-11-10 18:30:00", minutes: 120 })
		const wrapper = mountWith(MoveAppointmentDialog, { modelValue: true, appointment: appointment(), proposal: { person: "Camille", day: "2026-11-10", time: "16:30" } })
		await vi.advanceTimersByTimeAsync(350)
		await flushPromises()
		expect(wrapper.get("[data-test='move-length']").text()).toBe("16:30 → 18:30 · 2 h instead of 1 h 30")

		lane.checkMove.mockResolvedValue({ ok: true, why: "", ends_at: "2026-11-10 18:00:00", minutes: 90 })
		await wrapper.get("[data-test='move-person']").setValue("Luc")
		await vi.advanceTimersByTimeAsync(350)
		await flushPromises()
		expect(wrapper.get("[data-test='move-length']").text()).toBe("16:30 → 18:00 · 1 h 30")

		lane.checkMove.mockResolvedValue({ ok: false, why: "No." })
		await wrapper.get("[data-test='move-time']").setValue("16:45")
		await vi.advanceTimersByTimeAsync(350)
		await flushPromises()
		expect(wrapper.find("[data-test='move-length']").exists()).toBe(false)
	})

	//// Neoffice — an appointment set aside and dropped on another day (23.12.2026): the site reads the cashier's right on the day it is ON, not on the one the agenda shows
	it("asks and moves an appointment of another day with its own day, and it then waits no more in the zone", async () => {
		vi.useFakeTimers()
		store.day = "2026-11-12"
		document.cookie = "user_id=luc%40salon.example"
		const aside = useSetAsideStore()
		aside.put(appointment(), "2026-11-10")
		const wrapper = mountWith(MoveAppointmentDialog, { modelValue: true, appointment: appointment(), proposal: { person: "Maya", day: "2026-11-12", time: "10:00" } })
		await vi.advanceTimersByTimeAsync(350)
		await flushPromises()
		expect(lane.checkMove).toHaveBeenCalledWith("BKG-1", "2026-11-12 10:00:00", "Maya", "2026-11-10")
		expect(wrapper.get("[data-test='move-dialog']").text()).toMatch(/2026 · 14:00 → 15:30/)
		expect(aside.has("BKG-1")).toBe(true)

		await wrapper.get("[data-test='move-confirm']").trigger("click")
		await flushPromises()
		expect(lane.move).toHaveBeenCalledWith("BKG-1", "2026-11-12 10:00:00", { salesPerson: null, notify: 1, day: "2026-11-10" })
		expect(aside.has("BKG-1")).toBe(false)
	})

	it("offers the people who work that day, and not the one who is on leave", () => {
		const options = open().findAll("[data-test='move-person'] option").map((node) => node.text())

		expect(options).toEqual(["Luc", "Maya", "Camille"])
	})

	it("asks the planning lane whether the new hour fits, a moment after the last change, and says so", async () => {
		vi.useFakeTimers()
		const wrapper = open()

		await wrapper.get("[data-test='move-time']").setValue("16:30")
		await wrapper.get("[data-test='move-person']").setValue("Camille")
		await vi.advanceTimersByTimeAsync(350)
		await flushPromises()

		expect(lane.checkMove).toHaveBeenCalledTimes(1)
		expect(lane.checkMove).toHaveBeenCalledWith("BKG-1", "2026-11-10 16:30:00", "Camille")
		expect(wrapper.get("[data-test='move-verdict']").text()).toContain("This hour is free.")
	})

	it("says why an hour is not possible and does not let it be sent", async () => {
		vi.useFakeTimers()
		lane.checkMove.mockResolvedValue({ ok: false, why: "Camille has Mme Vial at 16:00." })
		const wrapper = open()

		await wrapper.get("[data-test='move-time']").setValue("16:00")
		await vi.advanceTimersByTimeAsync(350)
		await flushPromises()

		expect(wrapper.get("[data-test='move-verdict']").text()).toContain("Camille has Mme Vial at 16:00.")
		expect(wrapper.get("[data-test='move-confirm']").attributes("disabled")).toBeDefined()
	})

	// 16.11: the till showed the general sentence and the lane's reason glued together with no space, saying the same thing twice
	it("says the lane's reason alone, without the general sentence beside it", async () => {
		vi.useFakeTimers()
		lane.checkMove.mockResolvedValue({ ok: false, why: "That time slot is no longer available." })
		const wrapper = open()

		await wrapper.get("[data-test='move-time']").setValue("16:00")
		await vi.advanceTimersByTimeAsync(350)
		await flushPromises()

		expect(wrapper.get("[data-test='move-verdict']").text()).toBe("That time slot is no longer available.")
	})

	// //// Neoffice — what the move does to the cabin (NeoSalon, cabins level 2, 16.11.2026): said before the button
	it("says the cabin it goes to when the hour takes it out of the one it is in", async () => {
		vi.useFakeTimers()
		lane.checkMove.mockResolvedValue({
			ok: true,
			why: "",
			cabin: { from: { name: "CAB-1", label: "Cabin 1", color: null }, to: { name: "CAB-2", label: "Cabin 2", color: null }, changed: true },
		})
		const wrapper = open()

		await wrapper.get("[data-test='move-time']").setValue("16:30")
		await vi.advanceTimersByTimeAsync(350)
		await flushPromises()

		expect(wrapper.get("[data-test='move-verdict']").text()).toContain("This hour is free.")
		expect(wrapper.get("[data-test='move-cabin']").text()).toBe("Cabin 2 instead of Cabin 1.")
	})

	it("names the cabin of an appointment that had none, and says nothing when the cabin is kept or the service asks for none", async () => {
		vi.useFakeTimers()
		lane.checkMove.mockResolvedValue({ ok: true, why: "", cabin: { from: null, to: { name: "CAB-2", label: "Cabin 2", color: null }, changed: true } })
		const wrapper = open()
		await wrapper.get("[data-test='move-time']").setValue("16:30")
		await vi.advanceTimersByTimeAsync(350)
		await flushPromises()
		expect(wrapper.get("[data-test='move-cabin']").text()).toBe("It goes in Cabin 2.")

		lane.checkMove.mockResolvedValue({ ok: true, why: "", cabin: { from: { name: "CAB-1", label: "Cabin 1", color: null }, to: { name: "CAB-1", label: "Cabin 1", color: null }, changed: false } })
		await wrapper.get("[data-test='move-time']").setValue("17:00")
		await vi.advanceTimersByTimeAsync(350)
		await flushPromises()
		expect(wrapper.find("[data-test='move-cabin']").exists()).toBe(false)

		lane.checkMove.mockResolvedValue({ ok: true, why: "" })
		await wrapper.get("[data-test='move-time']").setValue("17:30")
		await vi.advanceTimersByTimeAsync(350)
		await flushPromises()
		expect(wrapper.find("[data-test='move-cabin']").exists()).toBe(false)
	})

	it("does not announce a cabin for an hour that is refused", async () => {
		vi.useFakeTimers()
		lane.checkMove.mockResolvedValue({
			ok: false,
			why: "No cabin is free at that hour.",
			cabin: { from: { name: "CAB-1", label: "Cabin 1", color: null }, to: null, changed: true },
		})
		const wrapper = open()

		await wrapper.get("[data-test='move-time']").setValue("16:30")
		await vi.advanceTimersByTimeAsync(350)
		await flushPromises()

		expect(wrapper.get("[data-test='move-verdict']").text()).toBe("No cabin is free at that hour.")
		expect(wrapper.find("[data-test='move-cabin']").exists()).toBe(false)
	})

	it("says the general sentence when the lane gives no reason", async () => {
		vi.useFakeTimers()
		lane.checkMove.mockResolvedValue({ ok: false, why: "" })
		const wrapper = open()

		await wrapper.get("[data-test='move-time']").setValue("16:00")
		await vi.advanceTimersByTimeAsync(350)
		await flushPromises()

		expect(wrapper.get("[data-test='move-verdict']").text()).toBe("This hour is not possible.")
	})

	it("moves the appointment keeping the person when she did not change, reads the agenda again and closes", async () => {
		const wrapper = open()

		await wrapper.get("[data-test='move-time']").setValue("16:30")
		await wrapper.get("[data-test='move-confirm']").trigger("click")
		await flushPromises()

		expect(lane.move).toHaveBeenCalledWith("BKG-1", "2026-11-10 16:30:00", { salesPerson: null, notify: 1 })
		expect(store.refresh).toHaveBeenCalled()
		expect(wrapper.emitted("update:modelValue")[0]).toEqual([false])
		expect(wrapper.emitted("moved")).toHaveLength(1)
	})

	it("hands the appointment over to another person, and does not warn the customer when both boxes are unticked", async () => {
		const wrapper = open()

		await wrapper.get("[data-test='move-person']").setValue("Luc")
		for (const way of ["sms", "email"]) await wrapper.get(`[data-test='tell-${way}']`).setValue(false)
		await wrapper.get("[data-test='move-confirm']").trigger("click")
		await flushPromises()

		expect(lane.move).toHaveBeenCalledWith("BKG-1", "2026-11-10 14:00:00", { salesPerson: "Luc", notify: 0 })
	})

	it("stays open when the lane refuses", async () => {
		lane.move.mockResolvedValue(null)
		const wrapper = open()

		await wrapper.get("[data-test='move-confirm']").trigger("click")
		await flushPromises()

		expect(wrapper.emitted("update:modelValue")).toBeUndefined()
		expect(store.refresh).not.toHaveBeenCalled()
	})

	//// Neoffice — what the hour does to the day of whoever it goes to (23.12.2026): said, and never a refusal
	it("says a gap lost by the move, and lets it be made", async () => {
		vi.useFakeTimers()
		lane.checkMove.mockResolvedValue({ ok: true, why: "", fit: "lost", lost_minutes: 10 })
		const wrapper = mountWith(MoveAppointmentDialog, { modelValue: true, appointment: appointment() })
		await flushPromises()
		await wrapper.get("[data-test='move-time']").setValue("16:00")
		await vi.advanceTimersByTimeAsync(400)
		await flushPromises()

		expect(wrapper.get("[data-test='move-fit']").text()).toBe("It leaves 10 min nobody can book.")
		expect(wrapper.get("[data-test='move-confirm']").attributes("disabled")).toBeUndefined()
	})
})

describe("the days of the business in the move dialog", () => {
	const open = (extra = {}) => mountWith(MoveAppointmentDialog, { modelValue: true, appointment: appointment(), ...extra })
	const calendar = {
		available: true,
		days: [
			{ day: "2026-11-11", state: "closed", reason: "holiday", label: "Public holiday of the canton", periods: [] },
			{ day: "2026-11-12", state: "special", reason: "special_hours", label: null, periods: [["10:00", "14:00"]] },
		],
		absences: [
			{ sales_person: "Maya", sales_person_name: "Maya", from: "2026-11-13", to: "2026-11-14", kind: "leave", reason: "Annual leave" },
			{ sales_person: "Luc", sales_person_name: "Luc", from: "2026-11-15", to: "2026-11-15", kind: "leave", reason: null },
		],
	}

	beforeEach(() => {
		store.capabilities = { ...store.capabilities, calendar: true }
		lane.calendarOf.mockReset()
		lane.calendarOf.mockResolvedValue(calendar)
	})

	it("shows fourteen days from the appointment's own, asked once for that period", async () => {
		const wrapper = open()
		await flushPromises()

		expect(lane.calendarOf).toHaveBeenCalledWith("2026-11-10", "2026-11-23")
		const days = wrapper.findAll("[data-test^='move-day-']").map((node) => node.attributes("data-test"))
		expect(days).toHaveLength(14)
		expect(days[0]).toBe("move-day-2026-11-10")
		expect(days[13]).toBe("move-day-2026-11-23")
		expect(wrapper.get("[data-test='move-day-2026-11-10']").attributes("aria-pressed")).toBe("true")
	})

	it("cannot press a day the business is closed, and says why", async () => {
		const wrapper = open()
		await flushPromises()

		const closed = wrapper.get("[data-test='move-day-2026-11-11']")
		expect(closed.attributes("disabled")).toBeDefined()
		expect(closed.attributes("title")).toBe("Closed that day · Public holiday of the canton")
		await closed.trigger("click")
		expect(wrapper.get("[data-test='move-day']").element.value).toBe("2026-11-10")
	})

	it("marks a day with other hours and says the hours", async () => {
		const wrapper = open()
		await flushPromises()

		const special = wrapper.get("[data-test='move-day-2026-11-12']")
		expect(special.attributes("disabled")).toBeUndefined()
		// the reason is not said twice when the day has no note of its own (« Special hours · 10:00–14:00 · Special hours », neoffice-maintenance#3160)
		expect(special.attributes("title")).toBe("Special hours · 10:00–14:00")
		expect(special.classes().join(" ")).toContain("border-dashed")
	})

	it("marks the days the person of the appointment is away, and no other person's", async () => {
		const wrapper = open()
		await flushPromises()

		expect(wrapper.find("[data-test='move-away-2026-11-13']").exists()).toBe(true)
		expect(wrapper.find("[data-test='move-away-2026-11-14']").exists()).toBe(true)
		expect(wrapper.find("[data-test='move-away-2026-11-15']").exists()).toBe(false)
		expect(wrapper.get("[data-test='move-day-2026-11-13']").attributes("title")).toContain("Maya is away")
	})

	it("follows the person chosen: another person's absence is the one marked", async () => {
		const wrapper = open()
		await flushPromises()

		await wrapper.get("[data-test='move-person']").setValue("Luc")

		expect(wrapper.find("[data-test='move-away-2026-11-15']").exists()).toBe(true)
		expect(wrapper.find("[data-test='move-away-2026-11-13']").exists()).toBe(false)
	})

	it("takes the day pressed as the day of the move and asks whether it fits", async () => {
		vi.useFakeTimers()
		const wrapper = open()
		await vi.advanceTimersByTimeAsync(0)
		await flushPromises()

		await wrapper.get("[data-test='move-day-2026-11-16']").trigger("click")
		await vi.advanceTimersByTimeAsync(350)

		expect(wrapper.get("[data-test='move-day']").element.value).toBe("2026-11-16")
		expect(lane.checkMove).toHaveBeenLastCalledWith("BKG-1", "2026-11-16 14:00:00", "Maya")
	})

	it("moves a week at a time, and asks the calendar again for the days it shows", async () => {
		const wrapper = open()
		await flushPromises()

		await wrapper.get("[data-test='move-strip-next']").trigger("click")
		await flushPromises()
		expect(lane.calendarOf).toHaveBeenLastCalledWith("2026-11-17", "2026-11-30")
		expect(wrapper.findAll("[data-test^='move-day-']")[0].attributes("data-test")).toBe("move-day-2026-11-17")

		await wrapper.get("[data-test='move-strip-back']").trigger("click")
		await flushPromises()
		expect(lane.calendarOf).toHaveBeenLastCalledWith("2026-11-10", "2026-11-23")
	})

	it("keeps a note of its own on a day with other hours", async () => {
		lane.calendarOf.mockResolvedValue({ ...calendar, days: [{ day: "2026-11-12", state: "special", reason: "special_hours", label: "Late opening", periods: [["10:00", "14:00"]] }] })
		const wrapper = open()
		await flushPromises()

		expect(wrapper.get("[data-test='move-day-2026-11-12']").attributes("title")).toBe("Special hours · 10:00–14:00 · Late opening")
	})

	it("has arrows as wide as a touch target, 44 px", async () => {
		const wrapper = open()
		await flushPromises()

		for (const arrow of ["move-strip-back", "move-strip-next"]) {
			expect(wrapper.get(`[data-test='${arrow}']`).classes()).toContain("w-11")
			expect(wrapper.get(`[data-test='${arrow}']`).classes()).not.toContain("w-8")
		}
	})

	it("brings the strip to a day typed in the field when it is out of its range", async () => {
		const wrapper = open()
		await flushPromises()

		await wrapper.get("[data-test='move-day']").setValue("2026-12-20")
		await flushPromises()

		expect(lane.calendarOf).toHaveBeenLastCalledWith("2026-12-20", "2027-01-02")
	})

	it("shows no strip and asks nothing where the site has no calendar, or the calendar could not be read", async () => {
		store.capabilities = { ...store.capabilities, calendar: false }
		const without = open()
		await flushPromises()
		expect(lane.calendarOf).not.toHaveBeenCalled()
		expect(without.find("[data-test='move-strip']").exists()).toBe(false)

		store.capabilities = { ...store.capabilities, calendar: true }
		lane.calendarOf.mockResolvedValue(null)
		const unreadable = open()
		await flushPromises()
		expect(unreadable.find("[data-test='move-strip']").exists()).toBe(false)
		lane.calendarOf.mockResolvedValue({ available: false, days: [], absences: [] })
		const unavailable = open()
		await flushPromises()
		expect(unavailable.find("[data-test='move-strip']").exists()).toBe(false)
	})

	it("ignores an answer that comes after the strip moved again", async () => {
		const wrapper = open()
		await flushPromises()
		let release
		lane.calendarOf.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
		await wrapper.get("[data-test='move-strip-next']").trigger("click")
		lane.calendarOf.mockResolvedValue({ available: true, days: [{ day: "2026-11-12", state: "closed", reason: null, label: "Right window", periods: [] }], absences: [] })
		await wrapper.get("[data-test='move-strip-back']").trigger("click")
		await flushPromises()
		release({ available: true, days: [{ day: "2026-11-12", state: "closed", reason: null, label: "Stale window", periods: [] }], absences: [] })
		await flushPromises()

		expect(wrapper.findAll("[data-test^='move-day-']")[0].attributes("data-test")).toBe("move-day-2026-11-10")
		expect(wrapper.get("[data-test='move-day-2026-11-12']").attributes("title")).toContain("Right window")
		expect(wrapper.get("[data-test='move-day-2026-11-12']").attributes("title")).not.toContain("Stale")
	})
})

describe("what the move dialog says of the day chosen (neoffice-maintenance#3160)", () => {
	const open = (extra = {}) => mountWith(MoveAppointmentDialog, { modelValue: true, appointment: appointment(), ...extra })
	const calendar = {
		available: true,
		days: [
			{ day: "2026-11-11", state: "closed", reason: "closure", label: null, periods: [] },
			{ day: "2026-11-12", state: "special", reason: "special_hours", label: null, periods: [["09:00", "12:00"]] },
			{ day: "2026-11-13", state: "closed", reason: "holiday", label: null, periods: [] },
			{ day: "2026-11-14", state: "closed", reason: "weekly_off", label: null, periods: [] },
		],
		absences: [],
	}
	const choose = async (wrapper, dayText, timeText) => {
		await wrapper.get("[data-test='move-day']").setValue(dayText)
		if (timeText) await wrapper.get("[data-test='move-time']").setValue(timeText)
		await flushPromises()
	}

	beforeEach(() => {
		store.capabilities = { ...store.capabilities, calendar: true }
		lane.calendarOf.mockReset()
		lane.calendarOf.mockResolvedValue(calendar)
		// the lane's own phrase when it refuses: the one that said nothing of the reason
		lane.checkMove.mockResolvedValue({ ok: false, why: "That time slot is no longer available." })
	})

	it("says a closed day is closed, and why, not the lane's phrase, and the button cannot be pressed", async () => {
		vi.useFakeTimers()
		const wrapper = open()
		await vi.advanceTimersByTimeAsync(0)
		await flushPromises()

		await wrapper.get("[data-test='move-day']").setValue("2026-11-11")
		await vi.advanceTimersByTimeAsync(400)
		await flushPromises()

		expect(wrapper.get("[data-test='move-verdict']").text()).toBe("Closed that day · Closure")
		expect(wrapper.get("[data-test='move-confirm']").attributes("disabled")).toBeDefined()
	})

	it("says it for a public holiday and for a weekly day off", async () => {
		const wrapper = open()
		await flushPromises()

		await choose(wrapper, "2026-11-13")
		expect(wrapper.get("[data-test='move-verdict']").text()).toBe("Closed that day · Public holiday")
		await choose(wrapper, "2026-11-14")
		expect(wrapper.get("[data-test='move-verdict']").text()).toBe("Closed that day · Weekly day off")
	})

	it("says the other hours of the day when the hour chosen is outside them, and says nothing of them when it is inside", async () => {
		vi.useFakeTimers()
		lane.checkMove.mockResolvedValue({ ok: true, why: "" })
		const wrapper = open()
		await vi.advanceTimersByTimeAsync(0)
		await flushPromises()

		await wrapper.get("[data-test='move-day']").setValue("2026-11-12")
		await wrapper.get("[data-test='move-time']").setValue("14:00")
		await vi.advanceTimersByTimeAsync(400)
		await flushPromises()
		expect(wrapper.get("[data-test='move-verdict']").text()).toBe("Special hours · 09:00–12:00")
		expect(wrapper.get("[data-test='move-confirm']").attributes("disabled")).toBeDefined()

		await wrapper.get("[data-test='move-time']").setValue("10:30")
		await vi.advanceTimersByTimeAsync(400)
		await flushPromises()
		expect(wrapper.get("[data-test='move-verdict']").text()).toBe("This hour is free.")
		expect(wrapper.get("[data-test='move-confirm']").attributes("disabled")).toBeUndefined()
	})

	it("leaves the lane's own words to an open day it refuses", async () => {
		vi.useFakeTimers()
		const wrapper = open()
		await vi.advanceTimersByTimeAsync(0)
		await flushPromises()

		await wrapper.get("[data-test='move-time']").setValue("16:00")
		await vi.advanceTimersByTimeAsync(400)
		await flushPromises()

		expect(wrapper.get("[data-test='move-verdict']").text()).toBe("That time slot is no longer available.")
	})

	it("keeps a closed day typed in the field struck and ringed, not plain black", async () => {
		const wrapper = open()
		await flushPromises()

		await choose(wrapper, "2026-11-11")

		const chosen = wrapper.get("[data-test='move-day-2026-11-11']")
		expect(chosen.attributes("aria-pressed")).toBe("true")
		expect(chosen.classes()).toContain("line-through")
		expect(chosen.classes()).toContain("ring-red-600")
		const open_ = wrapper.get("[data-test='move-day-2026-11-15']")
		expect(open_.classes()).not.toContain("line-through")
	})

	it("does not offer the days already gone: greyed, cannot be pressed, and says it", async () => {
		clock.today = "2026-11-12"
		const wrapper = open()
		await flushPromises()

		for (const gone of ["2026-11-10", "2026-11-11"]) {
			const button = wrapper.get(`[data-test='move-day-${gone}']`)
			expect(button.attributes("disabled")).toBeDefined()
			expect(button.attributes("title")).toContain("Past day")
		}
		const today = wrapper.get("[data-test='move-day-2026-11-12']")
		expect(today.attributes("disabled")).toBeUndefined()
		expect(today.attributes("title") || "").not.toContain("Past day")
		await wrapper.get("[data-test='move-day-2026-11-11']").trigger("click")
		expect(wrapper.get("[data-test='move-day']").element.value).toBe("2026-11-10")
		await wrapper.get("[data-test='move-day-2026-11-15']").trigger("click")
		expect(wrapper.get("[data-test='move-day']").element.value).toBe("2026-11-15")
	})
})

describe("the strip goes to the day chosen (neoffice-maintenance#3160)", () => {
	const open = () => mountWith(MoveAppointmentDialog, { modelValue: true, appointment: appointment(), attachTo: document.body })
	const prototype = HTMLElement.prototype
	let scrolled
	let scrollLeft

	beforeEach(() => {
		store.capabilities = { ...store.capabilities, calendar: true }
		lane.calendarOf.mockReset()
		lane.calendarOf.mockResolvedValue({ available: true, days: [], absences: [] })
		scrolled = vi.fn()
		scrollLeft = 0
		// jsdom lays nothing out: a box 300 px wide, days 48 px wide and 52 px apart, the first one of the strip at 0
		Object.defineProperty(prototype, "offsetLeft", {
			configurable: true,
			get() {
				return /^move-day-\d{4}-\d{2}-\d{2}$/.test(this.dataset?.test || "") ? Array.from(this.parentElement.children).indexOf(this) * 52 : 0
			},
		})
		Object.defineProperty(prototype, "offsetWidth", { configurable: true, get: () => 48 })
		Object.defineProperty(prototype, "clientWidth", { configurable: true, get: () => 300 })
		Object.defineProperty(prototype, "scrollLeft", { configurable: true, get: () => scrollLeft, set(value) { scrollLeft = value } })
		prototype.scrollTo = scrolled
	})
	afterEach(() => {
		for (const name of ["offsetLeft", "offsetWidth", "clientWidth", "scrollLeft", "scrollTo"]) Reflect.deleteProperty(prototype, name)
		document.body.innerHTML = ""
	})

	it("brings a day typed in the field into view when it is in the strip but out of sight", async () => {
		const wrapper = open()
		await flushPromises()
		scrolled.mockClear()

		await wrapper.get("[data-test='move-day']").setValue("2026-11-20")
		await flushPromises()

		// the 20th is the eleventh day of a strip that starts on the 10th: 10 * 52 = 520, centred in a box of 300 (520 - (300 - 48) / 2)
		expect(scrolled).toHaveBeenLastCalledWith({ left: 520 - 126 })
	})

	it("does not move a strip whose chosen day is already in view", async () => {
		const wrapper = open()
		await flushPromises()
		scrolled.mockClear()

		await wrapper.get("[data-test='move-day-2026-11-11']").trigger("click")
		await flushPromises()

		expect(wrapper.get("[data-test='move-day']").element.value).toBe("2026-11-11")
		expect(scrolled).not.toHaveBeenCalled()
	})

	it("shows the day typed far away at the start of the strip it is read again from, whatever the strip was scrolled to", async () => {
		const wrapper = open()
		await flushPromises()
		scrollLeft = 400
		scrolled.mockClear()

		await wrapper.get("[data-test='move-day']").setValue("2026-12-20")
		await flushPromises()

		// the strip starts on the day chosen, now at 0: out of the box that was scrolled to [400, 700]
		expect(scrolled).toHaveBeenLastCalledWith({ left: 0 })
	})

	it("an arrow shows the first day of the week it moves to, not where the strip was scrolled", async () => {
		const wrapper = open()
		await flushPromises()
		scrollLeft = 400
		scrolled.mockClear()

		await wrapper.get("[data-test='move-strip-next']").trigger("click")
		await flushPromises()

		expect(scrolled).toHaveBeenCalledWith({ left: 0 })
	})
})

describe("the cancel dialog", () => {
	const open = (extra = {}) => mountWith(CancelAppointmentDialog, { modelValue: true, appointment: appointment(extra) })

	it("opens on a customer who cancels, to be warned", () => {
		const wrapper = open()

		expect(wrapper.get("[data-test='cancel-cancelled']").element.checked).toBe(true)
		expect(ticks(wrapper)).toEqual([["tell-sms", true], ["tell-email", true]])
		expect(wrapper.get("[data-test='cancel-confirm']").text()).toBe("Cancel the appointment")
	})

	it("says to tell the customer oneself where nothing leaves, and offers no box", async () => {
		const wrapper = open({ told_by: { email: false, sms: false } })

		expect(ticks(wrapper)).toEqual([])
		expect(wrapper.get("[data-test='tell-nothing']").text()).toContain("tell the customer yourself")
		// an absence has its own words
		await wrapper.get("[data-test='cancel-no_show']").setValue(true)
		expect(wrapper.find("[data-test='tell-nothing']").exists()).toBe(false)
		expect(wrapper.find("[data-test='cancel-no-message']").exists()).toBe(true)
	})

	it("does not warn a customer who did not come, and marks the customer absent", async () => {
		const wrapper = open()

		await wrapper.get("[data-test='cancel-no_show']").setValue(true)

		expect(ticks(wrapper)).toEqual([])
		expect(wrapper.get("[data-test='cancel-no-message']").text()).toBe("No message is sent for an absence.")
		expect(wrapper.text()).not.toContain("The slot is free again")
		expect(wrapper.get("[data-test='cancel-confirm']").text()).toBe("Mark absent")
		await wrapper.get("[data-test='cancel-confirm']").trigger("click")
		await flushPromises()
		expect(lane.cancel).toHaveBeenCalledWith("BKG-1", { reason: "no_show", notify: 0 })
	})

	//// Neoffice — past the notice the business asks of a customer (27.12.2026): said for a customer who cancels, not for one who did not come
	it("says that the customer could no longer cancel alone, and lets the cashier do it", async () => {
		const wrapper = open({ late: "A customer cancels up to 24 hours before." })
		expect(wrapper.get("[data-test='cancel-late']").text()).toBe("A customer cancels up to 24 hours before.")
		expect(wrapper.get("[data-test='cancel-confirm']").element.disabled).toBe(false)

		await wrapper.get("[data-test='cancel-no_show']").setValue(true)
		expect(wrapper.find("[data-test='cancel-late']").exists()).toBe(false)
		expect(open().find("[data-test='cancel-late']").exists()).toBe(false)
	})

	//// Neoffice — a card vouches for the appointment (28.12.2026)
	describe("with a card kept for the appointment", () => {
		const card = { label: "Visa •••• 4242", percent: 50, accepted_on: "3 January 2027", absent: 102.5, cancel: 0 }

		it("says the amount, the card and the rule before anything is pressed, and charges once", async () => {
			let answer
			lane.cancel.mockReturnValue(new Promise((done) => { answer = done }))
			const wrapper = open({ card })
			await wrapper.get("[data-test='cancel-no_show']").setValue(true)

			const said = wrapper.get("[data-test='cancel-card']").text()
			for (const part of ["50 %", "Visa •••• 4242", "CHF 102.50", "3 January 2027"]) expect(said).toContain(part)
			expect(wrapper.find("[data-test='cancel-confirm']").exists()).toBe(false)
			expect(wrapper.get("[data-test='cancel-no-message']").text()).toContain("receives a receipt")
			expect(lane.cancel).not.toHaveBeenCalled()

			await wrapper.get("[data-test='cancel-charge']").trigger("click")
			await wrapper.get("[data-test='cancel-charge']").trigger("click")
			await wrapper.get("[data-test='cancel-free']").trigger("click")
			expect(lane.cancel.mock.calls).toEqual([["BKG-1", { reason: "no_show", notify: 0, charge: true }]])
			answer({ booking: "BKG-1", state: "absent", card: "CHF 102.50 charged to Visa •••• 4242.", charged: "Paid" })
			await flushPromises()
			expect(lane.toast.showInfo).toHaveBeenCalledWith("CHF 102.50 charged to Visa •••• 4242.")
		})

		it("marks the customer absent and charges nothing when asked to", async () => {
			lane.cancel.mockResolvedValue({ booking: "BKG-1", state: "absent" })
			const wrapper = open({ card })
			await wrapper.get("[data-test='cancel-no_show']").setValue(true)
			await wrapper.get("[data-test='cancel-free']").trigger("click")
			await flushPromises()
			expect(lane.cancel).toHaveBeenCalledWith("BKG-1", { reason: "no_show", notify: 0, charge: false })
			expect(wrapper.emitted("cancelled")).toHaveLength(1)
		})

		it("says a refusal of the bank as a warning", async () => {
			const refused = "CHF 102.50 refused by the bank: the customer received a link to pay."
			lane.cancel.mockResolvedValue({ booking: "BKG-1", state: "absent", card: refused, charged: "Refused" })
			const wrapper = open({ card })
			await wrapper.get("[data-test='cancel-no_show']").setValue(true)
			await wrapper.get("[data-test='cancel-charge']").trigger("click")
			await flushPromises()
			expect(lane.toast.showWarning).toHaveBeenCalledWith(refused)
		})

		it("offers no absence before the hour of the appointment, and offers it once it has come", async () => {
			const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 19).replace("T", " ")
			const early = open({ card: { ...card, begun: false }, starts_at: tomorrow })
			expect(early.find("[data-test='cancel-no_show']").exists()).toBe(false)
			expect(early.get("[data-test='cancel-confirm']").text()).toBe("Cancel the appointment")
			// Read in the morning, opened after the hour: the agenda on screen says what was true then
			const later = open({ card: { ...card, begun: false }, starts_at: "2026-01-05 09:00:00" })
			expect(later.find("[data-test='cancel-no_show']").exists()).toBe(true)
			// No card: nothing changes
			expect(open({ starts_at: tomorrow }).find("[data-test='cancel-no_show']").exists()).toBe(true)
		})

		it("speaks of no charge for a customer who cancels in time, and of one when it is too late", () => {
			expect(open({ card }).find("[data-test='cancel-card']").exists()).toBe(false)
			expect(open({ card }).get("[data-test='cancel-confirm']").text()).toBe("Cancel the appointment")
			const late = open({ card: { ...card, cancel: 102.5 } })
			expect(late.get("[data-test='cancel-charge']").text()).toBe("Charge CHF 102.50")
			expect(late.get("[data-test='cancel-free']").text()).toBe("Cancel without charging")
		})
	})

	it("says what was paid online and that it is refunded automatically", () => {
		const wrapper = open({ paid_amount: 40 })

		expect(wrapper.get("[data-test='cancel-refund']").text()).toContain("CHF 40.00 was paid online.")
		expect(wrapper.get("[data-test='cancel-refund']").text()).toContain("refunded automatically, by the same means of payment")
		expect(open().find("[data-test='cancel-refund']").exists()).toBe(false)
	})

	it("says before marking the customer absent what the absence keeps and what is refunded by the same means of payment", async () => {
		const wrapper = open({ paid_amount: 40, absent_kept: 16, absent_refund: 24 })

		await wrapper.get("[data-test='cancel-no_show']").setValue(true)

		const said = wrapper.get("[data-test='cancel-refund']").text()
		expect(said).toContain("CHF 40.00 was paid online.")
		expect(said).toContain("CHF 16.00 is kept for the absence and CHF 24.00 is refunded by the same means of payment")
		expect(said).not.toContain("refunded automatically, by the same means of payment")
	})

	it("says that an absence the scale keeps whole gives nothing back", async () => {
		const wrapper = open({ paid_amount: 40, absent_kept: 40, absent_refund: 0 })

		await wrapper.get("[data-test='cancel-no_show']").setValue(true)

		expect(wrapper.get("[data-test='cancel-refund']").text()).toContain("all of it is kept for the absence: nothing goes back")
	})

	it("names no amount for an absence when the reservation app does not say what it keeps", async () => {
		const wrapper = open({ paid_amount: 40 })

		await wrapper.get("[data-test='cancel-no_show']").setValue(true)

		const said = wrapper.get("[data-test='cancel-refund']").text()
		expect(said).toContain("what the scale asks for an absence is kept and the rest is refunded by the same means of payment")
		expect(said).not.toContain("nothing goes back")
	})

	it("says what a late cancellation keeps and what is refunded by the same means of payment", () => {
		const wrapper = open({ paid_amount: 32.5, cancel_kept: 26, cancel_refund: 6.5 })

		const said = wrapper.get("[data-test='cancel-refund']").text()
		expect(said).toContain("CHF 26.00 is kept by the cancellation scale and CHF 6.50 is refunded by the same means of payment")
		expect(said).not.toContain("refunded automatically, by the same means of payment")
	})

	it("says that a cancellation whose scale keeps it all gives nothing back, and that one keeping nothing is refunded", () => {
		expect(open({ paid_amount: 32.5, cancel_kept: 32.5, cancel_refund: 0 }).get("[data-test='cancel-refund']").text()).toContain(
			"all of it is kept by the cancellation scale: nothing goes back",
		)
		expect(open({ paid_amount: 32.5, cancel_kept: 0, cancel_refund: 32.5 }).get("[data-test='cancel-refund']").text()).toContain(
			"refunded automatically, by the same means of payment",
		)
	})

	it("cancels, says what was refunded and what is still to give back, reads the agenda again and closes", async () => {
		lane.cancel.mockResolvedValue({ booking: "BKG-1", state: "cancelled", refunded: 30, to_refund: 10 })
		const wrapper = open({ paid_amount: 40 })

		await wrapper.get("[data-test='cancel-confirm']").trigger("click")
		await flushPromises()

		expect(lane.cancel).toHaveBeenCalledWith("BKG-1", { reason: "cancelled", notify: 1 })
		expect(lane.toast.showInfo).toHaveBeenCalledWith("CHF 30.00 refunded to the customer.")
		expect(lane.toast.showWarning).toHaveBeenCalledWith("CHF 10.00 is still to be refunded to the customer.")
		expect(store.refresh).toHaveBeenCalled()
		expect(wrapper.emitted("cancelled")).toHaveLength(1)
	})

	it("says why the money stayed, or why nothing goes back, in the words of the reservation", async () => {
		const refused = "The card did not accept the refund: CHF 67.00 is to be given back by hand."
		const unpaid = "This invoice is not paid: there is nothing to give back."
		for (const [to_refund, refund_notice, said] of [
			[67, refused, "showWarning"],
			[0, unpaid, "showInfo"],
		]) {
			lane.toast.showInfo.mockClear()
			lane.toast.showWarning.mockClear()
			lane.cancel.mockResolvedValue({ booking: "BKG-1", state: "cancelled", refunded: 0, to_refund, refund_notice })
			const wrapper = open({ paid_amount: 67 })
			await wrapper.get("[data-test='cancel-confirm']").trigger("click")
			await flushPromises()
			expect([...lane.toast.showInfo.mock.calls, ...lane.toast.showWarning.mock.calls]).toEqual([[refund_notice]])
			expect(lane.toast[said]).toHaveBeenCalledTimes(1)
		}
	})

	it("keeps the appointment when asked to", async () => {
		const wrapper = open()

		await wrapper.get("[data-test='cancel-keep']").trigger("click")

		expect(wrapper.emitted("update:modelValue")[0]).toEqual([false])
		expect(lane.cancel).not.toHaveBeenCalled()
	})
})

describe("the new appointment dialog", () => {
	const services = [
		{
			item_code: "COUPE",
			label: "Coupe femme",
			price: 65,
			options: [{ group: "Length", required: false, choices: [{ item: "OPT-MID", label: "Mid", price_delta: 15 }, { item: "OPT-LONG", label: "Long", price_delta: 25 }] }],
			people: [{ sales_person: "Luc" }, { sales_person: "Maya" }],
		},
		{ item_code: "BRUSHING", label: "Brushing", price: 45, options: [], people: [{ sales_person: "Maya" }] },
	]
	const open = (start = { person: person("Luc"), from: 15 * 60 + 30 }) => mountWith(NewAppointmentDialog, { modelValue: true, start })

	beforeEach(() => {
		lane.services.mockResolvedValue(services)
		lane.slots.mockResolvedValue([
			{ starts_at: "2026-11-10 15:30:00", sales_person: "Luc", sales_person_name: "Luc" },
			{ starts_at: "2026-11-10 17:00:00", sales_person: "Maya", sales_person_name: "Maya" },
		])
		lane.call.mockResolvedValue({ message: [{ name: "CUST-2", customer_name: "Mme Perret", mobile_no: "079 000 33 44" }] })
		lane.briefOf.mockResolvedValue(null)
		lane.sentenceOf.mockResolvedValue("")
	})

	it("lists what can be booked and starts on the person of the free hour pressed", async () => {
		const wrapper = open()
		await flushPromises()

		expect(wrapper.findAll("[data-test^='new-service-']").map((node) => node.attributes("data-test"))).toEqual(["new-service-COUPE", "new-service-BRUSHING"])
		expect(lane.services).toHaveBeenCalledTimes(1)
		expect(wrapper.get("[data-test='new-day']").element.value).toBe("2026-11-10")
	})

	//// Neoffice — what the customer has already done and bought, beside her appointment (23.12.2026)
	describe("shows what the customer has already done and bought", () => {
		const BRIEF = {
			customer: "CUST-2",
			name: "Mme Perret",
			initials: "MP",
			kind: "14 visits since May 2025",
			short: "14 visits, every 6 weeks",
			last: { title: "Last time", ago: "5 weeks ago", when: "14 Nov. with Maya", amount: "CHF 247.00", services: ["Colour"], products: ["Shampoo 250 ml"] },
			since: { title: "Bought since", items: [] },
			figures: [{ key: "due", label: "To pay", value: "CHF 40.00", tone: "warning" }],
			before: ["October", "August", "July"].map((when) => ({ when, who: "Maya", services: "Cut", products: "" })),
			before_shown: 2,
			all_label: "See the 14 visits",
			again: { items: ["BRUSHING", "COUPE"], label: "Brushing, Coupe femme" },
			allergy: { title: "Allergy test to do again", note: "", for: ["COUPE"] },
			sentence: true,
		}
		const choose = async (wrapper) => {
			vi.useFakeTimers()
			await flushPromises()
			await wrapper.get("[data-test='new-customer-search']").setValue("Perr")
			await vi.advanceTimersByTimeAsync(300)
			await flushPromises()
			await wrapper.get("[data-test='new-customer-CUST-2']").trigger("click")
			await flushPromises()
		}
		const card = (wrapper) => wrapper.get("[data-test='drawer-card']")

		it("draws her card at the right as soon as she is chosen, and the sentence fills its place when it comes", async () => {
			lane.briefOf.mockResolvedValue(BRIEF)
			let say
			lane.sentenceOf.mockReturnValue(new Promise((resolve) => (say = resolve)))
			const wrapper = open()
			expect(card(wrapper).text()).toBe("What will be created")
			await choose(wrapper)

			expect(lane.briefOf).toHaveBeenCalledWith("CUST-2")
			for (const said of ["14 visits since May 2025", "14 Nov. with Maya", "CHF 247.00", "Shampoo 250 ml", "October", "August"]) expect(card(wrapper).text()).toContain(said)
			expect(card(wrapper).text()).not.toContain("July")
			await card(wrapper).get("[data-test='brief-all']").trigger("click")
			expect(card(wrapper).text()).toContain("July")

			expect(wrapper.find("[data-test='customer-sentence-waiting']").exists()).toBe(true)
			say("She comes every six weeks.")
			await flushPromises()
			expect(wrapper.find("[data-test='customer-sentence-waiting']").exists()).toBe(false)
			expect(wrapper.get("[data-test='customer-sentence']").text()).toBe("She comes every six weeks.")
		})

		it("chooses the services of the last time in one press, and says the allergy test once a service asks for it", async () => {
			lane.briefOf.mockResolvedValue(BRIEF)
			const wrapper = open()
			await choose(wrapper)
			expect(card(wrapper).find("[data-test='brief-allergy']").exists()).toBe(false)

			await wrapper.get("[data-test='new-as-last-time']").trigger("click")
			await flushPromises()

			expect(lane.slots.mock.lastCall[1].map((item) => item.item_code)).toEqual(["BRUSHING", "COUPE"])
			expect(wrapper.find("[data-test='new-as-last-time']").exists()).toBe(false)
			expect(card(wrapper).get("[data-test='brief-allergy']").text()).toContain("Allergy test to do again")
			expect(wrapper.get("[data-test='new-recap']").text()).toContain("CHF 110.00")
		})

		it("does not leave to another customer the services « As last time » chose, and keeps the ones chosen by hand", async () => {
			lane.briefOf.mockResolvedValue(BRIEF)
			const wrapper = open()
			await choose(wrapper)
			await wrapper.get("[data-test='new-as-last-time']").trigger("click")
			await wrapper.get("[data-test='new-customer-change']").trigger("click")
			await flushPromises()
			expect(wrapper.get("[data-test='new-recap']").text()).not.toContain("CHF")

			await wrapper.get("[data-test='new-customer-search']").setValue("")
			await choose(wrapper)
			await wrapper.get("[data-test='new-as-last-time']").trigger("click")
			await wrapper.get("[data-test='new-service-BRUSHING']").trigger("click")
			await wrapper.get("[data-test='new-customer-change']").trigger("click")
			await flushPromises()
			expect(lane.slots.mock.lastCall[1].map((item) => item.item_code)).toEqual(["COUPE"])
			expect(wrapper.get("[data-test='new-recap']").text()).toContain("CHF")
		})

		it("offers no « As last time » when the till no longer books one of them", async () => {
			lane.briefOf.mockResolvedValue({ ...BRIEF, again: { items: ["COUPE", "GONE"], label: "" } })
			const wrapper = open()
			await choose(wrapper)

			expect(wrapper.find("[data-test='new-as-last-time']").exists()).toBe(false)
		})

		it("says nothing where the site says nothing, and nothing of a customer changed meanwhile", async () => {
			const wrapper = open()
			await choose(wrapper)
			expect(wrapper.find("[data-test='customer-brief']").exists()).toBe(false)
			expect(lane.sentenceOf).not.toHaveBeenCalled()

			let answer
			lane.briefOf.mockReturnValue(new Promise((resolve) => (answer = resolve)))
			const other = open()
			await choose(other)
			await other.findAll("button").find((node) => node.text() === "Change").trigger("click")
			answer(BRIEF)
			await flushPromises()
			expect(other.find("[data-test='customer-brief']").exists()).toBe(false)
		})

		//// Neoffice — short and long hair (23.12.2026): the length depends on the answer, so it is asked before the hours; « As last time » answers what she had
		describe("a service sold in several variants", () => {
			const lengths = { group: "Hair length", required: true, choices: [{ item: "CUT-SHORT", label: "Short", price_delta: 0, duration_minutes: 30 }, { item: "CUT-LONG", label: "Long", price_delta: 20, duration_minutes: 75 }] }
			beforeEach(() => lane.services.mockResolvedValue([{ ...services[0], options: [lengths] }, services[1]]))

			it("asks which one before the hours, says how long each takes, and books the one chosen", async () => {
				const wrapper = open()
				await flushPromises()
				await wrapper.get("[data-test='new-service-COUPE']").trigger("click")
				await flushPromises()

				expect(wrapper.get("[data-test='new-unanswered']").text()).toBe("Choose first: Hair length.")
				expect(lane.slots).not.toHaveBeenCalled()
				expect(wrapper.get("[data-test='new-recap']").text()).not.toContain("CHF")
				expect(wrapper.get("[data-test='new-option-COUPE-Long']").text()).toContain("1 h 15")

				await wrapper.get("[data-test='new-option-COUPE-Long']").trigger("click")
				await flushPromises()
				expect(lane.slots.mock.lastCall[1]).toEqual([{ item_code: "COUPE", options: JSON.stringify([{ item: "CUT-LONG" }]) }])
				expect(wrapper.find("[data-test='new-unanswered']").exists()).toBe(false)
				expect(wrapper.get("[data-test='new-recap']").text()).toContain("Coupe femme (Long)")
				expect(wrapper.get("[data-test='new-total']").text()).toBe("CHF 85.00")
			})

			it("answers it as last time, and asks when the one she had is no longer offered", async () => {
				lane.briefOf.mockResolvedValue({ ...BRIEF, again: { ...BRIEF.again, variants: { COUPE: "CUT-LONG" }, gone: [] } })
				const wrapper = open()
				await choose(wrapper)
				await wrapper.get("[data-test='new-as-last-time']").trigger("click")
				await flushPromises()
				expect(lane.slots.mock.lastCall[1][1]).toEqual({ item_code: "COUPE", options: JSON.stringify([{ item: "CUT-LONG" }]) })

				lane.slots.mockClear()
				lane.briefOf.mockResolvedValue({ ...BRIEF, again: { ...BRIEF.again, variants: {}, gone: ["Very long"] } })
				const other = open()
				await choose(other)
				await other.get("[data-test='new-as-last-time']").trigger("click")
				await flushPromises()
				expect(other.get("[data-test='new-unanswered']").text()).toBe("« Very long » is no longer offered: choose another one.")
				expect(lane.slots).not.toHaveBeenCalled()
			})

			//// Neoffice — a senior asks a price of her own, for long hair too: on sale at 90, she costs 148 and 188, and the window said 160 (25.12.2026)
			describe("given by somebody who asks a price of her own", () => {
				const hers = (price) => [{ sales_person: "Maya", price }]
				const priced = {
					...services[0],
					price: 90,
					people: [{ sales_person: "Luc", price: 90 }, { sales_person: "Maya", price: 148 }],
					options: [
						{ group: "Hair length", required: true, choices: [{ item: "CUT-SHORT", label: "Short", price_delta: 0, price: 90, people: hers(148) }, { item: "CUT-LONG", label: "Long", price_delta: 70, price: 160, people: hers(188) }] },
						{ group: "Care", required: false, choices: [{ item: "MASK", label: "Mask", price_delta: 20, price: null, people: [] }] },
					],
				}
				const said = (wrapper) => ({
					service: wrapper.get("[data-test='new-service-COUPE']").text(),
					long: wrapper.get("[data-test='new-option-COUPE-Long']").text(),
					total: wrapper.get("[data-test='new-total']").text(),
				})
				const press = async (wrapper, ...names) => {
					for (const name of names) await wrapper.get(`[data-test='new-${name}']`).trigger("click")
					await flushPromises()
				}
				beforeEach(() => lane.services.mockResolvedValue([priced]))

				it("says her price once she is chosen, and the option on top of it", async () => {
					const wrapper = open({ person: person("Luc"), from: null })
					await flushPromises()
					await press(wrapper, "service-COUPE", "option-COUPE-Long")
					expect(said(wrapper)).toEqual({ service: "Coupe femme CHF 90.00", long: "Long+70", total: "CHF 160.00" })

					await press(wrapper, "person-Maya")
					expect(said(wrapper)).toEqual({ service: "Coupe femme CHF 148.00", long: "Long+40", total: "CHF 188.00" })
					await press(wrapper, "option-COUPE-Mask")
					expect(said(wrapper).total).toBe("CHF 208.00")
				})

				it("says it with whoever is free too, once the hour is hers: the appointment is taken with her", async () => {
					const wrapper = open({ person: null, from: null })
					await flushPromises()
					await press(wrapper, "service-COUPE", "option-COUPE-Long")
					expect(said(wrapper).total).toBe("CHF 160.00")

					await press(wrapper, "slot-17:00")
					expect(said(wrapper).total).toBe("CHF 188.00")
					await press(wrapper, "slot-15:30")
					expect(said(wrapper).total).toBe("CHF 160.00")
				})

				it("says what a customer with a discount of her own pays at the hour chosen", async () => {
					lane.slots.mockResolvedValue([
						{ starts_at: "2026-11-10 15:30:00", sales_person: "Luc", costs: { total: 144, why: "10 %" } },
						{ starts_at: "2026-11-10 17:00:00", sales_person: "Maya", costs: { total: 169.2, why: "10 %" } },
					])
					const wrapper = open({ person: null, from: null })
					await flushPromises()
					await press(wrapper, "service-COUPE", "option-COUPE-Long")
					expect(said(wrapper).total).toBe("CHF 144.00")
					await press(wrapper, "slot-17:00")
					expect(said(wrapper).total).toBe("CHF 169.20")
				})
			})
		})

		//// Neoffice — « with her, 15 minutes more », « always 10 % » (23.12.2026): counted in the hours and in the total, and the reason is said
		it("counts what holds for her at every appointment, says why, and forgets it with her", async () => {
			lane.briefOf.mockResolvedValue({ ...BRIEF, particulars: { more_minutes: 15, discount_percentage: 10 } })
			lane.slots.mockResolvedValue([{ starts_at: "2026-11-10 15:30:00", ends_at: "2026-11-10 16:45:00", sales_person: "Luc", more_minutes: 15 }])
			const wrapper = open()
			await choose(wrapper)
			await wrapper.get("[data-test='new-service-BRUSHING']").trigger("click")
			await flushPromises()

			expect(lane.slots.mock.lastCall[3]).toBe("CUST-2")
			expect(wrapper.get("[data-test='new-total']").text()).toBe("CHF 40.50")
			expect(wrapper.get("[data-test='new-why']").text()).toBe("15 min more for this customer · 10 % off, as always")
			expect(wrapper.get("[data-test='new-recap']").text()).toContain("15:30 → 16:45")

			//// Neoffice — a stronger offer of the house, or her discount on an option: the reservation says what her invoice will ask, and why (24.12.2026)
			lane.slots.mockResolvedValue([
				{ starts_at: "2026-11-10 15:30:00", ends_at: "2026-11-10 16:45:00", sales_person: "Luc", more_minutes: 15, costs: { total: 36, why: "Autumn: more than the usual 10 % off" } },
			])
			await wrapper.get("[data-test='new-service-BRUSHING']").trigger("click")
			await wrapper.get("[data-test='new-service-BRUSHING']").trigger("click")
			await flushPromises()
			expect(wrapper.get("[data-test='new-total']").text()).toBe("CHF 36.00")
			expect(wrapper.get("[data-test='new-why']").text()).toBe("15 min more for this customer · Autumn: more than the usual 10 % off")

			lane.slots.mockResolvedValue([{ starts_at: "2026-11-10 15:30:00", sales_person: "Luc", more_minutes: 0 }])
			await wrapper.get("[data-test='new-customer-change']").trigger("click")
			await flushPromises()
			expect(wrapper.find("[data-test='new-why']").exists()).toBe(false)
			expect(wrapper.get("[data-test='new-total']").text()).toBe("CHF 45.00")
		})

		it("lists the services by family once the site sells them under several", async () => {
			lane.services.mockResolvedValue([
				{ ...services[1], category: "Styling", category_rank: 8 },
				{ ...services[0], category: "Cuts", category_rank: 3 },
			])
			const wrapper = open()
			await flushPromises()

			expect(wrapper.findAll("[data-test^='new-family-']").map((node) => node.attributes("data-test"))).toEqual(["new-family-Cuts", "new-family-Styling"])
			expect(wrapper.get("[data-test='new-family-Cuts']").text()).toContain("Coupe femme")
		})
	})

	//// Neoffice — the free hours, ranked (23.12.2026): a tint, a dot and words; an hour that loses a gap is a warning, not a refusal
	it("says what each free hour does to the day, and lets an hour that loses a gap be chosen", async () => {
		lane.slots.mockResolvedValue([
			{ starts_at: "2026-11-10 09:00:00", sales_person: "Luc", fit: "tight", lost_minutes: 0 },
			{ starts_at: "2026-11-10 09:15:00", sales_person: "Luc", fit: "lost", lost_minutes: 15 },
			{ starts_at: "2026-11-10 14:00:00", sales_person: "Luc", fit: "tight", lost_minutes: 0 },
		])
		const wrapper = open({ person: person("Luc"), from: null })
		await flushPromises()
		await wrapper.get("[data-test='new-service-COUPE']").trigger("click")
		await flushPromises()

		expect(wrapper.get("[data-test='free-hours-legend']").text()).toBe("No gapGap lost")
		expect(wrapper.get("[data-test='new-slot-09:15']").attributes("aria-label")).toContain("It leaves 15 min nobody can book.")
		expect(wrapper.get("[data-test='new-slot-09:15']").attributes("disabled")).toBeUndefined()

		await wrapper.get("[data-test='new-slot-09:15']").trigger("click")
		expect(wrapper.get("[data-test='new-slot-09:15']").attributes("aria-pressed")).toBe("true")
		expect(wrapper.get("[data-test='new-fit']").text()).toBe("It leaves 15 min nobody can book. Without a gap: 09:00, 14:00.")
		await wrapper.get("[data-test='new-slot-09:00']").trigger("click")
		expect(wrapper.get("[data-test='new-fit']").text()).toBe("No gap in the day.")
	})

	it("names whose hour it is only while nobody is chosen", async () => {
		const wrapper = open()
		await flushPromises()
		await wrapper.get("[data-test='new-service-BRUSHING']").trigger("click")
		await flushPromises()
		await wrapper.get("[data-test='new-person-Maya']").trigger("click")
		await flushPromises()
		expect(wrapper.get("[data-test='new-slot-17:00']").text()).toBe("17:00")
		expect(wrapper.get("[data-test='new-slot-17:00']").attributes("aria-label")).toContain("Maya")

		await wrapper.get("[data-test='new-person-any']").trigger("click")
		await flushPromises()
		expect(wrapper.get("[data-test='new-slot-17:00']").text()).toBe("17:00Maya")
	})

	it("draws plain hours, with no legend, where the site does not say", async () => {
		const wrapper = open()
		await flushPromises()
		await wrapper.get("[data-test='new-service-COUPE']").trigger("click")
		await flushPromises()

		expect(wrapper.find("[data-test='free-hours-legend']").exists()).toBe(false)
		expect(wrapper.find("[data-test='new-slot-15:30'] svg").exists()).toBe(false)
	})

	it("says that nothing can be booked when the reservation offers nothing", async () => {
		lane.services.mockResolvedValue([])
		const wrapper = open()
		await flushPromises()

		expect(wrapper.find("[data-test='new-no-services']").exists()).toBe(true)
	})

	it("books the customer, the service with its option, the person and the slot the reservation offers, and warns her", async () => {
		vi.useFakeTimers()
		const wrapper = open()
		await flushPromises()

		await wrapper.get("[data-test='new-customer-search']").setValue("Perr")
		await vi.advanceTimersByTimeAsync(300)
		await flushPromises()
		await wrapper.get("[data-test='new-customer-CUST-2']").trigger("click")
		await wrapper.get("[data-test='new-service-COUPE']").trigger("click")
		await wrapper.get("[data-test='new-option-COUPE-Mid']").trigger("click")
		await flushPromises()

		// The choice goes back by the article that sells it (what the reservation applies to the booking), not by its words
		const chain = [{ item_code: "COUPE", options: JSON.stringify([{ item: "OPT-MID" }]) }]
		expect(lane.slots).toHaveBeenLastCalledWith("2026-11-10", chain, "Luc", "CUST-2")
		// The hour the cashier pressed is the slot she meant
		expect(wrapper.get("[data-test='new-confirm']").text()).toBe("Book 15:30")
		await wrapper.get("[data-test='new-confirm']").trigger("click")
		await flushPromises()

		expect(lane.book).toHaveBeenCalledWith("CUST-2", chain, "2026-11-10 15:30:00", { salesPerson: "Luc", notify: true })
		expect(store.refresh).toHaveBeenCalled()
		expect(wrapper.emitted("booked")[0][0].booking).toBe("BKG-9")
		expect(wrapper.emitted("update:modelValue")[0]).toEqual([false])
	})

	it("sends a choice back by its article, and sends nothing for a choice the reservation gave no article for", async () => {
		lane.services.mockResolvedValue([
			{ item_code: "COUPE", label: "Coupe femme", price: 65, options: [{ group: "Length", required: false, choices: [{ item: null, label: "Mid", price_delta: 15 }] }], people: [] },
		])
		const wrapper = open()
		await flushPromises()

		await wrapper.get("[data-test='new-service-COUPE']").trigger("click")
		await wrapper.get("[data-test='new-option-COUPE-Mid']").trigger("click")
		await flushPromises()

		expect(lane.slots).toHaveBeenLastCalledWith("2026-11-10", [{ item_code: "COUPE", options: null }], "Luc", null)
	})

	it("offers only the people who do every service chosen, and falls back to whoever when the person cannot do one", async () => {
		const wrapper = open()
		await flushPromises()

		await wrapper.get("[data-test='new-service-BRUSHING']").trigger("click")
		await flushPromises()

		expect(wrapper.find("[data-test='new-person-Maya']").exists()).toBe(true)
		expect(wrapper.find("[data-test='new-person-Luc']").exists()).toBe(false)
		expect(lane.slots).toHaveBeenLastCalledWith("2026-11-10", [{ item_code: "BRUSHING", options: null }], null, null)
	})

	it("books nothing until a customer, a service and a slot are chosen", async () => {
		const wrapper = open({ person: null, from: null })
		await flushPromises()

		expect(wrapper.get("[data-test='new-confirm']").attributes("disabled")).toBeDefined()
		await wrapper.get("[data-test='new-service-COUPE']").trigger("click")
		await flushPromises()
		expect(wrapper.get("[data-test='new-confirm']").attributes("disabled")).toBeDefined()
		expect(lane.book).not.toHaveBeenCalled()
	})

	describe("somebody on the phone who is no customer yet (29.12.2026)", () => {
		it("asks for the phone field as the window opens, not when the mobile is typed", async () => {
			const ready = vi.fn(() => Promise.reject(new Error("no library")))
			window.neoffice_phone_site = { ready }
			try {
				open()
				expect(ready).toHaveBeenCalledTimes(1)
			} finally {
				delete window.neoffice_phone_site
			}
		})

		const noting = async (typed) => {
			store.capabilities = { ...store.capabilities, noted: true }
			lane.validNumber = true
			const wrapper = open()
			await flushPromises()
			await wrapper.get("[data-test='new-customer-search']").setValue(typed)
			await wrapper.get("[data-test='new-customer-note']").trigger("click")
			return wrapper
		}

		it("is offered only where the site notes people", async () => {
			const wrapper = open()
			await flushPromises()
			expect(wrapper.find("[data-test='new-customer-note']").exists()).toBe(false)
		})

		it("books with a name and a mobile, nobody being told, and no customer is sent", async () => {
			const wrapper = await noting("Daniela Rey")
			expect(wrapper.get("[data-test='new-noted-name']").element.value).toBe("Daniela Rey")
			expect(wrapper.find("[data-test='new-notify']").exists()).toBe(false)
			await wrapper.get("[data-test='new-noted-phone']").setValue("+41 79 041 62 07")
			await wrapper.get("[data-test='new-service-BRUSHING']").trigger("click")
			await flushPromises()
			await wrapper.get("[data-test='new-confirm']").trigger("click")
			await flushPromises()
			expect(lane.book).toHaveBeenCalledTimes(1)
			const [customer, , , extra] = lane.book.mock.lastCall
			expect([customer, extra.notify, extra.person]).toEqual([null, false, { name: "Daniela Rey", phone: "+41 79 041 62 07" }])
		})

		it("keeps a number that is none in the window", async () => {
			const wrapper = await noting("Daniela Rey")
			await wrapper.get("[data-test='new-service-BRUSHING']").trigger("click")
			await flushPromises()
			lane.validNumber = false
			await wrapper.get("[data-test='new-confirm']").trigger("click")
			expect(lane.book).not.toHaveBeenCalled()
		})

		it("offers the customer who has that number already", async () => {
			lane.customersOfNumber.mockResolvedValueOnce([{ name: "CUST-1", customer_name: "Mme Roch", mobile_no: "+41790416207" }])
			vi.useFakeTimers()
			const wrapper = await noting("079 041 62 07")
			expect(wrapper.get("[data-test='new-noted-phone']").element.value).toBe("079 041 62 07")
			await vi.advanceTimersByTimeAsync(300)
			await wrapper.get("[data-test='new-known-CUST-1']").trigger("click")
			expect(wrapper.get("[data-test='new-customer-chosen']").text()).toContain("Mme Roch")
		})
	})

	describe("a customer who is not in the book yet", () => {
		const made = { name: "CUST-9", customer_name: "Mme Neuve", mobile_no: "079 111 22 33" }
		const form = (wrapper) => wrapper.findComponent({ name: "CustomerFormDialog" })

		it("is made from the dialog, by the till's own customer form, opened on what was typed and on this till", async () => {
			vi.useFakeTimers()
			const wrapper = open()
			await flushPromises()
			expect(wrapper.find("[data-test='customer-form']").exists()).toBe(false)

			await wrapper.get("[data-test='new-customer-search']").setValue("Neuve Claire")
			await wrapper.get("[data-test='new-customer-create']").trigger("click")

			expect(wrapper.get("[data-test='customer-form-name']").text()).toBe("Neuve Claire")
			expect(wrapper.get("[data-test='customer-form-till']").text()).toBe("Till A")
			// The way is there before anything is typed too
			const bare = open()
			await flushPromises()
			expect(bare.get("[data-test='new-customer-create']").text()).toContain("New Customer")
		})

		it("goes on with the customer the form made: she is chosen, cached for the search, and the booking is hers", async () => {
			const wrapper = open()
			await flushPromises()
			await wrapper.get("[data-test='new-customer-create']").trigger("click")

			form(wrapper).vm.$emit("customer-created", made)
			await flushPromises()

			expect(wrapper.get("[data-test='new-customer-chosen']").text()).toContain("Mme Neuve")
			expect(wrapper.find("[data-test='new-customer-search']").exists()).toBe(false)
			expect(lane.addToCache).toHaveBeenCalledWith(made)
			expect(lane.toast.showSuccess).toHaveBeenCalledWith("Mme Neuve created and selected")

			await wrapper.get("[data-test='new-service-COUPE']").trigger("click")
			await flushPromises()
			await wrapper.get("[data-test='new-confirm']").trigger("click")
			await flushPromises()
			expect(lane.book).toHaveBeenCalledWith("CUST-9", [{ item_code: "COUPE", options: null }], "2026-11-10 15:30:00", { salesPerson: "Luc", notify: true })
		})

		it("says she was selected, not created, when the form found her already in the book", async () => {
			const wrapper = open()
			await flushPromises()
			await wrapper.get("[data-test='new-customer-create']").trigger("click")

			form(wrapper).vm.$emit("customer-created", { ...made, neo_existing: 1 })
			await flushPromises()

			expect(wrapper.get("[data-test='new-customer-chosen']").text()).toContain("Mme Neuve")
			expect(lane.toast.showSuccess).toHaveBeenCalledWith("Customer Mme Neuve selected")
		})

		it("forgets the name it was opened on when it closes, so the same text typed again fills it again", async () => {
			const wrapper = open()
			await flushPromises()
			await wrapper.get("[data-test='new-customer-search']").setValue("Neuve Claire")
			await wrapper.get("[data-test='new-customer-create']").trigger("click")
			expect(form(wrapper).props("initialName")).toBe("Neuve Claire")

			form(wrapper).vm.$emit("update:modelValue", false)
			await flushPromises()
			expect(form(wrapper).props("initialName")).toBe("")

			await wrapper.get("[data-test='new-customer-create']").trigger("click")
			expect(form(wrapper).props("initialName")).toBe("Neuve Claire")
		})

		it("leaves the form closed when the dialog opens again", async () => {
			const wrapper = open()
			await flushPromises()
			await wrapper.get("[data-test='new-customer-create']").trigger("click")
			expect(wrapper.find("[data-test='customer-form']").exists()).toBe(true)

			await wrapper.setProps({ modelValue: false })
			await wrapper.setProps({ modelValue: true })
			await flushPromises()

			expect(wrapper.find("[data-test='customer-form']").exists()).toBe(false)
			expect(wrapper.find("[data-test='new-customer-chosen']").exists()).toBe(false)
		})
	})

	it("says that a new appointment, and a new customer, wait for the network", async () => {
		network.isOffline = true
		try {
			const wrapper = open()
			await flushPromises()

			expect(wrapper.get("[data-test='new-offline']").text()).toContain("No network")
			expect(wrapper.get("[data-test='new-customer-create']").attributes("disabled")).toBeDefined()
		} finally {
			network.isOffline = false
		}
	})

	it("does not say that nothing can be booked when the services could not be read for lack of a network", async () => {
		network.isOffline = true
		lane.services.mockResolvedValue([])
		try {
			const wrapper = open()
			await flushPromises()

			expect(wrapper.get("[data-test='new-offline']").exists()).toBe(true)
			expect(wrapper.find("[data-test='new-no-services']").exists()).toBe(false)
		} finally {
			network.isOffline = false
		}
	})

	it("shows no such note while the network is there", async () => {
		const wrapper = open()
		await flushPromises()

		expect(wrapper.find("[data-test='new-offline']").exists()).toBe(false)
		expect(wrapper.get("[data-test='new-customer-create']").attributes("disabled")).toBeUndefined()
	})

	it("says that there is no free slot that day", async () => {
		lane.slots.mockResolvedValue([])
		const wrapper = open()
		await flushPromises()

		await wrapper.get("[data-test='new-service-COUPE']").trigger("click")
		await flushPromises()

		expect(wrapper.find("[data-test='new-no-slots']").exists()).toBe(true)
	})
})
