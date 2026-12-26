/**
 * //// Neoffice — added file (no upstream equivalent). The send window under a waiter's finger, seen on a phone on 26.12.2026: the options of a burger were cut (« Ketchup, Mayonnaise, Moutar… », its cooking
 * //// out of sight), a line was held back by a box of 20 px only, and the buttons were 28 px high. The widths themselves are looked at on a screen, by the scenario
 * //// restaurant-options-on-a-waiters-screen of neoffice-devops. The window of the options, just before it, has the same buttons.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s)
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
	Button: { template: "<button><slot /></button>" },
	Dialog: { props: ["modelValue", "options"], template: "<div v-if='modelValue'><h2>{{ options.title }}</h2><slot name='body-content' /><slot name='actions' /></div>" },
}))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn() }) }))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }) }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileCurrency: "CHF" }) }))
vi.mock("@/stores/restaurant", () => ({
	useRestaurantStore: () => ({
		stationLabel: () => "Kitchen",
		getStationForItem: () => ({ station: "k1", station_name: "Kitchen" }),
		getModifiersForItem: () => [{ name: "Cooking", group_name: "Cooking", required: 1, selection_type: "Single", options: [{ option_name: "Rare", price_adjustment: 0 }] }],
		serviceRhythm: "Called by the room",
	}),
}))

const { usePOSCartStore } = await import("@/stores/posCart")
const { default: SendToKitchenDialog } = await import("../SendToKitchenDialog.vue")
const { default: ItemModifiersDialog } = await import("../ItemModifiersDialog.vue")

const dish = (item_code) => ({ item_code, item_name: item_code, item_group: "Plats", rate: 10, uom: "Unit", stock_uom: "Unit", conversion_factor: 1, item_uoms: [] })
const FOUR = ["Ketchup", "Mayonnaise", "Mustard", "Rare"]

let cart
let dialog
const lineOf = (name) => dialog.findAll("[data-send-line]").find((line) => line.text().includes(name))
const smallButtonsOf = (window) => window.findAll("button").filter((button) => !button.classes().includes("min-h-[44px]")).map((button) => button.text())
const ticked = () => dialog.findAll("input[type=checkbox]").map((box) => box.element.checked)

beforeEach(async () => {
	setActivePinia(createPinia())
	cart = usePOSCartStore()
	dialog = mount(SendToKitchenDialog, { attachTo: document.body, global: { mocks: { __: globalThis.__ } } })
	cart.setRestaurantTable({ name: "t1", area: "hall" })
	cart.addItem(dish("burger"))
	cart.addItem(dish("soup"))
	Object.assign(cart.invoiceItems[0], { posa_item_modifiers: JSON.stringify([{ group: "g", options: FOUR.map((name) => ({ name })) }]), posa_special_instructions: "without onions, the sauces on the side" })
	dialog.vm.open()
	await dialog.vm.$nextTick()
})
afterEach(() => dialog.unmount())

describe("the send window under a finger", () => {
	it("holds a dish back, and takes it again, by a touch anywhere on its line", async () => {
		expect(ticked()).toEqual([true, true])

		await lineOf("soup").get("[data-line-name]").trigger("click")
		expect(ticked()).toEqual([true, false])

		await lineOf("soup").get("[data-line-name]").trigger("click")
		expect(ticked()).toEqual([true, true])
	})

	it("leaves a dish the kitchen already has as it is", async () => {
		cart.invoiceItems[1].kds_status = "Preparing"
		dialog.vm.open()
		await dialog.vm.$nextTick()

		await lineOf("soup").get("[data-line-name]").trigger("click")

		expect(ticked()).toEqual([true])
		expect(lineOf("soup").element.tagName).toBe("DIV")
	})

	it("says every option and the whole remark of a dish, on as many lines as they take", () => {
		const options = lineOf("burger").get("[data-line-options]")

		expect(options.text()).toBe(FOUR.join(", "))
		for (const words of [options, lineOf("burger").get("[data-line-remark]")]) expect(words.classes()).not.toContain("truncate")
	})

	it("has no button smaller than a finger", () => {
		expect(smallButtonsOf(dialog)).toEqual([])
	})
})

describe("the window of the options under a finger", () => {
	it("has no button smaller than a finger either: its options, « Cancel », « Confirm »", async () => {
		const options = mount(ItemModifiersDialog, { global: { mocks: { __: globalThis.__ } } })
		options.vm.open(cart.invoiceItems[0])
		await options.vm.$nextTick()

		expect(options.findAll("button").map((button) => button.text())).toEqual(expect.arrayContaining(["Rare", "Cancel", "Confirm"]))
		expect(smallButtonsOf(options)).toEqual([])
		options.unmount()
	})
})
