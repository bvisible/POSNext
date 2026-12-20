# //// Neoffice — added file (no upstream equivalent).
"""The price of an item, followed by the cards that copied it (asked on 19.12.2026).

A dish has its price on the item (its selling price list and its standard rate), and each card that lists it keeps a copy of that price: the card editor
copies the standard rate when a dish is added, and the till sells, and shows on the button, the card's price before the item's.

The price of an item is READ from one place, `selling_rates`: its price in the selling price list of the till, else its standard rate. An item made
with a price in the list only (the dishes the card step writes, an import) has a standard rate of 0: a list that read the standard rate alone showed
« 0.00 » beside a price the dish does have (asked on 20.12.2026).

A price changed on the product screen must reach the buttons that were following it. A card whose price differs from the old one was set on purpose (the
same dish costs more on the evening card): it is left alone, as the panel of the card editor asks before overwriting it.
"""

import frappe
from frappe.utils import flt, getdate, today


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


def price_list_of(pos_profile=None):
	"""The selling price list of the till (its profile's), else the site's default one."""
	if pos_profile:
		price_list = frappe.db.get_value("POS Profile", pos_profile, "selling_price_list")
		if price_list:
			return price_list
	return frappe.db.get_single_value("Selling Settings", "selling_price_list")


def selling_rates(item_codes, pos_profile=None) -> dict:
	"""What each item sells for: its price in the till's selling price list (valid today), else its standard rate, else 0.

	An item made with a price in the list and no standard rate (the card step, an import) is priced by the list; an item made on the item sheet only is
	priced by its standard rate. A price of 0 in the list is no price. One answer per code asked.
	"""
	codes = sorted({code for code in item_codes if code})
	if not codes:
		return {}
	rates = {}
	price_list = price_list_of(pos_profile)
	if price_list:
		day = getdate(today())
		rows = frappe.get_all(
			"Item Price",
			filters={"item_code": ["in", codes], "price_list": price_list, "selling": 1},
			fields=["item_code", "price_list_rate", "valid_from", "valid_upto"],
			order_by="valid_from desc",
			limit_page_length=0,
		)
		for row in rows:
			if row.item_code in rates or flt(row.price_list_rate) <= 0:
				continue
			if (row.valid_from and getdate(row.valid_from) > day) or (row.valid_upto and getdate(row.valid_upto) < day):
				continue
			rates[row.item_code] = flt(row.price_list_rate)
	missing = [code for code in codes if code not in rates]
	if missing:
		for row in frappe.get_all(
			"Item", filters={"name": ["in", missing]}, fields=["name", "standard_rate"], limit_page_length=0
		):
			rates[row.name] = flt(row.standard_rate)
	return {code: rates.get(code, 0.0) for code in codes}


def keep_standard_rate(item_code, price) -> None:
	"""Give an item made with a price in the list the same standard rate, when it has none (the product screen and the lists beside it read that one)."""
	if flt(price) > 0 and flt(frappe.db.get_value("Item", item_code, "standard_rate")) <= 0:
		frappe.db.set_value("Item", item_code, "standard_rate", flt(price), update_modified=False)
