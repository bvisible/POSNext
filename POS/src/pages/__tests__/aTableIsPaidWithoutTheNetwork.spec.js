/**
 * //// Neoffice — added file (no upstream equivalent). A bill is paid while the network is cut, from the payment window to the queue of the sales (24.12.2026). The page of the till is far too big
 * //// to mount: its own functions are taken out of its source as they are written, and run against the real cart and the real orders of the device (utils/offline/ordersToSend.js).
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ref } from "vue"

const shelf = vi.hoisted(() => new Map())

vi.hoisted(() => {
	globalThis.__ = (s, args = []) => args.reduce((text, arg, index) => text.replace(`{${index}}`, arg), s)
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}))
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))) }))
vi.mock("@/utils/offline/serviceStore", () => ({
	ordersShelf: { ofTable: async () => [] },
	toSendShelf: {
		all: async () => [...shelf.values()],
		put: async (row) => void shelf.set(row.key, structuredClone(row)),
		take: async (key) => void shelf.delete(key),
	},
}))
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: { isOffline: true, subscribe: () => () => {} } }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ currentShift: { name: "SHIFT-NOW" }, profileName: "Till" }) }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ askCoversOnOpen: false, fetchFromNetwork: vi.fn(), tables: [] }) }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showError: vi.fn(), showInfo: vi.fn(), showSuccess: vi.fn(), showWarning: vi.fn() }) }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }) }))
vi.mock("@/utils/offline", () => ({ isOffline: () => true, getCachedItem: vi.fn() }))

const { usePOSCartStore } = await import("@/stores/posCart")
const { useOpenTable } = await import("@/composables/useOpenTable")
const { useOrdersToSend } = await import("@/composables/useOrdersToSend")
const { saleOf } = await import("@/utils/offline/saleOfAnOrder")
const { keyOf } = await import("@/utils/offline/ordersToSend")
const { toTellTheCook } = await import("@/utils/atTheKitchen")
const { takeUnsentLines } = await import("@/utils/keepUnsentLines")
const { holdUnsentMarks } = await import("@/utils/closedSession")
const { begunOnline } = await import("@/utils/submitRequestId")

const page = readFileSync(path.resolve(__dirname, "../POSSale.vue"), "utf8")

/** A function of the page, as it is written there. What it names and `given` does not have does nothing. */
function ofThePage(name, given) {
	const start = page.search(new RegExp(`(async )?function ${name}\\(`))
	expect(start, `${name} is in the page`).toBeGreaterThanOrEqual(0)
	let depth = 0
	let end = page.indexOf(") {", start) + 2
	do {
		if (page[end] === "{") depth++
		else if (page[end] === "}") depth--
		end++
	} while (depth)
	const scope = new Proxy(given, {
		has: (known, key) => typeof key === "string" && (key in known || !(key in globalThis)),
		get: (known, key) => (key === Symbol.unscopables ? undefined : key in known ? known[key] : vi.fn()),
	})
	return new Function("scope", `with (scope) { return ${page.slice(start, end)} }`)(scope)
}

const T4 = { name: "t4", table_name: "T4", direct_service: 0 }
const CASH = { payments: [{ mode_of_payment: "Cash", amount: 50, type: "Cash" }], paid_amount: 50, change_amount: 30 }

let cart, orders, till, queue, papers, waiting
function aRow(item_code, more = {}) {
	cart.addItem({ item_code, item_name: item_code, rate: 10, price_list_rate: 10, uom: "Unit", kds_status: "Pending", ...more }, 1)
	return cart.invoiceItems.find((line) => line.item_code === item_code)
}
/** T4 as the server has it: its soup is at the kitchen. */
async function openT4() {
	await cart.clearCart()
	cart.setRestaurantTable(T4)
	aRow("soup")
	cart.$patch({ currentDraftId: "SINV-1" })
	cart.rememberTheOrderRead({ joined_by_row: 1, items: [{ name: "r1", item_code: "soup", qty: 1 }] })
	Object.assign(cart.invoiceItems[0], { order_rows: ["r1"] })
	cart.markChangesSent()
	cart.rememberSentLines()
}
const run = (name, ...args) => ofThePage(name, till)(...args)
const pay = () => run("processPayment", CASH)

