/**
 * //// Neoffice — added file (no upstream equivalent). A till without one article said « No items available » and stopped
 * //// there: who may manage the products adds the first one from that very place. A search that finds nothing, or a till held
 * //// by someone who may not, has no such button.
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const search = vi.hoisted(() => ({ term: "" }))

vi.hoisted(() => {
	globalThis.__ = (s) => s
})

vi.mock("frappe-ui", () => ({ call: vi.fn() }))
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ settings: { tiles_per_row: "Automatic" }, displayItemCode: false, tilesPerRow: null }),
}))
vi.mock("@/stores/itemSearch", async () => {
	const { ref } = await import("vue")
	const names = [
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
	]
	return {
		useItemSearchStore: () => ({
			filteredItems: ref([]),
			searchTerm: ref(search.term),
			selectedItemGroup: ref(null),
			selectedBrand: ref(null),
			itemGroups: ref([]),
			brands: ref([]),
			loading: ref(false),
			loadingMore: ref(false),
			hasMore: ref(false),
			cacheSyncing: ref(false),
			cacheStats: ref({}),
			sortBy: ref(null),
			sortOrder: ref("asc"),
			totalServerItems: ref(0),
			...Object.fromEntries(names.map((name) => [name, vi.fn()])),
		}),
	}
})
vi.mock("@/composables/useStock", () => ({
	useStock: () => ({ getItemStockStatus: () => ({ color: "", textColor: "", label: "" }) }),
}))
vi.mock("@/composables/useItemsViewMode", async () => {
	const { ref } = await import("vue")
	return { useItemsViewMode: () => ({ viewMode: ref("grid"), setViewMode: vi.fn() }) }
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

const ADD = "[data-test=add-first-product]"
let wrapper

async function till(props) {
	wrapper = mount(ItemsSelector, {
		props: { posProfile: "Shop till", ...props },
		global: {
			mocks: { __: globalThis.__ },
			stubs: {
				Button: { template: "<button><slot /></button>" },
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
	search.term = ""
})
afterEach(() => wrapper?.unmount())

describe("a till without one article", () => {
	it("adds the first one from there, for who may manage the products", async () => {
		const page = await till({ mayAddProduct: true })
		expect(page.text()).toContain("No items available")

		await page.get(ADD).trigger("click")

		expect(page.emitted("add-product")).toHaveLength(1)
	})

	it("says so without a button to who may not", async () => {
		const page = await till({})
		expect(page.text()).toContain("No items available")
		expect(page.find(ADD).exists()).toBe(false)
	})

	it("a search that finds nothing is not an empty till", async () => {
		search.term = "xyz"
		const page = await till({ mayAddProduct: true })
		expect(page.find(ADD).exists()).toBe(false)
	})

	it("the page of the till answers with the page of a new product, not with the list of them", () => {
		const page = readFileSync(path.resolve(__dirname, "../../../pages/POSSale.vue"), "utf8")
		const tag = (name) => page.slice(page.indexOf(`<${name}\n`), page.indexOf("/>", page.indexOf(`<${name}\n`)))
		expect(tag("ItemsSelector")).toContain(':may-add-product="canAccessProductManagement"')
		expect(tag("ItemsSelector")).toContain('@add-product="addFirstProduct"')
		expect(tag("ProductManagement")).toContain(':draft="firstProduct"')
		// a `draft`, even an empty one, is what opens the form (ProductManagement: `single`); closed, the menu finds the list again
		expect(page).toMatch(/function addFirstProduct\(\) \{\s+firstProduct\.value = \{\};\s+showProductManagement\.value = true;/)
		expect(page).toMatch(/if \(!open\) firstProduct\.value = null;/)
	})
})
