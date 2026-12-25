/**
 * //// Neoffice — added file (no upstream equivalent). The page of a guest who scans the code of his table, or who comes back to his takeaway order, while the network is cut (25.12.2026):
 * //// it told him that his code was invalid and to ask the staff for another one, and the takeaway page threw away the session of an order that may be paid. Mounted as a guest meets
 * //// them, over the real store, with the server answering through `fetch`.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (msgid, args) => (args ? msgid.replace(/\{(\d+)\}/g, (_match, index) => args[Number(index)]) : msgid)
})
vi.mock("vue-router", async (importOriginal) => ({ ...(await importOriginal()), useRoute: () => ({ params: { token: "tok-1" } }) }))
vi.mock("@/composables/useTabTitle", () => ({ useTabTitle: () => {} }))

const { default: GuestOrder } = await import("../GuestOrder.vue")
const { default: TakeawayOrder } = await import("../TakeawayOrder.vue")
const { offlineState } = await import("@/utils/offline/offlineState")

const API = "/api/method/pos_next.api.guest_ordering."
const KEY = "pos_next_takeaway_token"

let network, refused, calls, wrapper

const ANSWERS = {
	create_takeaway_token: { token: "tok-new", name: "GOT-1" },
	validate_token: {
		valid: true,
		mode: "restaurant",
		table: { name: "TBL-1", table_name: "T1", area_name: "Room 1" },
		currency: "CHF",
		restaurant_name: "The Bistro",
		qr_order_validation: "Direct to Kitchen",
		guest_account_mode: "Not Proposed",
	},
	get_guest_menu: { categories: [] },
	get_order_status: { invoice: null, items: [], grand_total: 0, net_total: 0 },
}

beforeEach(() => {
	setActivePinia(createPinia())
	window.sessionStorage.clear()
	network = "open"
	refused = {}
	calls = []
	globalThis.fetch = vi.fn(async (url, init) => {
		const call = String(url).split(API)[1]
		calls.push([call, JSON.parse(init?.body || "{}").token])
		if (network === "cut") throw new TypeError("Failed to fetch")
		if (refused[call]) return { ok: false, status: 417, json: async () => ({ exc_type: "ValidationError", _server_messages: JSON.stringify([JSON.stringify({ message: refused[call] })]) }) }
		return { ok: true, json: async () => ({ message: ANSWERS[call] }) }
	})
})
afterEach(() => {
	wrapper?.unmount()
	offlineState.setServerOnline(true, { silent: true })
	vi.restoreAllMocks()
})

async function settle() {
	for (let round = 0; round < 5; round++) await flushPromises()
}
async function open(page) {
	wrapper = mount(page, { global: { mocks: { __: globalThis.__, $router: { back: vi.fn() } }, stubs: { GuestMenuView: true, GuestCart: true, GuestCheckout: true, GuestAccountSheet: true } } })
	await settle()
}
const tryAgain = async () => {
	await wrapper.findAll("button").find((button) => button.text() === "Try again").trigger("click")
	await settle()
}
const asked = (name) => calls.filter(([call]) => call === name)
/** What the look at the site finds, told to the page as it is on the phone. */
const theSiteIs = (there) => {
	network = there ? "open" : "cut"
	offlineState.setServerOnline(there)
}

describe("the page of a table's code", () => {
	it("opened in a cut says so, and never that the code is invalid; it opens at a press once the network is back", async () => {
		network = "cut"
		await open(GuestOrder)
		expect(wrapper.text()).toContain("Network error. Please try again.")
		expect(wrapper.text()).not.toContain("Invalid or expired link")

		network = "open"
		await tryAgain()
		expect(wrapper.text()).toContain("T1")
		expect(wrapper.text()).not.toContain("Network error")
	})

	// Pressed as the site came back, « Try again » was answered by the last look, a few seconds old: the guest read the same words again, the site being there
	it("opens by itself once the site is back", async () => {
		theSiteIs(false)
		await open(GuestOrder)
		expect(wrapper.text()).toContain("Network error. Please try again.")
		await new Promise((resolve) => setTimeout(resolve, 200))

		theSiteIs(true)
		await vi.waitFor(() => expect(wrapper.text()).toContain("T1"))
		expect(wrapper.text()).not.toContain("Network error")
		expect(asked("validate_token")).toHaveLength(2)
	})

	it("already open, is left as it is when the site comes back", async () => {
		await open(GuestOrder)
		theSiteIs(false)
		await new Promise((resolve) => setTimeout(resolve, 200))
		theSiteIs(true)
		await new Promise((resolve) => setTimeout(resolve, 200))
		expect(asked("validate_token")).toHaveLength(1)
	})

	it("a cut between the code and the menu is a cut too", async () => {
		let first = true
		const answered = globalThis.fetch
		globalThis.fetch = vi.fn(async (...args) => {
			if (!first) network = "cut"
			first = false
			return answered(...args)
		})
		await open(GuestOrder)
		expect(wrapper.text()).toContain("Network error. Please try again.")
		expect(wrapper.text()).not.toContain("Invalid or expired link")
	})

	it("still says that a code is over when the site says it", async () => {
		refused.validate_token = "This session has expired or is no longer active."
		await open(GuestOrder)
		expect(wrapper.text()).toContain("Invalid or expired link")
	})

	it("says what the site answered when it is the menu that is missing: another code would change nothing", async () => {
		refused.get_guest_menu = "No guest menu is configured. Please contact staff."
		await open(GuestOrder)
		expect(wrapper.text()).toContain("No guest menu is configured. Please contact staff.")
		expect(wrapper.text()).not.toContain("Invalid or expired link")
	})
})

describe("the page of a takeaway order", () => {
	it("opened again in a cut keeps the session of its order, and is back on it at a press", async () => {
		window.sessionStorage.setItem(KEY, "tok-mine")
		network = "cut"
		await open(TakeawayOrder)
		expect(wrapper.text()).toContain("Network error. Please try again.")
		expect(window.sessionStorage.getItem(KEY)).toBe("tok-mine")

		network = "open"
		await tryAgain()
		expect(asked("validate_token").at(-1)[1]).toBe("tok-mine")
		expect(asked("create_takeaway_token")).toEqual([])
	})

	it("opened again in a cut is back on its order by itself once the site is there", async () => {
		window.sessionStorage.setItem(KEY, "tok-mine")
		theSiteIs(false)
		await open(TakeawayOrder)
		await new Promise((resolve) => setTimeout(resolve, 200))

		theSiteIs(true)
		await vi.waitFor(() => expect(wrapper.text()).not.toContain("Network error"))
		expect(asked("validate_token").at(-1)[1]).toBe("tok-mine")
		expect(asked("create_takeaway_token")).toEqual([])
	})

	it("opened for the first time in a cut says it in the customer's language", async () => {
		network = "cut"
		await open(TakeawayOrder)
		expect(wrapper.text()).toContain("Network error. Please try again.")
		expect(wrapper.text()).not.toContain("Failed to fetch")
	})
})
