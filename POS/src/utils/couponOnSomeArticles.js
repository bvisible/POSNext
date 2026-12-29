// //// Neoffice — added file (no upstream equivalent). A coupon made for some articles, on the lines of the cart (neoffice-maintenance#4038, 29.12.2026): « 10 % on the haircut » took 10 % of
// //// everything. The site says which lines the coupon takes (pos_next/coupon_lines.py); without the network the till says the same, from the offers it keeps. Each covered line has the stronger
// //// of the coupon and of what it had without it, never both; a line that earns an article, or that the shop takes its share off, keeps that.
import { mostItMayCost } from "@/utils/announcedPrice"
import { isCouponLine, preCouponDiscount, preCouponLineDiscount } from "@/utils/couponLines"
import { roundCurrency } from "@/utils/currency"
import { costWith } from "@/utils/offerOfTheLine"
import { isFixedRow } from "@/utils/packageRows"

const number = (value) => Number.parseFloat(value) || 0

/** The price a unit of the line starts from: the one typed by the cashier, else the list price. */
const startsFrom = (item) => number(item.is_rate_manually_edited === 1 ? item.rate : item.price_list_rate || item.rate)

/** Whether an offer of the list is the rule of a coupon that lowers the price of some articles only. */
export const isARuleOfSomeArticles = (offer) =>
	Boolean(offer.coupon_based) && offer.offer !== "Give Product" && ["Item Code", "Item Group", "Brand"].includes(offer.apply_on)

/** What a unit of the line is sold at without the coupon: an offer, a discount typed by the cashier, the price announced at booking. */
export function unitWithoutTheCoupon(item) {
	const left = startsFrom(item) - preCouponLineDiscount(item) / (number(item.quantity) || 1)
	const most = mostItMayCost({ ...item, discount_source: preCouponDiscount(item).discount_source })
	return roundCurrency(most === null ? left : Math.min(left, most))
}

/** What a unit of the line costs with the rule of the coupon. */
export function unitWithTheRule(rule, item) {
	const price = startsFrom(item)
	return costWith(rule, { ...item, quantity: 1, rate: price, price_list_rate: price, is_rate_manually_edited: 0 })
}

/** The discount a line holds from its coupon, in percent; null when it holds none. */
export const heldByTheCoupon = (item) => (isCouponLine(item) ? number(item.discount_percentage) : null)

/** What a unit of the line costs with a percentage off. */
export const unitLess = (percentage, item) => startsFrom(item) * (1 - percentage / 100)

/** The lines of a coupon in a cart that came back, from a ticket on hold or after a part of it was paid: at their place, else by their article. */
export function foundAgain(updates, items) {
	return (updates || []).flatMap((update) => {
		const isThere = (item) => !item?.is_free_item && item?.item_code === update.item_code
		const line_key = isThere(items[update.line_key]) ? update.line_key : items.findIndex(isThere)
		return line_key < 0 ? [] : [{ ...update, line_key }]
	})
}

/**
 * The lines a coupon takes, as the site answers them.
 *
 * @param {object[]} items - the lines of the cart
 * @param {(item: object) => number|null} unitWithTheCoupon - what a unit costs with the coupon, null for a line it is not for
 * @param {(item: object) => boolean} keepsItsOwn - whether a line has something the coupon neither replaces nor adds to
 * @returns {{ covered: number, updates: object[] }} how many paid lines the coupon is for, and those it leaves cheaper
 */
export function linesOfTheCoupon(items, unitWithTheCoupon, keepsItsOwn) {
	const updates = []
	let covered = 0
	items.forEach((item, line_key) => {
		if (item.is_free_item || isFixedRow(item) || !(startsFrom(item) > 0)) return
		const unit = unitWithTheCoupon(item)
		if (unit === null) return
		covered += 1
		if (keepsItsOwn(item) || !(roundCurrency(unit) < unitWithoutTheCoupon(item))) return
		updates.push({ line_key, item_code: item.item_code, discount_percentage: (1 - unit / startsFrom(item)) * 100, discount_amount: 0 })
	})
	return { covered, updates }
}
