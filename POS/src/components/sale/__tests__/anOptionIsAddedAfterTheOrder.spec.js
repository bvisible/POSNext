/**
 * //// Neoffice — added file (no upstream equivalent). An option that is not offered when the dish is ordered is added afterwards (asked on 23.12.2026: « une
 * //// bière, où on puisse ajouter […] grenadine, mais […] ça vient pas par défaut […] après si on va dedans […] un petit bouton pour choisir une option »).
 * //// The window the till opens by itself shows the groups asked at the order only; the pencil of the line shows them all. On a line of two beers, the
 * //// grenadine goes to the number of beers the waiter says, one unless told otherwise, on a line of their own.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s)
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
	Button: { emits: ["click"], template: "<button :disabled='$attrs.disabled' @click=\"$emit('click')\"><slot /></button>" },
	Dialog: { template: "<div><slot name='body-content' /><slot name='actions' /></div>" },
}))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn() }),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }) }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileCurrency: "CHF" }) }))

const SIZE = {
	name: "Size",
	group_name: "Size",
	selection_type: "Single",
	required: 1,
	ask_when_ordering: 1,
	options: [{ option_name: "Small" }, { option_name: "Large", price_adjustment: 2 }],
}
const SYRUP = {
	name: "Syrup",
	group_name: "Syrup",
	selection_type: "Single",
	required: 0,
	ask_when_ordering: 0,
	options: [{ option_name: "Grenadine", price_adjustment: 0.5, is_default: 1 }, { option_name: "Mint", price_adjustment: 0.5 }],
}
vi.mock("@/stores/restaurant", () => ({
	useRestaurantStore: () => ({
		getModifiersForItem: (code) => (code === "BEER" ? [SYRUP] : code === "TEA" ? [SIZE, SYRUP] : []),
	}),
}))

const { usePOSCartStore } = await import("@/stores/posCart")
const { default: ItemModifiersDialog } = await import("../ItemModifiersDialog.vue")

const drink = (code) => ({
	item_code: code,
	item_name: code,
	item_group: "Drinks",
	rate: 6,
	price_list_rate: 6,
	uom: "Unit",
	stock_uom: "Unit",
	conversion_factor: 1,
	item_uoms: [],
	is_stock_item: 0,
})

let cart
let dialog
beforeEach(() => {
	setActivePinia(createPinia())
	cart = usePOSCartStore()
	dialog = mount(ItemModifiersDialog, { global: { mocks: { __: globalThis.__ } } })
})

const button = (text) => dialog.findAll("button").find((one) => one.text().startsWith(text))
const units = () => dialog.find("[data-option-units]")
const lines = () =>
	cart.invoiceItems.map((line) => {
		const chosen = line.posa_item_modifiers ? JSON.parse(line.posa_item_modifiers) : []
		const names = chosen.flatMap((group) => group.options.map((option) => option.name))
		return `${line.quantity}× ${names.join("+") || "plain"} @${line.rate}`
	})

async function pencil(row = cart.invoiceItems[0]) {
	dialog.vm.open(row)
	await flushPromises()
}

describe("the window of the options", () => {
	it("shows only what is asked at the order when the till opens it on a dish just added", async () => {
		cart.addItem(drink("TEA"), 1, false, null, { asksOptions: true })
		dialog.vm.open(cart.invoiceItems[0], { atOrder: true })
		await flushPromises()

		expect(button("Large")).toBeTruthy()
		expect(button("Grenadine")).toBeUndefined()
	})

	it("shows every option from the pencil of the line, and chooses none that was not asked for", async () => {
		cart.addItem(drink("TEA"))
		await pencil()

		expect(button("Large")).toBeTruthy()
		expect(button("Grenadine")).toBeTruthy()
		await button("Small").trigger("click")
		await button("Confirm").trigger("click")
		// Grenadine is the first choice of its group: opening the window to choose a size does not pour it
		expect(lines()).toEqual(["1× Small @6"])
	})

	it("adds the option to a line that has one unit without asking for how many", async () => {
		cart.addItem(drink("BEER"))
		await pencil()
		await button("Grenadine").trigger("click")

		expect(units().exists()).toBe(false)
		await button("Confirm").trigger("click")
		expect(lines()).toEqual(["1× Grenadine @6.5"])
	})
})

//// Neoffice — asked on 25.12.2026: the name of a group may be corrected while an order holds one of its options
describe("a line whose group of options was given another name since", () => {
	it("opens with its option ticked, and keeps it with its price", async () => {
		cart.addItem(drink("BEER"))
		cart.invoiceItems[0].posa_item_modifiers = JSON.stringify([{ group: "Sirup", options: [{ name: "Grenadine", price_adjustment: 0.5 }] }])
		await pencil()
		await button("Confirm").trigger("click")

		expect(lines()).toEqual(["1× Grenadine @6.5"])
		expect(JSON.parse(cart.invoiceItems[0].posa_item_modifiers)[0].group).toBe("Syrup")
	})
})

describe("an option added to a line of several", () => {
	beforeEach(() => cart.addItem(drink("BEER"), 3))

	it("goes to one of them unless told otherwise, on a line of its own under the others", async () => {
		await pencil()
		expect(units().exists()).toBe(false)
		await button("Grenadine").trigger("click")

		expect(units().text()).toContain("For how many?")
		expect(units().find("[data-units]").text()).toBe("1")
		await button("Confirm").trigger("click")
		await flushPromises()

		expect(lines()).toEqual(["2× plain @6", "1× Grenadine @6.5"])
		expect(cart.grandTotal).toBeCloseTo(18.5)
	})

	it("goes to the number the waiter says", async () => {
		await pencil()
		await button("Mint").trigger("click")
		await units().find("[data-units-more]").trigger("click")
		await button("Confirm").trigger("click")

		expect(lines()).toEqual(["1× plain @6", "2× Mint @6.5"])
		expect(cart.grandTotal).toBeCloseTo(19)
	})

	it("stays on the one line when it is for all of them, and never for more than there are", async () => {
		await pencil()
		await button("Mint").trigger("click")
		for (let press = 0; press < 5; press++) await units().find("[data-units-more]").trigger("click")
		expect(units().find("[data-units]").text()).toBe("3")
		await button("Confirm").trigger("click")

		expect(lines()).toEqual(["3× Mint @6.5"])
	})

	it("leaves the line whole when a remark alone is written, as before", async () => {
		await pencil()
		await dialog.find("textarea").setValue("no ice")
		expect(units().exists()).toBe(false)
		await button("Confirm").trigger("click")

		expect(lines()).toEqual(["3× plain @6"])
		expect(cart.invoiceItems[0].posa_special_instructions).toBe("no ice")
	})

	it("takes the remark with the option, and leaves the others as they were", async () => {
		await pencil()
		await button("Grenadine").trigger("click")
		await dialog.find("textarea").setValue("light")
		await button("Confirm").trigger("click")

		expect(cart.invoiceItems.map((line) => line.posa_special_instructions)).toEqual(["", "light"])
	})

	it("changes the options of the whole line once it carries some", async () => {
		await pencil()
		await button("Mint").trigger("click")
		await units().find("[data-units-more]").trigger("click")
		await button("Confirm").trigger("click")

		await pencil(cart.invoiceItems[1])
		await button("Grenadine").trigger("click")
		expect(units().exists()).toBe(false)
		await button("Confirm").trigger("click")
		expect(lines()).toEqual(["1× plain @6", "2× Grenadine @6.5"])
	})

	it("starts again at one on the next line it is opened on", async () => {
		await pencil()
		await button("Mint").trigger("click")
		await units().find("[data-units-more]").trigger("click")
		await button("Cancel").trigger("click")
		await pencil()
		await button("Mint").trigger("click")

		expect(units().find("[data-units]").text()).toBe("1")
	})

	it("keeps where the drink stands at the bar: two sent and one with grenadine are not a third drink to pour", async () => {
		cart.invoiceItems[0].kds_status = "Pending"
		await pencil()
		await button("Grenadine").trigger("click")
		await button("Confirm").trigger("click")

		expect(cart.invoiceItems.map((line) => [line.quantity, line.kds_status])).toEqual([
			[2, "Pending"],
			[1, "Pending"],
		])
		expect(cart.hasUnsentChanges).toBe(true)
	})
})
