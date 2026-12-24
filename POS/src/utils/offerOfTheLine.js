// //// Neoffice — added file (no upstream equivalent). A customer with a discount of her own (« always 10 % » on her file) while the house offers something to everybody:
// //// the one that makes her line cheaper counts, never both, never a price above everybody's (24.12.2026). Online, ERPNext decides it (its hook `choose_pricing_rules`); without
// //// the network the cart applies the offers itself, first come first served, and has to make the same choice.

import { fixedPriceOf, lessTheAmount } from "@/utils/fixedOfferPrice"
import { getStrategyForOffer } from "@/utils/offerStrategies"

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

/** Whether a line still waits for an offer that covers it: nothing was taken off it, by an offer, a coupon or the cashier's hand. */
export const waitsForTheOffer = (offer, item) =>
	lowersThePrice(offer) &&
	coversTheLine(offer, item) &&
	!item.is_free_item &&
	item.is_rate_manually_edited !== 1 &&
	!item.discount_source &&
	![].concat(item.pricing_rules || []).some(Boolean) &&
	!(number(item.discount_percentage) > 0 || number(item.discount_amount) > 0)

/** What a line costs with an offer, as the cart applies it without the network: an amount is taken off each piece, a fixed price is the price of each unit. */
function costWith(offer, item) {
	const quantity = number(item.quantity ?? item.qty) || 1
	const price = quantity * (number(item.price_list_rate) || number(item.rate))
	const type = offer.discount_type || offer.rate_or_discount
	if (type === "Discount Percentage") return price * (1 - number(offer.discount_percentage) / 100)
	if (type === "Discount Amount") return quantity * lessTheAmount(offer.discount_amount, item)
	if (type === "Rate" && number(offer.rate) > 0) return quantity * fixedPriceOf(offer, item)
	return price
}

/**
 * The offer a line takes when one of those that cover it is made to this customer alone; null when none is (the cart then does as it always did).
 *
 * @param {object[]} offers - the offers this cart may have now
 * @param {object} item - a line of the cart
 * @returns {{ offer: object, others: string[] } | null} the offer, and the names of those it leaves out
 */
export function strongerOfferOf(offers, item) {
	const compared = offers.filter((offer) => lowersThePrice(offer) && coversTheLine(offer, item))
	if (!compared.some((offer) => offer.customer)) return null
	// Her own first, so that it is hers that stays when both leave the same price
	const [best, ...others] = compared
		.map((offer) => ({ offer, cost: costWith(offer, item) }))
		.sort((a, b) => a.cost - b.cost || Number(Boolean(b.offer.customer)) - Number(Boolean(a.offer.customer)))
	return { offer: best.offer, others: others.map((row) => row.offer.name) }
}

/**
 * Whether a line costs less with what the house gives everybody (the best of its offers on this line, then its percentage off the whole sale) than with the discount this customer has of her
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
	const cheapest = (some) => Math.min(costWith({}, item), ...some.map((offer) => costWith(offer, item)))
	const house = cheapest(compared.filter((offer) => !offer.customer))
	return house * (1 - number(sale.discount_percentage) / 100) < cheapest(hers)
}
