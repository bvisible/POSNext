// //// Neoffice — added file (no upstream equivalent). At a till that collects « Price announced at booking », that price is the most the customer pays for what she booked (product owner,
// //// 28.12.2026). The cart starts from the list price and takes the offers of today off it: once the offer she had been told of was over, a cut announced at 80.00 was rung at 100.00, or at
// //// 90.00 with 10 % of her own. A better offer of today still counts, the two are never added up, and what the cashier types commands.
// //// The line carries `announced_price`, per unit. Held there, it shows the percentage that makes of its list price, and keeps aside what the offers had left it (`_held.left`): put back
// //// before each computation, so that a quantity, an offer that comes or goes, or an answer of the site is weighed again from there. What the shop takes off a line (utils/shopDiscounts.js)
// //// comes on top of the price announced, as it does of an offer: `_held.under_the_share`.
import { roundCurrency } from "@/utils/currency"

/** What the till says gave the discount of a line held at the price announced (the limit on the discounts a cashier types leaves it alone). */
export const ANNOUNCED_PRICE = "announced_price"

// What the cashier typed, a coupon and « Friends & Family » have rules of their own
const COMMANDED_BY_OTHERS = ["manual_discount", "coupon", "friends_and_family"]

const number = (value) => Number.parseFloat(value) || 0

const listed = (item) => roundCurrency(number(item.price_list_rate) || number(item.rate))

/** The most a unit of the line may cost, or null when nothing was announced for it or something else commands its price. */
export function mostItMayCost(item) {
	const announced = Number.parseFloat(item?.announced_price)
	if (!Number.isFinite(announced) || COMMANDED_BY_OTHERS.includes(item.discount_source)) return null
	if (item.is_rate_manually_edited === 1 || item.is_free_item || item.posa_is_offered || item.customer_package) return null
	return Math.max(announced, 0)
}

const isUnderTheShare = (item) => Boolean(item?._held?.under_the_share) && number(item.shop_discount) > 0

/** Whether the line shows the discount the price announced makes (the window of the line may give it back at two decimals): whoever writes another one takes its place. */
const showsIt = (item) =>
	Boolean(item?._held) &&
	item.discount_source !== "manual_discount" &&
	(isUnderTheShare(item) || Math.abs(number(item.discount_percentage) - item._held.percentage) < 0.005)

/** Whether the line is sold at the price announced because today's offers leave it dearer. */
export const isHeldAtTheAnnouncedPrice = (item) => showsIt(item) && mostItMayCost(item) !== null

/** The discount the offers left on a line, whether or not it is held at the price announced. */
export const discountBeforeTheAnnouncedPrice = (item) =>
	showsIt(item) ? item._held.left : { discount_percentage: item?.discount_percentage || 0, discount_amount: item?.discount_amount || 0 }

const asTheOffersLeftIt = (item) => Object.assign(item, item._held.left, { _unit_discount_amount: null, discount_mode: null, _held: null })

/** Before a line is calculated: it is as the offers left it. Under a share of the shop, it stays at the price announced less that share, for the quantity it has now. */
export function letGoOfTheAnnouncedPrice(item) {
	if (!item._held) return
	if (!isHeldAtTheAnnouncedPrice(item)) {
		item._held = null
	} else if (isUnderTheShare(item)) {
		const off = listed(item) - mostItMayCost(item) + number(item.shop_discount)
		Object.assign(item, { discount_percentage: 0, discount_amount: roundCurrency(off * number(item.quantity)), discount_mode: "amount" })
	} else {
		asTheOffersLeftIt(item)
	}
}

/** The shop takes its share off a line held at the price announced. */
export function keepUnderTheShopsShare(item) {
	item._held = { ...item._held, under_the_share: true }
}

/** The share of the shop leaves the line: true when the line was held under it, and is as the offers left it again. */
export function takeBackFromUnderTheShopsShare(item) {
	if (!isUnderTheShare(item) || !isHeldAtTheAnnouncedPrice(item)) return false
	asTheOffersLeftIt(item)
	return true
}

/** What the offers left on the line: a percentage, or an amount (the percentage a line shows beside an amount is worked out from it, see recalculateItem). */
function leftByTheOffers(item) {
	const isAnAmount = item.discount_mode === "amount" && number(item.discount_amount) > 0 && item.discount_percentage === item._derived_discount_percentage
	const percentage = isAnAmount ? 0 : Math.min(number(item.discount_percentage), 100)
	return { discount_percentage: percentage, discount_amount: percentage > 0 ? 0 : number(item.discount_amount) }
}

/** Then, when what the offers left is dearer than the price announced, the line takes that price; the caller calculates it. */
export function holdAtTheAnnouncedPrice(item) {
	if (item._held) return
	const most = mostItMayCost(item)
	if (most === null) return
	const price = listed(item)
	const left = leftByTheOffers(item)
	const off = left.discount_percentage > 0 ? (price * left.discount_percentage) / 100 : left.discount_amount / (number(item.quantity) || 1)
	if (roundCurrency(price - off) <= most) return
	const percentage = (1 - most / price) * 100
	item._held = { left, percentage }
	Object.assign(item, { discount_percentage: percentage, discount_amount: 0 })
}
