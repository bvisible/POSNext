/**
 * //// Neoffice — added file (no upstream equivalent). « Validate » in a cut, a table opened with the order that waits here, and the orders that leave by themselves (24.12.2026).
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createApp, reactive } from "vue"

const server = vi.hoisted(() => ({ asked: [], answers: {} }))
const network = vi.hoisted(() => ({ isOffline: false, listeners: new Set() }))
const shift = vi.hoisted(() => ({ currentShift: { name: "SHIFT-NOW" }, profileName: "Till" }))
const said = vi.hoisted(() => [])

vi.hoisted(() => {
	globalThis.__ = (s, args = []) => args.reduce((text, arg, index) => text.replace(`{${index}}`, arg), s)
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}))
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, args, options) => {
		const name = method.split(".").pop()
		server.asked.push([name, args?.data ? JSON.parse(args.data) : args, options])
		const answer = server.answers[name]?.length > 1 ? server.answers[name].shift() : server.answers[name]?.[0]
		if (answer instanceof Error) throw answer
		if (typeof answer === "function") return answer()
		return structuredClone(answer)
	}),
}))
vi.mock("dexie", () => import("@/utils/offline/__tests__/inMemoryDexie"))
vi.mock("@/utils/offline/offlineState", () => ({
	offlineState: {
		get isOffline() {
			return network.isOffline
		},
		subscribe: (listener) => {
			network.listeners.add(listener)
			return () => network.listeners.delete(listener)
		},
	},
}))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => shift }))
const floor = vi.hoisted(() => ({ askCoversOnOpen: false, fetchFromNetwork: null, tables: [] }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => floor }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showError: (text) => said.push(["error", text]), showSuccess: (text) => said.push(["success", text]), showWarning: (text) => said.push(["warning", text]) }) }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }) }))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))

const { usePOSCartStore } = await import("@/stores/posCart")
const { useOpenTable } = await import("../useOpenTable")
const { itStaysHere, useOrdersToSend, useSendingByItself } = await import("../useOrdersToSend")
const { sessionEnded } = await import("@/utils/sessionEnded")
const { linesNotSentYet } = await import("@/utils/removedSentLines")
const { ordersShelf, serviceDb } = await import("@/utils/offline/serviceStore")
const { itIsSettled, toGiveBack } = await import("@/utils/offline/moneyToGiveBack")

const CUT = () => new TypeError("Failed to fetch")
const REFUSED = (message, exc_type = "ValidationError") => Object.assign(new Error(message), { status: 417, exc_type, messages: [message] })
const T4 = { name: "t4", table_name: "T4", direct_service: 1 }
const SAVED = { name: "SINV-1" }
const asked = (name) => server.asked.filter(([method]) => method === name)

let cart, orders
function aRow(item_code, more = {}) {
	cart.addItem({ item_code, item_name: item_code, rate: 10, uom: "Unit", kds_status: "Pending", ...more }, 1)
}
/** The till's « Validate », as the page builds it. */
const validate = (options) => orders.send(cart.buildOfferEvaluationPayload({ name: "Till" }, { sharedOrder: true }), options)
async function keptOrderOfT4(...dishes) {
	server.answers.update_invoice = [CUT()]
	await cart.clearCart()
	cart.setRestaurantTable(T4)
	cart.rememberTheOrderRead({ joined_by_row: 1, items: [] })
	for (const dish of dishes.length ? dishes : ["soup"]) aRow(dish)
	await validate()
	await cart.clearCart()
	server.asked = []
	server.answers.update_invoice = [SAVED]
}

beforeEach(async () => {
	setActivePinia(createPinia())
	cart = usePOSCartStore()
	for (const table of [serviceDb.to_send, serviceDb.orders, serviceDb.answers]) table.rows.clear()
	said.length = 0
	floor.fetchFromNetwork = vi.fn()
	network.isOffline = false
	Object.assign(server, { asked: [], answers: { update_invoice: [SAVED], open_table: [{ name: null, items: [], joined_by_row: 1 }], get_next_takeaway_number: ["T-031"] } })
	orders = useOrdersToSend()
	for (const order of [...orders.list.value]) await orders.drop(order.key)
})
/** The order of T4 as the server answers it. */
const T4_OF_THE_SERVER = (...items) => ({ name: "SINV-1", note: 1, notes: [{ note: 1, name: "SINV-1" }], joined_by_row: 1, items: items.map(([name, item_code, qty = 1]) => ({ name, item_code, item_name: item_code, qty, rate: 10, uom: "Unit", kds_status: "Pending" })) })

