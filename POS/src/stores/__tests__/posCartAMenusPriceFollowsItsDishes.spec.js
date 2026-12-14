/**
 * //// Neoffice — added file (no upstream equivalent). The lines of a composed menu in the cart (gastro menus, tester, 14.12.2026): the price of the
 * //// menu rides on one line and follows the dishes that stay; a dish of a menu is one dish, so no button and no field makes two of it.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? `${s} ${args.join(" ")}` : s)
})
const warnings = vi.hoisted(() => [])
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({
		showSuccess: vi.fn(),
		showError: vi.fn(),
		showWarning: (message) => warnings.push(message),
		showInfo: vi.fn(),
	}),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }),
}))

const { usePOSCartStore } = await import("../posCart")
const { menuItemToCartItem } = await import("@/utils/cartLineUnits")
const { linesOf, startCompose, togglePick } = await import("@/utils/menuCompose")

const dish = (item, supplement = 0) => ({ item, item_name: item, stock_uom: "Nos", item_uoms: [], supplement })
const MENU = {
	name: "GASTRO",
	menu_name: "Menu Gastro",
	price: 45,
	courses: [
		{ course_name: "Entrée", choose: 1, items: [dish("SALADE"), dish("CARPACCIO", 12)] },
		{ course_name: "Plat", choose: 1, items: [dish("ROTI"), dish("POISSON", 8.5)] },
		{ course_name: "Dessert", choose: 1, items: [dish("TARTE")] },
	],
}

describe("a composed menu in the cart", () => {
	let cart
	const line = (code) => cart.invoiceItems.find((i) => i.item_code === code)
	const rates = () => cart.invoiceItems.map((i) => [i.item_code, i.price_list_rate, i.quantity])

	beforeEach(() => {
		warnings.length = 0
		setActivePinia(createPinia())
		cart = usePOSCartStore()
		const state = startCompose(MENU, 1)
		togglePick(state, MENU, 0, "Entrée", "CARPACCIO")
		togglePick(state, MENU, 0, "Plat", "POISSON")
		for (const wanted of linesOf(MENU, state, () => "g1")) cart.addItem(menuItemToCartItem(wanted))
	})

	it("starts with the price on the first dish and each supplement on its dish", () => {
		expect(rates()).toEqual([
			["CARPACCIO", 57, 1],
			["POISSON", 8.5, 1],
			["TARTE", 0, 1],
		])
		expect(cart.subtotal).toBe(65.5)
	})

	it("keeps the price of the menu when the dish that carries it is removed, without that dish's supplement", () => {
		cart.removeItem(line("CARPACCIO"))
		expect(rates()).toEqual([
			["POISSON", 53.5, 1],
			["TARTE", 0, 1],
		])
		expect(cart.subtotal).toBe(53.5)
	})

	it("keeps it too when another dish is removed", () => {
		cart.removeItem(line("POISSON"))
		expect(cart.subtotal).toBe(57)
	})

	it("drops the price with the last dish", () => {
		for (const code of ["CARPACCIO", "POISSON", "TARTE"]) cart.removeItem(line(code))
		expect(cart.invoiceItems).toHaveLength(0)
		expect(cart.subtotal).toBe(0)
	})

	it("takes no unit more by the + of a line, nor by the field, and says why", () => {
		expect(cart.addAPlainUnitOf(line("POISSON"))).toBe(false)
		const tarte = line("TARTE")
		cart.updateItemQuantity(tarte.item_code, 2, tarte.uom, tarte)
		expect(rates().map((row) => row[2])).toEqual([1, 1, 1])
		expect(cart.subtotal).toBe(65.5)
		expect(warnings).toEqual([
			"This dish is part of a menu: take one more from the card.",
			"This dish is part of a menu: take one more from the card.",
		])
	})

	it("never takes a dish added from the card into one of its lines, even one whose note was erased", () => {
		line("TARTE").posa_special_instructions = ""
		cart.addItem({ item_code: "TARTE", item_name: "TARTE", rate: 9, stock_uom: "Nos", item_uoms: [] })
		expect(cart.invoiceItems.filter((i) => i.item_code === "TARTE").map((i) => i.price_list_rate)).toEqual([0, 9])
	})
})
