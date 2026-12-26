/**
 * //// Neoffice — added file (no upstream equivalent). The customer the site works with itself has no pencil in the cart (asked on 26.12.2026): the walk-in customer
 * //// was renamed from there to keep the tab of one guest under his name, and every anonymous sale carried that name. A new customer is made by the « + » beside it.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { describe, expect, it, vi } from "vitest"
import { createPinia, setActivePinia } from "pinia"

vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s
})

const offered = vi.hoisted(() => ({
	canOffer: true,
	offer: vi.fn(),
	cancelOffer: vi.fn(),
}))

//// Neoffice — the cart reads the packages of its customer (NeoSalon lots G11, voie 1); this file is about something else, with no package: a double that offers none.
//// Neoffice — paying a part of the ticket: the cart reads its selection store, the real one, with nothing ticked.
setActivePinia(createPinia())

vi.mock("@/stores/customerPackages", () => ({
	covers: () => false,
	useCustomerPackagesStore: () => ({ usable: false, available: false, packages: [], load: vi.fn(), anyCovers: () => false }),
}))
vi.mock("@/components/sale/UsePackageDialog.vue", () => ({ default: { template: "<div />" } }))
vi.mock("frappe-ui", () => ({
	FeatherIcon: { props: ["name"], template: "<i :data-icon='name' />" },
	createResource: () => ({
		submit: vi.fn(),
		fetch: vi.fn(),
		reload: vi.fn(),
		data: null,
	}),
}))
vi.mock("@/stores/offeredItems", () => ({
	useOfferedItemsStore: () => offered,
}))
vi.mock("@/stores/posCart", () => ({
	usePOSCartStore: () => ({
		restaurantTable: { name: "T2", table_name: "Table 2" },
		isTakeaway: false,
		invoiceItems: [],
		targetDoctype: "Sales Invoice",
		appliedCoupon: null,
		guestPaidAmount: 0,
		guestTipAmount: 0,
		taxInclusive: true,
		updateItemDetails: vi.fn(),
	}),
}))
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({
		cartLifo: true,
		allowSalesOrder: false,
		allowItemDiscount: true,
	}),
}))
vi.mock("@/stores/posOffers", () => ({
	usePOSOffersStore: () => ({
		ensureOffersFetched: vi.fn(),
		availableOffers: [],
	}),
}))
vi.mock("@/stores/customerSearch", () => ({
	useCustomerSearchStore: () => ({
		allCustomers: [],
		frequentCustomers: [],
		loadAllCustomers: vi.fn(),
		loadCustomerHistory: vi.fn(),
		trackCustomerSelection: vi.fn(),
	}),
}))
vi.mock("@/stores/restaurant", () => ({
	useRestaurantStore: () => ({
		isEnabled: true,
		stationItemsMap: {},
		stationLabel: (s) => s,
	}),
}))
vi.mock("@/stores/itemSearch", () => ({
	useItemSearchStore: () => ({ allItems: [] }),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => false }))
vi.mock("@/utils/offline/workerClient", () => ({ offlineWorker: {} }))

const { default: InvoiceCart } = await import("../InvoiceCart.vue")

const WALK_IN = "Passage"

function mountCart(customer) {
	return mount(InvoiceCart, {
		props: { items: [], customer, walkInCustomer: WALK_IN, currency: "CHF", grandTotal: 0, subtotal: 0 },
		global: {
			mocks: { __: globalThis.__ },
			stubs: { EditItemDialog: { props: ["canOffer", "item", "modelValue"], template: "<div />" } },
		},
	})
}

const pencil = (cart) => cart.find('[data-cart-customer-actions] button[title="Edit customer details"]')
const plus = (cart) => cart.find('[data-cart-customer-actions] button[title="Create new customer"]')

describe("the pencil of the cart's customer", () => {
	it("is there for a customer of the house, and opens it", async () => {
		const guest = { name: "CUST-1", customer_name: "Paul Durand", used_by_system: 0 }
		const cart = mountCart(guest)

		await pencil(cart).trigger("click")
		expect(cart.emitted("edit-customer")).toEqual([[guest]])
	})

	it.each([
		["the walk-in customer of this till, as its list has it", { name: WALK_IN, customer_name: "Stephane" }],
		["the walk-in customer of this till, as an order names it", WALK_IN],
		["the one of another till, or the one the site flags", { name: "Comptoir", customer_name: "Comptoir", used_by_system: 1 }],
	])("is not there for %s; a new customer can still be made", async (_, customer) => {
		const cart = mountCart(customer)

		expect(pencil(cart).exists()).toBe(false)
		await plus(cart).trigger("click")
		expect(cart.emitted("create-customer")).toHaveLength(1)
	})
})