describe("« Validate »", () => {
	it("saves the order on the session of now, and says that it can be given up in a cut", async () => {
		cart.setRestaurantTable(T4)
		aRow("soup")

		expect(await validate()).toEqual({ answer: SAVED })

		const [[, payload, options]] = asked("update_invoice")
		expect(payload).toMatchObject({ restaurant_table: "t4", posa_pos_opening_shift: "SHIFT-NOW" })
		expect(payload.send_id).toMatch(/:s1$/)
		expect(options).toEqual({ giveUpWhenCut: true })
	})

	it("keeps it on the device when nobody answers, under the name of its table", async () => {
		server.answers.update_invoice = [CUT()]
		cart.setRestaurantTable(T4)
		aRow("soup")

		expect(await validate()).toMatchObject({ kept: { key: "t4:1", label: "T4" } })

		expect(orders.list.value).toMatchObject([{ key: "t4:1" }])
		expect([...orders.tables.value]).toEqual(["t4"])
	})

	it("keeps with the order what was served at the counter: the cook is not to be told of it (25.12.2026)", async () => {
		server.answers.update_invoice = [Object.assign(CUT(), { notSent: true })]
		floor.isServedOnTheSpot = ({ item_code }, { counter }) => counter && item_code === "coffee"
		cart.setRestaurantTable(T4)
		aRow("coffee")
		aRow("soup")

		const { kept } = await validate()
		expect(kept.cart.lines.map((line) => [line.item_code, Boolean(line.served_there)])).toEqual([["coffee", true], ["soup", false]])
		expect(itStaysHere(kept)).toContain("The kitchen has received nothing.")

		await orders.drop(kept.key)
		await cart.clearCart()
		cart.setRestaurantTable(T4)
		aRow("coffee")
		const { kept: drinks } = await validate()
		expect(itStaysHere(drinks)).toBe("T4 stays on this device and leaves by itself once the network is back.")
		delete floor.isServedOnTheSpot
	})

	it("says that the kitchen has nothing only when it never left: sent and unanswered, the kitchen is to be asked (25.12.2026)", async () => {
		cart.setRestaurantTable(T4)
		aRow("soup")
		server.answers.update_invoice = [Object.assign(CUT(), { notSent: true })]
		expect(itStaysHere((await validate()).kept)).toBe("T4 stays on this device and leaves by itself once the network is back. The kitchen has received nothing.")

		server.answers.update_invoice = [CUT()]
		expect(itStaysHere((await validate()).kept)).toBe("T4: nobody answered. The order stays on this device and leaves again by itself. Ask the kitchen whether it has it.")
	})

	it("names the ones before it that nobody answered: only the server knows which of them arrived", async () => {
		server.answers.open_table = [T4_OF_THE_SERVER(["row1", "soup"])]
		await useOpenTable().openTable(T4)
		aRow("cola")
		server.answers.update_invoice = [CUT()]
		await validate()
		await cart.clearCart()
		network.isOffline = true
		await useOpenTable().openTable(T4)
		cart.updateItemQuantity("soup", 2, "Unit", cart.invoiceItems[0])
		await validate()

		const [[, first], [, second]] = asked("update_invoice")
		expect(first.read_order).not.toHaveProperty("tries")
		expect(second.send_id).not.toBe(first.send_id)
		// What was read of the order has not changed: the server measures from there if the first one never came
		expect(second.read_order).toMatchObject({ rows: { row1: 1 }, tries: [{ send_id: first.send_id, rows: { row1: 1, [first.items[1].order_rows[0]]: 1 } }] })
	})

	it("once answered, is what the next one goes on from", async () => {
		await keptOrderOfT4("soup")
		network.isOffline = true
		await useOpenTable().openTable(T4)
		await start()
		aRow("tart", { kds_status: undefined })
		cart.removeItem(cart.invoiceItems.find((line) => line.item_code === "tart"))
		page.paying = true
		network.isOffline = false
		await page.sendNow(orders.list.value[0])
		page.paying = false
		const [, sent] = asked("update_invoice").at(-1)
		aRow("wine")

		await validate()

		const [, next] = asked("update_invoice").at(-1)
		expect(cart.keptOrder).toBeNull()
		expect(next.read_order.rows).toEqual({ [sent.items[0].order_rows[0]]: 1 })
		expect(next.read_order).not.toHaveProperty("tries")
		stop()
	})

	it("goes to the device with the answer: a cut the moment after opens the table with what was just sent", async () => {
		server.answers.update_invoice = [{ ...SAVED, order: { name: "SINV-1", stamp: "s1", table: "t4", answer: T4_OF_THE_SERVER(["row1", "soup"], ["row2", "cola"]) } }]
		cart.setRestaurantTable(T4)
		aRow("soup")
		aRow("cola")
		await validate()
		await cart.clearCart()
		server.answers.open_table = [CUT()]

		await useOpenTable().openTable(T4)

		expect(cart.invoiceItems.map((line) => line.item_code)).toEqual(["soup", "cola"])
		expect(cart.currentDraftId).toBe("SINV-1")
	})

	it("one whose last dish was taken off is an order no more, here either", async () => {
		await ordersShelf.written({ name: "SINV-1", stamp: "s1", table: "t4", answer: T4_OF_THE_SERVER(["row1", "soup"]) })
		server.answers.update_invoice = [{ cancelled: true }]
		cart.setRestaurantTable(T4)
		aRow("soup")

		await orders.send({ ...cart.buildOfferEvaluationPayload({ name: "Till" }, { sharedOrder: true }), name: "SINV-1", items: [] })

		expect(await ordersShelf.ofTable("t4")).toEqual([])
	})

	it("is sent, whatever the memory of the device does", async () => {
		server.answers.update_invoice = [{ ...SAVED, order: { name: "SINV-1", stamp: "s1", table: "t4", answer: {} } }]
		const refusing = vi.spyOn(serviceDb.orders, "put").mockRejectedValue(new Error("QuotaExceededError"))
		cart.setRestaurantTable(T4)
		aRow("soup")

		expect(await validate()).toMatchObject({ answer: SAVED })
		refusing.mockRestore()
	})

	it("a takeaway begun without the network gets its number when it leaves, and is one order however many times it is validated", async () => {
		server.answers.update_invoice = [CUT()]
		cart.$patch({ isTakeaway: true, takeawayNumber: "T-???" })
		aRow("soup")
		await validate()
		const [waiting] = orders.list.value
		await cart.giveTheOrderBack(waiting, null)
		aRow("cola")
		await validate()
		expect(orders.list.value).toHaveLength(1)

		server.answers.update_invoice = [SAVED]
		await orders.sendOne(waiting.key)

		const sends = asked("update_invoice").map(([, payload]) => payload)
		expect(sends.at(-1).takeaway_number).toBe("T-031")
		expect(sends[0].draft_key).toMatch(/:d1$/)
		expect(new Set(sends.map((payload) => payload.draft_key)).size).toBe(1)
	})

	it("a takeaway whose first send had arrived goes on as the order the server says it is", async () => {
		server.answers.update_invoice = [CUT()]
		cart.$patch({ isTakeaway: true, takeawayNumber: "T-???" })
		aRow("soup")
		await validate()
		await cart.giveTheOrderBack(orders.list.value[0], null)
		await start()
		server.answers.update_invoice = [{ already_written: true, name: "SINV-7" }]
		await back()

		expect(cart.keptOrder).toBeNull()
		expect(cart.currentDraftId).toBe("SINV-7")
		stop()
	})

	it("a takeaway whose number cannot be had has not left", async () => {
		server.answers.get_next_takeaway_number = [CUT()]
		cart.$patch({ isTakeaway: true, takeawayNumber: "T-???" })
		aRow("soup")

		await validate()

		expect(asked("update_invoice")).toHaveLength(0)
		expect(orders.list.value[0].tried).toBe(false)
	})
})

