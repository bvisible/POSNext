/**
 * //// Neoffice — added file (no upstream equivalent). « Multiple choices » means several (found on 25.12.2026: a hot dog's « Ketchup, Mayonnaise, Mustard » kept the first one touched). The
 * //// field « Max Selections » of a group is born at 1 and no window of the till shows it: a group switched to « Multiple » kept that 1, and the till refused a second option without a word.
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
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn() }) }))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false, settings: {} }) }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileCurrency: "CHF" }) }))

const SAUCES = ["Ketchup", "Mayonnaise", "Mustard"]
const till = vi.hoisted(() => ({ group: {} }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ getModifiersForItem: () => [till.group], getStationForItem: () => ({ station: "Kitchen" }) }) }))

const { usePOSCartStore } = await import("@/stores/posCart")
const { default: ItemModifiersDialog } = await import("../ItemModifiersDialog.vue")
const { default: PhoneOptionsSheet } = await import("@/components/restaurant/phone/PhoneOptionsSheet.vue")
const { mostChoices } = await import("@/utils/optionGroups")

const HOT_DOG = {
	item_code: "HOT-DOG",
	item_name: "Hot dog",
	item_group: "Snacks",
	rate: 8,
	price_list_rate: 8,
	uom: "Unit",
	stock_uom: "Unit",
	conversion_factor: 1,
	item_uoms: [],
	is_stock_item: 0,
}
const several = (said) => ({ name: "Sauces", group_name: "Sauces", required: 0, selection_type: "Multiple", ...said, options: SAUCES.map((option_name) => ({ option_name, price_adjustment: 0 })) })

// What each screen keeps when every sauce is touched, one after the other
const SCREENS = {
	"the till's window": async (cart, line) => {
		const window = mount(ItemModifiersDialog, { global: { mocks: { __: globalThis.__ } } })
		window.vm.open(line)
		await flushPromises()
		const press = (text) => window.findAll("button").find((one) => one.text().startsWith(text)).trigger("click")
		for (const sauce of SAUCES) await press(sauce)
		const said = window.text()
		await press("Confirm")
		return said
	},
	"the waiter's phone": async (cart, line) => {
		const sheet = mount(PhoneOptionsSheet, { global: { stubs: { teleport: true }, mocks: { __: globalThis.__ } } })
		sheet.vm.open(line)
		await flushPromises()
		for (const sauce of SAUCES) await sheet.findAll("[data-option]").find((one) => one.text().startsWith(sauce)).trigger("click")
		const said = sheet.text()
		await sheet.find("[data-confirm]").trigger("click")
		return said
	},
}

describe("a group of « Multiple choices »", () => {
	beforeEach(() => setActivePinia(createPinia()))

	async function chosen(screen, group) {
		till.group = group
		const cart = usePOSCartStore()
		cart.addItem({ ...HOT_DOG }, 1)
		const said = await SCREENS[screen](cart, cart.invoiceItems[0])
		await flushPromises()
		const kept = JSON.parse(cart.invoiceItems[0].posa_item_modifiers || "[]")
		return { said, names: kept.flatMap((one) => one.options.map((option) => option.name)) }
	}

	it.each(Object.keys(SCREENS))("keeps them all on %s, whatever 1 its « Max Selections » was born with", async (screen) => {
		const { said, names } = await chosen(screen, several({ max_selections: 1 }))
		expect(names).toEqual(SAUCES)
		expect(said).not.toContain("Max")
	})

	it.each(Object.keys(SCREENS))("stops at the limit its manager set, two or more, on %s", async (screen) => {
		const { names } = await chosen(screen, several({ max_selections: 2 }))
		expect(names).toEqual(["Ketchup", "Mayonnaise"])
	})

	it("says that limit at the till", async () => {
		const { said } = await chosen("the till's window", several({ max_selections: 2 }))
		expect(said).toContain("Max 2")
	})
})

describe("how many options of a group go together", () => {
	it.each([
		["Single", 1, 1],
		["Single", 5, 1],
		["Multiple", 1, Number.POSITIVE_INFINITY],
		["Multiple", 0, Number.POSITIVE_INFINITY],
		["Multiple", undefined, Number.POSITIVE_INFINITY],
		["Multiple", "2", 2],
	])("%s, « Max Selections » at %s: %s", (selection_type, max_selections, most) => {
		expect(mostChoices({ selection_type, max_selections })).toBe(most)
	})
})
