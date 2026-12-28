/**
 * //// Neoffice — added file (no upstream equivalent). A bill is paid while the network is cut, from the payment window to the queue of the sales (24.12.2026). The page of the till is far too big
 * //// to mount: its own functions are taken out of its source as they are written, and run against the real cart and the real orders of the device (utils/offline/ordersToSend.js).
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ref, watch } from "vue"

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
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ askCoversOnOpen: false, fetchFromNetwork: vi.fn(), fetchTables: vi.fn(), tables: [] }) }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showError: vi.fn(), showInfo: vi.fn(), showSuccess: vi.fn(), showWarning: vi.fn() }) }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }) }))
vi.mock("@/utils/offline", () => ({ isOffline: () => true, getCachedItem: vi.fn() }))
// The queue of the device, as `queue` has it: a sale another one replaced does not wait any more
vi.mock("@/utils/offline/db", () => ({
	getSetting: vi.fn(),
	setSetting: vi.fn(),
	getOneTimeRedemptions: vi.fn(async () => null),
	db: {
		invoice_queue: {
			get: async (id) => queue.find((row) => row.id === id),
			update: async (id, { superseded, replaced_by }) => {
				expect(superseded).toBe(true)
				replaced.push([id, replaced_by])
				queue = queue.filter((row) => row.id !== id)
			},
		},
	},
}))

const { call } = await import("@/utils/apiWrapper")
const { usePOSCartStore } = await import("@/stores/posCart")
const { noteToReadAgain, useOpenTable } = await import("@/composables/useOpenTable")
const { useOrdersToSend } = await import("@/composables/useOrdersToSend")
const { useSaleToCollect } = await import("@/composables/useSaleToCollect")
const { saleOf } = await import("@/utils/offline/saleOfAnOrder")
const { keyOf } = await import("@/utils/offline/ordersToSend")
const { toTellTheCook } = await import("@/utils/atTheKitchen")
const { putUnsentLinesBack, takeUnsentLines } = await import("@/utils/keepUnsentLines")
const { holdUnsentMarks } = await import("@/utils/closedSession")
const { begunOnline } = await import("@/utils/submitRequestId")
const { reasonOf } = await import("@/utils/noAnswer")
const { isCheckoutCompletedError, isOrderChangedError } = await import("@/utils/sharedOrder")
const { linesOfTheSavedOrder } = await import("@/utils/removedSentLines")
const { whyItCannotGo } = await import("@/composables/useOrdersToSend")
const { whyNotHerSale } = await import("@/utils/offline/whoseExpense")
const { sessionUserId } = await import("@/utils/offline/signedIn")
const { toReplaceOfflineInvoice } = await import("@/utils/offline/sync")
const { takeInHand } = await import("@/utils/offline/saleInHand")
const { itIsSettled, keepWhatWasPaidTwice, saidToGiveBack, toGiveBack } = await import("@/utils/offline/moneyToGiveBack")

const page = readFileSync(path.resolve(__dirname, "../POSSale.vue"), "utf8")

/** A function of the page, as it is written there. What it names and `given` does not have does nothing. */
function ofThePage(name, given) {
	const declared = page.search(new RegExp(`(async )?function ${name}\\(`))
	const given_to = `const ${name} = `
	const start = declared >= 0 ? declared : page.indexOf(given_to) + given_to.length
	expect(declared >= 0 || page.includes(given_to), `${name} is in the page`).toBe(true)
	let depth = 0
	let end = page.indexOf(" {", page.indexOf(")", start)) + 1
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
/** The order of T4 as the site answers it once somebody else has added fries. */
const withTheFries = () => ({
	name: "SINV-1",
	note: 1,
	notes: [{ note: 1, name: "SINV-1" }],
	joined_by_row: 1,
	items: [
		{ name: "r1", item_code: "soup", item_name: "soup", qty: 1, rate: 10, uom: "Unit", kds_status: "Pending" },
		{ name: "r2", item_code: "fries", item_name: "fries", qty: 1, rate: 5, uom: "Unit", kds_status: "Pending" },
	],
})
const CASH = { payments: [{ mode_of_payment: "Cash", amount: 50, type: "Cash" }], paid_amount: 50, change_amount: 30 }

let cart, orders, till, queue, replaced, papers, waiting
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
	// The cart of the test before may still hold a sale
	cart?.corrects(null)
	setActivePinia(createPinia())
	document.cookie = "user_id=lea%40example.com; path=/"
	cart = usePOSCartStore()
	cart.posProfile = "Till"
	shelf.clear()
	queue = []
	replaced = []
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
			queue.push({ id: queue.length + 1, user: "lea@example.com", offline_id: data.offline_id || `pos_offline_${queue.length + 1}`, data: structuredClone(JSON.parse(JSON.stringify(data))) })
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
		restaurantStore: { isEnabled: true, tables: [T4], fetchTables: vi.fn() },
		selectionStore: { hasAPart: false, hasStash: false, tableSplit: null },
		offeredItems: { authorizationFields: () => ({}) },
		uiStore: { showPaymentDialog: true, setLastOfflinePrintDoc: (paper) => papers.push(paper), clearLastOfflinePrintDoc: vi.fn(), showSuccess: vi.fn(), showError: vi.fn(), clearError: vi.fn(), errorRetryActionData: null },
		stockStore: { server: new Map(), update: vi.fn() },
		posSettingsStore: {},
		draftsStore: { deleteDraft: vi.fn() },
		offlineWorker: {
			getOfflineInvoices: async () => queue,
			updateStockQuantities: async () => {},
		},
		log: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
		isProcessingPayment: ref(false),
		paperWithTheTip: (paper) => paper,
		withKnownUnits: async (rows) => rows,
		storedRowTerms: (row) => row,
		computeCartHash: () => "hash",
		takeInHand,
		call: vi.fn(async () => ({ synced: false })),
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
		showError: vi.fn(),
		whyNotHerSale,
		sessionUserId,
		toReplaceOfflineInvoice,
		inPlaceOfTheCorrectedSale: () => run("inPlaceOfTheCorrectedSale"),
		checkoutAttempts: { settle: vi.fn() },
		processPayment: (...args) => run("processPayment", ...args),
		begunOnline,
		reasonOf,
		mayBeBooked: (sale) => run("mayBeBooked", sale),
		keepWhatWasPaidTwice,
		saidToGiveBack,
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

describe("a sale made without the network", () => {
	it("says which session it was made in, for a colleague who signs in on this device to send it", async () => {
		await openT4()
		till.shiftStore.offlineProof = "proof-of-the-session"

		await pay()

		expect(queue[0].data.shift_proof).toBe("proof-of-the-session")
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

describe("guests pay from their phone while the payment window is open (25.12.2026)", () => {
	beforeEach(() => {
		till.offlineStore.isOffline = false
		till.stockStore.refresh = vi.fn()
		till.loadInvoiceHistoryData = async () => {}
	})
	afterEach(() => itIsSettled("SINV-1"))

	it("what they paid twice is told, and stays to be given back until it is settled", async () => {
		await openT4()
		// 20.- are due, 50.- given, 30.- handed back; 12.- had come from a phone
		cart.submitInvoice = vi.fn(async () => ({ name: "SINV-1", grand_total: 20, paid_amount: 62, change_amount: 42 }))

		await pay()

		expect(toGiveBack.value).toMatchObject([{ sale: "SINV-1", invoice: "SINV-1", place: "T4", amount: 12 }])
		expect(till.showWarning).toHaveBeenCalledWith("T4: 12.00 to give back to the guests, who had already paid it from their phone.")
		expect(till.uiStore.showSuccess).toHaveBeenCalled()
	})

	it("a bill paid once is told to nobody", async () => {
		await openT4()
		cart.submitInvoice = vi.fn(async () => ({ name: "SINV-1", grand_total: 20, paid_amount: 50, change_amount: 30 }))

		await pay()

		expect(toGiveBack.value).toEqual([])
		expect(till.showWarning).not.toHaveBeenCalled()
	})
})

describe("the window of a sale kept here, still open when the sale leaves (25.12.2026)", () => {
	it("says its invoice, which is printed and mailed as any other", async () => {
		await openT4()
		await pay()
		Object.assign(till.uiStore, { lastInvoiceName: "pos_offline_1" })

		run("theSaleOfTheWindowHasLeft", { detail: [{ sale: "pos_offline_7", invoice: "SINV-7" }] })
		expect(till.uiStore.lastInvoiceName).toBe("pos_offline_1")

		run("theSaleOfTheWindowHasLeft", { detail: [{ sale: "pos_offline_1", invoice: "SINV-1" }] })
		expect(till.uiStore.lastInvoiceName).toBe("SINV-1")
		expect(till.uiStore.clearLastOfflinePrintDoc).toHaveBeenCalledTimes(1)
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

describe("the closing of the session", () => {
	let rule
	beforeEach(() => {
		rule = { mayClose: true, asked: 0 }
		Object.assign(till, {
			canAccessShiftActions: ref(true),
			// What keeps a session open is told in composables/__tests__/useClosingRule.spec.js
			theSessionMayClose: async () => {
				expect(till.uiStore.showCloseShiftDialog).toBeFalsy()
				rule.asked++
				return rule.mayClose
			},
			logoutAfterClose: ref(false),
		})
		Object.assign(till.offlineStore, { hasPendingInvoices: true, isOffline: false, syncAllPending: vi.fn(async () => ({ success: 1 })) })
	})

	it("opens from both its buttons once the rule says yes", async () => {
		await run("handleCloseShift")
		expect(till.uiStore.showCloseShiftDialog).toBe(true)
		expect(till.logoutAfterClose.value).toBe(false)

		Object.assign(till.uiStore, { showCloseShiftDialog: false, showLogoutDialog: true })
		await run("logoutWithCloseShift")
		expect(till.uiStore).toMatchObject({ showCloseShiftDialog: true, showLogoutDialog: false })
		expect(till.logoutAfterClose.value).toBe(true)
		expect(rule.asked).toBe(2)
	})

	it("opens from neither when the rule says no, and the closing of later does not sign out", async () => {
		rule.mayClose = false
		await run("handleCloseShift")
		till.uiStore.showLogoutDialog = true
		await run("logoutWithCloseShift")

		expect(till.uiStore.showCloseShiftDialog).toBeFalsy()
		expect(till.uiStore.showLogoutDialog).toBe(false)
		expect(till.logoutAfterClose.value).toBe(false)
		expect(rule.asked).toBe(2)
	})

	it("counts a try against a cash movement only when the button that sends what waits is pressed (25.12.2026)", async () => {
		await run("handleSyncAll")
		expect(till.offlineStore.syncAllPending).toHaveBeenLastCalledWith({ askedByAPerson: true })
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

	const NOT_HERS = "Only the cashier who made this sale or a till manager can change it or delete it."
	/** Another person is signed in on the device from here on; the page still has the rights it read for the one before. */
	const signsIn = (who) => {
		document.cookie = `user_id=${who}%40example.com; path=/`
	}

	it("of a colleague stays, and so does its order: she reads who can delete it (26.12.2026)", async () => {
		await paidT4()
		Object.assign(queue[0], { user: "ana@example.com" })
		document.cookie = "user_id=bea%40example.com; path=/"
		till.restaurantStore.can = { manage_till_settings: false }

		await run("handleDeleteOfflineInvoice", 1)
		till.uiStore.errorRetryActionData = { failedInvoiceId: 1 }
		await run("handleDeleteFailedInvoice")

		expect(queue).toHaveLength(1)
		expect(orders.paid.value).toMatchObject([{ sale: "pos_offline_1" }])
		expect(orders.list.value).toEqual([])
		expect(till.showError.mock.calls).toEqual(Array(2).fill([NOT_HERS]))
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

	// Changed, it was replaced by the one she paid: the cash of the first one was in the drawer, with no invoice and nothing to say so (26.12.2026)
	describe("of a colleague", () => {
		beforeEach(async () => {
			await paidT4()
			till.restaurantStore.can = { manage_till_settings: false }
		})
		const onTheNetwork = () => {
			till.offlineStore.isOffline = false
			till.ordersToSend = { ...orders, send: async () => ({ answer: { name: "SINV-1" } }) }
			cart.submitInvoice = vi.fn(async () => ({ name: "SINV-1", grand_total: 10 }))
		}

		it("is not hers to change: what she has in front of her stays, its order too, and it may leave", async () => {
			signsIn("bea")
			aRow("coffee")

			await run("handleEditOfflineInvoice", queue[0])

			expect(till.showError.mock.calls).toEqual([[NOT_HERS]])
			expect(cart.invoiceItems.map((line) => line.item_code)).toEqual(["coffee"])
			expect(cart.restaurantTable).toBeNull()
			expect(cart.correctedSale).toBeNull()
			expect(orders.paid.value).toMatchObject([{ sale: "pos_offline_1" }])
			const letGo = await takeInHand("pos_offline_1")
			expect(letGo).toBeTruthy()
			letGo()
		})

		it("is a till manager's to change when it names nobody", async () => {
			delete queue[0].user
			await run("handleEditOfflineInvoice", queue[0])
			expect(till.showError.mock.calls).toEqual([["This sale does not say who made it: only a till manager can change it or delete it."]])
			expect(cart.correctedSale).toBeNull()

			till.restaurantStore.can.manage_till_settings = true
			await run("handleEditOfflineInvoice", queue[0])
			expect(cart.correctedSale).toMatchObject({ offlineId: "pos_offline_1" })
		})

		it("gives its place to the one a till manager makes of it", async () => {
			signsIn("maud")
			till.restaurantStore.can.manage_till_settings = true
			await run("handleEditOfflineInvoice", queue[0])
			await pay()

			expect(replaced).toEqual([[1, "pos_offline_2"]])
			expect(queue.map((row) => row.offline_id)).toEqual(["pos_offline_2"])
		})

		// Taken back by the one who may, paid by another who signed in meanwhile (another tab of the device)
		describe.each([
			["its cashier", "lea", false],
			["a till manager", "maud", true],
		])("taken back by %s, once another cashier is signed in", (_, who, manager) => {
			beforeEach(async () => {
				signsIn(who)
				till.restaurantStore.can.manage_till_settings = manager
				await run("handleEditOfflineInvoice", queue[0])
				expect(cart.correctedSale).toMatchObject({ offlineId: "pos_offline_1" })
				signsIn("bea")
			})

			it("is not paid: the window of the payment does not open, and she reads why", async () => {
				Object.assign(till, { openingThePayment: false, saleToCollect: useSaleToCollect() })
				till.uiStore.showPaymentDialog = false
				await run("openThePaymentWindow")

				expect(till.uiStore.showPaymentDialog).toBe(false)
				expect(till.showError.mock.calls).toEqual([[NOT_HERS]])

				signsIn(who)
				await run("openThePaymentWindow")
				expect(till.uiStore.showPaymentDialog).toBe(true)
			})

			it("is not replaced by a window that was open already, without the network", async () => {
				await pay()

				expect(till.offlineStore.saveInvoiceOffline).toHaveBeenCalledTimes(1) // the sale itself
				expect(replaced).toEqual([])
				expect(queue.map((row) => row.offline_id)).toEqual(["pos_offline_1"])
				expect(orders.paid.value).toMatchObject([{ sale: "pos_offline_1" }])
				expect(till.uiStore.showError.mock.calls[0][1]).toBe(NOT_HERS)
				expect(cart.invoiceItems).toHaveLength(1)
			})

			it("nor with it: nothing is booked", async () => {
				onTheNetwork()
				await pay()

				expect(cart.submitInvoice).not.toHaveBeenCalled()
				expect(replaced).toEqual([])
				expect(queue).toHaveLength(1)
				expect(till.uiStore.showError.mock.calls[0][1]).toBe(NOT_HERS)
			})
		})

		// Refused then, it would be booked twice: as it was, and as she took it again
		it("is replaced all the same when the other one signs in while the payment is on its way", async () => {
			await run("handleEditOfflineInvoice", queue[0])
			onTheNetwork()
			cart.submitInvoice = vi.fn(async () => {
				signsIn("bea")
				return { name: "SINV-1", grand_total: 10 }
			})
			await pay()

			expect(replaced).toEqual([[1, "SINV-1"]])
			expect(queue).toEqual([])
		})

		// The money is taken, and the site may have booked it: the same payment goes on, on the device
		it("and when the network dies in that same instant", async () => {
			await run("handleEditOfflineInvoice", queue[0])
			onTheNetwork()
			cart.submitInvoice = vi.fn(async () => {
				signsIn("bea")
				till.offlineStore.isOffline = true
				throw Object.assign(new TypeError("Failed to fetch"), { outcomeUnknown: true })
			})
			await pay()

			expect(till.uiStore.showError).not.toHaveBeenCalled()
			expect(replaced).toEqual([[1, "pos_offline_2"]])
			expect(queue.map((row) => row.offline_id)).toEqual(["pos_offline_2"])
		})
	})

	describe("taken back, then left alone", () => {
		const T5 = { name: "t5", table_name: "T5", direct_service: 0 }
		const anotherTable = async () => {
			cart.setRestaurantTable(T5)
			cart.rememberTheOrderRead({ joined_by_row: 1, items: [] })
			cart.rememberSentLines()
			aRow("coffee", { kds_status: "" })
		}
		/** Whether the sale may leave: nobody holds it. */
		const mayLeave = async (sale) => {
			const letGo = await takeInHand(sale)
			letGo?.()
			return Boolean(letGo)
		}

		it("does not leave while he has it in front of him, and stays as it was once he left it: the next bill does not take its place", async () => {
			await paidT4()
			await run("handleEditOfflineInvoice", queue[0])
			expect(await mayLeave("pos_offline_1")).toBe(false)

			await cart.clearCart()
			expect(await mayLeave("pos_offline_1")).toBe(true)
			await anotherTable()
			await pay()

			expect(queue.map((row) => [row.offline_id, row.data.restaurant_table, row.data.edited_from])).toEqual([
				["pos_offline_1", "t4", null],
				["pos_offline_2", "t5", null],
			])
			expect(orders.paid.value).toMatchObject([{ table: "t4" }, { table: "t5" }])
		})

		it("nor does a bill paid with the network", async () => {
			await paidT4()
			await run("handleEditOfflineInvoice", queue[0])
			await cart.clearCart()
			await anotherTable()
			till.offlineStore.isOffline = false
			till.ordersToSend = { ...orders, send: async () => ({ answer: { name: "SINV-5" } }) }
			cart.submitInvoice = vi.fn(async () => ({ name: "SINV-5", grand_total: 10 }))

			await pay()

			expect(cart.submitInvoice).toHaveBeenCalledTimes(1)
			expect(replaced).toEqual([])
			expect(queue.map((row) => row.offline_id)).toEqual(["pos_offline_1"])
		})
	})

	it("is still the one he corrects when the site refused the first payment of its correction", async () => {
		await paidT4()
		await run("handleEditOfflineInvoice", queue[0])
		till.offlineStore.isOffline = false
		cart.submitInvoice = vi.fn(async () => Promise.reject(Object.assign(new Error("refused"), { exc_type: "ValidationError" })))
		await pay()
		cart.submitInvoice = vi.fn(async () => ({ name: "SINV-1", grand_total: 10 }))

		await pay()

		expect(replaced).toEqual([[1, "SINV-1"]])
		expect(queue).toEqual([])
	})

	describe("being corrected, with the network, on a table that is read again meanwhile", () => {
		beforeEach(async () => {
			await paidT4()
			await run("handleEditOfflineInvoice", queue[0])
			till.offlineStore.isOffline = false
			// A colleague has added the fries; what is sent of the correction reaches the site
			call.mockImplementation(async (method) => (method.endsWith("open_table") ? withTheFries() : { name: "SINV-1" }))
			Object.assign(till, {
				isOrderChangedError,
				takeUnsentLines,
				putUnsentLinesBack,
				noteToReadAgain,
				linesOfTheSavedOrder,
				isSendingToKitchen: ref(false),
				openTable: useOpenTable().openTable,
				putTheTableBack: (options) => run("putTheTableBack", options),
			})
		})
		afterEach(() => call.mockImplementation(async () => Promise.reject(new TypeError("Failed to fetch"))))

		/** He still has the sale in hand, on the order as it is now, and the payment that follows takes its place. */
		const stillCorrectsIt = async () => {
			expect(cart.invoiceItems.map((line) => line.item_code)).toEqual(["soup", "fries"])
			expect(cart.correctedSale).toMatchObject({ offlineId: "pos_offline_1" })
			expect(await takeInHand("pos_offline_1")).toBeNull()
			cart.submitInvoice = vi.fn(async () => ({ name: "SINV-1", grand_total: 15 }))
			await pay()
			expect(replaced).toEqual([[1, "SINV-1"]])
		}

		it("because the site refused the payment: his correction goes on, with the dish the colleague added", async () => {
			cart.submitInvoice = vi.fn(async () => Promise.reject(Object.assign(new Error("changed"), { exc_type: "OrderChangedError" })))
			await pay()
			await stillCorrectsIt()
		})

		it("because he puts the order back as it was", async () => {
			cart.removeItem(cart.invoiceItems[0])
			await run("putTheTableBack")
			await stillCorrectsIt()
		})

		it("because Pay found the bill changed", async () => {
			const { useBillCheck } = await import("@/composables/useBillCheck")
			call.mockImplementation(async (method) => (/open_table|get_table_order/.test(method) ? withTheFries() : { name: "SINV-1" }))
			const { checkTheBill } = useBillCheck({ cartStore: cart, openTable: till.openTable, say: vi.fn(), orderGone: vi.fn(), saveChanges: () => run("saveTheSentLines", "said", { stillCorrects: true }) })
			expect(await checkTheBill()).toBe("changed")
			await stillCorrectsIt()
		})

		it("but once a colleague has closed the order it is not the one he corrects any more: the sale leaves as it is, for the site to say", async () => {
			await run("keepTheDishesOfAClosedOrder")

			expect(cart.correctedSale).toBeNull()
		})
	})

	it("that is leaving at that moment, or has left since the list was drawn, is not taken back", async () => {
		await paidT4()
		const shown = queue[0]
		const letGo = await takeInHand("pos_offline_1")
		await run("handleEditOfflineInvoice", shown)
		letGo()
		expect(cart.invoiceItems).toEqual([])

		queue = []
		await run("handleEditOfflineInvoice", shown)

		expect(cart.invoiceItems).toEqual([])
		expect(till.showWarning).toHaveBeenCalledTimes(2)
	})

	it("whose answer was lost is asked about first: one the site has booked is neither changed nor deleted here", async () => {
		await paidT4()
		Object.assign(queue[0], { tried: true })

		// Still cut off: nobody can say
		await run("handleEditOfflineInvoice", queue[0])
		till.offlineStore.isOffline = false
		till.call = vi.fn(async () => Promise.reject(new TypeError("Failed to fetch")))
		await run("handleDeleteOfflineInvoice", 1)
		till.offlineStore.syncAllPending = vi.fn(async () => ({ success: 1 }))
		till.call = vi.fn(async () => ({ synced: true, sales_invoice: "SINV-1" }))
		await run("handleEditOfflineInvoice", queue[0])
		await run("handleDeleteOfflineInvoice", 1)

		// The queue, which finds it booked, takes it off the list of what waits
		expect(till.offlineStore.syncAllPending).toHaveBeenCalledTimes(2)
		expect(queue).toHaveLength(1)
		expect(cart.invoiceItems).toEqual([])
		expect(till.showWarning).toHaveBeenCalledTimes(4)
		expect(till.showWarning.mock.calls.at(-1)[0]).toContain("SINV-1")

		till.call = vi.fn(async () => ({ synced: false }))
		await run("handleEditOfflineInvoice", queue[0])
		expect(cart.invoiceItems).toHaveLength(1)
	})

	it("which the site does not tell this account about stays, and the network is not to blame", async () => {
		await paidT4()
		Object.assign(queue[0], { tried: true })
		till.offlineStore.isOffline = false
		till.call = vi.fn(async () => Promise.reject(Object.assign(new Error("check PermissionError"), { status: 403, exc_type: "PermissionError", messages: ["This sale was made at a till <b>this account</b> has no access to."] })))

		await run("handleEditOfflineInvoice", queue[0])
		await run("handleDeleteOfflineInvoice", 1)

		expect(queue).toHaveLength(1)
		expect(cart.invoiceItems).toEqual([])
		expect(till.showWarning.mock.calls.map(([said]) => said)).toEqual(Array(2).fill("This sale was made at a till this account has no access to."))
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

describe("an order that waits on the device", () => {
	const kept = async (more) => {
		await orders.send({ ...cart.buildOfferEvaluationPayload({ name: "Till" }, { sharedOrder: true }), ...more })
		const [order] = orders.list.value
		await cart.giveTheOrderBack(order, order.table ? T4 : null)
		return order
	}
	const aTakeaway = async () => {
		await cart.clearCart()
		cart.$patch({ isTakeaway: true, takeawayNumber: "T-1" })
		aRow("soup")
		return kept()
	}
	const emptied = async () => {
		cart.removeItem(cart.invoiceItems[0])
		return run("saveTheSentLines", "said")
	}
	beforeEach(() => Object.assign(till, { isSendingToKitchen: ref(false), linesOfTheSavedOrder, whyItCannotGo, showSuccess: vi.fn() }))

	it("leaves the waiter's screen when he gives it up, and not when it has to stay", async () => {
		await openT4()
		const order = await kept()
		till.giveUp = vi.fn(async () => false)
		await run("dropAWaitingOrder", order)
		expect(cart.invoiceItems).toHaveLength(1)

		till.giveUp = vi.fn(async () => true)
		await run("dropAWaitingOrder", order)
		expect(till.giveUp).toHaveBeenCalledWith(order)
		expect(cart.invoiceItems).toEqual([])
	})

	describe("and whose table was paid or cancelled at another device meanwhile (25.12.2026)", () => {
		let stop
		beforeEach(async () => {
			await openT4()
			aRow("tart")
			await kept()
			await cart.clearCart()
			call.mockImplementation(async (method) => {
				if (method.endsWith("update_invoice")) throw Object.assign(new Error("Paid."), { status: 417, exc_type: "OrderNoLongerOpenError", messages: ["Paid."] })
				return { name: null, joined_by_row: 1, items: [], notes: [] }
			})
			await orders.sendOne("t4:1")
			const { openTable } = useOpenTable()
			Object.assign(till, { takeUnsentLines, putUnsentLinesBack, noteToReadAgain, openTable, putTheTableBack: (options) => run("putTheTableBack", options) })
			// The page's own, written on one line
			const watcher = page.split("\n").find((line) => line.startsWith("watch(() => cartStore.keptOrder?.closed"))
			stop = new Function("watch", "cartStore", "offlineStore", "keepTheDishesOfAClosedOrder", `return ${watcher}`)(watch, cart, till.offlineStore, () => run("keepTheDishesOfAClosedOrder"))
		})
		afterEach(() => {
			stop()
			call.mockImplementation(async () => Promise.reject(new TypeError("Failed to fetch")))
		})
		const dishes = () => cart.invoiceItems.map((line) => line.item_code)

		it("is opened on what is left of it: the dish nobody has paid, to validate", async () => {
			till.offlineStore.isOffline = false
			await till.openTable(T4)

			await vi.waitFor(() => expect(dishes()).toEqual(["tart"]))
			await vi.waitFor(() => expect(till.showWarning).toHaveBeenCalledWith(expect.stringContaining("The dishes you added are still here")))
			expect(orders.list.value).toEqual([])
			expect(cart.restaurantTable).toMatchObject({ name: "t4" })
		})

		it("is shown whole in another cut, and goes on waiting", async () => {
			await till.openTable(T4)
			await new Promise((resolve) => setTimeout(resolve, 20))

			expect(dishes()).toEqual(["soup", "tart"])
			expect(orders.list.value).toHaveLength(1)
		})
	})

	it("a takeaway emptied before anybody had it is only forgotten", async () => {
		await aTakeaway()
		till.ordersToSend = { ...orders, giveUp: vi.fn(async () => ({ given: {} })) }

		expect(await emptied()).toBe(true)

		expect(till.call).not.toHaveBeenCalled()
		expect(till.showSuccess).toHaveBeenCalledWith("Order cancelled")
		expect(cart.keptOrder).toBeNull()
	})

	it("one the site had after all is cancelled there", async () => {
		await aTakeaway()
		till.ordersToSend = { ...orders, giveUp: vi.fn(async () => ({ written: {}, name: "SINV-7" })) }

		expect(await emptied()).toBe(true)

		expect(till.call.mock.calls).toEqual([["pos_next.api.restaurant.cancel_table_order", { invoice: "SINV-7" }]])
		expect(till.showSuccess).toHaveBeenCalledWith("Order cancelled")
	})

	it("one nobody can tell of yet stays, and the waiter is told why", async () => {
		await aTakeaway()
		till.ordersToSend = { ...orders, giveUp: vi.fn(async () => ({ kept: {}, why: null })) }

		expect(await emptied()).toBe(false)

		expect(till.showSuccess).not.toHaveBeenCalled()
		expect(till.showWarning).toHaveBeenCalledWith(expect.stringContaining("nobody answered when it was sent"))
		expect(cart.keptOrder).not.toBeNull()
	})

	it("one the site knew before is not forgotten here before it is cancelled there", async () => {
		await aTakeaway()
		cart.$patch({ currentDraftId: "SINV-3" })
		till.ordersToSend = { ...orders, giveUp: vi.fn(async () => ({ given: {} })) }
		till.call = vi.fn(async () => Promise.reject(new TypeError("Failed to fetch")))

		expect(await emptied()).toBe(false)
		expect(till.ordersToSend.giveUp).not.toHaveBeenCalled()

		till.call = vi.fn(async () => ({}))
		expect(await run("saveTheSentLines", "said")).toBe(true)
		expect(till.call).toHaveBeenCalledTimes(1)
		expect(till.ordersToSend.giveUp).toHaveBeenCalledTimes(1)
	})
})

describe("a bill paid with the network", () => {
	beforeEach(() => {
		till.offlineStore.isOffline = false
		Object.assign(till, { holdUnsentMarks, orderIsClosed: vi.fn(), isCheckoutCompletedError })
		cart.submitInvoice = vi.fn(async () => ({ name: "SINV-1", grand_total: 10 }))
	})

	it("closes the order on the device too: the next cut may come before the floor is read again", async () => {
		await openT4()
		await pay()
		expect(till.orderIsClosed).toHaveBeenCalledWith("SINV-1")

		till.orderIsClosed.mockClear()
		till.restaurantStore.isEnabled = false
		aRow("pen")
		await pay()
		expect(till.orderIsClosed).not.toHaveBeenCalled()
	})

	it("is not taken a second time when its order turns out to be paid: the site says so as the dishes are sent", async () => {
		await openT4()
		aRow("wine", { kds_status: "" })
		const paid = Object.assign(new Error("Already completed as invoice SINV-1."), { exc_type: "CheckoutAlreadyCompletedError" })
		till.ordersToSend = { ...orders, send: vi.fn(async () => Promise.reject(paid)) }

		await pay()

		expect(cart.submitInvoice).not.toHaveBeenCalled()
		expect(till.uiStore.showError).toHaveBeenCalledWith(expect.any(String), "Already completed as invoice SINV-1.", null, null)
		expect(cart.invoiceItems.map((line) => line.kds_status)).toEqual(["Pending", ""])
	})
})