describe("a table whose order waits here", () => {
	it("opens with it in a cut, without asking the server", async () => {
		await keptOrderOfT4("soup", "cola")
		network.isOffline = true

		expect(await useOpenTable().openTable(T4)).toBe(true)

		expect(cart.invoiceItems.map((line) => line.item_code)).toEqual(["soup", "cola"])
		expect(cart.keptOrder.key).toBe("t4:1")
		expect(server.asked).toEqual([])
	})

	it("is sent first when the server is there, and opens as the server has it", async () => {
		await keptOrderOfT4()
		server.answers.open_table = [{ name: "SINV-1", joined_by_row: 1, items: [{ name: "row1", item_code: "soup", item_name: "Soup", qty: 1, rate: 10, uom: "Unit" }] }]

		await useOpenTable().openTable(T4)

		expect(server.asked.map(([method]) => method)).toEqual(["update_invoice", "open_table"])
		expect(cart.keptOrder).toBeNull()
		expect(cart.currentDraftId).toBe("SINV-1")
	})

	it("refused by the server, opens with it for the waiter to change, and is not sent again on the way", async () => {
		await keptOrderOfT4()
		server.answers.update_invoice = [REFUSED("Soup is sold out")]
		await orders.sendOne("t4:1")
		server.asked = []

		await useOpenTable().openTable(T4)

		expect(server.asked).toEqual([])
		expect(cart.keptOrder).toMatchObject({ refused: "Soup is sold out" })
	})
})