beforeEach(async () => {
	setActivePinia(createPinia())
	cart = usePOSCartStore()
	cart.posProfile = "Till"
	shelf.clear()
	queue = []
	papers = []
	orders = useOrdersToSend()
	for (const order of [...orders.list.value]) await orders.drop(order.key)
	for (const order of [...orders.paid.value]) {
		await orders.isNotPaid(order.sale)
		await orders.drop(keyOf(order))
	}
	const offlineStore = {
		isOffline: true,
		isSyncing: false,
		saveInvoiceOffline: vi.fn(async (data) => {
			waiting = queue.length + 1
			queue.push({ id: queue.length + 1, offline_id: data.offline_id || `pos_offline_${queue.length + 1}`, data: structuredClone(JSON.parse(JSON.stringify(data))) })
			return { success: true, offline_id: queue.at(-1).offline_id }
		}),
		deleteOfflineInvoice: vi.fn(async (id) => {
			queue = queue.filter((row) => row.id !== id)
		}),
		updatePendingCount: vi.fn(async () => {
			waiting = queue.length
		}),
	}
	till = {
		cartStore: cart,
		ordersToSend: orders,
		saleOf,
		keyOf,
		offlineStore,
		shiftStore: { profileCustomer: "Walk-in", profileCompany: "The Bistro Ltd", currentProfile: { name: "Till", customer: "Walk-in" }, autoPrintEnabled: false },
		restaurantStore: { isEnabled: true, tables: [T4], fetchFromNetwork: vi.fn() },
		selectionStore: { hasAPart: false, hasStash: false, tableSplit: null },
		offeredItems: { authorizationFields: () => ({}) },
		uiStore: { showPaymentDialog: true, setLastOfflinePrintDoc: (paper) => papers.push(paper), showSuccess: vi.fn(), showError: vi.fn(), clearError: vi.fn(), errorRetryActionData: null },
		stockStore: { server: new Map(), update: vi.fn() },
		posSettingsStore: {},
		draftsStore: { deleteDraft: vi.fn() },
		offlineWorker: {
			getOfflineInvoices: async () => queue,
			supersedeOfflineInvoice: vi.fn(async (id) => {
				queue = queue.filter((row) => row.id !== id)
			}),
			updateStockQuantities: async () => {},
		},
		log: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
		isProcessingPayment: ref(false),
		paperWithTheTip: (paper) => paper,
		withKnownUnits: async (rows) => rows,
		storedRowTerms: (row) => row,
		computeCartHash: () => "hash",
		editingOfflineContext: null,
		previousCartHash: "",
		parseError: (error) => ({ title: "", message: error.message }),
		isClosedSessionError: () => false,
		isOrderChangedError: () => false,
		isOrderClosedError: () => false,
		deductCachedBatchQty: async () => {},
		deleteAKeptSale: (id) => run("deleteAKeptSale", id),
		showOrdersToSend: ref(false),
		showTheSalesThatWait: vi.fn(),
		toTellTheCook,
		showWarning: vi.fn(),
		checkoutAttempts: { settle: vi.fn() },
		processPayment: (paymentData) => run("processPayment", paymentData),
		begunOnline,
		mayBeBooked: (sale) => run("mayBeBooked", sale),
	}
})

