// //// Neoffice — added file (no upstream equivalent). A customer with a discount of her own (« always 10 % » on her file) while the house offers something to everybody:
// //// the one that makes her line cheaper counts, never both, never a price above everybody's (24.12.2026). The same between two offers of the house of the same rank (27.12.2026). Online,
// //// ERPNext decides it (its hook `choose_pricing_rules`, the theme's equal_offers.py); without the network the cart applies the offers itself, first come first served, and has to make the
// //// same choice.

import { discountBeforeTheAnnouncedPrice, isHeldAtTheAnnouncedPrice } from "@/utils/announcedPrice"
import { takesThePlaceOfTheOffers } from "@/utils/couponLines"
import { fixedPriceOf, lessTheAmount } from "@/utils/fixedOfferPrice"
import { getProductStrategyForOffer, getStrategyForOffer } from "@/utils/offerStrategies"

const number = (value) => Number.parseFloat(value) || 0

/** Whether an offer is a percentage off the whole sale (« 10 % from 100.00 »); one an application adds up or works out itself is not read here. */
const isAPercentageOffTheSale = (offer) =>
	(offer.discount_type || offer.rate_or_discount) === "Discount Percentage" && number(offer.discount_percentage) > 0 && offer.promotion_type !== "Auto Discount" && !getStrategyForOffer(offer)

/** Whether an offer takes an amount or a percentage off the whole sale, once, whatever its lines: the server holds it apart from the lines, which keep their prices. */
export const isOffTheWholeSale = (offer) =>
	offer.offer !== "Give Product" &&
	offer.apply_on === "Transaction" &&
	(((offer.discount_type || offer.rate_or_discount) === "Discount Amount" && number(offer.discount_amount) > 0) || isAPercentageOffTheSale(offer))

/**
 * The one offer a sale has off its whole, among those it earns: a percentage before an amount, and the last by its name. ERPNext takes them one after the other, in the order of their names; each
 * writes over the one before, and a percentage is what counts when the sale has both.
 */
export function theOneOffTheSale(offers) {
	const inOrder = [...offers].sort((a, b) => (a.name < b.name ? -1 : 1))
	return inOrder.filter(isAPercentageOffTheSale).at(-1) || inOrder.at(-1) || null
}

/** Whether an offer simply lowers the price of the lines it covers: a gift, an offer that adds up with others, one off the whole sale or one an application works out itself is not compared. */
const lowersThePrice = (offer) => offer.offer !== "Give Product" && !isOffTheWholeSale(offer) && offer.promotion_type !== "Auto Discount" && !getStrategyForOffer(offer)

/** Whether an offer covers a line, as the cart reads it without the network. */
export function coversTheLine(offer, item) {
	if (offer.apply_on === "Item Code") return (offer.eligible_items || []).includes(item.item_code)
	if (offer.apply_on === "Item Group") return ["All Item Groups", item.item_group].some((group) => (offer.eligible_item_groups || []).includes(group))
	if (offer.apply_on === "Brand") return (offer.eligible_brands || []).includes(item.brand)
	return offer.apply_on === "Transaction"
}

const hasADiscount = ({ discount_percentage, discount_amount }) => number(discount_percentage) > 0 || number(discount_amount) > 0

/** Whether a line still waits for an offer that covers it: nothing was taken off it, by an offer, a coupon or the cashier's hand (the price announced at booking is none of them). */
export const waitsForTheOffer = (offer, item) =>
	lowersThePrice(offer) &&
	coversTheLine(offer, item) &&
	!item.is_free_item &&
	item.is_rate_manually_edited !== 1 &&
	!item.discount_source &&
	![].concat(item.pricing_rules || []).some(Boolean) &&
	!hasADiscount(discountBeforeTheAnnouncedPrice(item))

/** What a line costs with an offer, as the cart applies it without the network: an amount is taken off each piece, a fixed price is the price of each unit. */
export function costWith(offer, item) {
	const quantity = number(item.quantity ?? item.qty) || 1
	const price = quantity * (number(item.price_list_rate) || number(item.rate))
	const type = offer.discount_type || offer.rate_or_discount
	if (type === "Discount Percentage") return price * (1 - number(offer.discount_percentage) / 100)
	if (type === "Discount Amount") return quantity * lessTheAmount(offer.discount_amount, item)
	if (type === "Rate" && number(offer.rate) > 0) return quantity * fixedPriceOf(offer, item)
	return price
}

/** Whether an offer gives an article, counted by the cart itself (an application may count those of its own). */
const givesAnArticle = (offer) => offer.offer === "Give Product" && !getProductStrategyForOffer(offer)

/** How many articles an offer gives for a line, as the cart counts them without the network (posCart.js, applyOfflineFreeItem). */
function articlesGiven(offer, item) {
	const quantity = number(item.quantity ?? item.qty) || 1
	if (offer.is_recursive !== 1 || !(number(offer.recurse_for) > 0)) return number(offer.free_qty)
	return Math.floor(Math.max(0, quantity - number(offer.apply_recursion_over)) / number(offer.recurse_for)) * number(offer.free_qty)
}