describe("a page that has just opened", () => {
	it("knows what is still to be given back to guests who paid twice: another page of this till kept it, or it was closed on it (25.12.2026)", async () => {
		serviceDb.to_give_back.put({ sale: "pos_offline_1", invoice: "SINV-1", place: "T4", amount: 20, at: 1 })
		await start()
		try {
			await vi.waitFor(() => expect(toGiveBack.value).toMatchObject([{ place: "T4", amount: 20 }]))
		} finally {
			await itIsSettled("pos_offline_1")
			stop()
		}
	})

	it("opens no table before the device has said what it holds: an order that waits is the one the waiter knows", async () => {
		vi.resetModules()
		const { serviceDb: device } = await import("@/utils/offline/serviceStore")
		const { useOrdersToSend: sending, useSendingByItself: byItself } = await import("../useOrdersToSend")
		const { useOpenTable: opening } = await import("../useOpenTable")
		const { usePOSCartStore: theCart } = await import("@/stores/posCart")
		const row = { key: "t4:1", table: "t4", note: 1, label: "T4", at: Date.now(), tried: false, kitchenHas: {}, payload: { send_id: "x:s1", items: [] }, cart: { lines: [{ item_code: "soup", quantity: 1, rate: 10 }] } }
		let answer
		device.to_send.toArray = () => new Promise((resolve) => (answer = () => resolve([row])))
		network.isOffline = true
		const app = createApp({
			setup() {
				byItself({ paying: () => false, openTable: vi.fn(), sales: { waiting: async () => [], send: vi.fn() } })
				return () => null
			},
		})
		app.mount(document.createElement("div"))

		const opened = opening().openTable(T4)
		await settled()
		answer()
		await opened

		expect(sending().list.value).toHaveLength(1)
		expect(theCart().invoiceItems.map((line) => line.item_code)).toEqual(["soup"])
		app.unmount()
	})
})

/** The queue of the sales, as the page of the till gives it. */
const queue = { rows: [], refuses: false, sent: 0, waiting: async () => queue.rows, send: null }
let page, stop
async function start({ openTable = vi.fn(async () => true) } = {}) {
	page = reactive({ paying: false, openTable })
	const app = createApp({
		setup() {
			Object.assign(page, useSendingByItself({ paying: () => page.paying, openTable: page.openTable, sales: queue }))
			return () => null
		},
	})
	app.mount(document.createElement("div"))
	stop = () => app.unmount()
	await settled()
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 20))
const back = async () => {
	network.isOffline = false
	for (const listener of network.listeners) listener({ isOffline: false })
	await settled()
}

