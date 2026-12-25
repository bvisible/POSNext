/**
 * //// Neoffice — added file (no upstream equivalent). Guests who pay a part of their bill from their phone while the till is cut off, or while its payment window is open, are asked the whole of it by
 * //// a waiter who cannot know: the site books both, and counts as change given back what is still in the drawer (25.12.2026). The till says it, and goes on saying it until it is settled.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("dexie", () => import("./inMemoryDexie"))

const { serviceDb, toGiveBackShelf } = await import("../serviceStore")
const { itIsSettled, keepToGiveBack, keepWhatWasPaidTwice, paidTwice, readWhatIsToGiveBack, toGiveBack } = await import("../moneyToGiveBack")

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
