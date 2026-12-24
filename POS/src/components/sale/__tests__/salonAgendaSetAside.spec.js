//// Neoffice — added file (no upstream equivalent). The zone « To place again » of the agenda of a salon, and the length of the person an appointment goes to (23.12.2026).
// An appointment is put in the zone, the day changes, it is dropped at its new hour: until then nothing is asked of the site but reading. On a phone and for the keyboard,
// its card is pressed, then a free hour. What somebody moved or cancelled in the meantime waits no more.
// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (text, args = []) => (args || []).reduce((out, arg, at) => out.replace(`{${at}}`, arg), text)
})
const ui = vi.hoisted(() => ({ isDesktop: true }))
const network = vi.hoisted(() => ({ isOffline: false, subscribe: () => () => {} }))
const who = vi.hoisted(() => ({ user: "luc@salon.example" }))
const said = vi.hoisted(() => [])
// what the site holds, by day
const site = vi.hoisted(() => ({ days: {} }))
const loadDay = vi.hoisted(() => vi.fn(async (day) => ({ available: true, date: day, people: [], capabilities: {}, appointments: site.days[day] || [] })))
const checkMove = vi.hoisted(() => vi.fn(async () => ({ ok: true, why: "" })))

vi.mock("@/stores/posUI", () => ({ usePOSUIStore: () => ui }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till A" }) }))
vi.mock("@/utils/draftOwner", () => ({ currentUser: () => who.user }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showWarning: (text) => said.push(text) }) }))
vi.mock("@/composables/useAppointment", () => ({ useAppointment: () => ({ loadDay, loadWeek: vi.fn(async () => null), checkMove }) }))
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: network }))

const { useAppointmentsStore } = await import("@/stores/appointments")
const { useSetAsideStore } = await import("@/stores/setAside")
const { default: SalonAgenda } = await import("../SalonAgenda.vue")

const KEY = "neo-agenda-set-aside:luc@salon.example"
const TUESDAY = "2026-11-10"
const THURSDAY = "2026-11-12"
const person = (name) => ({ key: name, sales_person: name, sales_person_name: name, status: "present", reason: null, periods: [["09:00", "17:00"]], from: null })
const row = (booking, name, day, start, end, extra = {}) => ({
	key: booking,
	booking,
	starts_at: `${day} ${start}:00`,
	ends_at: `${day} ${end}:00`,
	customer: "CUST-1",
	customer_name: "Mme Dupont",
	steps: [{ label: "Colour", item_code: "COLOUR", sales_person: name, sales_person_name: name }],
	state: "booked",
	busy: false,
	clock: { state: "idle" },
	can: { collect: true, move: true, cancel: true, clock: true },
	minutes_with: [{ sales_person: "Maya", minutes: 90 }],
	...extra,
})
const kept = () => JSON.parse(localStorage.getItem(KEY) || "[]")

