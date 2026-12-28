//// Neoffice — added file (no upstream equivalent). The agenda of a salon in the till (NeoSalon, step 2, lot G4; product owner, 10.11.2026).
// A column per person with how she stands, the appointments as blocks (a colleague's busy, without a name), the free hours as buttons that book, a person off
// that day hatched and said, « Me only », the agenda kept when the till has no network; on a phone, one person's day as a list.
// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (text, args = []) => (args || []).reduce((out, arg, at) => out.replace(`{${at}}`, arg), text)
})
const ui = vi.hoisted(() => ({ isDesktop: true }))
const network = vi.hoisted(() => ({ isOffline: false, listeners: [], subscribe(listener) { network.listeners.push(listener); return () => {} } }))
const load = vi.hoisted(() => vi.fn(async () => null))

vi.mock("@/stores/posUI", () => ({ usePOSUIStore: () => ui }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till A" }) }))
const loadWeek = vi.hoisted(() => vi.fn(async () => null))
const checkMove = vi.hoisted(() => vi.fn(async () => ({ ok: true, why: "" })))
vi.mock("@/composables/useAppointment", () => ({ useAppointment: () => ({ loadDay: load, loadWeek, checkMove }) }))
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: network }))

const { useAppointmentsStore } = await import("@/stores/appointments")
const { default: SalonAgenda } = await import("../SalonAgenda.vue")

const person = (name, extra = {}) => ({
	key: name,
	sales_person: name,
	sales_person_name: name,
	status: "present",
	reason: null,
	periods: [["09:00", "12:00"], ["13:00", "17:00"]],
	from: null,
	...extra,
})
const row = (booking, who, start, end, extra = {}) => ({
	key: booking,
	booking,
	starts_at: `2026-11-10 ${start}:00`,
	ends_at: `2026-11-10 ${end}:00`,
	customer: "CUST-1",
	customer_name: "Mme Dupont",
	steps: [{ label: "Coupe", item_code: "COUPE", sales_person: who, sales_person_name: who }],
	amount: 65,
	paid_amount: 0,
	state: "booked",
	invoice: null,
	in_the_till: false,
	busy: false,
	clock: { state: "idle" },
	can: { collect: true, move: true, cancel: true, clock: true },
	...extra,
})
const busy = (key, who, start, end) => ({
	key,
	booking: null,
	starts_at: `2026-11-10 ${start}:00`,
	ends_at: `2026-11-10 ${end}:00`,
	customer: null,
	customer_name: null,
	steps: [{ label: null, item_code: null, sales_person: who, sales_person_name: who }],
	amount: 0,
	paid_amount: 0,
	state: "booked",
	invoice: null,
	in_the_till: false,
	busy: true,
	clock: { state: "idle" },
	can: { collect: false, move: false, cancel: false, clock: false },
})

