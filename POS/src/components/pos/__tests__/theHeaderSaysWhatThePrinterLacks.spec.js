/**
 * //// Neoffice — added file (no upstream equivalent). « Plus de papier » is written in the header of the till (asked on 27.12.2026): it was a red dot of 8 px on the printer's icon, whose words came
 * //// under a mouse, and that a phone did not even show.
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { mount } from "@vue/test-utils"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s)
})
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ currentShift: null }) }))
vi.mock("@/components/common/ActionButton.vue", () => ({ default: { template: "<button><slot /></button>" } }))
vi.mock("@/components/common/StatusBadge.vue", () => ({ default: { template: "<span />" } }))
vi.mock("@/components/common/UserMenu.vue", () => ({ default: { template: '<div data-test="person" />' } }))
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

	// jsdom draws nothing: every width is looked at on a screen by `till-says-what-the-printer-lacks` (scripts/e2e of neoffice-devops)
	describe("leaves the header its room", () => {
		const start = () => wrapper.find(".header-start")

		it("has the place of the till's name on a tablet held upright, never the clock's: cut there, they said one letter and « 17:5 »", async () => {
			header({ printerTroubles: [], profileName: "Front till" })
			expect(start().find(".till-name").text()).toContain("Front till")
			expect(start().find(".till-name").classes()).not.toContain("max-lg:!hidden")
			await wrapper.setProps({ printerTroubles: [lacks("drawer")] })
			expect(start().find(".till-name").classes()).toContain("max-lg:!hidden")
			expect(start().find(".clock").text()).toBe("10:00")
			expect(start().find(".clock").classes().join(" ")).not.toContain("!hidden")
		})

		it("shows a part of its start whole or not at all: each is a box of the row, the time since the opening the first to go, then the clock", () => {
			header({ profileName: "Front till", shiftDuration: "4 Hours" })
			const boxes = [...start().element.children]
			const of = (selector) => boxes.findIndex((box) => box.matches(selector) || box.querySelector(selector))
			expect(of(".till-name")).toBe(0)
			expect(of('[text="10:00"]')).toBe(1)
			expect(of('[label="Shift Open:"]')).toBe(2)
			// what has no room on the line goes to a second one, below the edge of the box
			const rule = readFileSync(path.resolve(__dirname, "../POSHeader.vue"), "utf8").match(/\.header-start \{([^}]*)\}\s*\.header-start > \*[^{]*\{([^}]*)\}/)
			expect(rule[1]).toMatch(/flex-wrap: wrap;/)
			expect(rule[1]).toMatch(/overflow: hidden;/)
			const high = (css) => css.match(/height: ([\d.]+rem);/)[1]
			expect(high(rule[2])).toBe(high(rule[1]))
		})

		it("has the place of the person's name, of the label of the till and of the antenna before the menu's own", async () => {
			header({ isRestaurantMode: true, printerTroubles: [] })
			const person = () => wrapper.find("[data-test=person]").attributes("name-gives-way")
			const label = () => wrapper.find("[data-test=restaurant-till-label]").classes()
			const antenna = () => wrapper.find("[data-test=sync]").classes()
			expect(person()).toBe("false")
			expect(label()).not.toContain("max-[1439px]:!hidden")
			expect(antenna()).not.toContain("max-sm:!hidden")
			await wrapper.setProps({ printerTroubles: [lacks("off")] })
			expect(person()).toBe("true")
			expect(label()).toContain("max-[1439px]:!hidden")
			expect(antenna()).toContain("max-sm:!hidden")
		})

		it("is cut when there is no room at all, the name of the station first and never to a letter", async () => {
			header({ printerTroubles: [lacks("paper", { place: "Kitchen, Pizza" })] })
			const place = () => wrapper.find("[data-test=printer-place]").classes()
			// from the row of the header down to the word, nothing holds its width
			expect(wrapper.find("[data-test=header-end]").classes()).toContain("min-w-0")
			expect(pill().element.parentElement.classList.contains("min-w-0")).toBe(true)
			expect(pill().classes()).toContain("max-w-full")
			expect(place()).toEqual(expect.arrayContaining(["truncate", "min-w-[2.25rem]", "shrink-[9999]"]))
			await wrapper.setProps({ printerTroubles: [lacks("paper", { place: "Bar" })] })
			expect(place()).toContain("shrink-0")
			expect(place()).not.toContain("min-w-[2.25rem]")
		})
	})

	it("says the printers of the stations too, the most pressing on the sign and all of them at a tap", async () => {
		header({ printerTroubles: [lacks("paper", { printer: "p2", label: "Star kitchen", place: "Kitchen", receipts: false, drawer: false }), lacks("low")] })
		expect(pill().text()).toContain("Kitchen · No more paper")
		expect(pill().text()).toContain("2")
		await pill().trigger("click")
		expect(wrapper.findAll("[data-test=printer-trouble]")).toHaveLength(2)
		await wrapper.setProps({ printerTroubles: [lacks("off", { place: "Kitchen", receipts: false, drawer: false })] })
		expect(pill().text()).toBe("Kitchen · Offline")
	})

	it("says nothing of the printer in a cut: what the till knows of it is old", () => {
		header({ isOffline: true, printerTroubles: [lacks("paper")] })
		expect(pill().exists()).toBe(false)
	})

	it("leaves its words out on a phone when another sign stands beside it, and makes room as they do", () => {
		header({ isRestaurantMode: true, ordersToSend: 1, printerTroubles: [lacks("paper")] })
		expect(pill().find("span").classes()).toContain("max-sm:sr-only")
		expect(wrapper.find("[data-test=refresh]").element.closest(".max-lg\\:\\!hidden, .max-sm\\:\\!hidden")).not.toBe(null)
		wrapper.unmount()
		header({ isRestaurantMode: true, printerTroubles: [lacks("paper")] })
		expect(pill().find("span").classes()).not.toContain("max-sm:sr-only")
	})
})
