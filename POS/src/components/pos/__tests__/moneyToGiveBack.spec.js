/**
 * //// Neoffice — added file (no upstream equivalent). What guests paid twice, from their phone and to the waiter who could not know, stays in the header of the till until somebody says it is
 * //// settled (25.12.2026): the message that told it is gone in a few seconds, and the money is in the drawer.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s)
})
vi.mock("dexie", () => import("@/utils/offline/__tests__/inMemoryDexie"))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ currentShift: null }) }))
vi.mock("@/components/common/ActionButton.vue", () => ({ default: { template: "<button><slot /></button>" } }))
vi.mock("@/components/common/StatusBadge.vue", () => ({ default: { template: "<span />" } }))
vi.mock("@/components/common/UserMenu.vue", () => ({ default: { template: "<div />" } }))
vi.mock("@/components/common/LanguageSwitcher.vue", () => ({ default: { template: "<div />" } }))

const { itIsSettled, keepToGiveBack, toGiveBack } = await import("@/utils/offline/moneyToGiveBack")
const { default: POSHeader } = await import("../POSHeader.vue")

let wrapper
const header = (props = {}) => {
	wrapper = mount(POSHeader, {
		props: { currentTime: "10:00", userName: "Cashier", ...props },
		global: { mocks: { __: globalThis.__ } },
		attachTo: document.body,
	})
}
const pill = () => wrapper.find("[data-test=to-give-back-pill]")
const words = () => wrapper.find("[data-test=to-give-back-words]")
// //// Neoffice — an hour of the day the test is played: the list also says the day of what is older, and a day written here is one, from the next one on.
const today = (hours, minutes) => new Date().setHours(hours, minutes, 0, 0)
const T4 = { sale: "a", invoice: "SINV-1", place: "T4", amount: 20, at: today(12, 38) }
const T7 = { sale: "b", invoice: "SINV-2", place: "T7", amount: 5.5, at: today(12, 41) }

afterEach(async () => {
	wrapper?.unmount()
	for (const { sale } of [...toGiveBack.value]) await itIsSettled(sale)
})

describe("the money to give back to guests", () => {
	it("is nowhere in the header while nobody paid twice", () => {
		header()
		expect(pill().exists()).toBe(false)
	})

	it("is counted there, the network being back or cut again", async () => {
		await keepToGiveBack(T4)
		await keepToGiveBack(T7)
		header()
		expect(pill().text().replace(/\s+/g, " ")).toBe("To give back 25.50")

		await wrapper.setProps({ isOffline: true, pendingInvoicesCount: 1 })
		expect(pill().exists()).toBe(true)
		expect(wrapper.find("[data-test=offline-pill]").exists()).toBe(true)
	})

	// The width itself is looked at on a screen: jsdom draws nothing
	describe("where the header has no room to spare", () => {
		/** "phone", "tablet" (a phone too), "laptop" (all three) or "": where it is left out */
		const gone = (selector) => {
			const classes = wrapper.find(selector).classes()
			return { "max-[1439px]:!hidden": "laptop", "max-lg:!hidden": "tablet", "max-sm:!hidden": "phone" }[classes.find((one) => /^max-.*:!hidden$/.test(one) && !one.includes("359"))] || ""
		}
		const inWords = (sign, word) => {
			const at = sign.findAll("span").find((span) => span.text() === word)
			return !at.classes().includes("max-sm:sr-only")
		}

		it("takes the place of what can wait: the label of the till, the full screen, then the refresh", async () => {
			document.documentElement.requestFullscreen = vi.fn()
			const places = () => ["restaurant-till-label", "fullscreen-toggle", "refresh"].map((name) => gone(`[data-test=${name}]`))
			try {
				header({ isRestaurantMode: true })
				expect(places()).toEqual(["", "", ""])

				await keepToGiveBack(T4)
				expect(places()).toEqual(["laptop", "phone", "phone"])
				await wrapper.setProps({ isOffline: true })
				expect(places()).toEqual(["laptop", "phone", "tablet"])

				await itIsSettled(T4.sale)
				expect(places()).toEqual(["laptop", "phone", "phone"])
			} finally {
				delete document.documentElement.requestFullscreen
			}
		})

		it("leaves its word to a second sign, which leaves its own: each keeps its picture and its number", async () => {
			await keepToGiveBack(T4)
			header()
			expect(inWords(pill(), "To give back")).toBe(true)

			await wrapper.setProps({ isOffline: true, pendingInvoicesCount: 1 })
			const offline = wrapper.find("[data-test=offline-pill]")
			expect([inWords(pill(), "To give back"), inWords(offline, "Offline")]).toEqual([false, false])
			expect([pill().find("svg").exists(), offline.find("svg").exists()]).toEqual([true, true])

			await wrapper.setProps({ isOffline: false, ordersToSend: 1 })
			const toSend = wrapper.find("[data-test=to-send-pill]")
			expect([inWords(pill(), "To give back"), inWords(toSend, "To send")]).toEqual([false, false])
			expect(toSend.find("svg").exists()).toBe(true)

			await itIsSettled(T4.sale)
			expect(inWords(wrapper.find("[data-test=to-send-pill]"), "To send")).toBe(true)
		})

		it("leaves its word on a tablet too when three signs stand there: one letter of it was left", async () => {
			const lacksPaper = { printer: "p1", label: "Till", trouble: "paper", place: "", receipts: true, drawer: true }
			await keepToGiveBack(T4)
			header({ ordersToSend: 1, printerTroubles: [lacksPaper] })
			const words = () => ["to-send-pill", "to-give-back-pill", "printer-pill"].map((name) => wrapper.find(`[data-test=${name}] > span`).classes().includes("max-lg:sr-only"))
			expect(words()).toEqual([true, true, true])
			await wrapper.setProps({ printerTroubles: [] })
			expect(wrapper.find("[data-test=to-give-back-pill] > span").classes()).not.toContain("max-lg:sr-only")
		})
	})

	it("says at a tap to which table, how much and why", async () => {
		await keepToGiveBack(T4)
		await keepToGiveBack(T7)
		header()
		expect(words().exists()).toBe(false)

		await pill().trigger("click")

		expect(words().text()).toContain("already paid")
		expect(words().text()).toContain("the drawer holds that much too much")
		const rows = wrapper.findAll("[data-test=paid-twice]").map((row) => row.text().replace(/\s+/g, " "))
		expect(rows).toEqual(["T4 12:38 20.00 It is settled", "T7 12:41 5.50 It is settled"])
	})

	it("says of an appointment collected twice its own reason, and nothing of a phone (29.12.2026)", async () => {
		const why = "This appointment had already been collected: invoice SINV-1. To give the money back, make a return of invoice SINV-2."
		await keepToGiveBack({ sale: "c", invoice: "SINV-2", place: "Lea", amount: 50, at: today(12, 40), why })
		header()
		await pill().trigger("click")
		expect(words().text()).toContain(why)
		expect(words().text()).not.toContain("already paid")
	})

	// //// Neoffice — money nobody settled the same evening is still there the next morning
	it("says the day of what was not paid today", async () => {
		await keepToGiveBack({ ...T4, at: new Date(2026, 11, 24, 12, 38).getTime() })
		header()
		await pill().trigger("click")

		expect(wrapper.find("[data-test=paid-twice]").text()).toMatch(/24.*2026.*12:38/)
	})

	it("goes only when it is said to be settled, table by table", async () => {
		await keepToGiveBack(T4)
		await keepToGiveBack(T7)
		header()
		await pill().trigger("click")

		await wrapper.findAll("[data-test=it-is-settled]")[0].trigger("click")
		await flushPromises()
		expect(wrapper.findAll("[data-test=paid-twice]")).toHaveLength(1)
		expect(pill().text()).toContain("5.50")

		await wrapper.find("[data-test=it-is-settled]").trigger("click")
		await flushPromises()
		expect(pill().exists()).toBe(false)
		expect(words().exists()).toBe(false)
	})
})
