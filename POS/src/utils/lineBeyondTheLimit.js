//// Neoffice — added file (no upstream equivalent). « Max Discount Percentage Allowed » holds the discount typed on a line (product owner, 27.12.2026). The window of the line refuses it
//// (EditItemDialog.vue, as upstream), and this asks the whole cart before any money is taken: a ticket held since before the limit was set, or an amount off a line that has fewer units
//// now, would else be refused by the server (pos_next/line_discount_limit.py) once the customer has paid.
import { manualDiscountError, requestedDiscountAmount } from "@/utils/manualDiscount"

const holdsAnOffer = (line) => [].concat(line.pricing_rules || []).some(Boolean)

/**
 * The first line of the cart whose typed discount is beyond the limit, with the reason. A discount that nobody typed (an offer, a coupon, a package, an offered line, the one an order came
 * back with) is not looked at: only the window of the line writes « manual_discount ».
 *
 * @param {Array<Object>} lines - The lines of the cart
 * @param {number} maxDiscount - Max Discount Percentage Allowed (0 = no limit)
 * @returns {string|null} The name of the line and the reason, or null
 */
export function lineBeyondTheLimit(lines, maxDiscount) {
	for (const line of lines || []) {
		if (line.discount_source !== "manual_discount" || holdsAnOffer(line) || line.is_free_item || line.posa_is_offered || line.customer_package) continue
		const listPrice = line.price_list_rate || line.rate
		const error = manualDiscountError({
			listPrice,
			rate: line.is_rate_manually_edited === 1 ? line.rate : listPrice,
			qty: line.quantity,
			discountPercentage: line.discount_mode === "amount" ? 0 : line.discount_percentage,
			discountAmount: requestedDiscountAmount(line),
			maxDiscount,
		})
		if (error) return `${line.item_name || line.item_code} · ${error}`
	}
	return null
}
