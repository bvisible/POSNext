/**
 * //// Neoffice — added file (no upstream equivalent). The options of the dishes were read once, when the till opened: an option given to a dish, or a group of options changed, was saved and the till
 * //// did not ask for it until the page was loaded again (asked on 23.12.2026: « des options qu'on peut mettre dans l'article, qu'il soit bien enregistré »).
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ settings: { enable_restaurant_mode: 1 } }) }))
vi.mock("@/utils/offline/db", () => {
	const table = () => ({ clear: vi.fn(), bulkPut: vi.fn(), put: vi.fn(), toArray: vi.fn(() => []) })
	return { db: { restaurant_areas: table(), restaurant_tables: table(), transaction: (...args) => args[args.length - 1]() } }
})
vi.mock("@/utils/logger", () => ({ logger: { create: () => new Proxy({}, { get: () => vi.fn() }) } }))
globalThis.__ = (s) => s

const { useRestaurantStore } = await import("../restaurant")

const SAUCES = { name: "Sauces", applicable_items: ["Pasta"], applicable_item_groups: [] }
let options
const read = (method) => call.mock.calls.filter(([called]) => called === `pos_next.api.restaurant.${method}`).length

describe("the options the till asks for", () => {
	beforeEach(() => {
		vi.useFakeTimers()
		setActivePinia(createPinia())
		options = []
		call.mockReset()
		call.mockImplementation(async (method) => (method.endsWith("get_all_product_option_groups") ? options : []))
	})
	afterEach(() => {
		vi.useRealTimers()
		delete window.frappe
	})

	it("are read again with the cards when a card editor has saved something", async () => {
		const store = useRestaurantStore()
		expect(store.getModifiersForItem("Pasta", "Mains")).toEqual([])

		options = [SAUCES]
		await store.fetchWhatTheCardsOffer()

		expect(store.getModifiersForItem("Pasta", "Mains")).toEqual([SAUCES])
		expect(read("get_active_cards")).toBe(1)
	})

	it("are read again when the server says that a card, or its options, changed on another till", async () => {
		const heard = {}
		window.frappe = { realtime: { on: (event, then) => (heard[event] = then), off: vi.fn() } }
		const store = useRestaurantStore()
		store.startRealtimeCardListeners()

		options = [SAUCES]
		heard.pos_card_updated()
		await vi.advanceTimersByTimeAsync(600)

		expect(store.getModifiersForItem("Pasta", "Mains")).toEqual([SAUCES])
	})

	it("come with the menus: one switched off at another till loses its button here (asked on 24.12.2026)", async () => {
		const heard = {}
		window.frappe = { realtime: { on: (event, then) => (heard[event] = then), off: vi.fn() } }
		useRestaurantStore().startRealtimeCardListeners()

		heard.pos_card_updated()
		await vi.advanceTimersByTimeAsync(600)

		expect(read("get_active_menus")).toBe(1)
	})

	it.each(["POSSale", "POSManage"])("are read again by %s when the card editor or the options' screen says so", (page) => {
		const source = readFileSync(`src/pages/${page}.vue`, "utf8")

		expect(source).toContain('@cards-updated="restaurantStore.fetchWhatTheCardsOffer()"')
		expect(source).toMatch(/<ProductOptionsEditor[^>]*@options-updated="restaurantStore\.fetchModifierGroups\(\)"/)
	})
})
