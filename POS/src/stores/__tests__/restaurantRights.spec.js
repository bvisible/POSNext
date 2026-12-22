/**
 * //// Neoffice — added file (no upstream equivalent). What the user may manage of the restaurant is what the server
 * //// told the till in its settings (`restaurant_can`, NeoResto lot 1, task 3), and nothing more: a right it did
 * //// not grant, or did not send yet, is refused.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn() }))
vi.mock("@/stores/posSettings", async () => {
	const { reactive } = await import("vue")
	const tillSettings = reactive({ enable_restaurant_mode: 1 })
	return {
		tillSettings,
		usePOSSettingsStore: () => ({ settings: tillSettings }),
	}
})
vi.mock("@/utils/offline/db", () => ({ db: {} }))
vi.mock("@/utils/logger", () => ({
	logger: { create: () => new Proxy({}, { get: () => vi.fn() }) },
}))

globalThis.__ = (s) => s

const { tillSettings } = await import("@/stores/posSettings")
const { RESTAURANT_RIGHTS, useRestaurantStore } = await import("../restaurant")

const NONE = Object.fromEntries(RESTAURANT_RIGHTS.map((right) => [right, false]))

describe("the restaurant store knows what the user may manage", () => {
	let store
	beforeEach(() => {
		setActivePinia(createPinia())
		delete tillSettings.restaurant_can
		store = useRestaurantStore()
	})

	it("knows the rights the server tells of: the restaurant's, the ERP's on items and prices, the till's settings (its own, its restaurant's)", () => {
		expect(RESTAURANT_RIGHTS).toEqual([
			"manage_floor",
			"set_table_status",
			"manage_cards",
			"manage_menus",
			//// Neoffice — ordering from the card and from a recipe (22.12.2026)
			"manage_shopping",
			"manage_options",
			"manage_workflows",
			"manage_settings",
			"view_tips",
			"edit_items",
			//// Neoffice — the colour of a family (an Item Group), set from the card editor (asked on 20.12.2026)
			"edit_families",
			"edit_prices",
			"create_items",
			"manage_till_settings",
			"manage_restaurant_settings",
			"compose_card_with_nora",
		])
	})

	it("grants what the server granted", () => {
		tillSettings.restaurant_can = { ...NONE, manage_cards: true, view_tips: true }

		expect(store.can).toEqual({ ...NONE, manage_cards: true, view_tips: true })
	})

	it("refuses everything until the server has said", () => {
		expect(store.can).toEqual(NONE)
	})

	it("refuses a right the server did not grant in so many words", () => {
		tillSettings.restaurant_can = { manage_floor: 1, manage_cards: "true", view_tips: null }

		expect(store.can).toEqual(NONE)
	})

	it("follows the settings when another user's are loaded", () => {
		tillSettings.restaurant_can = { ...NONE, manage_floor: true }
		expect(store.can.manage_floor).toBe(true)

		tillSettings.restaurant_can = { ...NONE }

		expect(store.can.manage_floor).toBe(false)
	})
})
