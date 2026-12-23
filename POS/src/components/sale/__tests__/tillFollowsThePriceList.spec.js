/**
 * //// Neoffice — added file (no upstream equivalent). The till of a business that arranged its price list (a salon, 23.12.2026): the buttons of its filter are its
 * //// categories, the titles of its sub-categories separate the tiles, a tile without a picture takes the colour of its title and says how long the service takes.
 * //// A till without a list is the one of itemsGridFollowsTilesPerRow.spec.js, untouched.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const settings = vi.hoisted(() => ({ tiles_per_row: "Automatic" }))
const viewMode = vi.hoisted(() => ({ current: "grid" }))
const held = vi.hoisted(() => ({}))

vi.hoisted(() => {
	globalThis.__ = (s) => s
})

vi.mock("frappe-ui", () => ({ call: vi.fn() }))
vi.mock("@/stores/posSettings", async () => {
	const { computed, reactive } = await import("vue")
	const { tilesPerRow } = await import("@/utils/tileGrid")
	const state = reactive(settings)
	return {
		usePOSSettingsStore: () => ({
			settings: state,
			displayItemCode: false,
			tilesPerRow: computed(() => tilesPerRow(state.tiles_per_row)).value,
		}),
	}
})
vi.mock("@/stores/itemSearch", async () => {
	const { ref, shallowRef } = await import("vue")
	Object.assign(held, { itemGroups: ref([]), priceList: shallowRef(null), selectedItemGroup: ref(null), searchTerm: ref(""), sortBy: ref(null) })
	const items = ref([
		{ item_code: "TEA", item_name: "Tea", item_group: "Hair", rate: 4, uom: "Nos", stock_uom: "Nos" },
		{ item_code: "CUT", item_name: "Cut", item_group: "Women", rate: 65, uom: "Nos", stock_uom: "Nos" },
		{ item_code: "WAX", item_name: "Wax", item_group: "Women", rate: 22, image: "/files/wax.jpg", uom: "Nos", stock_uom: "Nos" },
		{ item_code: "BEARD", item_name: "Beard", item_group: "Men", rate: 25, custom_color: "#22C55E", uom: "Nos", stock_uom: "Nos" },
	])
	const store = {
		filteredItems: items,
		searchTerm: held.searchTerm,
		selectedItemGroup: held.selectedItemGroup,
		selectedBrand: ref(null),
		itemGroups: held.itemGroups,
		priceList: held.priceList,
		brands: ref([]),
		loading: ref(false),
		loadingMore: ref(false),
		hasMore: ref(false),
		cacheSyncing: ref(false),
		cacheStats: ref({}),
		sortBy: held.sortBy,
		sortOrder: ref("asc"),
		totalServerItems: ref(2),
	}
	for (const name of [
		"cleanup",
		"clearSortFilter",
		"fetchPage",
		"loadAllItems",
		"loadBrands",
		"loadItemGroups",
		"loadMoreItems",
		"setCartItems",
		"setPosProfile",
		"setSelectedBrand",
		"setSelectedItemGroup",
		"setSortFilter",
	]) {
		store[name] = vi.fn()
	}
	return { useItemSearchStore: () => store }
})
vi.mock("@/composables/useStock", () => ({
	useStock: () => ({ getItemStockStatus: () => ({ color: "", textColor: "", label: "" }) }),
}))
vi.mock("@/composables/useItemsViewMode", async () => {
	const { ref } = await import("vue")
	return { useItemsViewMode: () => ({ viewMode: ref(viewMode.current), setViewMode: vi.fn() }) }
})
vi.mock("@/data/session", () => ({ session: { user: "cashier@example.com" } }))
vi.mock("@/composables/useDialogState", async () => {
	const { ref } = await import("vue")
	return { useDialogState: () => ({ isAnyDialogOpen: ref(false) }) }
})
vi.mock("@/composables/useSearchInput", async () => {
	const { ref } = await import("vue")
	return {
		useSearchInput: () => ({
			searchInputRef: ref(null),
			scannerEnabled: ref(false),
			autoAddEnabled: ref(false),
			handleSearchInput: vi.fn(),
			handleKeyDown: vi.fn(),
			handleSearchClick: vi.fn(),
			toggleBarcodeScanner: vi.fn(),
			toggleAutoAdd: vi.fn(),
			focusSearchInput: vi.fn(),
			clearSearchAndResetInput: vi.fn(),
			highlightedCode: ref(null),
			cleanup: vi.fn(),
		}),
	}
})
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showError: vi.fn(), showWarning: vi.fn() }),
}))
vi.mock("@/utils/lowEndOptimizations", () => ({
	createOptimizedClickHandler: () => ({ touchstart: vi.fn(), touchmove: vi.fn(), touchend: vi.fn(), click: vi.fn() }),
	throttleRAF: (fn) => fn,
	addPassiveListener: () => () => {},
	runWhenIdle: (fn) => fn(),
}))
vi.mock("@/utils/performanceConfig", () => ({ performanceConfig: { get: () => 100 } }))
vi.mock("@/utils/stockValidator", () => ({ shouldValidateItemStock: () => false }))

const { default: ItemsSelector } = await import("../ItemsSelector.vue")
const { readList } = await import("@/utils/arrangedList")

const LIST = [
	{
		item_group: "Hair",
		label: "Haircuts",
		child_groups: ["Hair", "Women", "Men"],
		sections: [
			{ label: "", color: "", groups: ["Hair"] },
			{ label: "Women", color: "#EC4899", groups: ["Women"] },
			{ label: "Men", color: "#3B82F6", groups: ["Men"] },
		],
		items: { CUT: [1, 90] },
	},
]
let wrapper

async function theTill(groups, tilesPerRow = "Automatic") {
	settings.tiles_per_row = tilesPerRow
	held.itemGroups.value = groups
	held.priceList.value = readList(groups)
	wrapper = mount(ItemsSelector, {
		props: { posProfile: "Shop till" },
		global: {
			mocks: { __: globalThis.__ },
			stubs: {
				LazyImage: { template: "<img />" },
				ItemsPagination: true,
				WarehouseAvailabilityDialog: true,
			},
		},
	})
	await flushPromises()
	return wrapper
}

beforeEach(() => {
	viewMode.current = "grid"
	held.selectedItemGroup.value = null
	held.searchTerm.value = ""
	held.sortBy.value = null
})

afterEach(() => wrapper?.unmount())

const said = (kind) => wrapper.findAll(`[data-test="list-title-${kind}"]`).map((title) => title.text())
const tile = (code) => wrapper.find(`[data-item-code="${code}"]`)

describe("the till of a business with a price list", () => {
	it("names its filter by the categories, and separates the tiles by the titles", async () => {
		await theTill(LIST)
		expect(wrapper.text()).toContain("Haircuts")
		expect(said("category")).toEqual(["Haircuts"])
		expect(said("sub")).toEqual(["Women", "Men"])
		const inOrder = wrapper.findAll(".pos-item-grid > *").map((el) => el.attributes("data-item-code") || el.text())
		expect(inOrder).toEqual(["Haircuts", "TEA", "Women", "CUT", "WAX", "Men", "BEARD"])
	})

	it("says the sub-categories alone once a category is chosen", async () => {
		await theTill(LIST)
		held.selectedItemGroup.value = "Hair"
		await flushPromises()
		expect(said("category")).toEqual([])
		expect(said("sub")).toEqual(["Women", "Men"])
	})

	it("says no title over the results of a search nor over a sort", async () => {
		await theTill(LIST)
		held.searchTerm.value = "cut"
		await flushPromises()
		expect(said("sub")).toEqual([])
		held.searchTerm.value = ""
		held.sortBy.value = "price"
		await flushPromises()
		expect(said("sub")).toEqual([])
	})

	it("tints a tile without a picture, writes its name once and its duration beside its price", async () => {
		await theTill(LIST)
		expect(tile("CUT").classes()).toContain("tile--listed")
		expect(tile("CUT").attributes("style")).toContain("--tile-color: #EC4899")
		expect(tile("CUT").text().match(/Cut/g)).toHaveLength(1)
		expect(tile("CUT").find('[data-test="tile-duration"]').text()).toBe("1 h 30")
		// The colour the manager gave the article itself is stronger than its title's
		expect(tile("BEARD").attributes("style")).toContain("--tile-color: #22C55E")
		// A picture stays a picture, an article without a coloured title keeps the plain edge
		expect(tile("WAX").classes()).not.toContain("tile--listed")
		expect(tile("TEA").classes()).toContain("border-gray-200")
	})

	it("keeps the name of a tile in a till with a fixed number of tiles per row", async () => {
		await theTill(LIST, "6")
		expect(tile("CUT").classes()).not.toContain("tile--text")
		expect(tile("CUT").find("h3").classes()).not.toContain("tile-name-repeat")
	})

	it("puts the titles in the list view as well", async () => {
		viewMode.current = "list"
		await theTill(LIST)
		expect(said("category")).toEqual(["Haircuts"])
		expect(said("sub")).toEqual(["Women", "Men"])
		expect(tile("CUT").text()).toContain("1 h 30")
		expect(wrapper.text().match(/All items loaded/g)).toHaveLength(1)
	})
})

describe("the till of a business without a price list", () => {
	it("has neither title, nor tint, nor duration", async () => {
		await theTill([{ item_group: "Women", child_groups: [] }])
		expect(wrapper.findAll("[data-test^=list-title]")).toHaveLength(0)
		expect(wrapper.findAll(".tile--listed")).toHaveLength(0)
		expect(wrapper.findAll('[data-test="tile-duration"]')).toHaveLength(0)
		expect(wrapper.text()).toContain("Women")
	})
})