/** What the customer keeps on a line with an offer: what comes off its price, or what the article given is worth; nothing for an article the till cannot give without the network. */
function sparedWith(offer, item, canGive) {
	if (!givesAnArticle(offer)) return costWith({}, item) - costWith(offer, item)
	if (offer.same_item === 1) return (articlesGiven(offer, item) * (number(item.price_list_rate) || number(item.rate))) / (number(item.conversion_factor) || 1)
	return canGive(offer.free_item) ? articlesGiven(offer, item) * number(offer.free_item_price) : 0
}

const LEVELS = ["Item Code", "Item Group", "Brand", "Transaction"]

/**
 * The offer ERPNext takes of those a line may have: the ones on the article come before the ones on its group, then on its brand, unless a priority is written on them; the highest priority
 * commands; of two offers of the same rank the one that spares the customer the most, and at the same price the last by its name (the theme's equal_offers.py).
 */
function theOneThatCounts(offers, item, canGive) {
	let ranked = []
	for (const level of LEVELS) {
		ranked = ranked.concat(offers.filter((offer) => offer.apply_on === level))
		if (ranked.length > 0 && !ranked.some((offer) => number(offer.priority) > 0)) break
	}
	const highest = Math.max(0, ...ranked.map((offer) => number(offer.priority)))
	const [best] = ranked
		.filter((offer) => number(offer.priority) === highest)
		.map((offer) => ({ offer, spared: sparedWith(offer, item, canGive) }))
		.sort((a, b) => (Math.abs(a.spared - b.spared) > 0.000001 ? b.spared - a.spared : a.offer.name < b.offer.name ? 1 : -1))
	return best?.offer || null
}

/**
 * The offer a line takes of those that cover it, and the ones it leaves: never two of them. A discount made to this customer alone is compared with what the house gives everybody, and hers stays
 * when both leave the same price.
 *
 * @param {object[]} offers - the offers this line may have now
 * @param {object} item - a line of the cart
 * @param {(code: string) => boolean} canGive - whether the cart can give this article without the network
 * @returns {{ offer: object, others: string[] } | null} the offer, and the names of those it leaves out; null when there is nothing to choose
 */
export function strongerOfferOf(offers, item, canGive = () => false) {
	const compared = offers.filter((offer) => (lowersThePrice(offer) || givesAnArticle(offer)) && coversTheLine(offer, item))
	if (compared.length === 0) return null
	const hers = theOneThatCounts(compared.filter((offer) => offer.customer), item, canGive)
	let best = theOneThatCounts(compared.filter((offer) => !offer.customer), item, canGive)
	// An article given does not compare with her discount: the ERP then chooses among all of them
	if (hers && best && givesAnArticle(best)) best = theOneThatCounts(compared, item, canGive)
	else if (hers && !(best && costWith(best, item) < costWith(hers, item))) best = hers
	return { offer: best, others: compared.filter((offer) => offer !== best).map((offer) => offer.name) }
}

/**
 * Whether a line costs less with what the house gives everybody (its offer on this line, then its percentage off the whole sale) than with the discount this customer has of her
 * own: the two are never added up, and the stronger counts.
 *
 * @param {object[]} offers - the offers this line may have now
 * @param {object} sale - the percentage everybody has off the whole sale
 * @param {object} item - a line of the cart
 */
export function isCheaperWithTheHouses(offers, sale, item) {
	const compared = offers.filter((offer) => lowersThePrice(offer) && coversTheLine(offer, item))
	const hers = compared.filter((offer) => offer.customer)
	if (hers.length === 0) return false
	const costs = (some) => Math.min(costWith({}, item), costWith(theOneThatCounts(some, item, () => false) || {}, item))
	const house = costs(compared.filter((offer) => !offer.customer))
	return house * (1 - number(sale.discount_percentage) / 100) < costs(hers)
}

/** The rules a line of the cart names, whichever way it holds them. */
const rulesOf = (item) => [].concat(item.pricing_rules || []).flatMap((rules) => String(rules).split(","))

/**
 * The offers of a cart that count for something, among those it earns: one that only lowers the price of lines sold at the price announced at booking, or with a coupon that spares more, takes
 * nothing off the sale. It stays with the cart, which weighs it again at each change.
 */
export function offersThatCount(applied, items) {
	return (applied || []).filter((entry) => {
		if (!entry.offer || !lowersThePrice(entry.offer)) return true
		const covered = (items || []).filter((item) => rulesOf(item).some((rule) => rule === entry.code || (entry.rules || []).includes(rule)))
		return !covered.length || covered.some((item) => !isHeldAtTheAnnouncedPrice(item) && !takesThePlaceOfTheOffers(item))
	})
}