describe("the agenda of the salon", () => {
	let store
	const mountIt = () =>
		mount(SalonAgenda, { global: { mocks: { __: globalThis.__ } } })

	beforeEach(() => {
		setActivePinia(createPinia())
		ui.isDesktop = true
		network.isOffline = false
		load.mockClear()
		store = useAppointmentsStore()
		store.day = "2026-11-10"
		store.loaded = true
		store.available = true
		store.capabilities = { book: true, move: true, cancel: true, clock: true, check_move: true }
		store.mine = ["Luc"]
		store.people = [
			person("Luc"),
			person("Maya"),
			person("Sonia", { status: "on_leave", reason: "Leave until 20-11-2026", periods: [] }),
			person("Camille", { status: "not_yet", from: "14:00", periods: [["14:00", "19:00"]] }),
		]
		store.appointments = [
			row("BKG-1", "Luc", "09:00", "10:30", { state: "paid" }),
			row("BKG-2", "Luc", "13:30", "15:30", { state: "started", clock: { state: "running" } }),
			busy("busy-2", "Maya", "10:00", "11:00"),
			row("BKG-4", "Camille", "14:30", "15:30"),
		]
	})

	it("draws two appointments with nobody yet, at the same hour, side by side in the column to assign", () => {
		// a booking online « whoever is free » has nobody until somebody takes it: two of them at the same hour no longer cover each other
		store.appointments = [
			...store.appointments,
			row("BKG-8", null, "10:00", "11:00", { customer_name: "Mme Rey", steps: [{ label: "Coupe", item_code: "COUPE", sales_person: null }] }),
			row("BKG-9", null, "10:00", "10:30", { customer_name: "M. Roth", steps: [{ label: "Barbe", item_code: "BARBE", sales_person: null }] }),
		]
		const wrapper = mountIt()
		const first = wrapper.find('[data-test="column-unassigned"] [data-test="block-BKG-8"]').element.style
		const second = wrapper.find('[data-test="column-unassigned"] [data-test="block-BKG-9"]').element.style
		// each takes half the column (the browser writes the calc its own way), one beside the other
		expect(first.width).toContain("0.5")
		expect(second.width).toBe(first.width)
		expect(first.left).toContain("6px")
		expect(second.left).toContain("0.5")
		expect(first.left).not.toBe(second.left)
		// a column whose appointments do not overlap keeps its whole width
		expect(wrapper.find('[data-test="block-BKG-1"]').element.style.width).toBe("")
		// and the column to assign is as wide as two, so each keeps the width of a column
		expect(wrapper.find('[data-test="agenda-grid"] > .grid').attributes("style")).toContain("minmax(336px, 2fr)")
	})

	it("puts a person's name before how she stands, the pill going under it where the column is too narrow for both", () => {
		const wrapper = mountIt()
		const who = wrapper.get('[data-test="column-who-Luc"]')
		// the name first, then the pill, in a line that wraps: the pill no longer takes the name's room
		expect(who.classes()).toContain("flex-wrap")
		expect(who.element.children[0].getAttribute("data-test")).toBe("column-name-Luc")
		expect(who.element.children[1].getAttribute("data-test")).toBe("column-standing-Luc")
		// the name keeps its width and is cut only past the whole column
		expect(wrapper.get('[data-test="column-name-Luc"]').classes()).toContain("max-w-full")
		expect(wrapper.get('[data-test="column-name-Luc"]').classes()).not.toContain("flex-1")
	})

	it("has a column for each person, headed by how she stands and the hours she works", () => {
		const wrapper = mountIt()

		expect(wrapper.findAll("[data-test^='column-head-']").map((node) => node.attributes("data-test"))).toEqual([
			"column-head-Luc",
			"column-head-Maya",
			"column-head-Sonia",
			"column-head-Camille",
		])
		expect(wrapper.get("[data-test='column-standing-Luc']").text()).toBe("Here")
		expect(wrapper.get("[data-test='column-standing-Camille']").text()).toBe("From 14:00")
		expect(wrapper.get("[data-test='column-head-Luc']").text()).toContain("09:00–12:00 · 13:00–17:00")
	})

	it("hatches the column of a person who is off that day and says why, with no appointment to take", () => {
		const wrapper = mountIt()

		const off = wrapper.get("[data-test='column-off-Sonia']")

		expect(off.text()).toContain("On leave")
		expect(off.text()).toContain("Leave until 20-11-2026")
		expect(wrapper.find("[data-test='column-Sonia'] [data-test^='free-']").exists()).toBe(false)
	})

	// neoffice-maintenance#3216: the hatches were an inline style, light in BOTH themes: in the dark theme a colleague's « Busy » block drew its light text on a light hatch and the word could not be read
	describe("the hatches follow the theme", () => {
		const BUSY_LIGHT = "[background-image:repeating-linear-gradient(135deg,#F6F3ED_0,#F6F3ED_6px,#ECE7DE_6px,#ECE7DE_7px)]"
		const BUSY_DARK = "dark:[background-image:repeating-linear-gradient(135deg,#1B1611_0,#1B1611_6px,#221C16_6px,#221C16_7px)]"
		const OFF_LIGHT = "[background-image:repeating-linear-gradient(135deg,#F6F3ED_0,#F6F3ED_8px,#ECE7DE_8px,#ECE7DE_9px)]"
		const OFF_DARK = "dark:[background-image:repeating-linear-gradient(135deg,#1B1611_0,#1B1611_8px,#221C16_8px,#221C16_9px)]"

		it("hatches a colleague's busy block by classes of both themes, the sand pair of the design system on paper and its dark pair in the dark theme", () => {
			const block = mountIt().get("[data-test='block-busy-2']")

			expect(block.classes()).toContain(BUSY_LIGHT)
			expect(block.classes()).toContain(BUSY_DARK)
			// not an inline style: that one stays light whatever the theme
			expect(block.element.style.backgroundImage).toBe("")
		})

		it("hatches a block nobody has the same way, and a block that is somebody's not at all", () => {
			store.appointments = [...store.appointments, busy("busy-9", null, "11:00", "12:00")]
			const wrapper = mountIt()

			const nobodys = wrapper.get("[data-test='column-unassigned'] [data-test='block-busy-9']")
			expect(nobodys.classes()).toContain(BUSY_LIGHT)
			expect(nobodys.classes()).toContain(BUSY_DARK)
			const hers = wrapper.get("[data-test='block-BKG-1']")
			expect(hers.classes().some((name) => name.includes("background-image"))).toBe(false)
			expect(hers.element.style.backgroundImage).toBe("")
		})

		it("hatches the column of a person who is off by classes of both themes too", () => {
			const off = mountIt().get("[data-test='column-off-hatch']")

			expect(off.classes()).toContain(OFF_LIGHT)
			expect(off.classes()).toContain(OFF_DARK)
			expect(off.element.style.backgroundImage).toBe("")
		})

		// neoffice-maintenance#3222: the note and the hour of a busy block were the grey of the till (rgb 153 and 124) on the sand hatch: 2.3 to 2.6:1 and 3.4 to 3.8:1 in the light theme
		it("draws the note and the hour of a busy block in the text colour of the design system that holds 4.5:1 on the sand hatch, and gives the dark theme the colours it had (what the till's dark remap made of its grey classes)", () => {
			const block = mountIt().get("[data-test='block-busy-2']")

			const note = block.get("[data-test='busy-note']")
			expect(note.classes()).toContain("text-[#524B41]")
			expect(note.classes()).toContain("dark:text-[#828B99]")
			expect(note.classes()).not.toContain("text-gray-500")
			const hour = block.get(".tabular-nums")
			expect(hour.classes()).toContain("text-[#524B41]")
			expect(hour.classes()).toContain("dark:text-[#9AA3B2]")
			expect(hour.classes()).not.toContain("text-gray-600")
		})

		it("does the same for a block nobody has, and leaves the hour of a block that is somebody's as it was", () => {
			store.appointments = [...store.appointments, busy("busy-9", null, "11:00", "12:00")]
			const wrapper = mountIt()

			const nobodys = wrapper.get("[data-test='column-unassigned'] [data-test='block-busy-9']")
			expect(nobodys.get("[data-test='busy-note']").classes()).toContain("text-[#524B41]")
			expect(nobodys.get(".tabular-nums").classes()).toContain("text-[#524B41]")
			const hers = wrapper.get("[data-test='block-BKG-1']").get(".tabular-nums")
			expect(hers.classes()).toContain("text-gray-600")
			expect(hers.classes()).toContain("dark:text-gray-300")
			expect(hers.classes()).not.toContain("text-[#524B41]")
		})

		it("does not hatch the row of a busy hour in the list of a phone (it never did)", async () => {
			ui.isDesktop = false
			const wrapper = mountIt()
			await wrapper.get("[data-test='agenda-chip-Maya']").trigger("click")

			const busyRow = wrapper.get("[data-test='row-busy-2']")
			expect(busyRow.classes().some((name) => name.includes("background-image"))).toBe(false)
		})
	})

	it("shows an appointment with its customer, its service and where it stands", () => {
		const wrapper = mountIt()

		const block = wrapper.get("[data-test='block-BKG-2']")

		expect(block.text()).toContain("Mme Dupont")
		expect(block.text()).toContain("Coupe")
		expect(block.text()).toContain("In progress")
		expect(wrapper.get("[data-test='block-BKG-1']").text()).toContain("Paid")
	})

	// //// Neoffice — the cabin on the appointment (NeoSalon, cabins level 2, 16.11.2026)
	describe("the cabin of an appointment", () => {
		const facial = (who, cabin, needs) => [
			{ label: "Facial", item_code: "FACIAL", sales_person: who, sales_person_name: who, cabin, needs_cabin: needs },
		]
		beforeEach(() => {
			store.appointments = [
				row("BKG-1", "Luc", "09:00", "10:30", { steps: facial("Luc", { name: "CAB-1", label: "Cabin 1", color: "#C2723F" }, false) }),
				row("BKG-2", "Luc", "13:30", "15:30", { steps: facial("Luc", null, true) }),
				row("BKG-5", "Maya", "11:00", "13:00"),
			]
		})

		it("is said on the block: the cabin with its colour, « To place » for a care taken before the cabins, nothing for a service that asks for none", () => {
			const wrapper = mountIt()

			expect(wrapper.get("[data-test='block-cabin-BKG-1']").text()).toBe("Cabin 1")
			expect(wrapper.get("[data-test='block-cabin-BKG-1'] span").attributes("style")).toContain("background")
			expect(wrapper.get("[data-test='block-cabin-BKG-2']").text()).toBe("To place")
			expect(wrapper.find("[data-test='block-cabin-BKG-5']").exists()).toBe(false)
		})

		it("is said after the service on a block too short for its pill row (an hour), « To place » as well", () => {
			store.appointments = [
				row("BKG-7", "Luc", "14:00", "15:00", { steps: facial("Luc", { name: "CAB-1", label: "Cabin 1", color: null }, false) }),
				row("BKG-8", "Maya", "14:00", "15:00", { steps: facial("Maya", null, true) }),
				row("BKG-9", "Luc", "16:00", "17:00"),
			]
			const wrapper = mountIt()

			expect(wrapper.get("[data-test='block-BKG-7']").text()).toContain("Facial · Cabin 1")
			expect(wrapper.get("[data-test='block-BKG-8']").text()).toContain("Facial · To place")
			expect(wrapper.get("[data-test='block-BKG-9']").text()).not.toContain("·")
			expect(wrapper.find("[data-test='block-cabin-BKG-7']").exists()).toBe(false)
		})

		it("is said on the row of a phone as well", () => {
			ui.isDesktop = false
			const wrapper = mountIt()

			expect(wrapper.get("[data-test='row-cabin-BKG-1']").text()).toBe("Cabin 1")
			expect(wrapper.get("[data-test='row-cabin-BKG-2']").text()).toBe("To place")
			expect(wrapper.find("[data-test='row-cabin-BKG-5']").exists()).toBe(false)
		})
	})

	it("shows a colleague's appointment as busy, without a name, and does not open it", async () => {
		const wrapper = mountIt()

		const block = wrapper.get("[data-test='block-busy-2']")
		await block.trigger("click")

		expect(block.text()).toContain("Busy")
		expect(block.text()).not.toContain("Mme Dupont")
		expect(block.attributes("disabled")).toBeDefined()
		expect(store.selectedKey).toBeNull()
		expect(wrapper.emitted("selected")).toBeUndefined()
	})

	it("says « To assign », not « Busy », of an appointment nobody has, and still does not open it (neoffice-maintenance#3185)", async () => {
		store.appointments = [...store.appointments, busy("busy-9", null, "11:00", "12:00")]
		const wrapper = mountIt()

		const block = wrapper.get("[data-test='column-unassigned'] [data-test='block-busy-9']")
		await block.trigger("click")

		expect(block.text()).toContain("To assign")
		expect(block.text()).toContain("An appointment without a person")
		expect(block.text()).not.toContain("Busy")
		expect(block.text()).not.toContain("A colleague's appointment")
		expect(block.attributes("aria-label")).toBe("To assign")
		expect(block.attributes("disabled")).toBeDefined()
		expect(store.selectedKey).toBeNull()
		// a colleague's appointment in the same agenda keeps its words
		expect(wrapper.get("[data-test='block-busy-2']").text()).toContain("A colleague's appointment")
	})

	it("opens the sheet of the appointment touched", async () => {
		const wrapper = mountIt()

		await wrapper.get("[data-test='block-BKG-2']").trigger("click")

		expect(store.selectedKey).toBe("BKG-2")
		expect(wrapper.emitted("selected")[0][0].booking).toBe("BKG-2")
	})

	it("offers the free hours of a person as buttons that book, with the hour pressed", async () => {
		const wrapper = mountIt()

		const free = wrapper.get("[data-test='free-Luc-630']")
		await free.trigger("click")

		expect(free.text()).toContain("10:30 free")
		expect(wrapper.emitted("new-appointment")[0][0]).toMatchObject({ from: 630, person: { sales_person: "Luc" } })
	})

	it("offers no free hour where the site cannot book", () => {
		store.capabilities = { ...store.capabilities, book: false }
		const wrapper = mountIt()

		expect(wrapper.get("[data-test='free-Luc-630']").text()).toBe("")
		expect(wrapper.find("[data-test='agenda-new']").exists()).toBe(false)
	})

	it("starts a new appointment from the cashier's own column", async () => {
		const wrapper = mountIt()

		await wrapper.get("[data-test='agenda-new']").trigger("click")

		expect(wrapper.emitted("new-appointment")[0][0]).toMatchObject({ from: null, person: { sales_person: "Luc" } })
	})

	it("keeps only the cashier's own column when « Me only » is on", async () => {
		const wrapper = mountIt()

		await wrapper.get("[data-test='agenda-mine']").trigger("click")

		expect(wrapper.findAll("[data-test^='column-head-']").map((node) => node.attributes("data-test"))).toEqual(["column-head-Luc"])
	})

	it("has no « Me only » where the cashier is nobody's own", () => {
		store.mine = []

		expect(mountIt().find("[data-test='agenda-mine']").exists()).toBe(false)
	})

	it("says that the agenda is the one kept when the till has no network", () => {
		store.fromCache = true
		store.cachedAt = new Date("2026-11-10T13:58:00").getTime()

		const wrapper = mountIt()

		expect(wrapper.get("[data-test='agenda-offline']").text()).toContain("No network")
	})

	it("says no network when the till loses it after the agenda was shown, and never « nobody is booked » for a day it could not read", async () => {
		store.loaded = true
		store.available = true
		store.appointments = []
		network.isOffline = false
		const wrapper = mountIt()
		expect(wrapper.find("[data-test='agenda-no-network']").exists()).toBe(false)

		network.isOffline = true
		for (const listener of network.listeners) listener({ isOffline: true, transition: "went-offline" })
		await wrapper.vm.$nextTick()

		expect(wrapper.find("[data-test='agenda-no-network']").exists()).toBe(true)
		expect(wrapper.find("[data-test='agenda-empty']").exists()).toBe(false)
		network.isOffline = false
	})

	it("does not say « no agenda kept » over the appointments of the day it has just read", () => {
		store.loaded = true
		store.available = true
		store.heldDate = store.date
		network.isOffline = true
		expect(store.appointments.length).toBeGreaterThan(0)
		expect(mountIt().find("[data-test='agenda-no-network']").exists()).toBe(false)
		network.isOffline = false
	})

	it("says that nothing can be shown when the till has no network and kept nothing, and when the agenda cannot be read", () => {
		store.loaded = false
		network.isOffline = true
		expect(mountIt().find("[data-test='agenda-no-network']").exists()).toBe(true)

		network.isOffline = false
		store.failed = true
		expect(mountIt().find("[data-test='agenda-failed']").exists()).toBe(true)
	})

	it("moves the day with its arrows and reads that day again", async () => {
		load.mockClear()
		const wrapper = mountIt()

		await wrapper.get("[data-test='agenda-next']").trigger("click")
		await wrapper.get("[data-test='agenda-previous']").trigger("click")
		await wrapper.get("[data-test='agenda-previous']").trigger("click")

		expect(store.day).toBe("2026-11-09")
		expect(load.mock.calls.map(([day]) => day)).toEqual(["2026-11-11", "2026-11-10", "2026-11-09"])
	})

	describe("on a day that is closed, or has other hours", () => {
		it("says nothing on a normal day, or when the site does not say", () => {
			expect(mountIt().find("[data-test='agenda-salon']").exists()).toBe(false)

			store.salon = { state: "open", reason: null, label: null, periods: [["09:00", "18:00"]] }
			expect(mountIt().find("[data-test='agenda-salon']").exists()).toBe(false)
		})

		it("says the day is closed and why, with the number of appointments booked before the closing to move or cancel", () => {
			store.salon = { state: "closed", reason: "holiday", label: "Christmas Day", periods: [] }
			store.appointments = [
				row("BKG-9", "Maya", "10:00", "11:00", { to_handle: "closed" }),
				row("BKG-10", "Luc", "14:00", "15:00", { to_handle: "closed" }),
				row("BKG-11", "Luc", "16:00", "17:00", { state: "started", clock: { state: "running" } }),
			]
			const wrapper = mountIt()

			const notice = wrapper.get("[data-test='agenda-salon']")
			expect(notice.text()).toContain("Closed that day")
			expect(notice.text()).toContain("Christmas Day")
			expect(wrapper.get("[data-test='agenda-to-handle']").text()).toContain("2 booked before the closing")
			expect(wrapper.get("[data-test='agenda-to-handle']").text()).toContain("None is cancelled by itself")
		})

		it("names the reason when the site gives no label, and does not count what nobody has to handle", () => {
			store.salon = { state: "closed", reason: "weekly_off", label: null, periods: [] }
			const wrapper = mountIt()

			expect(wrapper.get("[data-test='agenda-salon']").text()).toContain("Weekly day off")
			expect(wrapper.find("[data-test='agenda-to-handle']").exists()).toBe(false)
		})

		it("marks an appointment booked before the closing « To handle », and one under way as it was", () => {
			store.salon = { state: "closed", reason: "closure", label: null, periods: [] }
			// Two hours tall: a block shorter than 64 px has no room for its pill
			store.appointments = [
				row("BKG-9", "Maya", "10:00", "12:00", { to_handle: "closed" }),
				row("BKG-2", "Luc", "13:30", "15:30", { state: "started", clock: { state: "running" } }),
			]
			const wrapper = mountIt()

			expect(wrapper.get("[data-test='block-BKG-9']").text()).toContain("To handle")
			expect(wrapper.get("[data-test='block-BKG-2']").text()).toContain("In progress")
		})

		it("offers no free hour to book: nobody works that day", () => {
			store.salon = { state: "closed", reason: "holiday", label: null, periods: [] }
			store.appointments = []

			expect(mountIt().findAll("[data-test^='free-']")).toHaveLength(0)
		})

		it("keeps the free hours of a day with other hours, and says the hours", () => {
			store.salon = { state: "special", reason: "special_hours", label: "Late opening", periods: [["10:00", "14:00"]] }
			const wrapper = mountIt()

			expect(wrapper.get("[data-test='agenda-salon-title']").text()).toBe("Special hours")
			expect(wrapper.get("[data-test='agenda-salon']").text()).toContain("10:00–14:00 · Late opening")
			expect(wrapper.findAll("[data-test^='free-']").length).toBeGreaterThan(0)
		})

		it("draws the appointments of a person who is away, marked « To handle », and says how many, on a day the salon is open", () => {
			store.salon = { state: "open", reason: null, label: null, periods: [["09:00", "18:00"]] }
			store.appointments = [row("BKG-9", "Sonia", "10:00", "12:00", { to_handle: "away" })]
			const wrapper = mountIt()

			expect(wrapper.get("[data-test='column-off-Sonia']").text()).toContain("On leave")
			expect(wrapper.get("[data-test='block-BKG-9']").text()).toContain("To handle")
			expect(wrapper.get("[data-test='agenda-away']").text()).toContain("1 appointments of a person who is away that day")
			expect(wrapper.find("[data-test='agenda-salon']").exists()).toBe(false)
			expect(wrapper.find("[data-test='column-Sonia'] [data-test^='free-']").exists()).toBe(false)
		})

		it("lists the rows to handle on a phone, with no free hour", () => {
			ui.isDesktop = false
			store.salon = { state: "closed", reason: "holiday", label: null, periods: [] }
			store.appointments = [row("BKG-9", "Luc", "10:00", "11:00", { to_handle: "closed" })]
			const wrapper = mountIt()

			expect(wrapper.get("[data-test='row-BKG-9']").text()).toContain("To handle")
			expect(wrapper.findAll("[data-test^='free-']")).toHaveLength(0)
		})
	})

	it("says the site's booking has nothing for this till once it answered so, never before", () => {
		const fresh = useAppointmentsStore()

		store.loaded = false
		store.available = false
		expect(fresh.unanswered).toBe(false)
		store.loaded = true
		expect(fresh.unanswered).toBe(true)
		store.available = true
		expect(fresh.unanswered).toBe(false)
	})

	it("is not available when the site has no agenda for this till", () => {
		store.available = false
		store.people = []
		store.appointments = []

		expect(mountIt().find("[data-test='agenda-unavailable']").exists()).toBe(true)
	})

	describe("on a phone", () => {
		beforeEach(() => {
			ui.isDesktop = false
		})

		it("lists the day of the cashier's own column first, with the other people and everybody as chips", () => {
			const wrapper = mountIt()

			expect(wrapper.findAll("[data-test^='agenda-chip-']").map((node) => node.attributes("data-test"))).toEqual([
				"agenda-chip-Luc",
				"agenda-chip-Maya",
				"agenda-chip-Sonia",
				"agenda-chip-Camille",
				"agenda-chip-all",
			])
			expect(wrapper.get("[data-test='agenda-chip-Luc']").text()).toContain("Me — Luc")
			expect(wrapper.find("[data-test='row-BKG-1']").exists()).toBe(true)
			expect(wrapper.find("[data-test='row-BKG-4']").exists()).toBe(false)
		})

		it("lists a colleague's day as busy rows, and everybody's under « All »", async () => {
			const wrapper = mountIt()

			await wrapper.get("[data-test='agenda-chip-Maya']").trigger("click")
			expect(wrapper.get("[data-test='row-busy-2']").text()).toContain("Busy")

			await wrapper.get("[data-test='agenda-chip-all']").trigger("click")
			expect(wrapper.findAll("[data-test^='row-']")).toHaveLength(4)
		})

		it("lists an appointment nobody has as to assign, not as a colleague's (neoffice-maintenance#3185)", async () => {
			store.appointments = [...store.appointments, busy("busy-9", null, "11:00", "12:00")]
			const wrapper = mountIt()

			await wrapper.get("[data-test='agenda-chip-all']").trigger("click")
			const text = wrapper.get("[data-test='row-busy-9']").text()

			expect(text).toContain("To assign")
			expect(text).toContain("An appointment without a person")
			expect(text).not.toContain("Busy")
			expect(wrapper.get("[data-test='row-busy-2']").text()).toContain("A colleague's appointment")
		})

		it("calls a free hour free, and not a button that books, where the site cannot book", () => {
			store.capabilities = { ...store.capabilities, book: false }
			const wrapper = mountIt()

			const free = wrapper.get("[data-test='free-630']")
			expect(free.text()).toBe("Free hour")
			expect(free.attributes("disabled")).toBeDefined()
		})

		it("opens the sheet of the row touched and books from a free hour", async () => {
			const wrapper = mountIt()

			await wrapper.get("[data-test='row-BKG-2']").trigger("click")
			expect(store.selectedKey).toBe("BKG-2")

			await wrapper.get("[data-test='free-630']").trigger("click")
			expect(wrapper.emitted("new-appointment")[0][0]).toMatchObject({ from: 630, person: { sales_person: "Luc" } })
		})
	})

	// Jérémy, 16.11: « vous avez de la place jeudi ? » answered in a second, without leaving the day
	describe("the band of the week", () => {
		const week = [
			["2026-11-09", 300],
			["2026-11-10", 180],
			["2026-11-11", 0],
			["2026-11-12", 90],
			["2026-11-13", 240],
			["2026-11-14", 420],
			["2026-11-15", null],
		].map(([date, free]) => ({ date, working: free === null ? 0 : 2, worked_minutes: 960, free_minutes: free || 0 }))

		it("says each day's free time, the day shown marked, a full day and a day nobody works told apart", () => {
			store.week = week
			const days = mountIt().findAll("[data-test='agenda-week'] button")

			expect(days).toHaveLength(7)
			expect(days[1].attributes("aria-pressed")).toBe("true")
			expect(days[3].text()).toContain("1 h 30")
			expect(days[2].text()).toContain("Full")
			expect(days[6].text()).toContain("Nobody works")
		})

		it("says « Closed » for a day the site says is closed, never a free time (neoffice-maintenance#3161)", () => {
			store.week = week.map((d, at) => (at === 0 ? { ...d, working: 0, worked_minutes: 0, free_minutes: 0, closed: true, reason: "closure", label: null } : d))
			const days = mountIt().findAll("[data-test='agenda-week'] button")

			expect(days[0].text()).toContain("Closed")
			expect(days[0].text()).not.toContain("free")
			expect(days[0].text()).not.toContain("Nobody works")
			expect(days[3].text()).toContain("1 h 30")
		})

		//// Neoffice — gray-400 stands at 1.69 on white and gray-500 under 4.5 (28.12.2026): what a closed day says is read as its name is, on a phone and on a computer
		it("writes « Closed » and « Nobody works » in the grey of the day's name, not in a trace", () => {
			store.week = week.map((d, at) => (at === 0 ? { ...d, closed: true } : d))
			const days = mountIt().findAll("[data-test='agenda-week'] button")

			for (const at of [0, 6]) {
				const said = days[at].findAll("span").filter((span) => /^(Closed|Nobody works|—)$/.test(span.text()))
				expect(said).toHaveLength(2)
				for (const span of said) {
					expect(span.classes()).toContain("text-gray-600")
					expect(span.classes()).not.toContain("text-gray-400")
				}
			}
		})

		//// Neoffice — a day is 46 px wide on a phone (24.12.2026): each one says its number and its free time in few letters, and all of it to who listens
		it("says each day in few letters for a phone, and whole to who listens", () => {
			store.week = week.map((d, at) => (at === 0 ? { ...d, closed: true } : d))
			const days = mountIt().findAll("[data-test='agenda-week'] button")
			const brief = (at) => days[at].get("[data-test='week-brief']").text()

			expect([brief(0), brief(2), brief(3), brief(6)]).toEqual(["Closed", "Full", "1 h 30", "—"])
			expect(days[6].attributes("aria-label")).toContain("Nobody works")
			expect(days[3].attributes("aria-label")).toContain("1 h 30")
			expect(days[3].get("[data-test='week-name']").text()).not.toContain("12")
		})

		//// Neoffice — « 122 h 30 » was cut on a phone 360 px wide (24.12.2026): from a hundred hours, the hours alone; who listens hears it whole
		it("says a hundred hours and more without their minutes", () => {
			store.week = week.map((d, at) => (at < 2 ? { ...d, free_minutes: at ? 5970 : 7350 } : d))
			const days = mountIt().findAll("[data-test='agenda-week'] button")
			const brief = (at) => days[at].get("[data-test='week-brief']").text()

			expect([brief(0), brief(1)]).toEqual(["122 h", "99 h 30"])
			expect(days[0].attributes("aria-label")).toContain("122 h 30")
		})

		it("has one line of commands on a phone: « Today » on another day, the reading again on today", async () => {
			store.day = "" // the day the till is in
			const wrapper = mountIt()
			const hidden = (name) => wrapper.get(`[data-test='${name}']`).classes().includes("hidden")
			expect(store.isToday).toBe(true)
			expect([hidden("agenda-today"), hidden("agenda-refresh")]).toEqual([true, false])

			store.day = "2026-11-12"
			await flushPromises()

			expect([hidden("agenda-today"), hidden("agenda-refresh")]).toEqual([false, true])
			// a wider screen shows both, whatever the day
			for (const name of ["agenda-today", "agenda-refresh"]) expect(wrapper.get(`[data-test='${name}']`).attributes("class")).toMatch(/sm:inline-(block|flex)/)
		})

		//// Neoffice — Thursday's appointments stood under « Friday » until Friday answered, and for good when it did not (24.12.2026)
		it("leaves nothing of another day to touch under the date shown, and says when that day could not be read", async () => {
			store.heldDate = store.date
			const wrapper = mountIt()
			const drawn = () => wrapper.get("[data-test='agenda-grid'],[data-test='agenda-list']")
			expect(drawn().attributes("inert")).toBeUndefined()

			store.day = "2026-11-12"
			store.failed = false
			await flushPromises()
			expect(drawn().attributes("inert")).toBeDefined()
			expect(drawn().classes()).toContain("pointer-events-none")
			expect(wrapper.find("[data-test='agenda-failed']").exists()).toBe(false)

			store.failed = true
			await flushPromises()
			expect(wrapper.find("[data-test='agenda-failed']").exists()).toBe(true)
		})

		it("goes to the day touched", async () => {
			store.week = week
			const wrapper = mountIt()

			await wrapper.findAll("[data-test='agenda-week'] button")[3].trigger("click")

			expect(store.date).toBe("2026-11-12")
			expect(load).toHaveBeenCalledWith("2026-11-12")
		})

		it("goes to any date chosen beyond the week, once the field is left alone for a moment", async () => {
			//// Neoffice — a typed date is read after a pause, not at every value the field passes through (neoffice-maintenance#3164): the test lets it pass
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
			const wrapper = mountIt()

			await wrapper.get("[data-test='agenda-date']").setValue("2026-12-03")
			await wrapper.get("[data-test='agenda-date']").trigger("change")
			vi.advanceTimersByTime(600)
			await flushPromises()
			vi.useRealTimers()

			expect(store.date).toBe("2026-12-03")
		})
	})

	// 16.11: at the counter a finger drags too (a long press), and the mark says before the drop whether it holds
	describe("an appointment dragged in the agenda", () => {
		const pointer = (type, target, { x = 10, y = 10, kind = "mouse" } = {}) => {
			const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 })
			Object.defineProperty(event, "pointerType", { value: kind })
			target.dispatchEvent(event)
		}
		let wrapper
		const elementFromPoint = document.elementFromPoint
		beforeEach(() => {
			vi.useFakeTimers()
			checkMove.mockClear()
			wrapper = mountIt()
			const column = wrapper.get("[data-test='column-Maya']").element
			document.elementFromPoint = () => column
		})
		afterEach(() => {
			wrapper.unmount()
			document.elementFromPoint = elementFromPoint
			vi.useRealTimers()
		})

		it("follows a finger held still a moment, and drops on the person under it", async () => {
			pointer("pointerdown", wrapper.get("[data-test='block-BKG-4']").element, { kind: "touch" })
			await vi.advanceTimersByTimeAsync(500)
			pointer("pointermove", window, { y: 60, kind: "touch" })
			pointer("pointerup", window, { y: 60, kind: "touch" })

			expect(wrapper.emitted("move-to")?.[0]?.[0]).toMatchObject({ person: "Maya", day: "2026-11-10" })
		})

		it("lets a finger that moves at once scroll the agenda, and drags nothing", async () => {
			pointer("pointerdown", wrapper.get("[data-test='block-BKG-4']").element, { kind: "touch" })
			pointer("pointermove", window, { y: 60, kind: "touch" })
			await vi.advanceTimersByTimeAsync(500)
			pointer("pointerup", window, { y: 60, kind: "touch" })

			expect(wrapper.emitted("move-to")).toBeUndefined()
		})

		it("says in the mark, before the drop, whether the hour holds there", async () => {
			checkMove.mockResolvedValue({ ok: false, why: "Maya is with a customer." })
			pointer("pointerdown", wrapper.get("[data-test='block-BKG-4']").element)
			pointer("pointermove", window, { y: 60 })
			await vi.advanceTimersByTimeAsync(300)
			await flushPromises()

			expect(checkMove).toHaveBeenCalledWith("BKG-4", expect.stringMatching(/^2026-11-10 \d\d:\d\d:00$/), "Maya")
			expect(wrapper.get("[data-test='agenda-drop']").text()).toContain("Maya is with a customer.")
		})
	})
})
