/**
 * //// Neoffice — added file (no upstream equivalent). A guest sends two soups, the answer is lost, he wants one after all and sends again (25.12.2026): the site had the first order, and keeps
 * //// it. The page told him « Order sent! », and he found two soups on his bill. The pages are mounted as he meets them, over the real store, with the site answering through `fetch`.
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
const { useGuestOrderStore } = await import("@/stores/guestOrder")
const { offlineState } = await import("@/utils/offline/offlineState")

const API = "/api/method/pos_next.api.guest_ordering."
const SOUP = { item_code: "SOUP", item_name: "Soup", price: 9.5 }
const BEER = { item_code: "BEER", item_name: "Beer", price: 5 }

let network, written, wrapper, guest
const total = () => [...written.values()].reduce((sum, { qty, rate }) => sum + qty * rate, 0)
const site = {
	create_takeaway_token: () => ({ token: "tok-1" }),
	validate_token: () => ({ valid: true, mode: "restaurant", table: { name: "t1", table_name: "T1" }, currency: "CHF", guest_account_mode: "Not Proposed" }),
	get_guest_menu: () => ({ categories: [] }),
	get_order_status: ({ rows = "[]" }) => ({
		invoice: "SINV-1",
		items: [...written.values()].map((line) => ({ ...line, item_name: line.item_code })),
		grand_total: total(),
		ordered_rows: Object.fromEntries(JSON.parse(rows).filter((row) => written.has(row)).map((row) => [row, written.get(row).qty])),
	}),
	submit_guest_order: ({ items }) => {
		for (const line of JSON.parse(items)) if (!written.has(line.row)) written.set(line.row, line)
		return { invoice: "SINV-1", status: "sent_to_kitchen" }
	},
}

beforeEach(() => {
	setActivePinia(createPinia())
	window.sessionStorage.clear()
	network = "there"
	written = new Map()
	globalThis.fetch = vi.fn(async (url, init) => {
		if (network === "cut") throw new TypeError("Failed to fetch")
		const message = site[String(url).split(API)[1]](JSON.parse(init?.body || "{}"))
		if (network === "loses the answer") throw new TypeError("Failed to fetch")
		return { ok: true, json: async () => ({ message }) }
	})
	guest = useGuestOrderStore()
})
afterEach(() => {
	wrapper?.unmount()
	offlineState.setServerOnline(true, { silent: true })
	vi.restoreAllMocks()
})

async function settle() {
	for (let round = 0; round < 6; round++) await flushPromises()
}
async function open(page) {
	wrapper = mount(page, { global: { mocks: { __: globalThis.__, $router: { back: vi.fn() } }, stubs: { GuestMenuView: true, GuestCheckout: true, GuestAccountSheet: true } } })
	await settle()
}
const press = async (text) => {
	await wrapper.findAll("button").find((button) => button.text() === text).trigger("click")
	await settle()
}
const said = () => wrapper.find("[data-test=already-ordered]")
const isSent = () => wrapper.text().includes("Order sent!")
/** Two soups are sent, and only the answer is lost. */
async function twoSoupsWithoutAnAnswer(button) {
	guest.addToCart(SOUP, 2)
	await settle()
	network = "loses the answer"
	await press(button)
	expect(wrapper.text()).toContain("Network error. Please try again.")
	expect(isSent()).toBe(false)
	network = "cut"
}
/** What the look at the site finds, told to the page as it is on the phone. */
async function theSiteIsBack() {
	offlineState.setServerOnline(false)
	await new Promise((resolve) => setTimeout(resolve, 200))
	network = "there"
	offlineState.setServerOnline(true)
	await vi.waitFor(() => expect(guest.unanswered).toBe(false))
	await settle()
}

describe("the page of a table's code", () => {
	beforeEach(() => open(GuestOrder))

	it("says what is ordered to a guest who wanted less of it, never that his smaller order was sent", async () => {
		await twoSoupsWithoutAnAnswer("Send Order")
		guest.updateCartQty(0, 1)
		await settle()
		network = "there"
		await press("Send Order")

		expect(said().text()).toContain("Your order had already arrived")
		expect(said().text()).toContain("2 × Soup")
		expect(said().text()).toContain("To change it, please ask the staff.")
		expect(isSent()).toBe(false)

		await press("OK")
		expect(said().exists()).toBe(false)
		expect(isSent()).toBe(false)
	})

	it("says it first, then that the dish ordered in its place was sent", async () => {
		await twoSoupsWithoutAnAnswer("Send Order")
		guest.removeFromCart(0)
		guest.addToCart(BEER)
		await settle()
		network = "there"
		await press("Send Order")

		expect(said().text()).toContain("2 × Soup")
		expect(isSent()).toBe(false)
		await press("OK")
		expect(said().exists()).toBe(false)
		expect(isSent()).toBe(true)
	})

	it("says it by itself once the site is back, to a guest who has taken everything off", async () => {
		await twoSoupsWithoutAnAnswer("Send Order")
		guest.removeFromCart(0)
		await settle()
		expect(said().exists()).toBe(false)

		await theSiteIsBack()
		expect(said().text()).toContain("2 × Soup")
	})

	it("says by itself that the order was sent, once the site is back and has it as he wants it", async () => {
		await twoSoupsWithoutAnAnswer("Send Order")
		await theSiteIsBack()

		expect(isSent()).toBe(true)
		expect(said().exists()).toBe(false)
		expect(guest.cart).toEqual([])
		expect(wrapper.text()).not.toContain("Network error")
	})
})

describe("the page of a takeaway order", () => {
	it("shows what is to be paid, and why it is more than he asks for now", async () => {
		await open(TakeawayOrder)
		await twoSoupsWithoutAnAnswer("Pay & Order")
		guest.updateCartQty(0, 1)
		await settle()
		network = "there"
		await press("Pay & Order")

		expect(said().text()).toContain("2 × Soup")
		expect(wrapper.findComponent({ name: "GuestCheckout" }).isVisible()).toBe(true)
		expect(guest.orderTotal).toBe(19)
	})
})
