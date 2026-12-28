# //// Neoffice — added file (no upstream equivalent). The price announced at booking is the most a customer pays at a till set to collect it (product owner, 28.12.2026).
"""The most a line of a till's cart may cost: what was announced to the customer when she booked.

The cart holds the line there (POS/src/utils/announcedPrice.js) and says it with the lines it asks the offers for (`announced_price`, per unit; absent from a line the cashier priced by
hand). What comes off the whole sale, and what the shop takes off a line, are counted on that price and not on the dearer one the offers of today leave.
"""

from frappe.utils import flt


def at_most(line: dict, unit_price: float) -> float:
	"""`unit_price`, or what was announced for a unit of this line when that is less."""
	announced = line.get("announced_price")
	return unit_price if announced is None else min(unit_price, max(flt(announced), 0.0))