describe("a bill paid without the network", () => {
	/** The waiter takes the money of the order in front of him, as the page does. */
	async function pay(sale) {
		const order = orders.toPay(cart.buildOfferEvaluationPayload({ name: "Till" }, { sharedOrder: true }))
		queue.rows.push({ sale, failed: false })
		await orders.isPaid(order, sale)
		await cart.clearCart()
		return order
	}
	beforeEach(async () => {
		Object.assign(queue, {
			rows: [],
			send: vi.fn(async () => {
				server.asked.push(["the sales"])
				queue.rows = queue.rows.map((row) => ({ ...row, failed: true })).filter(() => queue.refuses)
			}),
			refuses: false,
		})
		await start()
		network.isOffline = true
	})
	afterEach(async () => {
		queue.rows = []
		await orders.paidAt("t4")
		stop()
	})

	it("closes the order of its table: it no longer leaves by itself, and the next guests are a group of their own", async () => {
		await keptOrderOfT4("soup")
		await useOpenTable().openTable(T4)

		const order = await pay("pos_offline_1")

		expect(order.payload.items.map((line) => line.item_code)).toEqual(["soup"])
		expect(orders.list.value).toEqual([])
		expect(orders.paid.value).toMatchObject([{ table: "t4", note: 1, sale: "pos_offline_1" }])
		await useOpenTable().openTable(T4)
		expect(cart.invoiceItems).toEqual([])
		expect(cart.restaurantNote).toBe(2)
		expect(cart.keptOrder).toBeNull()
	})

	it("leaves before the orders once the network is back, and the floor is read again", async () => {
		cart.setRestaurantTable(T4)
		aRow("soup")
		await pay("pos_offline_1")
		await useOpenTable().openTable(T4)
		aRow("wine")
		server.answers.update_invoice = [CUT(), SAVED]
		await validate()
		await cart.clearCart()
		server.asked = []

		await back()

		expect(server.asked.map(([what]) => what).slice(0, 2)).toEqual(["the sales", "update_invoice"])
		expect(orders.paid.value).toEqual([])
		expect(orders.list.value).toEqual([])
		expect(floor.fetchFromNetwork).toHaveBeenCalled()
	})

	it("that the server refuses is not sent again and again, and its table goes on without waiting for it", async () => {
		cart.setRestaurantTable(T4)
		aRow("soup")
		await pay("pos_offline_1")
		queue.refuses = true

		await back()
		await back()
		expect(queue.send).toHaveBeenCalledTimes(1)

		expect(await useOpenTable().openTable(T4)).toBe(true)
		expect(asked("open_table")).toEqual([])
		expect(cart.restaurantNote).toBe(2)
	})

	it("is sent first when its table is opened, which is then read of the server", async () => {
		cart.setRestaurantTable(T4)
		aRow("soup")
		await pay("pos_offline_1")
		network.isOffline = false

		await useOpenTable().openTable(T4)

		expect(server.asked.map(([what]) => what)).toEqual(["the sales", "open_table"])
		expect(cart.restaurantNote).toBe(1)
	})

	it("once its sale has left, is not what its table opens with in the next cut", async () => {
		await ordersShelf.written({ name: "SINV-1", stamp: "s1", table: "t4", answer: T4_OF_THE_SERVER(["row1", "soup"]) })
		server.answers.open_table = [CUT()]
		await useOpenTable().openTable(T4)
		expect(cart.currentDraftId).toBe("SINV-1")
		await pay("pos_offline_1")

		await back()
		network.isOffline = true
		await useOpenTable().openTable(T4)

		expect(orders.paid.value).toEqual([])
		expect(cart.invoiceItems).toEqual([])
	})

	it("of a takeaway the server never named says the name this device gives it", async () => {
		cart.$patch({ isTakeaway: true, takeawayNumber: "T-???" })
		aRow("wine")

		expect((await pay("pos_offline_1")).payload.draft_key).toMatch(/^[0-9a-f-]{36}:d1$/)
	})

	it("is told with its table when others had ordered on meanwhile, or when the server goes on refusing it", async () => {
		const tell = (...sales) => window.dispatchEvent(new CustomEvent("offlineSalesToTell", { detail: sales }))
		cart.setRestaurantTable(T4)
		aRow("soup")
		await pay("pos_offline_1")

		tell({ sale: "pos_offline_1", customer: "Walk-in", changed_elsewhere: { added: [{ item_name: "Wine", qty: 1 }], removed: [], note: 2 } })
		tell({ sale: "pos_offline_1", customer: "Walk-in", refused: "It was already paid." }, { sale: "pos_offline_9", customer: "Mrs Keller", refused: "Sold out." })

		expect(said).toEqual([
			["warning", "T4: Ordered at another device after this bill was paid, still to be paid on the table (.1): 1 × Wine."],
			["error", "T4: the server refused the sale. It was already paid. Mrs Keller: the server refused the sale. Sold out."],
		])

		said.length = 0
		stop()
		tell({ sale: "pos_offline_1", customer: "Walk-in", refused: "It was already paid." })
		expect(said).toEqual([])
	})

	it("paid twice, by phones during the cut and by the waiter, is told with its table and what is to be given back (25.12.2026)", async () => {
		cart.setRestaurantTable(T4)
		aRow("soup")
		await pay("pos_offline_1")

		window.dispatchEvent(new CustomEvent("offlineSalesToTell", { detail: [{ sale: "pos_offline_1", customer: "Walk-in", to_give_back: 20 }] }))

		expect(said).toEqual([["warning", "T4: 20.00 to give back to the guests, who had already paid it from their phone."]])
	})

	it("sold with a coupon that had served elsewhere meanwhile, is told in the words of the site (29.12.2026)", () => {
		const why = "The coupon Welcome had already served elsewhere, on invoice SINV-0."
		window.dispatchEvent(new CustomEvent("offlineSalesToTell", { detail: [{ sale: "pos_offline_8", customer: "Mrs Keller", about_its_coupon: why }] }))

		expect(said).toEqual([["warning", `Mrs Keller: ${why}`]])
	})

	it("taken back, waits again to be sent", async () => {
		cart.setRestaurantTable(T4)
		aRow("soup")
		await pay("pos_offline_1")

		expect(await orders.isNotPaid("pos_offline_1")).toMatchObject({ key: "t4:1" })
		expect(orders.list.value).toHaveLength(1)
		expect(orders.paid.value).toEqual([])
		expect(await orders.isNotPaid("pos_offline_9")).toBeNull()
	})
})

