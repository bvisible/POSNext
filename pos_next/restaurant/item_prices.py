# //// Neoffice — added file (no upstream equivalent).
"""The price of an item, followed by the cards that copied it (asked on 19.12.2026).

A dish has its price on the item (its selling price list and its standard rate), and each card that lists it keeps a copy of that price: the card editor
copies the standard rate when a dish is added, and the till sells, and shows on the button, the card's price before the item's.

A price changed on the product screen must reach the buttons that were following it. A card whose price differs from the old one was set on purpose (the
same dish costs more on the evening card): it is left alone, as the panel of the card editor asks before overwriting it.
"""

import frappe
from frappe.utils import flt


def follow(item_code, old_prices, new_price) -> int:
	"""Make `new_price` the standard rate of the item and the price of every card button that still carried one of `old_prices`.

	Returns the number of buttons that followed.
	"""
	new_price = flt(new_price)
	olds = sorted(
		{
			flt(price)
			for price in old_prices
			if price is not None and flt(price) > 0 and flt(price) != new_price
		}
	)
	frappe.db.set_value("Item", item_code, "standard_rate", new_price)
	if not olds:
		return 0
	rows = frappe.get_all(
		"Restaurant Card Item",
		filters={"item": item_code, "item_type": "Item", "price": ["in", olds]},
		pluck="name",
	)
	for row in rows:
		frappe.db.set_value("Restaurant Card Item", row, "price", new_price)
	return len(rows)
