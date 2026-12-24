/**
 * //// Neoffice — added file (no upstream equivalent). What the loyalty programme gives (« the 10th cut is free », 23.12.2026) goes on the line by itself, once, after the site agreed;
 * //// « Keep for later » takes it back and this cart does not offer it again; a refusal of the site is not asked again.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { reactive, toRaw } from "vue";

vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s;
});

setActivePinia(createPinia());
// jsdom has no CSS.escape; the cart flashes the line it just received
globalThis.CSS ??= { escape: String };
const site = vi.hoisted(() => ({ store: null, update: null, apart: null }));

vi.mock("@/stores/customerPackages", () => ({
	covers: (pack, row) => pack.items.includes(row.item_code),
	useCustomerPackagesStore: () => site.store,
}));
vi.mock("@/components/sale/UsePackageDialog.vue", () => ({ default: { template: "<div />" } }));
vi.mock("frappe-ui", () => ({
	FeatherIcon: { props: ["name"], template: "<i :data-icon='name' />" },
	createResource: () => ({
		submit: vi.fn(),
		fetch: vi.fn(),
		reload: vi.fn(),
		data: null,
	}),
}));
vi.mock("@/stores/offeredItems", () => ({
	useOfferedItemsStore: () => ({ canOffer: false, offer: vi.fn(), cancelOffer: vi.fn() }),
}));
vi.mock("@/stores/posCart", () => ({
	usePOSCartStore: () => ({
		restaurantTable: null,
		isTakeaway: false,
		invoiceItems: [],
		targetDoctype: "Sales Invoice",
		appliedCoupon: null,
		guestPaidAmount: 0,
		guestTipAmount: 0,
		taxInclusive: true,
		updateItemDetails: (...args) => site.update(...args),
		setUnitsApart: (...args) => site.apart(...args),
	}),
}));
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({
		cartLifo: true,
		allowSalesOrder: false,
		allowItemDiscount: true,
	}),
}));
vi.mock("@/stores/posOffers", () => ({
	usePOSOffersStore: () => ({
		ensureOffersFetched: vi.fn(),
		availableOffers: [],
	}),
}));
vi.mock("@/stores/customerSearch", () => ({
	useCustomerSearchStore: () => ({
		allCustomers: [],
		frequentCustomers: [],
		loadAllCustomers: vi.fn(),
		loadCustomerHistory: vi.fn(),
		trackCustomerSelection: vi.fn(),
	}),
}));
vi.mock("@/stores/restaurant", () => ({
	useRestaurantStore: () => ({
		isEnabled: true,
		stationItemsMap: {},
		stationLabel: (s) => s,
		//// Neoffice — the pencil of a line asks which options its dish has (asked on 23.12.2026)
		getModifiersForItem: () => [],
	}),
}));
vi.mock("@/stores/itemSearch", () => ({
	useItemSearchStore: () => ({ allItems: [] }),
}));
vi.mock("@/utils/offline", () => ({ isOffline: () => false }));
vi.mock("@/utils/offline/workerClient", () => ({ offlineWorker: {} }));

const { default: InvoiceCart } = await import("../InvoiceCart.vue");

const FREE = {
	package: "CPK-F",
	title: "Cut",
	free: 1,
	remaining: 1,
	total: 1,
	valid_till: null,
	items: ["CUT"],
	item_groups: [],
};
const cut = () => ({
	item_code: "CUT",
	item_name: "Cut",
	rate: 85,
	price_list_rate: 85,
	quantity: 1,
	amount: 85,
	uom: "Nos",
	stock_uom: "Nos",
});

function openCart(items, answer) {
	const rows = reactive(items);
	site.store = reactive({
		usable: true,
		available: true,
		customer: "LEA",
		packages: [FREE],
		load: vi.fn(),
		anyCovers: () => true,
		check: vi.fn(async () => answer),
	});
	site.update = vi.fn(async (code, changes, uom, row) =>
		Object.assign(
			rows.find((one) => toRaw(one) === toRaw(row)),
			changes
		)
	);
	site.apart = vi.fn((row, units) => {
		const at = rows.findIndex((one) => toRaw(one) === toRaw(row));
		rows[at].quantity -= units;
		rows.splice(at + 1, 0, { ...toRaw(row), quantity: units });
		return rows[at + 1];
	});
	const wrapper = mount(InvoiceCart, {
		props: {
			items: rows,
			currency: "CHF",
			grandTotal: 85,
			subtotal: 85,
			posProfile: "Till",
			customer: { name: "LEA" },
		},
		global: {
			mocks: { __: globalThis.__ },
			stubs: { EditItemDialog: { template: "<div />" } },
		},
	});
	return { wrapper, rows };
}

const YES = {
	ok: true,
	line: { customer_package: "CPK-F", discount_percentage: 100 },
	remaining_after: 0,
	label: "Free with the loyalty programme",
};

describe("what the loyalty programme gives", () => {
	beforeEach(() => vi.clearAllMocks());

	it("goes on the line by itself when the service comes in the cart, and only once", async () => {
		const { wrapper, rows } = openCart([], YES);
		await flushPromises();
		expect(site.store.check).not.toHaveBeenCalled();
		rows.push(cut());
		await flushPromises();
		expect(site.store.check).toHaveBeenCalledTimes(1);
		expect(rows[0]).toMatchObject({
			customer_package: "CPK-F",
			discount_percentage: 100,
			package_label: "Free with the loyalty programme",
		});
		expect(wrapper.get('[data-test="package-banner-left"]').text()).toContain(
			"Free on this sale"
		);
	});

	it("goes on one of the two cuts of a line, the other one paid, and the site is asked about one (24.12.2026)", async () => {
		const { wrapper, rows } = openCart([], YES);
		rows.push({ ...cut(), quantity: 2, amount: 170 });
		await flushPromises();
		expect(site.store.check).toHaveBeenCalledTimes(1);
		expect(site.store.check.mock.calls[0][2]).toMatchObject({ item_code: "CUT", quantity: 1, qty: 1 });
		expect(rows.map((row) => [row.quantity, row.customer_package || null])).toEqual([
			[1, null],
			[1, "CPK-F"],
		]);
		// A package's line says so in its own words, never « Manual discount »
		expect(wrapper.text()).not.toContain("Manual discount");
	});

	it("is not put on the ticket of the next customer when the site answers late", async () => {
		const { rows } = openCart([], YES);
		let answer;
		site.store.check = vi.fn(() => new Promise((done) => (answer = done)));
		rows.push(cut());
		await flushPromises();
		expect(site.store.check).toHaveBeenCalledTimes(1);
		Object.assign(site.store, { customer: "NOA", packages: [], usable: false });
		answer(YES);
		await flushPromises();
		expect(rows[0].customer_package).toBeUndefined();
		expect(site.update).not.toHaveBeenCalled();
	});

	it("is kept for later when the cashier says so, and not put back on this sale", async () => {
		const { wrapper, rows } = openCart([], YES);
		rows.push(cut());
		await flushPromises();
		await wrapper.get('[data-test="package-banner-keep"]').trigger("click");
		await flushPromises();
		expect(rows[0]).toMatchObject({ customer_package: null, discount_percentage: 0 });
		expect(site.store.check).toHaveBeenCalledTimes(1);
		expect(wrapper.get('[data-test="package-banner-use"]').text()).toBe("Give it now");
	});

	it("says why under the banner when the site refuses, and does not ask again by itself", async () => {
		const { wrapper, rows } = openCart([], { ok: false, why: "Already used" });
		rows.push(cut());
		await flushPromises();
		rows.push({ ...cut(), item_code: "SHAMPOO" });
		await flushPromises();
		expect(site.store.check).toHaveBeenCalledTimes(1);
		expect(wrapper.get('[data-test="package-banner-why"]').text()).toBe("Already used");
	});
});

//// Neoffice — the package a customer chose when she booked online (24.12.2026)
describe("the package chosen online", () => {
	const MINE = { ...FREE, package: "CPK-M", title: "5 cuts", free: 0, remaining: 5, total: 5 };

	it("is read for the customer of the cart, then pays its line", async () => {
		const { wrapper, rows } = openCart([cut()], { ...YES, label: "5 cuts", remaining_after: 4 });
		site.store.packages = [MINE];
		await flushPromises();
		expect(rows[0].customer_package).toBeUndefined();

		expect(await wrapper.vm.usePackage("CPK-M")).toBe("");
		expect(site.store.load).toHaveBeenLastCalledWith("Till", "LEA");
		expect(rows[0]).toMatchObject({ customer_package: "CPK-M", package_remaining: 4, discount_percentage: 100 });
	});

	it("says why it cannot: the site refuses it, or it is not one of her packages any more", async () => {
		const { wrapper, rows } = openCart([cut()], { ok: false, why: "No session left" });
		site.store.packages = [MINE];
		await flushPromises();

		expect(await wrapper.vm.usePackage("CPK-M")).toBe("No session left");
		expect(await wrapper.vm.usePackage("CPK-GONE")).toBe("This package cannot pay this line.");
		expect(rows[0].customer_package).toBeUndefined();
	});

	it("says that the site did not answer, and not that the package refuses", async () => {
		const { wrapper, rows } = openCart([cut()], YES);
		Object.assign(site.store, { available: false, packages: [] });
		await flushPromises();

		expect(await wrapper.vm.usePackage("CPK-M")).toBe("The till did not get an answer in time.");
		expect(rows[0].customer_package).toBeUndefined();
	});
});
