//// Neoffice — added file (no upstream equivalent). Correcting a meal put on a hotel room, from the history of invoices (the restaurant's till on the room).
// The same window as « On the room » works in two more modes: « move » (another room, with the reason) and « release » (off the room, with the reason); a PIN is asked
// only where the hotel asks for one; the call is made by the window and its refusal is shown in the hotel's own words. The history draws the chip and the two actions.
// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (text, args = []) => (args || []).reduce((out, arg, at) => out.replace(`{${at}}`, arg), text)
})
const server = vi.hoisted(() => ({ call: vi.fn(async () => []) }))

vi.mock("frappe-ui", () => ({
	Dialog: { props: ["modelValue", "options"], template: '<div v-if="modelValue"><h2>{{ options.title }}</h2><slot name="body-content" /></div>' },
}))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileCurrency: "CHF" }) }))
vi.mock("@/utils/apiWrapper", () => ({ call: server.call }))
vi.mock("@/utils/currency", () => ({ formatCurrency: (amount) => `CHF ${Number(amount).toFixed(2)}`, formatDate: (value) => `DATE(${value})` }))

const { default: RoomChargeDialog } = await import("../RoomChargeDialog.vue")

const stay = { reservation: "RES-2", room: "102", room_number: "102", guest_name: "Ben Zzquillon", check_out_date: "2026-11-30", takes_charges: 1 }
const open = (props) => mount(RoomChargeDialog, { props: { modelValue: true, invoice: "FA-1", ...props }, global: { mocks: { __: globalThis.__ } } })
const typeRoom = async (wrapper, text) => {
	await wrapper.find('[data-test="room-search"]').setValue(text)
	await wrapper.find('[data-test="room-search"]').trigger("input")
	vi.advanceTimersByTime(300)
	await flushPromises()
}