describe("the zone « To place again »", () => {
	let store
	let aside
	let wrapper
	const elementFromPoint = document.elementFromPoint

	/** The agenda as the site gives it for a day. */
	const show = (day) => {
		store.day = day
		store.appointments = site.days[day] || []
		store.heldDate = day
	}
	const open = () => (wrapper = mount(SalonAgenda, { global: { mocks: { __: globalThis.__ } } }))
	const pointer = (type, target, at = {}) => {
		const event = new MouseEvent(type, { bubbles: true, clientX: at.x || 10, clientY: at.y || 10, button: 0 })
		Object.defineProperty(event, "pointerType", { value: at.kind || "mouse" })
		target.dispatchEvent(event)
	}
	const dragTo = async (from, to, y = 60) => {
		const over = () => (wrapper.find(to).exists() ? wrapper.get(to).element : wrapper.element)
		document.elementFromPoint = over
		pointer("pointerdown", wrapper.get(from).element)
		pointer("pointermove", window, { y })
		await flushPromises()
		// the zone comes with the first movement: the next one is over it
		pointer("pointermove", window, { y: y + 1 })
		pointer("pointermove", window, { y })
		await flushPromises()
	}
	const drop = async (y = 60) => {
		pointer("pointerup", window, { y })
		await flushPromises()
	}

	beforeEach(() => {
		localStorage.clear()
		setActivePinia(createPinia())
		Object.assign(ui, { isDesktop: true })
		who.user = "luc@salon.example"
		network.isOffline = false
		said.length = 0
		loadDay.mockClear()
		checkMove.mockClear()
		site.days = { [TUESDAY]: [row("BKG-1", "Luc", TUESDAY, "10:00", "11:00")], [THURSDAY]: [] }
		store = useAppointmentsStore()
		aside = useSetAsideStore()
		Object.assign(store, { loaded: true, available: true, capabilities: { book: true, move: true, check_move: true }, mine: ["Luc"], people: [person("Luc"), person("Maya")] })
		show(TUESDAY)
	})
	afterEach(() => {
		wrapper?.unmount()
		document.elementFromPoint = elementFromPoint
	})

	it("takes no row while nothing is dragged nor waits, lies over the band of the week for the gesture, then has its row", async () => {
		open()
		expect(wrapper.find("[data-test='aside-zone']").exists()).toBe(false)

		await dragTo("[data-test='block-BKG-1']", "[data-test='aside-zone']")
		expect(wrapper.get("[data-test='aside-zone']").classes()).toContain("absolute")
		await drop()
		expect(wrapper.get("[data-test='aside-zone']").classes()).not.toContain("absolute")

		await wrapper.get("[data-test='aside-out-BKG-1']").trigger("click")
		expect(wrapper.find("[data-test='aside-zone']").exists()).toBe(false)
	})

	it("takes an appointment dropped on it, which keeps its hour: nothing is moved, nothing is asked", async () => {
		open()
		await dragTo("[data-test='block-BKG-1']", "[data-test='aside-zone']")
		await drop()

		expect(wrapper.emitted("move-to")).toBeUndefined()
		expect(checkMove).not.toHaveBeenCalled()
		expect(loadDay).not.toHaveBeenCalled()
		expect(wrapper.get("[data-test='aside-card-BKG-1']").text()).toContain("Mme Dupont")
		// it still stands at its hour, faded
		expect(wrapper.get("[data-test='block-BKG-1']").classes()).toContain("opacity-50")
		// the browser of a counter is everybody's: no name in it
		expect(kept()).toEqual([{ booking: "BKG-1", day: TUESDAY, start: "10:00", till: "Till A" }])
	})

	it("keeps it from one day to the next, and proposes the move where its card is dropped, asked with the day it is on", async () => {
		vi.useFakeTimers()
		open()
		aside.put(site.days[TUESDAY][0], TUESDAY)
		show(THURSDAY)
		await flushPromises()
		expect(wrapper.get("[data-test='aside-card-BKG-1']").text()).toContain("10:00 · Luc")

		await dragTo("[data-test='aside-card-BKG-1']", "[data-test='column-Luc']", 180)
		await vi.advanceTimersByTimeAsync(300)
		expect(checkMove).toHaveBeenCalledWith("BKG-1", `${THURSDAY} 11:00:00`, "Luc", TUESDAY)
		vi.useRealTimers()
		await drop(180)

		expect(wrapper.emitted("move-to")[0][0]).toMatchObject({ appointment: { booking: "BKG-1" }, person: "Luc", day: THURSDAY, time: "11:00" })
		// it waits until the move is made
		expect(aside.has("BKG-1")).toBe(true)
	})

	it("is worked without dragging: its card pressed, then a free hour, which books nothing new", async () => {
		aside.put(site.days[TUESDAY][0], TUESDAY)
		show(THURSDAY)
		open()
		await wrapper.get("[data-test='aside-card-BKG-1']").trigger("click")
		expect(wrapper.get("[data-test='aside-card-BKG-1']").attributes("aria-pressed")).toBe("true")
		await wrapper.get("[data-test='free-Maya-540']").trigger("click")
		await flushPromises()

		expect(wrapper.emitted("new-appointment")).toBeUndefined()
		expect(wrapper.emitted("move-to")[0][0]).toMatchObject({ person: "Maya", day: THURSDAY, time: "09:00" })
		// let go: the next free hour pressed books, as before
		await wrapper.get("[data-test='free-Luc-540']").trigger("click")
		expect(wrapper.emitted("new-appointment")).toHaveLength(1)
	})

	it("says so when the site does not answer, moves nothing, and holds the card for the next press", async () => {
		aside.put(site.days[TUESDAY][0], TUESDAY)
		show(THURSDAY)
		open()
		await wrapper.get("[data-test='aside-card-BKG-1']").trigger("click")
		loadDay.mockResolvedValueOnce(null)
		await wrapper.get("[data-test='free-Maya-540']").trigger("click")
		await flushPromises()

		expect(said).toEqual(["Network error. Please try again."])
		expect(wrapper.emitted("move-to")).toBeUndefined()
		expect(kept()).toHaveLength(1)
		expect(aside.armed).toBe("BKG-1")

		await wrapper.get("[data-test='free-Maya-540']").trigger("click")
		await flushPromises()
		expect(wrapper.emitted("move-to")).toHaveLength(1)
	})

	it("says it is checking while the site is slow, and an hour pressed again meanwhile opens no new appointment", async () => {
		aside.put(site.days[TUESDAY][0], TUESDAY)
		show(THURSDAY)
		open()
		await wrapper.get("[data-test='aside-card-BKG-1']").trigger("click")
		let answer
		loadDay.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
		await wrapper.get("[data-test='free-Maya-540']").trigger("click")
		await flushPromises()
		expect(wrapper.get("[data-test='aside-says']").text()).toBe("Checking...")
		await wrapper.get("[data-test='free-Maya-540']").trigger("click")
		await flushPromises()
		expect(wrapper.emitted("new-appointment")).toBeUndefined()

		answer({ available: true, date: TUESDAY, people: [], capabilities: {}, appointments: site.days[TUESDAY] })
		await flushPromises()
		expect(wrapper.emitted("move-to")).toHaveLength(1)
		expect(wrapper.emitted("new-appointment")).toBeUndefined()
		expect(aside.armed).toBe(null)
	})

	it("lets go of an appointment being dragged on Escape: it stays where it was, and the end of the press opens nothing", async () => {
		aside.put(row("BKG-9", "Maya", THURSDAY, "09:00", "10:00"), THURSDAY)
		aside.arm("BKG-9")
		open()
		await dragTo("[data-test='block-BKG-1']", "[data-test='column-Maya']", 200)
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
		await drop(200)
		await wrapper.get("[data-test='block-BKG-1']").trigger("click")

		expect(wrapper.emitted("move-to")).toBeUndefined()
		expect(wrapper.emitted("selected")).toBeUndefined()
		expect(aside.armed).toBe("BKG-9") // the key was for what was dragged, the card held waits for the next one
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
		expect(aside.armed).toBe(null)
	})

	it("does not place a card let go of while the site is asked", async () => {
		aside.put(site.days[TUESDAY][0], TUESDAY)
		show(THURSDAY)
		open()
		await wrapper.get("[data-test='aside-card-BKG-1']").trigger("click")
		let answer
		loadDay.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
		await wrapper.get("[data-test='free-Maya-540']").trigger("click")
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
		answer({ available: true, date: TUESDAY, people: [], capabilities: {}, appointments: site.days[TUESDAY] })
		await flushPromises()
		expect(wrapper.emitted("move-to")).toBeUndefined()
		expect(kept()).toHaveLength(1)
	})

	it("waits for the day asked: an hour pressed on the columns of the day before is no new hour", async () => {
		aside.put(site.days[TUESDAY][0], TUESDAY)
		show(TUESDAY)
		open()
		await wrapper.get("[data-test='aside-card-BKG-1']").trigger("click")
		store.day = THURSDAY
		await flushPromises()
		await wrapper.get("[data-test='free-Maya-540']").trigger("click")
		await flushPromises()

		expect(wrapper.emitted("move-to")).toBeUndefined()
		expect(aside.armed).toBe("BKG-1")

		show(THURSDAY)
		await flushPromises()
		await wrapper.get("[data-test='free-Maya-540']").trigger("click")
		await flushPromises()
		expect(wrapper.emitted("move-to")).toHaveLength(1)
	})

	it("works on a phone: nothing there while nothing waits, then the card and a free hour of the list", async () => {
		ui.isDesktop = false
		open()
		expect(wrapper.find("[data-test='aside-zone']").exists()).toBe(false)
		aside.put(site.days[TUESDAY][0], TUESDAY)
		show(THURSDAY)
		await flushPromises()
		await wrapper.get("[data-test='aside-card-BKG-1']").trigger("click")
		await wrapper.get("[data-test='free-540']").trigger("click")
		await flushPromises()
		expect(wrapper.emitted("move-to")[0][0]).toMatchObject({ person: "Luc", day: THURSDAY, time: "09:00" })
	})

	it("lets it be taken out, as if nothing had been", async () => {
		aside.put(site.days[TUESDAY][0], TUESDAY)
		open()
		await wrapper.get("[data-test='aside-out-BKG-1']").trigger("click")
		expect(kept()).toEqual([])
		expect(wrapper.get("[data-test='block-BKG-1']").classes()).not.toContain("opacity-50")
	})

	it("lets go of what somebody moved or cancelled in the meantime, says so, and moves nothing", async () => {
		for (const now of [[], [row("BKG-1", "Luc", TUESDAY, "16:00", "17:00")]]) {
			said.length = 0
			site.days[TUESDAY] = [row("BKG-1", "Luc", TUESDAY, "10:00", "11:00")]
			aside.put(site.days[TUESDAY][0], TUESDAY)
			show(THURSDAY)
			open()
			await wrapper.get("[data-test='aside-card-BKG-1']").trigger("click")
			site.days[TUESDAY] = now
			await wrapper.get("[data-test='free-Luc-540']").trigger("click")
			await flushPromises()
			expect(wrapper.emitted("move-to")).toBeUndefined()
			expect(said[0]).toContain("Mme Dupont: moved or cancelled")
			expect(kept()).toEqual([])
			wrapper.unmount()
		}
	})

	it("reads the day of what waits after a reload, for its name, once", async () => {
		localStorage.setItem(KEY, JSON.stringify([{ booking: "BKG-1", day: TUESDAY, start: "10:00" }]))
		show(THURSDAY)
		open()
		await flushPromises()
		expect(loadDay.mock.calls).toEqual([[TUESDAY]])
		expect(wrapper.get("[data-test='aside-card-BKG-1']").text()).toContain("Mme Dupont")
	})

	it("leaves alone what the desk set aside and this till does not show", async () => {
		localStorage.setItem(KEY, JSON.stringify([{ booking: "BKG-OTHER", day: TUESDAY, start: "10:00" }]))
		open()
		await flushPromises()
		expect(wrapper.find("[data-test='aside-card-BKG-OTHER']").exists()).toBe(false)
		expect(said).toEqual([])
		expect(kept()).toHaveLength(1)
	})

	it("is the account's own", () => {
		aside.put(site.days[TUESDAY][0], TUESDAY)
		who.user = "maya@salon.example"
		setActivePinia(createPinia())
		const hers = useSetAsideStore()
		hers.read()
		expect(hers.entries).toEqual([])
	})

	it("is not there where the till moves no appointment, and says nothing of an agenda kept in the browser", async () => {
		store.capabilities = { book: true, move: false }
		open()
		expect(wrapper.find("[data-test='aside-zone']").exists()).toBe(false)
		wrapper.unmount()

		store.capabilities = { book: true, move: true }
		aside.put(site.days[TUESDAY][0], TUESDAY)
		store.fromCache = true
		store.appointments = []
		open()
		await flushPromises()
		expect(kept()).toHaveLength(1)
		expect(said).toEqual([])
	})

	it("shows, over another person, the length she takes for the service, then the site's own", async () => {
		vi.useFakeTimers()
		checkMove.mockResolvedValueOnce({ ok: true, why: "", minutes: 105 })
		open()
		await dragTo("[data-test='block-BKG-1']", "[data-test='column-Maya']", 180)
		expect(wrapper.get("[data-test='agenda-drop']").text()).toContain("11:00 – 12:30")
		await vi.advanceTimersByTimeAsync(300)
		expect(wrapper.get("[data-test='agenda-drop']").text()).toContain("11:00 – 12:45")

		document.elementFromPoint = () => wrapper.get("[data-test='column-Luc']").element
		pointer("pointermove", window, { y: 200 })
		await flushPromises()
		expect(wrapper.get("[data-test='agenda-drop']").text()).toMatch(/(\d\d):(\d\d) – (?!\1)\d\d:\2/)
		vi.useRealTimers()
		await drop()
	})
})