describe("once the server is back", () => {

	it("the orders leave by themselves, the waiter is told which, and the floor is read again", async () => {
		network.isOffline = true
		await keptOrderOfT4()
		await start()
		expect(server.asked).toEqual([])

		await back()

		expect(asked("update_invoice")).toHaveLength(1)
		expect(orders.list.value).toEqual([])
		expect(said).toEqual([["success", "Sent to the kitchen: T4."]])
		expect(floor.fetchFromNetwork).toHaveBeenCalled()
		stop()
	})

	it("one the server refuses is said with its reason, and what another device had added with the table it is on", async () => {
		network.isOffline = true
		await keptOrderOfT4()
		await start()
		server.answers.update_invoice = [REFUSED("Soup is sold out")]
		await back()
		expect(said).toEqual([["error", "T4: the server refused the order. Soup is sold out"]])

		said.length = 0
		server.answers.update_invoice = [CUT(), { ...SAVED, changed_elsewhere: { added: [{ item_name: "Cola", qty: 1 }], removed: [] } }]
		cart.setRestaurantTable(T4)
		aRow("soup")
		await validate()
		await cart.clearCart()
		await back()
		expect(said).toEqual([["success", "Sent to the kitchen: T4. T4: Changed at another device meanwhile. Added: 1 × Cola."]])
		stop()
	})

	it("a dish that ran out during the cut is named with its table: the order has left, the waiter changes it or asks the kitchen", async () => {
		network.isOffline = true
		await keptOrderOfT4("soup", "tart", "stew")
		await start()
		// One tart was left, and it is his
		server.answers.get_portions = [{ soup: { made: 5, sold: 6, left: -1 }, tart: { made: 5, sold: 5, left: 0 }, stew: { made: 2, sold: 4, left: -2 } }]

		await back()

		expect(JSON.parse(asked("get_portions")[0][1].item_codes)).toEqual(["soup", "tart", "stew"])
		expect(said).toEqual([
			["success", "Sent to the kitchen: T4."],
			["warning", "T4: not enough portions left (soup, stew). Change the dish, or ask the kitchen."],
		])
		stop()
	})

	it("a count that cannot be read says nothing", async () => {
		network.isOffline = true
		await keptOrderOfT4()
		await start()
		server.answers.get_portions = [REFUSED("Not permitted", "PermissionError")]

		await back()

		expect(asked("get_portions")).toHaveLength(1)
		expect(said).toEqual([["success", "Sent to the kitchen: T4."]])
		stop()
	})

	it("so does one that another page of this till had kept, and that was closed since", async () => {
		network.isOffline = true
		await start()
		await serviceDb.to_send.put({ key: "t4:1", table: "t4", note: 1, label: "T4", at: Date.now(), tried: false, kitchenHas: {}, payload: { send_id: "x:s1", items: [] }, cart: { lines: [] } })

		await back()

		expect(asked("update_invoice")).toMatchObject([["update_invoice", { send_id: "x:s1" }, {}]])
		expect(serviceDb.to_send.rows.size).toBe(0)
		stop()
	})

	it("they wait for a person who was signed out meanwhile, and leave as soon as he has signed in again", async () => {
		network.isOffline = true
		await keptOrderOfT4()
		await start()
		sessionEnded.value = true
		await back()
		expect(server.asked).toEqual([])

		sessionEnded.value = false
		await settled()
		expect(asked("update_invoice")).toHaveLength(1)
		expect(said).toEqual([["success", "Sent to the kitchen: T4."]])
		stop()
	})

	it("nothing leaves without an open session", async () => {
		await keptOrderOfT4()
		shift.currentShift = null
		await start()

		expect(asked("update_invoice")).toHaveLength(0)
		shift.currentShift = { name: "SHIFT-NOW" }
		stop()
	})

	it("the one in front of the waiter leaves too, and its table is read again", async () => {
		network.isOffline = true
		await keptOrderOfT4()
		await start()
		await useOpenTable().openTable(T4)

		await back()

		expect(asked("update_invoice")).toHaveLength(1)
		expect(page.openTable).toHaveBeenCalledWith(T4, { note: 1, unless: expect.any(Function) })
		stop()
	})

	it("the one in front of the waiter, whose table was paid at another device meanwhile, is opened again for what is left of it; one that is sold out is left as it is", async () => {
		const refusedAs = async (exception) => {
			network.isOffline = true
			await keptOrderOfT4()
			await start()
			await useOpenTable().openTable(T4)
			server.answers.update_invoice = [REFUSED("Not any more.", exception)]
			page.openTable.mockClear()
			await back()
			stop()
		}

		await refusedAs("OrderNoLongerOpenError")
		expect(page.openTable).toHaveBeenCalledWith(T4, { note: 1, unless: expect.any(Function) })

		await orders.drop("t4:1")
		await refusedAs("ValidationError")
		expect(page.openTable).not.toHaveBeenCalled()
	})

	it("a dish he adds while its table is read again stays in front of him, on an order the server has now", async () => {
		network.isOffline = true
		await keptOrderOfT4()
		await start({ openTable: useOpenTable().openTable })
		await useOpenTable().openTable(T4)
		let answer
		server.answers.open_table = [() => new Promise((resolve) => (answer = () => resolve(T4_OF_THE_SERVER(["row1", "soup"]))))]
		await back()

		aRow("cola", { kds_status: undefined })
		answer()
		await settled()

		expect(cart.invoiceItems.map((line) => line.item_code)).toEqual(["soup", "cola"])
		expect(cart.keptOrder).toBeNull()
		expect(cart.currentDraftId).toBe("SINV-1")
		expect(linesNotSentYet(cart.invoiceItems).map((line) => line.item_code)).toEqual(["cola"])
		stop()
	})

	it("one whose table cannot be read again goes on as the server has it all the same", async () => {
		network.isOffline = true
		await keptOrderOfT4()
		await start({ openTable: vi.fn(async () => false) })
		await useOpenTable().openTable(T4)

		await back()

		expect(cart.keptOrder).toBeNull()
		expect(cart.currentDraftId).toBe("SINV-1")
		stop()
	})

	it("but not while he is changing it, nor while he takes its payment", async () => {
		network.isOffline = true
		await keptOrderOfT4()
		await start()
		await useOpenTable().openTable(T4)
		aRow("cola", { kds_status: undefined })
		await back()
		expect(asked("update_invoice")).toHaveLength(0)

		cart.removeItem(cart.invoiceItems.find((line) => line.item_code === "cola"))
		page.paying = true
		await back()
		expect(asked("update_invoice")).toHaveLength(0)

		page.paying = false
		await back()
		expect(asked("update_invoice")).toHaveLength(1)
		stop()
	})

	it("one the waiter sends himself is said the same way: sent, refused, or still nobody", async () => {
		network.isOffline = true
		await keptOrderOfT4()
		await start()
		const [waiting] = orders.list.value

		server.answers.update_invoice = [CUT(), REFUSED("Soup is sold out"), SAVED]
		await page.sendNow(waiting)
		expect(said.pop()).toEqual(["warning", "Nobody answers: the order stays on this device."])
		await page.sendNow(waiting)
		expect(said.pop()).toEqual(["error", "T4: the server refused the order. Soup is sold out"])
		await page.sendNow(waiting)
		expect(said.pop()).toEqual(["success", "Sent to the kitchen: T4."])
		stop()
	})

	it("one is put back in front of the waiter, a takeaway too, but never over what he has not validated", async () => {
		network.isOffline = true
		await keptOrderOfT4()
		server.answers.update_invoice = [CUT()]
		cart.$patch({ isTakeaway: true, takeawayNumber: "T-???" })
		aRow("wine")
		await validate()
		await cart.clearCart()
		await start()
		const [table, takeaway] = orders.list.value

		await page.openOrder(takeaway)
		expect(cart.isTakeaway).toBe(true)
		expect(cart.invoiceItems.map((line) => line.item_code)).toEqual(["wine"])

		aRow("cola", { kds_status: undefined })
		expect(await page.openOrder(table)).toBe(false)
		expect(page.openTable).not.toHaveBeenCalled()
		expect(said.pop()[0]).toBe("warning")

		cart.removeItem(cart.invoiceItems.find((line) => line.item_code === "cola"))
		await page.openOrder(table)
		expect(page.openTable).toHaveBeenCalledWith({ name: "t4", table_name: "T4" }, { note: 1 })
		stop()
	})
})

