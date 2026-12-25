/**
 * //// Neoffice — added file (no upstream equivalent). An order validated while nobody answers stays on the device, and leaves by itself once the server is back (24.12.2026).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("dexie", () => import("./inMemoryDexie"))
vi.mock("frappe-ui", () => ({ call: vi.fn(), createResource: vi.fn() }))

const { isTooOld, keyOf, ordersToSend } = await import("../ordersToSend")
const { BY_ITSELF_FOR_MS } = await import("../saleOfAnOrder")
const { serviceDb, toSendShelf } = await import("../serviceStore")

const CUT = () => new TypeError("Failed to fetch")
const NEVER_LEFT = () => Object.assign(new TypeError("Failed to fetch"), { notSent: true })
const REFUSED = (exc_type, message) => Object.assign(new Error(message), { status: 417, exc_type, messages: [message] })

/** The device's memory, by the rules of serviceStore; each test may break one of its gestures. `kept`: what is in it. */
function aShelf(rows = []) {
	serviceDb.to_send.rows.clear()
	for (const row of rows) serviceDb.to_send.put(row)
	return { ...toSendShelf, kept: serviceDb.to_send.rows }
}

const line = (name, more = {}) => ({ item_code: name, item_name: name, qty: 1, order_rows: [`row-${name}`], ...more })
let sends = 0
/** What the waiter validates: every time a send of its own (composables/useOrdersToSend.js gives it its name). */
const order = (table, items, more = {}) => ({
	table,
	note: 1,
	label: table.toUpperCase(),
	payload: { restaurant_table: table, items, send_id: `send-${++sends}:s1`, read_order: { rows: {} }, ...more },
	cart: { lines: items },
})

