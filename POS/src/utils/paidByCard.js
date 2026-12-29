//// Neoffice — added file (no upstream equivalent). An offer on the whole ticket and a gift card add up, and a sale has one discount: this says how much of it a gift card paid, the rest being
//// what the house took off (neoffice-maintenance#4340, decided on 29.12.2026).
import { roundCurrency } from "@/utils/currency"

/** What a gift card paid of a sale: the site says it of an invoice (`paid_by_gift_card`), a sale of the queue by the card it holds. 0 for a promotional coupon. */
export function paidByCard(sale) {
	const waiting = sale?.applied_coupon?.isGiftCard ? sale.posa_gift_card_amount_used : 0
	return Math.abs(Number(sale?.paid_by_gift_card ?? waiting) || 0)
}

/** What is left of `discount` once the gift card has its part: the house's. */
export function takenByTheHouse(sale, discount = sale?.discount_amount) {
	return Math.max(roundCurrency(Math.abs(Number(discount) || 0) - paidByCard(sale)), 0)
}

/**
 * What a gift card pays of the amount the cashier types for it: all it holds and all that is due, never more. The till's « Max Discount Percentage Allowed » is for what she grants, and a card is
 * the customer's own money.
 */
export function asMuchAsTheCardCan(typed, { balance, due }) {
	return roundCurrency(Math.max(Math.min(Number(typed) || 0, Number(balance) || 0, Number(due) || 0), 0))
}