describe("the bill of a table", () => {
	it("names the order it pays and what this till had read of it, so that the site closes that one", async () => {
		await openT4()
		cart.setRestaurantCovers(3)

		await pay()

		expect(till.uiStore.showError).not.toHaveBeenCalled()
		expect(queue).toHaveLength(1)
		const { data } = queue[0]
		expect(data).toMatchObject({ restaurant_table: "t4", restaurant_covers: 3, pays_order: "SINV-1", read_order: { rows: { r1: 1 }, charged: 1 } })
		expect(data).not.toHaveProperty("name")
		expect(data.items).toMatchObject([{ item_code: "soup", qty: 1, order_rows: ["r1"], kds_status: "Pending" }])
		expect(data).not.toHaveProperty("dishes_asked_at")
	})

	it("asks the kitchen for the dish it never had, and the paper says the dish as it was sold", async () => {
		await openT4()
		aRow("wine", { kds_status: "" })

		await pay()

		expect(queue[0].data.items).toMatchObject([
			{ item_code: "soup", kds_status: "Pending" },
			{ item_code: "wine", kds_status: "Waiting" },
		])
		expect(queue[0].data.dishes_asked_at).toBeGreaterThan(Date.now() - 5000)
		expect(papers[0].items.map((line) => [line.item_code, line.quantity])).toEqual([
			["soup", 1],
			["wine", 1],
		])
	})

	it("leaves the table to the next guests: opened again, it does not show the order just paid", async () => {
		await openT4()

		await pay()

		expect(orders.paid.value).toMatchObject([{ table: "t4", note: 1, sale: "pos_offline_1" }])
		expect(cart.invoiceItems).toEqual([])
		await useOpenTable().openTable(T4)
		expect(cart.invoiceItems).toEqual([])
		expect(cart.restaurantNote).toBe(2)
	})

	it("that the device cannot keep closes no order, and stays in front of the waiter", async () => {
		await openT4()
		till.offlineStore.saveInvoiceOffline.mockRejectedValue(new Error("QuotaExceededError"))

		await pay()

		expect(orders.paid.value).toEqual([])
		expect(cart.invoiceItems).toHaveLength(1)
		expect(till.uiStore.showError).toHaveBeenCalled()
	})

	it("asks no till for a draft of its own: the order of a table is the server's", async () => {
		await openT4()

		await pay()

		expect(till.draftsStore.deleteDraft).not.toHaveBeenCalled()
	})
})

describe("the pill of the header", () => {
	const tap = async () => {
		await run("handleSyncClick")
		return till.showOrdersToSend.value
	}

	it("shows the cook the dishes of a table already paid, which nobody asked him for", async () => {
		await openT4()
		aRow("wine", { kds_status: "" })
		await pay()

		expect(await tap()).toBe(true)
		expect(till.showTheSalesThatWait).not.toHaveBeenCalled()
	})

	it("shows the sales when the kitchen misses nothing of what is paid", async () => {
		await openT4()
		await pay()

		expect(await tap()).toBe(false)
		expect(till.showTheSalesThatWait).toHaveBeenCalled()
	})
})

describe("the bill was settled at another device while its payment was open here", () => {
	beforeEach(() => {
		till.offlineStore.isOffline = false
		till.isOrderClosedError = () => true
		till.leaveTheOrderSettledElsewhere = () => run("leaveTheOrderSettledElsewhere")
		Object.assign(till, { holdUnsentMarks, takeUnsentLines })
		till.putTheTableBack = vi.fn()
		till.backToTheTablesOnAPhone = vi.fn()
		const refused = async () => {
			throw Object.assign(new Error("Paid already."), { exc_type: "OrderNoLongerOpenError" })
		}
		cart.submitInvoice = vi.fn(refused)
		till.ordersToSend = { ...orders, send: vi.fn(refused) }
	})

	it("the waiter is told and is back at the tables, not asked how many new guests there are", async () => {
		await openT4()

		await pay()

		expect(till.uiStore.showError).toHaveBeenCalledWith(expect.any(String), "Paid already.", null, null)
		expect(cart.restaurantTable).toBe(null)
		expect(till.backToTheTablesOnAPhone).toHaveBeenCalledTimes(1)
		expect(till.putTheTableBack).not.toHaveBeenCalled()
	})

	it("a dish he had just added is not paid: it stays in front of him, on its table", async () => {
		await openT4()
		aRow("wine", { kds_status: "" })

		await pay()

		expect(till.ordersToSend.send).toHaveBeenCalledTimes(1)
		expect(till.putTheTableBack).toHaveBeenCalledTimes(1)
		expect(cart.restaurantTable.name).toBe("t4")
		expect(cart.invoiceItems.map((line) => [line.item_code, line.kds_status])).toEqual([
			["soup", "Pending"],
			["wine", ""],
		])
	})
})

