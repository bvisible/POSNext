/**
 * //// Neoffice — added file (no upstream equivalent). What the sales kept on this device have taken of a coupon or a gift card, which the site does not know yet (29.12.2026;
 * //// utils/offline/couponsWaiting.js).
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const queue = vi.hoisted(() => [])
const broken = vi.hoisted(() => ({ value: false }))
vi.mock("../workerClient", () => ({
	offlineWorker: {
		getOfflineInvoices: async () => {
			if (broken.value) throw new Error("the worker is gone")
			return queue
		},
	},
}))

const { whatIsLeftOf } = await import("../couponsWaiting")

const kept = (id, data) => ({ offline_id: `pos_offline_${id}`, data })
const ONCE = { coupon_code: "ONCE", maximum_use: 1, used: 0 }
const CARD = { coupon_code: "CARD-1", is_gift_card: true, balance: 60, maximum_use: 0 }

beforeEach(() => {
	queue.length = 0
	broken.value = false
})

describe("a coupon", () => {
	it("no sale waits with is as the site says", async () => {
		queue.push(kept(1, { coupon_code: "OTHER" }), kept(2, {}))
		expect(await whatIsLeftOf(ONCE, "once")).toEqual(ONCE)
	})

	it("for one use is taken by the sale that waits with it, however its code was typed", async () => {
		queue.push(kept(1, { coupon_code: "once " }))
		expect(await whatIsLeftOf(ONCE, "Once")).toBeNull()
	})

	it("for three uses serves as many times", async () => {
		const three = { ...ONCE, maximum_use: 3, used: 1 }
		queue.push(kept(1, { coupon_code: "ONCE" }))
		expect(await whatIsLeftOf(three, "ONCE")).toEqual(three)
		queue.push(kept(2, { coupon_code: "ONCE" }))
		expect(await whatIsLeftOf(three, "ONCE")).toBeNull()
	})

	it("without a limit always serves", async () => {
		queue.push(kept(1, { coupon_code: "ONCE" }))
		expect(await whatIsLeftOf({ ...ONCE, maximum_use: 0 }, "ONCE")).toMatchObject({ coupon_code: "ONCE" })
	})

	it("of the sale being corrected is still that sale's: the cart takes its place", async () => {
		queue.push(kept(1, { coupon_code: "ONCE" }))
		expect(await whatIsLeftOf(ONCE, "ONCE", { except: "pos_offline_1" })).toEqual(ONCE)
	})
})

describe("a gift card", () => {
	it("holds what those sales have left on it", async () => {
		queue.push(kept(1, { coupon_code: "CARD-1", posa_gift_card_amount_used: 45.5 }))
		expect(await whatIsLeftOf(CARD, "CARD-1")).toEqual({ ...CARD, balance: 14.5 })
		queue.push(kept(2, { coupon_code: "CARD-1", posa_gift_card_amount_used: 14.5 }))
		expect(await whatIsLeftOf(CARD, "CARD-1")).toBeNull()
	})
})

it("a queue that cannot be read holds nobody back: the site has the last word", async () => {
	broken.value = true
	expect(await whatIsLeftOf(ONCE, "ONCE")).toEqual(ONCE)
})
