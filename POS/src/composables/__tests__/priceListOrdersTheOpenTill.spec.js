/**
 * //// Neoffice — added file (no upstream equivalent). The price list the business arranged, in the till's store: offline, a page of the browser's copy is a page of the
 * //// list and not of the alphabet; a category is asked of the server by its own name; and a list changed at the office reaches the till that is open, which goes back to
 * //// « All » when the category it shows is gone.
 * @vitest-environment jsdom
 */
import { flushPromises } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

const section = (label, ...groups) => ({ label, color: "", groups })
const HAIR = { item_group: "Hair", label: "Hair", child_groups: ["Hair", "Women", "Men"], sections: [section("", "Hair"), section("Women", "Women"), section("Men", "Men")], items: { CUT: [1, 45] } }
const CARE = { item_group: "Care", label: "Care", child_groups: ["Care"], sections: [section("", "Care")], items: {} }
const COPY = [
	{ item_code: "BEARD", item_name: "Beard", item_group: "Men" },
	{ item_code: "BLOW", item_name: "Blow-dry", item_group: "Women" },
	{ item_code: "CUT", item_name: "Cut", item_group: "Women" },
	{ item_code: "MASK", item_name: "Mask", item_group: "Care" },
]
const state = vi.hoisted(() => ({ offline: true, groups: [], handlers: [], calls: [] }))
const call = vi.hoisted(() =>
	vi.fn(async (method, params = {}) => {
		state.calls.push([method, params])
		if (method === "pos_next.api.pos_profile.get_pos_profile_data") return { pos_profile: { item_groups: [] }, item_groups_hierarchy: state.groups }
		if (method === "pos_next.api.items.get_item_groups") return state.groups
		return []
	})
)

vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("frappe-ui", () => ({ call, createResource: () => ({ reload: vi.fn(), submit: vi.fn(), fetch: vi.fn() }) }))
vi.mock("@/utils/offline", () => ({ isOffline: () => state.offline }))
vi.mock("@/utils/offline/items", () => ({ updateItemBatchSerialData: vi.fn(async () => {}) }))
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: {
		getCacheStats: vi.fn(async () => ({ items: 4, cacheReady: true, lastSync: null })),
		searchCachedItems: vi.fn(async (_term, limit = 50, from = 0) => COPY.slice(from, from + limit)),
		searchCachedItemsByGroup: vi.fn(async (groups, limit = 50, from = 0) => COPY.filter((item) => groups.includes(item.item_group)).slice(from, from + limit)),
		countCachedItemsByGroup: vi.fn(async (groups) => COPY.filter((item) => groups.includes(item.item_group)).length),
		cacheItems: vi.fn(async () => {}),
		setShowVariantsAsItems: vi.fn(async () => {}),
	},
}))
vi.mock("@/composables/useRealtimePosProfile", () => ({
	useRealtimePosProfile: () => ({
		onPosProfileUpdate: (handler) => {
			state.handlers.push(handler)
			return () => {}
		},
	}),
}))
vi.mock("@/utils/performanceConfig", () => ({ performanceConfig: { get: (key) => (key === "itemsPerPage" ? 2 : 100) } }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ settings: {}, showVariantsAsItems: false }) }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileWarehouse: null }) }))
vi.mock("@/stores/stock", () => ({
	useStockStore: () => ({ getDisplayStock: () => 0, server: new Map(), init: vi.fn(), update: vi.fn(), refresh: vi.fn(), reconcileReservations: vi.fn() }),
}))

const { useItemSearchStore } = await import("@/stores/itemSearch")
const shown = (store) => store.filteredItems.map((item) => item.item_code)

async function theTill(groups) {
	state.groups = groups
	const store = useItemSearchStore()
	await store.setPosProfile("Till", false)
	await store.setSelectedItemGroup(null)
	await flushPromises()
	return store
}

beforeEach(() => {
	globalThis.__ = (text) => text
	setActivePinia(createPinia())
	Object.assign(state, { offline: true, handlers: [], calls: [] })
	sessionStorage.clear()
})

describe("the browser's copy of the articles", () => {
	it("is paged in the order of the list, title after title", async () => {
		const store = await theTill([CARE, HAIR])
		expect(shown(store)).toEqual(["MASK", "CUT"])
		await store.fetchPage(2)
		expect(shown(store)).toEqual(["BLOW", "BEARD"])
		await store.setSelectedItemGroup("Hair")
		expect(shown(store)).toEqual(["CUT", "BLOW"])
	})

	it("stays paged by name in a till without a list", async () => {
		const store = await theTill([{ item_group: "Men", child_groups: [] }])
		expect(shown(store)).toEqual(["BEARD", "BLOW"])
	})
})

describe("the server", () => {
	it("is asked for a category by its own name, not group by group", async () => {
		const store = await theTill([CARE, HAIR])
		state.offline = false
		state.calls = []
		await store.setSelectedItemGroup("Hair")
		const asked = state.calls.filter(([method]) => method.startsWith("pos_next.api.items.get_items") && !method.endsWith("count"))
		expect(asked.map(([method, params]) => [method, params.item_group])).toEqual([["pos_next.api.items.get_items", "Hair"]])
	})
})

describe("a list changed at the office", () => {
	const told = () => state.handlers.at(-1)({ pos_profile: "Till", change_type: "price_list_updated" })

	it("gives the open till its new order", async () => {
		const store = await theTill([CARE, HAIR])
		state.offline = false
		state.groups = [HAIR, CARE]
		await told()
		expect(store.itemGroups.map((group) => group.item_group)).toEqual(["Hair", "Care"])
		expect(shown(store)).toEqual(["CUT", "MASK"])
	})

	it("takes the till back to every article when the category it shows is gone", async () => {
		const store = await theTill([CARE, HAIR])
		await store.setSelectedItemGroup("Care")
		state.groups = [HAIR]
		await told()
		expect(store.selectedItemGroup).toBeNull()
	})

	it("leaves the till as it is when the network is away", async () => {
		const store = await theTill([CARE, HAIR])
		call.mockRejectedValueOnce(new Error("offline"))
		await told()
		expect(store.itemGroups).toHaveLength(2)
	})
})