describe("the network dies while the guest pays", () => {
	const KEY = { offline_id: "pos_online_1", draft_key: "pos_online_1:d0" }
	/** What becomes of a request in a cut: nobody answers, and the till knows it by then. */
	const cutOff = async () => {
		till.offlineStore.isOffline = true
		throw Object.assign(new TypeError("Failed to fetch"), { outcomeUnknown: true })
	}
	beforeEach(() => {
		till.offlineStore.isOffline = false
		cart.submitInvoice = vi.fn(cutOff)
		cart.begunCheckout = () => KEY
	})

	it("the sale goes on on the device, as the one that may have reached the site", async () => {
		await openT4()

		await pay()

		expect(queue).toHaveLength(1)
		expect(queue[0].data).toMatchObject({ offline_id: "pos_online_1", pays_order: "SINV-1", restaurant_table: "t4", payments: [{ amount: 50 }] })
		expect(till.uiStore.showSuccess).toHaveBeenCalled()
		expect(till.uiStore.showError).not.toHaveBeenCalled()
		expect(till.checkoutAttempts.settle).toHaveBeenCalledWith("pos_online_1")
		expect(till.isProcessingPayment.value).toBe(false)
		expect(cart.invoiceItems).toEqual([])
	})

	it("already with the dishes the payment was sending to the kitchen: they wait with the bill", async () => {
		await openT4()
		cart.begunCheckout = () => null
		aRow("wine", { kds_status: "" })
		till.ordersToSend = { ...orders, send: async (payload) => ((till.offlineStore.isOffline = true), orders.send(payload)) }

		await pay()

		expect(cart.submitInvoice).not.toHaveBeenCalled()
		expect(queue[0].data).toMatchObject({ pays_order: "SINV-1", items: [{ item_code: "soup" }, { item_code: "wine", kds_status: "Waiting" }] })
		expect(orders.list.value).toEqual([])
		expect(orders.paid.value).toMatchObject([{ table: "t4" }])
	})

	it("the order of a proxy that finds nobody behind it is no cut: the payment goes on with the site, and the order does not wait here", async () => {
		await openT4()
		aRow("wine", { kds_status: "" })
		cart.submitInvoice = vi.fn(async () => ({ name: "SINV-1", grand_total: 20 }))

		await pay()

		expect(cart.submitInvoice).toHaveBeenCalledTimes(1)
		expect(till.showWarning).toHaveBeenCalledWith("The kitchen may not have all the items of this order. Check with the kitchen.")
		expect(orders.list.value).toEqual([])
		expect(queue).toEqual([])
	})

	it.each([
		["put on a hotel room", { room_charge: { reservation: "R-1" } }],
		["paid with the customer's credit", { payments: [{ mode_of_payment: "Credit", amount: 50, is_customer_credit: true }] }],
	])("a bill %s needs the site: the waiter is told, and the cart stays", async (_how, more) => {
		await openT4()

		await run("processPayment", { ...CASH, ...more })

		expect(queue).toEqual([])
		expect(till.uiStore.showError).toHaveBeenCalled()
		expect(cart.invoiceItems).toHaveLength(1)
	})

	it("a payment the site refused is told as such, and nothing is kept", async () => {
		await openT4()
		cart.submitInvoice = vi.fn(async () => Promise.reject(Object.assign(new Error("refused"), { exc_type: "ValidationError" })))

		await pay()

		expect(queue).toEqual([])
		expect(till.uiStore.showError).toHaveBeenCalled()
	})
})