describe("correcting a meal on a room", () => {
	beforeEach(() => {
		setActivePinia(createPinia())
		vi.useFakeTimers()
		server.call.mockReset()
		server.call.mockResolvedValue([])
	})

	it("moves a meal: the room is chosen, the reason is written, the hotel is called with both", async () => {
		server.call.mockResolvedValueOnce([stay]).mockResolvedValueOnce({ invoice: "FA-1" })
		const wrapper = open({ mode: "move" })
		expect(wrapper.text()).toContain("Change room")
		expect(wrapper.find('[data-test="room-intro-move"]').exists()).toBe(true)
		await typeRoom(wrapper, "102")
		await wrapper.find('[data-test="room-102"]').trigger("click")
		// the reason is what makes the button live
		expect(wrapper.find('[data-test="room-confirm"]').attributes("disabled")).toBeDefined()
		await wrapper.find('[data-test="room-reason"]').setValue("the waiter chose the wrong room")
		expect(wrapper.find('[data-test="room-confirm"]').text()).toContain("Move to room 102")
		await wrapper.find('[data-test="room-confirm"]').trigger("click")
		await flushPromises()
		expect(server.call).toHaveBeenLastCalledWith("pos_next.api.room_charge.move_to_room", {
			invoice: "FA-1",
			reason: "the waiter chose the wrong room",
			pin: undefined,
			reservation: "RES-2",
		})
		expect(wrapper.emitted("done")).toEqual([[{ invoice: "FA-1", mode: "move" }]])
		expect(wrapper.emitted("update:modelValue")).toEqual([[false]])
	})

	it("takes a meal off the room: no room to look for, the reason alone", async () => {
		server.call.mockResolvedValueOnce({ released: true })
		const wrapper = open({ mode: "release" })
		expect(wrapper.find('[data-test="room-search"]').exists()).toBe(false)
		expect(wrapper.find('[data-test="room-intro-release"]').exists()).toBe(true)
		expect(wrapper.find('[data-test="room-confirm"]').attributes("disabled")).toBeDefined()
		await wrapper.find('[data-test="room-reason"]').setValue("the guest pays at the table")
		await wrapper.find('[data-test="room-confirm"]').trigger("click")
		await flushPromises()
		expect(server.call).toHaveBeenCalledWith("pos_next.api.room_charge.take_off_the_room", { invoice: "FA-1", reason: "the guest pays at the table", pin: undefined })
		expect(wrapper.emitted("done")).toEqual([[{ invoice: "FA-1", mode: "release" }]])
	})

	it("asks for a PIN only where the hotel asks for one, and sends it", async () => {
		server.call.mockResolvedValueOnce({ released: true })
		const without = open({ mode: "release" })
		expect(without.find('[data-test="room-pin"]').exists()).toBe(false)
		const wrapper = open({ mode: "release", pinRequired: true })
		expect(wrapper.find('[data-test="room-pin"]').attributes("type")).toBe("password")
		await wrapper.find('[data-test="room-reason"]').setValue("wrong table")
		await wrapper.find('[data-test="room-pin"]').setValue("4321")
		await wrapper.find('[data-test="room-confirm"]').trigger("click")
		await flushPromises()
		expect(server.call).toHaveBeenCalledWith("pos_next.api.room_charge.take_off_the_room", { invoice: "FA-1", reason: "wrong table", pin: "4321" })
	})

	it("keeps the window open and says what the hotel refused, in its own words", async () => {
		server.call.mockRejectedValueOnce({ message: "The bill of this stay is already closed." })
		const wrapper = open({ mode: "release" })
		await wrapper.find('[data-test="room-reason"]').setValue("too late")
		await wrapper.find('[data-test="room-confirm"]').trigger("click")
		await flushPromises()
		// the sentence the hotel gave, as a sentence: the parsed error is an object and was drawn as JSON (osiris, 28.11)
		expect(wrapper.find('[data-test="room-problem"]').text()).toBe("The bill of this stay is already closed.")
		expect(wrapper.emitted("done")).toBeUndefined()
		expect(wrapper.emitted("update:modelValue")).toBeUndefined()
	})

	it("names the sale it corrects in its title, so that the cashier knows which meal it is about", () => {
		expect(open({ mode: "move" }).find("h2").text()).toBe("Change room · FA-1")
		expect(open({ mode: "release" }).find("h2").text()).toBe("Take off the room · FA-1")
		expect(open({ mode: "charge", total: 38 }).find("h2").text()).toBe("On the room")
	})

	it("says the day of departure as a date the reader knows, not as the year-month-day of the database", async () => {
		server.call.mockResolvedValueOnce([stay])
		const wrapper = open({ mode: "move" })
		await typeRoom(wrapper, "102")
		const row = wrapper.find('[data-test="room-102"]').text()
		expect(row).toContain("Leaves DATE(2026-11-30)")
	})

	it("tells the cashier what to type when one letter is not enough, instead of showing nothing", async () => {
		const wrapper = open({ mode: "charge", total: 38 })
		await wrapper.find('[data-test="room-search"]').setValue("a")
		await wrapper.find('[data-test="room-search"]').trigger("input")
		await flushPromises()
		expect(wrapper.find('[data-test="room-short"]').exists()).toBe(true)
		expect(server.call).not.toHaveBeenCalled()
		await typeRoom(wrapper, "al")
		expect(wrapper.find('[data-test="room-short"]').exists()).toBe(false)
		expect(server.call).toHaveBeenCalledTimes(1)
	})

	it("the plain « On the room » mode still hands the stay to the payment window and calls nothing", async () => {
		server.call.mockResolvedValueOnce([stay])
		const wrapper = open({ mode: "charge", total: 38 })
		expect(wrapper.find('[data-test="room-reason"]').exists()).toBe(false)
		await typeRoom(wrapper, "102")
		await wrapper.find('[data-test="room-102"]').trigger("click")
		await wrapper.find('[data-test="room-confirm"]').trigger("click")
		expect(wrapper.emitted("chosen")).toEqual([[{ reservation: "RES-2", room_number: "102", guest_name: "Ben Zzquillon" }]])
		expect(server.call).toHaveBeenCalledTimes(1)
	})
})

describe("the history of invoices shows where a meal is", () => {
	// a path held in a variable: vite turns `new URL("literal", import.meta.url)` into an asset address
	const source = (path) => readFileSync(new URL(path, import.meta.url), "utf8")
	const history = () => source("../InvoiceHistoryDialog.vue")

	const list = () => source("../../invoices/TicketHistoryList.vue")

	it("asks the hotel where the listed sales are, and draws a chip", () => {
		expect(history()).toContain('call("pos_next.api.room_charge.rooms_of"')
		expect(history()).toContain("loadRooms(page.map((invoice) => invoice.name))")
		expect(list()).toContain(':data-test="`room-chip-${ticket.name}`"')
	})

	it("gives a meal on a room the chip's state in place of the sale's status, which a move leaves at « Paid »", () => {
		expect(list()).toContain('<TicketStatus v-if="!onRoom(ticket)"')
		expect(history()).toContain('__("On room {0}: {1} to collect at the desk", [room.room_number, formatCurrency(room.owed)])')
	})

	it("offers the two corrections only for a meal still on its room, of a submitted sale", () => {
		expect(history()).toContain("return Boolean(room) && !room.released && invoice.docstatus === 1")
		expect(history()).toContain("openRoomCorrection(picked, 'move')")
		expect(history()).toContain("openRoomCorrection(picked, 'release')")
		expect(history()).toContain('<RoomChargeDialog')
	})
})
