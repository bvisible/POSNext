/**
 * //// Neoffice — added file (no upstream equivalent). « Plus de papier » is written in the header of the till (asked on 27.12.2026): it was a red dot of 8 px on the printer's icon, whose words came
 * //// under a mouse, and that a phone did not even show.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s)
})
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ currentShift: null }) }))
vi.mock("@/components/common/ActionButton.vue", () => ({ default: { template: "<button><slot /></button>" } }))
vi.mock("@/components/common/StatusBadge.vue", () => ({ default: { template: "<span />" } }))
vi.mock("@/components/common/UserMenu.vue", () => ({ default: { template: "<div />" } }))
vi.mock("@/components/common/LanguageSwitcher.vue", () => ({ default: { template: "<div />" } }))

const { default: POSHeader } = await import("../POSHeader.vue")

let wrapper
const header = (props = {}) => {
	wrapper = mount(POSHeader, { props: { currentTime: "10:00", userName: "Cashier", hasOpenShift: true, ...props }, global: { mocks: { __: globalThis.__ } }, attachTo: document.body })
	return wrapper
}
const pill = () => wrapper.find("[data-test=printer-pill]")
const words = () => wrapper.find("[data-test=printer-words]")
const lacks = (trouble, more = {}) => ({ printer: "p1", label: "Till", trouble, place: "", receipts: true, drawer: true, ...more })
afterEach(() => wrapper?.unmount())

describe("the header of a till", () => {
	it("says nothing while its printer has all it needs", () => {
		header({ printerTroubles: [] })
		expect(pill().exists()).toBe(false)
	})

	it("writes « No more paper », in red: no ticket comes out", () => {
		header({ printerTroubles: [lacks("paper")] })
		expect(pill().text()).toBe("No more paper")
		expect(pill().classes()).toContain("bg-red-100")
	})

	it("is amber for what does not stop the tickets", () => {
		header({ printerTroubles: [lacks("drawer")] })
		expect(pill().text()).toBe("Drawer unplugged")
		expect(pill().classes()).toContain("bg-amber-100")
		expect(pill().classes()).not.toContain("bg-red-100")
	})

	it("says what to do at a tap, and closes by itself once it is done", async () => {
		header({ printerTroubles: [lacks("paper")] })
		expect(words().exists()).toBe(false)
		await pill().trigger("click")
		expect(words().text()).toContain("No more paper in the printer Till")
		expect(words().text()).toContain("Put a new roll in.")
		await wrapper.setProps({ printerTroubles: [] })
		expect(words().exists()).toBe(false)
	})

	it("lets who took the drawer away say so, and says nothing of it to anybody else", async () => {
		const gone = () => wrapper.find("[data-test=no-more-drawer]")
		header({ printerTroubles: [lacks("drawer")] })
		await pill().trigger("click")
		expect(words().text()).toContain("no longer plugged into the printer Till")
		expect(gone().exists()).toBe(false)
		await wrapper.setProps({ printerTroubles: [lacks("drawer", { mayBeGone: true })] })
		expect(gone().text()).toBe("I no longer have a drawer")
		await gone().trigger("click")
		expect(wrapper.emitted("no-more-drawer")).toEqual([["p1"]])
		expect(words().exists()).toBe(false)
	})

	it("has the place of the version and of the till's name on a tablet held upright: cut there, they said « v3 » and one letter", async () => {
		header({ printerTroubles: [], profileName: "Front till" })
		const span = (words) => wrapper.findAll("span").find((one) => words.test(one.text()))
		for (const words of [/^v\S/, /^Front till$/]) expect(span(words).classes(), String(words)).not.toContain("max-lg:!hidden")
		await wrapper.setProps({ printerTroubles: [lacks("drawer")] })
		for (const words of [/^v\S/, /^Front till$/]) expect(span(words).classes(), String(words)).toContain("max-lg:!hidden")
	})

	// The width in pixels: the till's sheet knows no `2xl`, and a class it does not know hides nothing
	it("has the place of the time since the opening on a laptop, where the name of the till was cut to two letters", async () => {
		header({ printerTroubles: [], shiftDuration: "4 Hours" })
		const sinceTheOpening = () => wrapper.find('span[label="Shift Open:"]')
		expect(sinceTheOpening().classes()).not.toContain("max-[1535px]:!hidden")
		await wrapper.setProps({ printerTroubles: [lacks("paper")] })
		expect(sinceTheOpening().classes()).toContain("max-[1535px]:!hidden")
	})

	it("says the printers of the stations too, the most pressing on the sign and all of them at a tap", async () => {
		header({ printerTroubles: [lacks("paper", { printer: "p2", label: "Star kitchen", place: "Kitchen", receipts: false, drawer: false }), lacks("low")] })
		expect(pill().text()).toContain("Kitchen · No more paper")
		expect(pill().text()).toContain("2")
		await pill().trigger("click")
		expect(wrapper.findAll("[data-test=printer-trouble]")).toHaveLength(2)
	})

	it("says nothing of the printer in a cut: what the till knows of it is old", () => {
		header({ isOffline: true, printerTroubles: [lacks("paper")] })
		expect(pill().exists()).toBe(false)
	})

	it("leaves its words out on a phone when another sign stands beside it, and makes room as they do", () => {
		header({ isRestaurantMode: true, ordersToSend: 1, printerTroubles: [lacks("paper")] })
		expect(pill().find("span").classes()).toContain("max-sm:sr-only")
		expect(wrapper.find("[data-test=restaurant-till-label]").classes()).toContain("max-lg:!hidden")
		expect(wrapper.find("[data-test=refresh]").element.closest(".max-lg\\:\\!hidden, .max-sm\\:\\!hidden")).not.toBe(null)
		wrapper.unmount()
		header({ isRestaurantMode: true, printerTroubles: [lacks("paper")] })
		expect(pill().find("span").classes()).not.toContain("max-sm:sr-only")
		expect(wrapper.find("[data-test=restaurant-till-label]").classes()).toContain("max-lg:!hidden")
	})
})