describe("a sale of a shop", () => {
	it("names no order, and leaves its draft as it always did", async () => {
		till.restaurantStore.isEnabled = false
		aRow("pen", { kds_status: "" })
		cart.$patch({ currentDraftId: "DRAFT-1" })

		await pay()

		for (const field of ["pays_order", "read_order", "draft_key", "restaurant_table", "dishes_asked_at"]) expect(queue[0].data).not.toHaveProperty(field)
		expect(queue[0].data.items[0].kds_status).toBe("")
		expect(orders.paid.value).toEqual([])
		expect(till.draftsStore.deleteDraft).toHaveBeenCalledWith("DRAFT-1")
	})
})

describe("a sale of the queue", () => {
	const paidT4 = async () => {
		await openT4()
		await pay()
	}

	it("that may have reached the site is neither changed nor deleted before the network is back to say so", async () => {
		await paidT4()
		Object.assign(queue[0], { offline_id: "pos_online_1" })

		await run("handleEditOfflineInvoice", queue[0])
		await run("handleDeleteOfflineInvoice", 1)

		expect(queue).toHaveLength(1)
		expect(cart.invoiceItems).toEqual([])
		expect(till.showWarning).toHaveBeenCalledTimes(2)

		till.offlineStore.isOffline = false
		await run("handleDeleteOfflineInvoice", 1)
		expect(queue).toEqual([])
	})

	it("deleted, gives its order back to be sent: its guests have not paid", async () => {
		await paidT4()

		await run("handleDeleteOfflineInvoice", 1)

		expect(queue).toEqual([])
		expect(orders.paid.value).toEqual([])
		expect(orders.list.value).toMatchObject([{ key: "t4:1" }])
	})

	it("that the site refused for good goes with its order when the kitchen has its dishes: nothing of it waits, and a colleague had closed it", async () => {
		await paidT4()
		Object.assign(queue[0], { sync_failed: true })

		await run("handleDeleteOfflineInvoice", 1)

		expect(queue).toEqual([])
		expect(orders.list.value).toEqual([])
	})

	it("that the site refused for good gives back the dish the kitchen never had", async () => {
		await openT4()
		aRow("coffee")
		await pay()
		await cart.clearCart()
		Object.assign(queue[0], { sync_failed: true })

		await run("handleDeleteOfflineInvoice", 1)

		expect(orders.list.value).toMatchObject([{ key: "t4:1" }])
	})

	it("deleted from the message that says the site refused it, as well", async () => {
		await paidT4()
		till.uiStore.errorRetryActionData = { failedInvoiceId: 1 }

		await run("handleDeleteFailedInvoice")

		expect(queue).toEqual([])
		expect(orders.list.value).toMatchObject([{ key: "t4:1" }])
	})

	it("is corrected on its table, and its order stays paid once, by the sale that takes its place", async () => {
		await paidT4()

		await run("handleEditOfflineInvoice", queue[0])
		expect(cart.restaurantTable).toMatchObject({ name: "t4" })
		expect(cart.currentDraftId).toBe("SINV-1")
		expect(orders.paid.value).toMatchObject([{ sale: "pos_offline_1" }])
		aRow("coffee", { kds_status: "" })
		await pay()

		expect(queue.map((row) => row.offline_id)).toEqual(["pos_offline_2"])
		expect(queue[0].data).toMatchObject({ pays_order: "SINV-1", edited_from: "pos_offline_1", items: [{ item_code: "soup" }, { item_code: "coffee", kds_status: "Waiting" }] })
		expect(orders.paid.value).toMatchObject([{ sale: "pos_offline_2" }])
		expect(orders.list.value).toEqual([])
		// The header counts what waits: the sale it replaces is not one of them any more
		expect(waiting).toBe(1)
	})

	it("of a shop is corrected as it always was", async () => {
		till.restaurantStore.isEnabled = false
		aRow("pen", { kds_status: "" })
		await pay()

		await run("handleEditOfflineInvoice", queue[0])

		expect(cart.restaurantTable).toBeNull()
		expect(cart.invoiceItems.map((line) => line.item_code)).toEqual(["pen"])
	})
})
