/**
 * //// Neoffice — added file (no upstream equivalent). Guests who pay a part of their bill from their phone while the till is cut off, or while its payment window is open, are asked the whole of it by
 * //// a waiter who cannot know: the site books both, and counts as change given back what is still in the drawer (25.12.2026). The till says it, and goes on saying it until it is settled.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("dexie", () => import("./inMemoryDexie"))

const { serviceDb, toGiveBackShelf } = await import("../serviceStore")
const { itIsSettled, keepToGiveBack, keepWhatWasPaidTwice, paidFromAPhone, paidTwice, readWhatIsToGiveBack, saidToGiveBack, toGiveBack } = await import("../moneyToGiveBack")

const cash = (amount) => ({ mode_of_payment: "Cash", amount })

describe("what was paid twice", () => {
	it("is what the site counts as change and nobody gave back", () => {
		// 48.50 taken in cash, 20.- had come from a phone
		expect(paidTwice({ payments: [cash(48.5)], change_amount: 0 }, { paid_amount: 68.5, change_amount: 20 })).toBe(20)
	})

	it("leaves out the change the waiter gave", () => {
		expect(paidTwice({ payments: [cash(50)], change_amount: 1.5 }, { paid_amount: 70, change_amount: 21.5 })).toBe(20)
	})

	it("is nothing when the till knew of the phone's payment, or when nobody paid from a phone", () => {
		expect(paidTwice({ payments: [cash(30)], change_amount: 1.5 }, { paid_amount: 50, change_amount: 1.5 })).toBe(0)
		expect(paidTwice({ payments: [cash(50)], change_amount: 1.5 }, { paid_amount: 50, change_amount: 1.5 })).toBe(0)
		expect(paidTwice({ payments: [cash(48.5)], change_amount: 0 }, undefined)).toBe(0)
	})

	it("is not a coin of the rounding, nor a bill the site finds lower: nobody paid that from a phone", () => {
		expect(paidTwice({ payments: [cash(28.15)], change_amount: 0 }, { paid_amount: 28.18, change_amount: 0.03 })).toBe(0)
		expect(paidTwice({ payments: [cash(50)], change_amount: 0 }, { paid_amount: 50, change_amount: 5 })).toBe(0)
	})

	it("counts neither the points of a customer nor what a phone paid of the bill itself", () => {
		const loyalty = { loyalty_amount: 10 }
		// The site finds this bill 3.- lower than the till: the points are in what it says was paid, no phone is
		expect(paidTwice({ payments: [cash(38.5)], loyalty, change_amount: 0 }, { paid_amount: 48.5, change_amount: 3 })).toBe(0)
		// He asked 30 of 48.50 as a part, a phone had paid 25: 6.50 are too much, not 25
		expect(paidTwice({ payments: [cash(30)], change_amount: 0 }, { paid_amount: 55, change_amount: 6.5 })).toBe(6.5)
	})

	it("is left to the site when it says itself what becomes of money paid online", () => {
		expect(paidTwice({ payments: [cash(40)], change_amount: 0 }, { paid_amount: 60, change_amount: 20, online_surplus: { refunded: 20 } })).toBe(0)
	})
})

describe("an appointment a colleague had collected while the till had no network (29.12.2026)", () => {
	globalThis.__ = (text, values = []) => values.reduce((said, value, at) => said.replace(`{${at}}`, value), text)
	const WHY = "This appointment had already been collected: invoice SINV-1. To give the money back, make a return of invoice SINV-2."

	it("was paid twice for all this till took, the change left out", () => {
		expect(paidTwice({ payments: [cash(50)], change_amount: 0 }, { paid_amount: 50, change_amount: 0, collected_before: WHY })).toBe(50)
		expect(paidTwice({ payments: [cash(100)], change_amount: 50 }, { paid_amount: 100, change_amount: 50, collected_before: WHY })).toBe(50)
	})

	it("is kept with its own reason, and the message says that one, never the phone of a guest", async () => {
		serviceDb.to_give_back.rows.clear()
		await readWhatIsToGiveBack()
		await keepWhatWasPaidTwice({ sale: "b", invoice: "SINV-2", place: "Lea", paid: { payments: [cash(50)], change_amount: 0 } }, { collected_before: WHY })
		expect(toGiveBack.value).toMatchObject([{ sale: "b", place: "Lea", amount: 50, why: WHY }])
		expect(paidFromAPhone()).toBe(false)
		expect(saidToGiveBack("Lea", 50, "b")).toBe(`Lea: 50.00 to give back. ${WHY}`)

		await keepToGiveBack({ sale: "a", invoice: "SINV-9", place: "T4", amount: 20, at: 1 })
		expect(paidFromAPhone()).toBe(true)
		expect(saidToGiveBack("T4", 20, "a")).toBe("T4: 20.00 to give back to the guests, who had already paid it from their phone.")
	})
})

describe("the money to give back", () => {
	const entry = (sale, at, more = {}) => ({ sale, invoice: `SINV-${sale}`, place: "T4", amount: 20, at, ...more })
	beforeEach(async () => {
		serviceDb.to_give_back.rows.clear()
		await readWhatIsToGiveBack()
	})

	it("stays on the device until it is settled, the oldest first", async () => {
		await keepToGiveBack(entry("b", 200))
		await keepToGiveBack(entry("a", 100))
		expect(toGiveBack.value.map(({ sale }) => sale)).toEqual(["a", "b"])
		expect([...serviceDb.to_give_back.rows.keys()].sort()).toEqual(["a", "b"])

		await itIsSettled("a")
		expect(toGiveBack.value.map(({ sale }) => sale)).toEqual(["b"])
		expect([...serviceDb.to_give_back.rows.keys()]).toEqual(["b"])
	})

	it("is counted once when the sale is found booked a second time", async () => {
		await keepToGiveBack(entry("a", 100))
		await keepToGiveBack(entry("a", 300))
		expect(toGiveBack.value).toHaveLength(1)
	})

	it("is found again when the page is loaded again, or was kept by another page", async () => {
		serviceDb.to_give_back.put(entry("a", 100))
		await readWhatIsToGiveBack()
		expect(toGiveBack.value).toMatchObject([{ sale: "a", place: "T4", amount: 20 }])
	})

	it("is said all the same by a device that cannot write", async () => {
		vi.spyOn(serviceDb.to_give_back, "put").mockRejectedValueOnce(new Error("QuotaExceededError"))
		await keepToGiveBack(entry("a", 100))
		await readWhatIsToGiveBack()
		expect(toGiveBack.value).toHaveLength(1)

		await itIsSettled("a")
		expect(toGiveBack.value).toEqual([])
	})

	it("settled, does not come back on a device that cannot erase it", async () => {
		await keepToGiveBack(entry("a", 100))
		vi.spyOn(serviceDb.to_give_back, "delete").mockRejectedValueOnce(new Error("InvalidStateError"))
		await itIsSettled("a")
		await readWhatIsToGiveBack()
		expect(toGiveBack.value).toEqual([])
	})

	it("is kept of a bill paid twice, with the name of its table, and of no other bill", async () => {
		const paid = { payments: [cash(48.5)], change_amount: 0 }
		expect(await keepWhatWasPaidTwice({ sale: "a", invoice: "SINV-1", place: "T4", paid }, { paid_amount: 68.5, change_amount: 20 })).toBe(20)
		expect(await keepWhatWasPaidTwice({ sale: "b", invoice: "SINV-2", place: "T5", paid }, { paid_amount: 48.5, change_amount: 0 })).toBe(0)
		expect(toGiveBack.value).toEqual([{ sale: "a", invoice: "SINV-1", place: "T4", amount: 20, at: expect.any(Number) }])
	})

	it("does not go with the person who signs out: it is not what was read of the site", async () => {
		const { forgetWhatIsKept } = await import("../serviceStore")
		await keepToGiveBack(entry("a", 100))
		await forgetWhatIsKept()
		expect(await toGiveBackShelf.all()).toHaveLength(1)
	})
})
