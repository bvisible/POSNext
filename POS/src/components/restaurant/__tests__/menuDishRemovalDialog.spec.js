/**
 * //// Neoffice — added file (no upstream equivalent). The question on the price of a menu one of whose dishes was taken off (asked 14.12.2026):
 * //// asked only where the restaurant chose it, the price kept unless the waiter writes an amount, never more than the menu.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { reactive } from "vue"

vi.hoisted(() => {
	globalThis.__ = (text, replace) => (replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text)
})
const stores = vi.hoisted(() => ({}))
vi.mock("@/stores/posCart", () => ({ usePOSCartStore: () => stores.cart }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => stores.restaurant }))
vi.mock("@/stores/itemSearch", () => ({ useItemSearchStore: () => stores.items }))

const { default: MenuDishRemovalDialog } = await import("../MenuDishRemovalDialog.vue")

const TAKEN = { group: "g1", itemCode: "TARTE", itemName: "Tarte", menuName: "Menu Gastro", price: 45 }
let wrapper

beforeEach(() => {
	stores.cart = reactive({ menuDishTakenOff: null, takeOffMenuPrice: vi.fn() })
	stores.restaurant = reactive({ restaurantSettings: { menu_dish_removal: "Ask the waiter" } })
	stores.items = { allItems: [{ item_code: "TARTE", price_list_rate: 9.5 }], getItem: vi.fn(async () => null) }
	wrapper = mount(MenuDishRemovalDialog, {
		props: { formatPrice: (value) => `CHF ${value.toFixed(2)}` },
		global: { mocks: { __: globalThis.__ } },
		attachTo: document.body,
	})
})
afterEach(() => wrapper.unmount())

const find = (name) => wrapper.find(`[data-test="menu-removal-${name}"]`)
async function takeOffADish(removed = TAKEN) {
	stores.cart.menuDishTakenOff = { ...removed }
	await flushPromises()
}

describe("the price of a menu one of whose dishes was taken off", () => {
	it("is kept without a word where the restaurant chose so", async () => {
		stores.restaurant.restaurantSettings.menu_dish_removal = "Keep the menu price"
		await takeOffADish()
		expect(find("dialog").exists()).toBe(false)
		expect(stores.cart.menuDishTakenOff).toBeNull()
	})

	it("is asked where the restaurant chose so, with the dish's card price written", async () => {
		await takeOffADish()
		expect(find("title").text()).toBe("Tarte is off the menu « Menu Gastro ».")
		expect(find("amount").element.value).toBe("9.50")
		expect(find("take-off").text()).toBe("Lower the menu to CHF 35.50")
		expect(document.activeElement).toBe(find("keep").element)
	})

	it("changes nothing when the price is kept", async () => {
		await takeOffADish()
		await find("keep").trigger("click")
		expect(stores.cart.takeOffMenuPrice).not.toHaveBeenCalled()
		expect(find("dialog").exists()).toBe(false)
	})

	it("takes off the amount the waiter wrote, with a comma too", async () => {
		await takeOffADish()
		await find("amount").setValue("5,50")
		await find("take-off").trigger("click")
		expect(stores.cart.takeOffMenuPrice).toHaveBeenCalledWith("g1", 5.5)
		expect(find("dialog").exists()).toBe(false)
	})

	it.each(["46", "-3", "1e", "abc"])("refuses %s in words", async (typed) => {
		await takeOffADish()
		await find("amount").setValue(typed)
		expect(find("problem").exists()).toBe(true)
		expect(find("take-off").attributes("disabled")).toBeDefined()
		await find("amount").trigger("keydown.enter")
		expect(stores.cart.takeOffMenuPrice).not.toHaveBeenCalled()
	})

	it("writes no amount for a dish with no price on the card", async () => {
		await takeOffADish({ ...TAKEN, itemCode: "AMUSE" })
		expect(find("amount").element.value).toBe("")
		expect(find("take-off").attributes("disabled")).toBeDefined()
	})
})
