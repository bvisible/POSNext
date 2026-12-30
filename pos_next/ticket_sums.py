# //// Neoffice — added file (no upstream equivalent).
"""The lines of a ticket add up to its total (31.12.2026, neoffice-maintenance#4340).

Upstream's receipt says « Subtotal » the total less its tax, then takes off a discount that total had lost already: a sale of 190.00
with 19.00 off and a card of 41.00 read 120.26, 9.74, -19.00, -41.00 and 130.00. On a return both papers wrote what goes back to the
customer with the sign of the sale. What stands between the lines and the total is worked out here, once, for every paper."""

from frappe.utils import flt

from pos_next.api.gift_cards import what_a_gift_card_took


def up_to_the_total(doc) -> dict:
	"""What a paper writes between the lines of a sale and its total, each amount with the sign it has in that addition:
	`lines + on_top + discount + gift_card + rounding = total`. A return has them all the other way round.

	`lines`: what the lines come to, each less its own discount. `on_top`: the tax and the charges the prices do not hold.
	`tax_within`: the tax of the sale where the addition does not say it, for a line of information under the total."""
	lines, total, off = flt(doc.get("total")), flt(doc.get("grand_total")), flt(doc.get("discount_amount"))
	by_card = min(what_a_gift_card_took(doc), abs(off))
	if off < 0:
		by_card = -by_card
	asked = flt(doc.get("rounded_total")) or total
	on_top, tax = total - lines + off, flt(doc.get("total_taxes_and_charges"))
	sums = {
		"lines": lines,
		"on_top": on_top,
		"discount": by_card - off,
		"gift_card": -by_card,
		"rounding": asked - total,
		"total": asked,
		"tax_within": tax if flt(tax - on_top, 2) else 0.0,
	}
	# `or 0.0`: no paper writes -0.00
	sums = {name: flt(amount, 2) or 0.0 for name, amount in sums.items()}
	sums["something_between"] = any(sums[name] for name in ("on_top", "discount", "gift_card", "rounding"))
	return sums
