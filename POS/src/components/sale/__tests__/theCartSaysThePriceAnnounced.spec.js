/**
 * //// Neoffice — added file (no upstream equivalent). What the cart says of a line sold at the price announced at booking (28.12.2026): what she saves, then « Price announced at booking » in
 * //// full on the line under it, as an offer is named (beside the amount saved, the words were cut to « Prix annoncé à la… »); and an offer of today that leaves the line dearer is not counted
 * //// on the « Offers » button: it takes nothing off this sale.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (text, args) => (args ? String(text).replace(/{(\d+)}/g, (_, at) => args[at] ?? _) : text)
})
setActivePinia(createPinia())

vi.mock("@/stores/customerPackages", () => ({
	covers: () => false,
	useCustomerPackagesStore: () => ({ usable: false, available: false, packages: [], load: vi.fn(), anyCovers: () => false }),
}))
vi.mock("@/components/sale/UsePackageDialog.vue", () => ({ default: { template: "<div />" } }))
vi.mock("frappe-ui", () => ({
	FeatherIcon: { props: ["name"], template: "<i :data-icon='name' />" },
	createResource: () => ({ submit: vi.fn(), fetch: vi.fn(), reload: vi.fn(), data: null }),
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<div><slot name='body-content' /></div>" },
}))
vi.mock("@/stores/offeredItems", () => ({ useOfferedItemsStore: () => ({ canOffer: false }) }))
vi.mock("@/stores/posCart", () => ({
	usePOSCartStore: () => ({ restaurantTable: null, invoiceItems: [], targetDoctype: "Sales Invoice", appliedCoupon: null, taxInclusive: true, updateItemDetails: vi.fn() }),
}))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ cartLifo: true, allowSalesOrder: false, allowItemDiscount: true }) }))
const hers = vi.hoisted(() => ({ name: "HERS", title: "HERS", offer: "Item Price", discount_percentage: 10 }))
vi.mock("@/stores/posOffers", () => ({
	usePOSOffersStore: () => ({
		ensureOffersFetched: vi.fn(),
		hasFetched: true,
		availableOffers: [hers],
		allEligibleOffers: [hers],
		allEligibleOffersSorted: [hers],
		checkOfferEligibility: () => ({ eligible: true }),
		getEligibleItemQuantity: () => 1,
		getEligibleItemAmount: () => 50,
	}),
}))
vi.mock("@/stores/customerSearch", () => ({
	useCustomerSearchStore: () => ({ allCustomers: [], frequentCustomers: [], loadAllCustomers: vi.fn(), loadCustomerHistory: vi.fn(), trackCustomerSelection: vi.fn() }),
}))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ isEnabled: false, stationItemsMap: {}, stationLabel: (s) => s }) }))
vi.mock("@/stores/itemSearch", () => ({ useItemSearchStore: () => ({ allItems: [] }) }))
vi.mock("@/utils/offline", () => ({ isOffline: () => false }))
vi.mock("@/utils/offline/workerClient", () => ({ offlineWorker: {} }))

const { default: InvoiceCart } = await import("../InvoiceCart.vue")
const { default: OffersDialog } = await import("../OffersDialog.vue")
const { offersThatCount } = await import("@/utils/offerOfTheLine")

const line = (changes = {}) => ({
	item_code: "CUT",
	item_name: "Cut",
	rate: 50,
	price_list_rate: 50,
	quantity: 1,
	uom: "Nos",
	stock_uom: "Nos",
	pricing_rules: ["HERS"],
	...changes,
})
// Told 40, 10 % of her own today: held at 40
const held = (changes) =>
	line({ announced_price: 40, discount_percentage: 20, discount_amount: 10, amount: 40, _held: { left: { discount_percentage: 10, discount_amount: 0 }, percentage: 20 }, ...changes })
const byHerOffer = (changes) => line({ discount_percentage: 10, discount_amount: 5, amount: 45, ...changes })
const applied = (code, offer = {}) => ({ code, name: code, rules: [code], offer: { name: code, offer: "Item Price", apply_on: "Item Code", ...offer } })

const cart = (items, appliedOffers) =>
	mount(InvoiceCart, {
		props: { items, appliedOffers, currency: "CHF", grandTotal: 40, subtotal: 50 },
		global: { mocks: { __: globalThis.__ }, stubs: { EditItemDialog: { props: ["modelValue"], template: "<div />" } } },
	})
const offersButton = (wrapper) => wrapper.get("[aria-label='View all available offers']").text().replace(/\s+/g, "")

describe("the cart and the price announced at booking", () => {
	it("says what she saves, then where the price comes from, on a line of its own", () => {
		const saving = cart([held()], []).get("[data-cart-saving]")

		expect(saving.element.children[0].textContent).toContain("20% off")
		expect(saving.element.children[1].textContent.trim()).toBe("Price announced at booking")
	})

	it.each([
		["with nothing of her own, never a discount the cashier would have typed", held({ pricing_rules: [], _held: { left: { discount_percentage: 0, discount_amount: 0 }, percentage: 20 } })],
		["with an offer of her own that leaves it dearer, never that offer", held()],
	])("names no other discount: %s", (_case, item) => {
		const wrapper = cart([item], [applied("HERS")])

		expect(wrapper.text()).not.toMatch(/Manual discount|Promo/)
		expect(wrapper.get("[data-testid='line-price-breakdown']").text().replace(/\s+/g, " ")).toMatch(/^\D*50\.00 *− *\D*10\.00 *= *\D*40\.00$/)
		expect(wrapper.findAll("[data-testid='discount-breakdown-row']").map((row) => row.text())).toEqual([expect.stringMatching(/^Price announced at booking.*10\.00$/)])
	})

	it("still names the offer that makes the price, and what the shop takes off on top of the price announced", () => {
		const said = (item) => cart([item], [applied("HERS")]).findAll("[data-testid='discount-breakdown-row']").map((row) => row.text())

		expect(said(byHerOffer())).toEqual([expect.stringMatching(/^Promotion discount/)])
		expect(said(held({ discount_amount: 14, amount: 36, discount_percentage: 28, shop_discount: 4, _held: { left: { discount_percentage: 10, discount_amount: 0 }, percentage: 20, under_the_share: true } }))).toEqual([
			expect.stringMatching(/^Promotion discount/),
		])
	})

	it("counts no offer that leaves the line dearer", () => {
		expect(offersButton(cart([held()], [applied("HERS")]))).toBe("Offers")
		expect(offersButton(cart([byHerOffer()], [applied("HERS")]))).toBe("Offers1")
	})

	it("does not call it applied in the window of the offers, which says why", () => {
		const says = (items) =>
			mount(OffersDialog, { props: { modelValue: true, items, appliedOffers: [applied("HERS")], currency: "CHF" }, global: { mocks: { __: globalThis.__ } } }).text()

		expect(says([held()])).toContain("Price announced at booking")
		expect(says([held()])).not.toMatch(/Applied|Will apply/)
		expect(says([byHerOffer()])).toContain("Applied")
		expect(says([byHerOffer()])).not.toContain("Price announced at booking")
	})

	it.each([
		["the only line it covers is held", [held()], applied("HERS"), 0],
		["it makes the price of another line", [held(), byHerOffer({ item_code: "GEL" })], applied("HERS"), 1],
		["it gives something beside a held line", [held()], applied("HERS", { offer: "Give Product" }), 1],
		["it is off the whole sale", [held({ pricing_rules: [] })], applied("SALE", { apply_on: "Transaction", discount_type: "Discount Percentage", discount_percentage: 5 }), 1],
		["the till does not know what it does", [held()], { code: "HERS", rules: ["HERS"] }, 1],
	])("an offer counts unless all it does is dearer than the price announced: %s", (_case, lines, entry, count) => {
		expect(offersThatCount([entry], lines)).toHaveLength(count)
	})
})