describe("an order the waiter gives up", () => {
	const kept = () => orders.list.value.map((order) => order.key)
	afterEach(() => stop())

	it("is gone at once when it never left", async () => {
		network.isOffline = true
		await keptOrderOfT4()
		serviceDb.to_send.rows.get("t4:1").tried = false
		await start()

		expect(await page.giveUp(orders.list.value[0])).toBe(true)

		expect(kept()).toEqual([])
		expect(server.asked).toEqual([])
		expect(said).toEqual([])
	})

	it("stays when it was sent without an answer and nobody can say yet whether the kitchen has it", async () => {
		network.isOffline = true
		await keptOrderOfT4()
		await start()
		server.answers.give_up_order = [CUT()]

		expect(await page.giveUp(orders.list.value[0])).toBe(false)

		expect(kept()).toEqual(["t4:1"])
		expect(said).toEqual([["warning", "The kitchen may have received this order: nobody answered when it was sent. It can be removed once the network is back."]])
	})

	it("is asked for at the server when it may have arrived: never written, it never will be", async () => {
		network.isOffline = true
		await keptOrderOfT4()
		await start()
		network.isOffline = false
		server.answers.give_up_order = [{ written: false }]
		const [order] = orders.list.value

		expect(await page.giveUp(order)).toBe(true)

		const [[, payload, options]] = asked("give_up_order")
		// In the name of who gives it up: the session it was validated in may be a colleague's
		expect(payload).toEqual({ ...JSON.parse(JSON.stringify(order.payload)), posa_pos_opening_shift: "SHIFT-NOW" })
		expect(options).toEqual({ giveUpWhenCut: true })
		expect(kept()).toEqual([])
		expect(said).toEqual([])
	})

	it("that the kitchen had after all is no longer kept, and the waiter is told to open it", async () => {
		network.isOffline = true
		await keptOrderOfT4()
		await start()
		network.isOffline = false
		server.answers.give_up_order = [{ written: true, name: "SINV-1" }]
		floor.fetchFromNetwork.mockClear()

		expect(await page.giveUp(orders.list.value[0])).toBe(true)

		expect(kept()).toEqual([])
		expect(said).toEqual([["warning", "T4: the kitchen had received this order after all. Open it to take dishes off."]])
		expect(floor.fetchFromNetwork).toHaveBeenCalled()
	})

	it("stays when the server refuses to say, with its reason", async () => {
		network.isOffline = true
		await keptOrderOfT4()
		await start()
		network.isOffline = false
		server.answers.give_up_order = [REFUSED("Not permitted", "PermissionError")]

		expect(await page.giveUp(orders.list.value[0])).toBe(false)

		expect(kept()).toEqual(["t4:1"])
		expect(said).toEqual([["warning", "Not permitted"]])
	})
})
