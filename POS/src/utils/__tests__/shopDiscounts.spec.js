/**
 * //// Neoffice — added file (no upstream equivalent). The till shows the shop's discounts and computes none: the server prices the cart, and these
 * //// functions only put its figures on the lines and take them off again.
 */
import { describe, expect, it } from "vitest"
import {
	addCodeTo,
	addShopDiscount,
	removeCodeFrom,
	shopLineFields,
	shopLineOf,
	shopSaleFields,
	shopTotal,
	stripShopDiscount,
	withoutShopShare,
} from "../shopDiscounts"

const line = (extra = {}) => ({
	item_code: "A",
	quantity: 2,
	price_list_rate: 50,
	rate: 50,
	discount_amount: 0,
	discount_percentage: 0,
	...extra,
})

describe("the shop's share put on a line", () => {
	it("is an amount more off the line, the unit amount times the quantity", () => {
		const item = line()
		expect(addShopDiscount(item, 5, "PRLE-1")).toBe(true)
		expect(item.discount_amount).toBe(10)
		expect(item.discount_percentage).toBe(0)
		expect(item.discount_mode).toBe("amount")
		expect(item.shop_discount).toBe(5)
		expect(item.shop_discount_rule).toBe("PRLE-1")
		expect(shopLineOf(item)).toBe(10)
	})

	it("comes on top of what the offers left, never beyond the line's own value", () => {
		const item = line({ discount_amount: 90 })
		expect(addShopDiscount(item, 20, "PRLE-2")).toBe(true)
		expect(item.discount_amount).toBe(100)
		expect(shopLineOf(item)).toBe(10)
	})

	it("is nothing when the server priced none or the line is already free", () => {
		const free = line({ discount_amount: 100 })
		expect(addShopDiscount(free, 5, "PRLE-3")).toBe(false)
		expect(free.shop_discount).toBe(0)
		const none = line()
		expect(addShopDiscount(none, 0, "")).toBe(false)
		expect(none.discount_amount).toBe(0)
	})
})

describe("the shop's share taken off a line", () => {
	it("leaves the discount the offers or the cashier gave", () => {
		const item = line({ discount_amount: 3 })
		addShopDiscount(item, 5, "PRLE-1")
		expect(item.discount_amount).toBe(13)
		stripShopDiscount(item)
		expect(item.discount_amount).toBe(3)
		expect(item.shop_discount).toBe(0)
		expect(item.shop_discount_rule).toBe("")
		expect(item.discount_mode).toBe("amount")
	})

	it("leaves the line without a mode when nothing else was taken off", () => {
		const item = line()
		addShopDiscount(item, 5, "PRLE-1")
		stripShopDiscount(item)
		expect(item.discount_amount).toBe(0)
		expect(item.discount_mode).toBeNull()
	})

	it("is a no-op on a line the shop did not touch", () => {
		const item = line({ discount_amount: 4, discount_percentage: 8 })
		stripShopDiscount(item)
		expect(item.discount_amount).toBe(4)
		expect(item.discount_percentage).toBe(8)
	})
})

describe("what goes to the server", () => {
	it("is a payload line without the shop's share, so the server prices that base", () => {
		const item = line()
		addShopDiscount(item, 5, "PRLE-1")
		const sent = withoutShopShare({ item_code: "A", discount_amount: 10, discount_percentage: 0 }, item)
		expect(sent.discount_amount).toBe(0)
		const untouched = withoutShopShare({ item_code: "B", discount_amount: 7 }, line())
		expect(untouched.discount_amount).toBe(7)
	})

	it("names the share of a line and its rule, and nothing for a line without one", () => {
		const item = line()
		addShopDiscount(item, 5, "PRLE-1")
		expect(shopLineFields(item)).toEqual({ custom_code_discount: 5, custom_discount: "PRLE-1" })
		expect(shopLineFields(line())).toEqual({})
	})

	it("adds nothing to the sale unless the server priced the cart with the shop", () => {
		expect(shopSaleFields({ active: false, codes: ["X"], items: [], orderDiscount: 3 })).toEqual({})
	})

	it("says the codes and the total the till showed, for the server to compare with its own", () => {
		const item = line()
		addShopDiscount(item, 5, "PRLE-1")
		expect(
			shopSaleFields({ active: true, codes: ["SPRING"], items: [item], orderDiscount: 2.5 }),
		).toEqual({
			shop_priced: 1,
			shop_codes: ["SPRING"],
			shop_expected_total: 12.5,
			custom_code_order_discount: 2.5,
		})
		expect(shopTotal([item], 0)).toBe(10)
	})
})

describe("the codes typed at the till", () => {
	it("are kept once, in upper case", () => {
		expect(addCodeTo([], " spring ")).toEqual(["SPRING"])
		expect(addCodeTo(["SPRING"], "spring")).toEqual(["SPRING"])
		expect(addCodeTo(["SPRING"], "")).toEqual(["SPRING"])
	})

	it("stop at five, as many as the shop's cart takes", () => {
		const five = ["A", "B", "C", "D", "E"]
		expect(addCodeTo(five, "F")).toEqual(five)
	})

	it("can be taken off the sale", () => {
		expect(removeCodeFrom(["A", "B"], "a")).toEqual(["B"])
	})
})
