/**
 * //// Neoffice — added file (no upstream equivalent). The management rail of a restaurant till shows each restaurant
 * //// entry to whoever the server lets use it (NeoResto lot 1, task 3; `restaurant_can` of the till's settings):
 * //// the cards, the option groups and the preparation workflows to the restaurant's managers, the tips to whoever
 * //// may read them, the reservations to every user of the till. The till's own settings are its managers'
 * //// (product owner, 30.10.2026): the Settings entry shows to whoever may save them.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { afterEach, describe, expect, it, vi } from "vitest"

const restaurantStore = vi.hoisted(() => ({}))

vi.hoisted(() => {
	globalThis.__ = (s) => s
})

vi.mock("frappe-ui", () => ({ FeatherIcon: { template: "<i />" } }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => restaurantStore }))
// //// Neoffice — the rail reads the till's settings too: whether the company runs promotions (lot 10 of #2961)
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ settings: {} }) }))

const { default: ManagementSlider } = await import("../ManagementSlider.vue")

const RESTAURANT_ENTRIES = ["Cards", "Product Options", "Stations and flows", "Tips", "Reservations"]
const NO_RIGHT = {
	manage_floor: false,
	manage_cards: false,
	manage_options: false,
	manage_workflows: false,
	manage_settings: false,
	view_tips: false,
	edit_items: false,
	edit_prices: false,
	manage_till_settings: false,
	manage_restaurant_settings: false,
}

describe("the management rail shows the till's settings to whoever may save them", () => {
	let wrapper

	function settingsEntry(can, isEnabled = false) {
		Object.assign(restaurantStore, { can, tipsEnabled: false, isEnabled })
		wrapper = mount(ManagementSlider, { global: { mocks: { __: globalThis.__ } } })
		return wrapper.findAll("button").some((button) => button.attributes("title") === "Settings")
	}

	afterEach(() => {
		wrapper?.unmount()
	})

	it("shows the Settings entry to a till manager", () => {
		expect(settingsEntry({ ...NO_RIGHT, manage_till_settings: true })).toBe(true)
	})

	it("hides it from a cashier, whatever the restaurant lets him manage", () => {
		expect(settingsEntry({ ...NO_RIGHT, view_tips: true, manage_settings: true })).toBe(false)
	})

	it("hides it while the server has not said what the user may do", () => {
		expect(settingsEntry(undefined)).toBe(false)
	})

	// //// Neoffice — NeoResto lot 1, task 13: the restaurant's tabs of the settings are the restaurant manager's too,
	// //// at the till of HIS restaurant: the server tells the till (manage_restaurant_settings, per till)
	it("shows it to the manager of the till's own restaurant, for the restaurant's tabs", () => {
		expect(settingsEntry({ ...NO_RIGHT, manage_restaurant_settings: true }, true)).toBe(true)
	})

	it("hides it from a manager of some restaurant who may not write this till's", () => {
		// A right on the Restaurant doctype (another restaurant's manager) is not this till's restaurant
		expect(settingsEntry({ ...NO_RIGHT, manage_settings: true }, true)).toBe(false)
	})
})

describe("the management rail shows what the user may manage of the restaurant", () => {
	let wrapper

	function rail({ can, tipsEnabled = true, isEnabled = true }) {
		Object.assign(restaurantStore, { can, tipsEnabled, isEnabled })
		wrapper = mount(ManagementSlider, { global: { mocks: { __: globalThis.__ } } })
		const titles = wrapper.findAll("button").map((button) => button.attributes("title"))
		return RESTAURANT_ENTRIES.filter((entry) => titles.includes(entry))
	}

	afterEach(() => {
		wrapper?.unmount()
	})

	it("shows every restaurant entry to a manager", () => {
		const can = Object.fromEntries(Object.keys(NO_RIGHT).map((right) => [right, true]))

		expect(rail({ can })).toEqual(RESTAURANT_ENTRIES)
	})

	it("shows a cashier the tips and the reservations only", () => {
		expect(rail({ can: { ...NO_RIGHT, view_tips: true } })).toEqual(["Tips", "Reservations"])
	})

	it("shows each management entry by its own right", () => {
		expect(rail({ can: { ...NO_RIGHT, manage_cards: true } })).toEqual(["Cards", "Reservations"])
		wrapper.unmount()
		expect(rail({ can: { ...NO_RIGHT, manage_options: true } })).toEqual(["Product Options", "Reservations"])
		wrapper.unmount()
		expect(rail({ can: { ...NO_RIGHT, manage_workflows: true } })).toEqual(["Stations and flows", "Reservations"])
	})

	it("hides the tips when the restaurant takes none, whoever may read them", () => {
		expect(rail({ can: { ...NO_RIGHT, view_tips: true }, tipsEnabled: false })).toEqual(["Reservations"])
	})

	it("shows nothing it was not told the user may manage", () => {
		expect(rail({ can: undefined })).toEqual(["Reservations"])
	})

	it("shows no restaurant entry on a till that is not a restaurant till", () => {
		expect(rail({ can: { ...NO_RIGHT, manage_cards: true, view_tips: true }, isEnabled: false })).toEqual([])
	})
})

// //// Neoffice — the till's own window « Invoice History » opens from the back end of the till too (asked on 27.12.2026)
describe("the rail of the back end opens the invoice history", () => {
	let wrapper
	const entry = (props) => {
		Object.assign(restaurantStore, { can: NO_RIGHT, tipsEnabled: false, isEnabled: true })
		wrapper = mount(ManagementSlider, { props, global: { mocks: { __: globalThis.__ } } })
		return wrapper.find('[data-test="rail-invoice-history"]')
	}

	afterEach(() => {
		wrapper?.unmount()
	})

	it("to whoever the page says reads it, and says it was pressed", async () => {
		const button = entry({ manageOnly: true, invoiceHistory: true })
		expect(button.attributes("title")).toBe("Invoice History")
		await button.trigger("click")
		expect(wrapper.emitted("menu-clicked")).toEqual([["invoice-history"]])
	})

	it("to nobody else, and never on the till's own rail, which has « Invoices »", () => {
		expect(entry({ manageOnly: true }).exists()).toBe(false)
		wrapper.unmount()
		expect(entry({ invoiceHistory: true }).exists()).toBe(false)
	})
})