describe("the orders that wait on the device", () => {
	let shelf, answers, posted, orders
	const start = () => {
		orders = ordersToSend({
			shelf,
			post: vi.fn(async (payload) => {
				posted.push(structuredClone(payload))
				const answer = answers.length ? answers.shift() : { name: "SINV-1" }
				if (answer instanceof Error) throw answer
				return answer
			}),
		})
		return orders.load()
	}
	const waiting = () => orders.list.value.map((entry) => entry.key)
	const dishesOf = (entry) => entry.payload.items.map((item) => item.item_code)

	beforeEach(async () => {
		vi.useFakeTimers({ now: new Date("2026-12-24T12:41:00") })
		shelf = aShelf()
		answers = []
		posted = []
		await start()
	})
	afterEach(() => vi.useRealTimers())

	describe("an order that is validated", () => {
		it("is on the device before it leaves, and no longer once the server has answered", async () => {
			let onTheDevice
			orders = ordersToSend({
				shelf,
				post: async () => {
					onTheDevice = [...shelf.kept.keys()]
					return { name: "SINV-1" }
				},
			})

			expect(await orders.send(order("t4", [line("soup")]))).toEqual({ answer: { name: "SINV-1" } })

			expect(onTheDevice).toEqual(["t4:1"])
			expect(shelf.kept.size).toBe(0)
			expect(waiting()).toEqual([])
		})

		it("stays when nobody answers, with everything needed to send it and to open the table again", async () => {
			answers = [CUT()]

			expect(await orders.send(order("t4", [line("soup")]))).toEqual({ kept: orders.find("t4") })

			expect(shelf.kept.get("t4:1")).toMatchObject({ table: "t4", note: 1, label: "T4", at: Date.now(), tried: true, cart: { lines: [{ item_code: "soup" }] } })
			expect(waiting()).toEqual(["t4:1"])
		})

		it("is known not to have left when the till was already cut off", async () => {
			answers = [NEVER_LEFT()]
			await orders.send(order("t4", [line("soup")]))

			expect(orders.find("t4").tried).toBe(false)
		})

		it("carries a name of its own, the same at each try", async () => {
			answers = [CUT()]
			await orders.send(order("t4", [line("soup")]))
			await orders.sendWhatWaits()

			expect(posted.map((payload) => payload.send_id)).toEqual([`send-${sends}:s1`, `send-${sends}:s1`])
		})

		it("is not kept when the server refuses it: the cart is still in front of the waiter", async () => {
			answers = [REFUSED("ValidationError", "Soup is sold out")]

			await expect(orders.send(order("t4", [line("soup")]))).rejects.toThrow("Soup is sold out")

			expect(waiting()).toEqual([])
			expect(shelf.kept.size).toBe(0)
		})

		it("leaves even from a device that cannot write, and is never said to be kept there", async () => {
			shelf.put = async () => Promise.reject(new Error("QuotaExceededError"))
			expect(await orders.send(order("t4", [line("soup")]))).toEqual({ answer: { name: "SINV-1" } })

			answers = [CUT()]
			await expect(orders.send(order("t4", [line("soup")]))).rejects.toThrow("Failed to fetch")
			expect(waiting()).toEqual([])
		})

		it("does not wait for a device that never answers", async () => {
			shelf.put = () => new Promise(() => {})
			const sent = orders.send(order("t4", [line("soup")]))
			await vi.advanceTimersByTimeAsync(3000)

			expect(await sent).toEqual({ answer: { name: "SINV-1" } })
		})
	})

	describe("an order validated again before it could leave", () => {
		it("may have arrived in the form it had before, though this one never left", async () => {
			answers = [CUT(), NEVER_LEFT()]
			await orders.send(order("t4", [line("soup")]))

			await orders.send(order("t4", [line("soup"), line("cola")]))

			expect(orders.find("t4").tried).toBe(true)
		})

		it("takes the place of the one before it, for this group of this table only", async () => {
			answers = [NEVER_LEFT(), NEVER_LEFT(), NEVER_LEFT(), NEVER_LEFT()]
			await orders.send(order("t4", [line("soup")]))
			await orders.send({ ...order("t4", [line("tart")]), note: 2 })
			await orders.send(order("t5", [line("cola")]))
			await orders.send(order("t4", [line("soup"), line("penne")]))

			expect(waiting().sort()).toEqual(["t4:1", "t4:2", "t5:1"])
			expect(orders.find("t4", 1).payload.items.map((item) => item.item_code)).toEqual(["soup", "penne"])
			// The table asked for with no group: its lowest one that waits
			expect(orders.find("t4").note).toBe(1)
			expect(orders.find("t4", 2).payload.items.map((item) => item.item_code)).toEqual(["tart"])
			expect(orders.find("t9")).toBeUndefined()
			expect([...shelf.kept.values()].map((entry) => entry.payload.send_id).sort()).toEqual(orders.list.value.map((entry) => entry.payload.send_id).sort())
		})

		it("tells the cook all he has not received: what he had is what he had before the first of them", async () => {
			answers = [NEVER_LEFT(), NEVER_LEFT()]
			const soup = { "row-soup": { name: "soup", qty: 1, extras: [] } }
			await orders.send({ ...order("t4", [line("soup"), line("cola")]), kitchenHas: soup })
			// The order opened again from the device: what the till takes for sent now is what was validated
			await orders.send({ ...order("t4", [line("soup"), line("cola"), line("tart")]), kitchenHas: { ...soup, "row-cola": { name: "cola", qty: 1, extras: [] } } })

			expect(orders.find("t4").kitchenHas).toEqual(soup)
		})

		it("after the one before it has left, tells the cook what that one had not brought him", async () => {
			answers = [NEVER_LEFT()]
			await orders.send(order("t4", [line("soup", { kds_status: "Pending" })]))
			let answerTheFirst
			answers = [new Promise((resolve) => (answerTheFirst = () => resolve({ name: "SINV-1" }))), CUT()]
			const byItself = orders.sendWhatWaits()
			await vi.advanceTimersByTimeAsync(0)
			const byHand = orders.send(order("t4", [line("soup", { kds_status: "Pending" }), line("tart", { kds_status: "Pending" })]))
			answerTheFirst()
			await Promise.all([byItself, byHand])

			expect(Object.keys(orders.find("t4").kitchenHas)).toEqual(["row-soup"])
		})

		it("refused, leaves the one before it as it was: the waiter may walk away from the change", async () => {
			answers = [NEVER_LEFT(), REFUSED("ValidationError", "Tart is sold out")]
			await orders.send(order("t4", [line("soup")]))

			await expect(orders.send(order("t4", [line("soup"), line("tart")]))).rejects.toThrow("Tart is sold out")

			expect(orders.find("t4").payload.items.map((item) => item.item_code)).toEqual(["soup"])
			expect(shelf.kept.get("t4:1").payload.items.map((item) => item.item_code)).toEqual(["soup"])
		})

		it("waits for the one before it to be answered when that one is on its way", async () => {
			answers = [CUT()]
			await orders.send(order("t4", [line("soup")]))
			let answerTheFirst
			const slow = new Promise((resolve) => {
				answerTheFirst = () => resolve({ name: "SINV-1" })
			})
			answers = [slow]
			const byItself = orders.sendWhatWaits()
			await vi.advanceTimersByTimeAsync(0)
			const byHand = orders.send(order("t4", [line("soup"), line("penne")]))
			await vi.advanceTimersByTimeAsync(0)
			expect(posted).toHaveLength(2)

			answerTheFirst()
			await byItself
			expect(await byHand).toEqual({ answer: { name: "SINV-1" } })
			expect(posted).toHaveLength(3)
			expect(waiting()).toEqual([])
		})
	})

	describe("once the server is back", () => {
		const threeWait = async () => {
			for (const table of ["t4", "t5", "t6"]) {
				answers = [NEVER_LEFT()]
				await orders.send(order(table, [line(`dish-${table}`)]))
				vi.setSystemTime(Date.now() + 60000)
			}
			posted.length = 0
		}

		it("they leave one after the other, in the order they were validated", async () => {
			await threeWait()

			const done = await orders.sendWhatWaits()

			expect(posted.map((payload) => payload.restaurant_table)).toEqual(["t4", "t5", "t6"])
			expect(done.sent.map(({ order: { label } }) => label)).toEqual(["T4", "T5", "T6"])
			expect(waiting()).toEqual([])
			expect(shelf.kept.size).toBe(0)
		})

		it("the ones left stay when it goes away again", async () => {
			await threeWait()
			answers = [{ name: "SINV-1" }, CUT()]

			const done = await orders.sendWhatWaits()

			expect(done.sent).toHaveLength(1)
			expect(waiting()).toEqual(["t5:1", "t6:1"])
			expect(orders.find("t5").tried).toBe(true)
			expect(posted).toHaveLength(2)
		})

		it("one the server refuses stays with the reason, and does not hold the others", async () => {
			await threeWait()
			answers = [{ name: "SINV-1" }, REFUSED("ValidationError", "Tart is sold out")]

			const done = await orders.sendWhatWaits()

			expect(done.sent).toHaveLength(2)
			expect(done.refused.map(({ label }) => label)).toEqual(["T5"])
			expect(orders.find("t5").refused).toBe("Tart is sold out")
			// It is not sent again by itself
			posted.length = 0
			await orders.sendWhatWaits()
			expect(posted).toEqual([])
		})

		it("one whose table was paid or cancelled meanwhile says so: it would be refused however often it is sent", async () => {
			await threeWait()
			answers = [REFUSED("OrderNoLongerOpenError", "This order was paid."), REFUSED("ValidationError", "Tart is sold out")]

			const done = await orders.sendWhatWaits()

			expect(done.refused.map(({ label, closed }) => [label, closed])).toEqual([["T4", true], ["T5", undefined]])
			expect(orders.find("t4")).toMatchObject({ refused: "This order was paid.", closed: true })
		})

		it("a closed session, a lost login or a busy database is no refusal of the order: it waits", async () => {
			for (const error of [
				REFUSED("ShiftClosedError", "closed"),
				Object.assign(new Error("x"), { status: 401, exc_type: "AuthenticationError" }),
				Object.assign(new Error("x"), { status: 403, exc_type: "PermissionError" }),
				REFUSED("QueryDeadlockError", "1213 deadlock found"),
				Object.assign(new Error("Internal Server Error"), { status: 500 }),
			]) {
				shelf = aShelf()
				answers = [NEVER_LEFT(), error]
				await start()
				await orders.send(order("t4", [line("soup")]))
				await orders.sendWhatWaits()

				expect(orders.find("t4").refused, error.exc_type).toBeUndefined()
			}
		})

		it("one the server had already written is gone from the device", async () => {
			await threeWait()
			answers = [{ already_written: true }]

			expect((await orders.sendWhatWaits()).sent).toHaveLength(3)
			expect(waiting()).toEqual([])
		})

		it("one that waited too long is not sent without being asked for", async () => {
			answers = [NEVER_LEFT()]
			await orders.send(order("t4", [line("soup")]))
			vi.setSystemTime(Date.now() + BY_ITSELF_FOR_MS + 1000)
			posted.length = 0

			await orders.sendWhatWaits()
			expect(posted).toEqual([])
			expect(isTooOld(orders.find("t4"))).toBe(true)

			expect(await orders.sendOne("t4:1")).toEqual({ answer: { name: "SINV-1" } })
			expect(waiting()).toEqual([])
		})

		it("one that stays for a reason of its own does not hold the others; without the network nothing else is tried", async () => {
			await threeWait()
			answers = [Object.assign(new Error("Internal Server Error"), { status: 500 }), { name: "SINV-1" }, CUT()]

			const done = await orders.sendWhatWaits()

			expect(posted.map((payload) => payload.restaurant_table)).toEqual(["t4", "t5", "t6"])
			expect(done.sent.map(({ order: { label } }) => label)).toEqual(["T5"])
			expect(waiting()).toEqual(["t4:1", "t6:1"])
		})

		it("one is known to have been tried before it leaves: the page may be closed on the answer", async () => {
			await threeWait()
			let known
			orders = ordersToSend({
				shelf,
				post: async (payload) => {
					known ??= shelf.kept.get(`${payload.restaurant_table}:1`).tried
					return { name: "SINV-1" }
				},
			})
			await orders.load()

			await orders.sendWhatWaits()

			expect(known).toBe(true)
		})

		it("one the server refuses was not written; whether an earlier send of it was is still for the server to say", async () => {
			answers = [NEVER_LEFT(), CUT(), REFUSED("ValidationError", "Soup is sold out"), REFUSED("ValidationError", "Soup is sold out")]
			await orders.send(order("t4", [line("soup")]))
			await orders.send(order("t5", [line("soup")]))

			await orders.sendWhatWaits()

			expect(orders.find("t4")).toMatchObject({ refused: "Soup is sold out", tried: false })
			expect(orders.find("t5")).toMatchObject({ refused: "Soup is sold out", tried: true })
		})

		it("one the waiter has in front of him is left to him", async () => {
			await threeWait()

			await orders.sendWhatWaits({ skip: (entry) => entry.table === "t5" })

			expect(waiting()).toEqual(["t5:1"])
		})

	})

	it("is refused again by hand with the reason, and stays", async () => {
		answers = [NEVER_LEFT(), REFUSED("ValidationError", "Sold out"), REFUSED("ValidationError", "Still sold out")]
		await orders.send(order("t4", [line("soup")]))
		await orders.sendWhatWaits()

		expect(await orders.sendOne("t4:1")).toEqual({ refused: orders.find("t4") })
		expect(orders.find("t4").refused).toBe("Still sold out")
	})

	describe("kept by two pages of the same till", () => {
		let other
		beforeEach(async () => {
			answers = [NEVER_LEFT(), NEVER_LEFT()]
			await orders.send(order("t4", [line("soup")]))
			other = orders
			orders = ordersToSend({
				shelf,
				post: async (payload) => {
					posted.push(structuredClone(payload))
					const answer = answers.length ? answers.shift() : { name: "SINV-2" }
					if (answer instanceof Error) throw answer
					return answer
				},
			})
		})

		it("both stay, whatever the second page knew of the first: they leave one after the other", async () => {
			// The device was slow to say what it held: this page has not heard of the soup
			await orders.send(order("t4", [line("beer")]))

			expect([...shelf.kept.values()].map(dishesOf).sort()).toEqual([["beer"], ["soup"]])
			expect(orders.list.value.map(dishesOf).sort()).toEqual([["beer"], ["soup"]])
			posted = []
			await orders.sendWhatWaits()
			expect(posted.map((payload) => payload.items[0].item_code).sort()).toEqual(["beer", "soup"])
			expect(shelf.kept.size).toBe(0)
		})

		it("the one the waiter has opened is the one he validates again: the other stays as it is", async () => {
			await orders.send(order("t4", [line("beer")]))
			const soup = orders.list.value.find((entry) => dishesOf(entry)[0] === "soup")

			answers = [NEVER_LEFT()]
			await orders.send({ ...order("t4", [line("soup"), line("tart")]), key: soup.key })

			expect(orders.list.value.map(dishesOf).sort()).toEqual([["beer"], ["soup", "tart"]])
			expect([...shelf.kept.values()].map(dishesOf).sort()).toEqual([["beer"], ["soup", "tart"]])
		})

		it("the table opens with the last one of them", async () => {
			vi.advanceTimersByTime(1000)
			await orders.send(order("t4", [line("beer")]))

			expect(dishesOf(orders.find("t4"))).toEqual(["beer"])
		})

		it("each page follows what the other did when it reads the device again: kept, sent, given up", async () => {
			await orders.load()
			expect(orders.list.value.map(dishesOf)).toEqual([["soup"]])

			answers = [NEVER_LEFT()]
			await orders.send(order("t5", [line("tart")]))
			await other.load()
			expect(other.list.value.map((entry) => entry.key).sort()).toEqual(["t4:1", "t5:1"])

			await orders.drop("t4:1")
			await orders.sendOne("t5:1")
			await other.load()
			expect(other.list.value).toEqual([])
			posted = []
			await other.sendWhatWaits()
			expect(posted).toEqual([])
		})

		it("an order the device could not write is not taken for one another page has sent", async () => {
			answers = [NEVER_LEFT()]
			await orders.send(order("t5", [line("tart")]))
			shelf.put = async () => Promise.reject(new Error("QuotaExceededError"))
			answers = [REFUSED("ValidationError", "Tart is sold out")]
			await orders.sendWhatWaits()
			await orders.load()

			expect(waiting()).toContain("t5:1")
		})

		it("a bill paid at the one is known as paid at the other, until its sale has left", async () => {
			await orders.load()
			await orders.isPaid(orders.toPay(order("t4", [line("soup")])), "pos_offline_1")

			await other.load()
			expect(other.list.value).toEqual([])
			expect(other.paid.value.map((entry) => entry.sale)).toEqual(["pos_offline_1"])

			await orders.forgetThePaid(async () => [])
			await other.load()
			expect(other.paid.value).toEqual([])
		})
	})

	describe("an order that is paid without the network", () => {
		const SALE = "pos_offline_1"
		const paidOnes = () => orders.paid.value.map((entry) => entry.sale)
		const pay = async (validated, sale = SALE) => {
			const paying = orders.toPay(validated)
			await orders.isPaid(paying, sale)
			return paying
		}
		async function anOrderWaits(...items) {
			answers = [CUT()]
			await orders.send(order("t4", items, { kitchenHas: {} }))
		}

		it("goes with its sale: nothing of it leaves by itself any more", async () => {
			await anOrderWaits(line("soup"))

			await pay(order("t4", [line("soup")]))

			expect(waiting()).toEqual([])
			expect(orders.find("t4")).toBeUndefined()
			expect(orders.paid.value).toMatchObject([{ sale: SALE, table: "t4", note: 1, cart: { lines: [{ item_code: "soup" }] } }])
			posted = []
			await orders.sendWhatWaits()
			expect(posted).toEqual([])
			expect([...shelf.kept.keys()]).toEqual([`paid:${SALE}`])
		})

		it("is asked for since it was validated, or since now when dishes are added as it is paid", async () => {
			await anOrderWaits(line("soup"))
			const validatedAt = Date.now()
			vi.advanceTimersByTime(600000)

			expect(orders.toPay(order("t4", [line("soup")])).at).toBe(validatedAt)
			expect(orders.toPay(order("t4", [line("soup"), line("cola")])).at).toBe(Date.now())
			expect(orders.toPay(order("t5", [line("soup")])).at).toBe(Date.now())
		})

		it("is told to the cook as it would have been: what the kitchen had is what it had before the first try", async () => {
			answers = [CUT()]
			await orders.send({ ...order("t4", [line("soup")]), kitchenHas: { "row-bread": { name: "Bread", qty: 1, extras: [] } } })

			expect(orders.toPay({ ...order("t4", [line("soup")]), kitchenHas: {} }).kitchenHas).toEqual({ "row-bread": { name: "Bread", qty: 1, extras: [] } })
		})

		it("is still known as paid when the page is loaded again, and until its sale has left", async () => {
			await pay(order("t4", [line("soup")]))
			await pay(order("t5", [line("soup")]), "pos_offline_2")
			await start()
			expect(waiting()).toEqual([])
			expect(paidOnes()).toEqual([SALE, "pos_offline_2"])

			await orders.forgetThePaid(async () => ["pos_offline_2", "pos_offline_of_a_shop"])

			expect(paidOnes()).toEqual(["pos_offline_2"])
			expect([...shelf.kept.keys()]).toEqual(["paid:pos_offline_2"])
		})

		it("paid while the sales of the device are counted, is not forgotten for not being among them", async () => {
			await pay(order("t4", [line("soup")]))

			await orders.forgetThePaid(async () => {
				await pay(order("t5", [line("soup")]), "pos_offline_2")
				return [SALE]
			})

			expect(paidOnes()).toEqual([SALE, "pos_offline_2"])
		})

		it("waits again when its sale is taken back", async () => {
			await anOrderWaits(line("soup"))
			await pay(order("t4", [line("soup"), line("cola")]))

			const again = await orders.isNotPaid(SALE)

			expect(again).toEqual(orders.find("t4"))
			expect(again).toMatchObject({ key: "t4:1", tried: true, cart: { lines: [{ item_code: "soup" }, { item_code: "cola" }] } })
			expect(again.sale).toBeUndefined()
			expect(paidOnes()).toEqual([])
			expect([...shelf.kept.keys()]).toEqual(["t4:1"])
			expect(await orders.isNotPaid(SALE)).toBeNull()
		})

		it("leaves under a new name then, which says the one of its sale: the site may have written its draft, with the dishes held back", async () => {
			const paidAs = order("t4", [line("soup")])
			paidAs.cart.orderRead = { rows: {}, tries: [{ send_id: paidAs.payload.send_id }] }
			await pay(paidAs)

			const { payload, cart } = await orders.isNotPaid(SALE)

			expect(payload.send_id).toMatch(/^[0-9a-f-]{36}:s1$/)
			const ofTheSale = { send_id: paidAs.payload.send_id, restaurant_table: "t4", rows: { "row-soup": 1 } }
			expect(payload.read_order).toEqual({ rows: {}, tries: [ofTheSale] })
			expect(cart.orderRead.tries.map((one) => one.send_id)).toEqual([paidAs.payload.send_id, payload.send_id])
		})

		it("paid again after its dishes were changed, is known by its new sale alone", async () => {
			await anOrderWaits(line("soup"), line("cola"))
			await pay(order("t4", [line("soup"), line("cola")]))

			await pay(order("t4", [line("soup")]), "pos_offline_2")

			expect(paidOnes()).toEqual(["pos_offline_2"])
			expect([...shelf.kept.keys()]).toEqual(["paid:pos_offline_2"])
		})

		it("validated again since, is as it was validated last when its sale is taken back", async () => {
			await pay(order("t4", [line("soup")]))
			await anOrderWaits(line("soup"), line("cola"))

			await orders.isNotPaid(SALE)

			expect(orders.find("t4").cart.lines).toHaveLength(2)
			expect(paidOnes()).toEqual([])
		})

		it("paid while it was leaving, does not come back when nobody answers that try", async () => {
			let giveUp
			posted = []
			orders = ordersToSend({ shelf, post: () => new Promise((_resolve, reject) => (giveUp = () => reject(CUT()))) })
			const leaving = orders.send(order("t4", [line("soup")]))
			await vi.waitFor(() => expect(giveUp).toBeTypeOf("function"))

			const paying = pay(order("t4", [line("soup")]))
			giveUp()
			await Promise.all([leaving, paying])

			expect(waiting()).toEqual([])
			expect(paidOnes()).toEqual([SALE])
		})
	})

	it("are found again when the page is loaded again, the oldest first", async () => {
		shelf = aShelf([
			{ key: "t9:1", table: "t9", note: 1, at: 200, payload: { send_id: "a:s1" } },
			{ key: "t2:1", table: "t2", note: 1, at: 100, payload: { send_id: "b:s1" } },
		])
		await start()

		expect(waiting()).toEqual(["t2:1", "t9:1"])
	})

	it("are dropped by the waiter, one at a time", async () => {
		answers = [NEVER_LEFT(), NEVER_LEFT()]
		await orders.send(order("t4", [line("soup")]))
		await orders.send(order("t5", [line("soup")]))

		await orders.drop("t4:1")

		expect(waiting()).toEqual(["t5:1"])
		expect([...shelf.kept.keys()]).toEqual(["t5:1"])
	})

	it("the table waits for the device to say what it holds, not for one that never says it", async () => {
		shelf.all = () => new Promise(() => {})
		orders = ordersToSend({ shelf, post: vi.fn() })
		orders.load()
		let ready = false
		orders.ready().then(() => (ready = true))
		await vi.advanceTimersByTimeAsync(1000)
		expect(ready).toBe(false)

		await vi.advanceTimersByTimeAsync(2000)
		expect(ready).toBe(true)
	})

	describe("given up", () => {
		let asked, says
		beforeEach(async () => {
			asked = []
			says = { written: false }
			orders = ordersToSend({
				shelf,
				post: async () => Promise.reject(NEVER_LEFT()),
				takeBack: async (payload) => {
					asked.push(payload.send_id)
					if (says instanceof Error) throw says
					return says
				},
			})
			await orders.send(order("t4", [line("soup")]))
		})
		const wasTried = async () => {
			shelf.kept.get("t4:1").tried = true
			orders.list.value = [{ ...orders.list.value[0], tried: true }]
		}

		it("one that never left is gone, and nobody is asked", async () => {
			expect(await orders.giveUp("t4:1")).toMatchObject({ given: { key: "t4:1" } })
			expect([asked, waiting(), shelf.kept.size]).toEqual([[], [], 0])
		})

		it("one that may have arrived is gone once the server says that it never will", async () => {
			await wasTried()
			expect(await orders.giveUp("t4:1")).toMatchObject({ given: { key: "t4:1" } })
			expect(asked).toHaveLength(1)
			expect([waiting(), shelf.kept.size]).toEqual([[], 0])
		})

		it("one the server had is gone too, and said as such with its name", async () => {
			await wasTried()
			says = { written: true, name: "SINV-7" }
			expect(await orders.giveUp("t4:1")).toMatchObject({ written: { key: "t4:1" }, name: "SINV-7" })
			expect([waiting(), shelf.kept.size]).toEqual([[], 0])
		})

		it("stays as it was as long as the server does not say", async () => {
			await wasTried()
			says = CUT()
			expect(await orders.giveUp("t4:1")).toMatchObject({ kept: { key: "t4:1" }, why: null })
			says = REFUSED("PermissionError", "Not permitted")
			expect(await orders.giveUp("t4:1")).toMatchObject({ kept: { key: "t4:1" }, why: "Not permitted" })
			expect([waiting(), shelf.kept.size]).toEqual([["t4:1"], 1])
		})

		it("one that has just left, or that another page gave up, is not there any more", async () => {
			expect(await orders.giveUp("t9:1")).toEqual({})
		})
	})

	it("one given up while it was on its way has left all the same", async () => {
		answers = [NEVER_LEFT()]
		await orders.send(order("t4", [line("soup")]))
		let answerIt
		answers = [new Promise((resolve) => (answerIt = () => resolve({ name: "SINV-1" })))]
		const byItself = orders.sendWhatWaits()
		await vi.advanceTimersByTimeAsync(0)

		const dropped = orders.drop("t4:1")
		answerIt()

		expect((await byItself).sent).toHaveLength(1)
		await dropped
		expect(waiting()).toEqual([])
	})

	it("are told apart by table and group, and a takeaway by its own name", () => {
		expect(keyOf({ table: "t4", note: 2 })).toBe("t4:2")
		expect(keyOf({ table: "t4", note: null })).toBe("t4:1")
		expect(keyOf({ takeaway: "abc" })).toBe("takeaway:abc")
	})
})
