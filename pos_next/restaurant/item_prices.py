# //// Neoffice — added file (no upstream equivalent).
"""The price of an item, followed by the cards that copied it (asked on 19.12.2026).

A dish has its price on the item (its selling price list and its standard rate), and each card that lists it keeps a copy of that price: the card editor
copies the standard rate when a dish is added, and the till sells, and shows on the button, the card's price before the item's.

The price of an item is READ from one place, `selling_rates`: its price in the selling price list of the till, else its standard rate. An item made
with a price in the list only (the dishes the card step writes, an import) has a standard rate of 0: a list that read the standard rate alone showed
« 0.00 » beside a price the dish does have (asked on 20.12.2026).

A price changed on the product screen must reach the buttons that were following it. A card whose price differs from the old one was set on purpose (the
same dish costs more on the evening card): it is left alone, as the panel of the card editor asks before overwriting it.

Since 30.12.2026 the rule hangs on the price itself (`follow_the_list`, on every save of an Item Price), not on the screen that wrote it: a price
changed on the article in the ERP reached no card, and was typed there a second time. And the price of a dish sold on ONE card is the article's:
changed on the card, it is written in the list (`write_from_the_card`). A dish sold on several cards has a price for each.
"""

import frappe
from frappe.utils import cint, flt, getdate, today


def follow(item_code, old_prices, new_price, price_list=None) -> int:
	"""Make `new_price` the standard rate of the item and the price of every card button that still carried one of `old_prices`.

	`price_list`: the list the price was written in. The cards whose till sells by another one are left alone, and so is the standard rate, which is
	the price of the site's own list. Returns the number of buttons that followed.
	"""
	new_price = flt(new_price)
	olds = sorted(
		{
			flt(price)
			for price in old_prices
			if price is not None and flt(price) > 0 and flt(price) != new_price
		}
	)
	if price_list in (None, price_list_of()) and _carries_a_rate(item_code):
		frappe.db.set_value("Item", item_code, "standard_rate", new_price)
	if not olds:
		return 0
	rows = frappe.get_all(
		"Restaurant Card Item",
		filters={"item": item_code, "item_type": "Item", "price": ["in", olds]},
		fields=["name", "parent"],
	)
	if price_list and rows:
		sold_by_it = _cards_sold_by(price_list, {row.parent for row in rows})
		rows = [row for row in rows if row.parent in sold_by_it]
	for row in rows:
		frappe.db.set_value("Restaurant Card Item", row.name, "price", new_price)
	return len(rows)


def _carries_a_rate(item_code) -> bool:
	"""Whether the item's own rate is kept: the one it has always follows, or it would tell an old price. None is made on an article held in stock:
	ERPNext reads that rate as what the article COST when nothing else says it, and a selling price is no cost."""
	rate, in_stock = frappe.db.get_value("Item", item_code, ["standard_rate", "is_stock_item"]) or (0, 1)
	return flt(rate) > 0 or not cint(in_stock)


def _cards_sold_by(price_list, cards) -> set:
	"""Of these cards, those a till sells by `price_list`: the list of the tills of the card's restaurant, else the site's."""
	restaurants = dict(
		frappe.get_all(
			"Restaurant Card",
			filters={"name": ["in", list(cards)]},
			fields=["name", "restaurant"],
			as_list=True,
		)
	)
	lists = {}
	for till in frappe.get_all(
		"POS Settings",
		filters={"enabled": 1, "restaurant": ["in", [name for name in set(restaurants.values()) if name]]},
		fields=["restaurant", "pos_profile"],
	):
		lists.setdefault(till.restaurant, set()).add(price_list_of(till.pos_profile))
	usual = {price_list_of()}
	return {card for card, restaurant in restaurants.items() if price_list in lists.get(restaurant, usual)}


def follow_the_list(doc, method=None) -> None:
	"""A price written in a price list, by whatever screen, reaches the cards that carried the old one, and the open tills (on_update of Item Price).

	Only the price of the dish itself, in force today: neither a carton's, nor the one agreed with one customer, nor one to come.
	"""
	price = flt(doc.price_list_rate)
	if (
		doc.flags.leave_the_cards
		or not cint(doc.selling)
		or price <= 0
		or not frappe.db.exists("Restaurant Card Item", {"item": doc.item_code, "item_type": "Item"})
	):
		return
	stock_uom, rate = frappe.db.get_value("Item", doc.item_code, ["stock_uom", "standard_rate"])
	if not (_is_everyones(doc, stock_uom) and _is_in_force(doc)):
		return
	before = doc.get_doc_before_save()
	if before and _is_in_force(before):
		if flt(before.price_list_rate) == price:
			return
		old = before.price_list_rate
	else:
		# A price that takes over: the one it replaces is another line of the list
		others = price_lines({doc.item_code: stock_uom}, doc.price_list, but=doc.name)
		old = others[doc.item_code].price_list_rate if doc.item_code in others else 0
	olds = [old, rate] if doc.price_list == price_list_of() else [old]
	doc.flags.card_buttons_moved = follow(doc.item_code, olds, price, doc.price_list)

	from pos_next.realtime_events import emit_dish_updated_event

	emit_dish_updated_event(frappe._dict(name=doc.item_code))


def _is_everyones(line, stock_uom) -> bool:
	"""Whether a line of a price list prices one stock unit of the article for anybody."""
	return not (
		line.customer or line.supplier or line.batch_no or (line.uom and stock_uom and line.uom != stock_uom)
	)


def _is_in_force(line) -> bool:
	day = getdate(today())
	return (not line.valid_from or getdate(line.valid_from) <= day) and (
		not line.valid_upto or getdate(line.valid_upto) >= day
	)


def price_lines(stock_uoms: dict, price_list: str | None, but: str | None = None) -> dict:
	"""The line of `price_list` that prices one stock unit of each item, for anybody (`stock_uoms`: item code -> its stock unit).

	The same list may hold the price of a carton, of a batch, or the one agreed with a supplier or a customer: those are left alone. Of several lines, the one in force today that started last;
	with none in force, the last to have started. `but`: a line that does not count.
	"""
	if not (stock_uoms and price_list):
		return {}
	rows = frappe.get_all(
		"Item Price",
		filters={"item_code": ["in", list(stock_uoms)], "price_list": price_list},
		fields=[
			"name",
			"item_code",
			"price_list_rate",
			"uom",
			"customer",
			"supplier",
			"batch_no",
			"valid_from",
			"valid_upto",
		],
		order_by="valid_from asc, creation asc",
	)
	found = {}
	for in_force in (False, True):
		for row in rows:
			if (
				row.name != but
				and _is_everyones(row, stock_uoms[row.item_code])
				and _is_in_force(row) == in_force
			):
				found[row.item_code] = row
	return found


def write(item_code, price_list, price) -> int:
	"""Write what an item sells for in a price list, as the user, through the record: what follows a price follows it (the item list of the ERP, the
	cards by `follow_the_list`). Returns the number of card buttons that followed."""
	stock_uom = frappe.db.get_value("Item", item_code, "stock_uom")
	line = price_lines({item_code: stock_uom}, price_list).get(item_code)
	doc = frappe.get_doc("Item Price", line.name) if line else frappe.new_doc("Item Price")
	if not line:
		doc.update({"item_code": item_code, "price_list": price_list, "uom": stock_uom, "selling": 1})
	doc.price_list_rate = flt(price)
	doc.save()
	return cint(doc.flags.card_buttons_moved)


def is_the_articles(item_code, card_name) -> bool:
	"""Whether the price of a dish on this card is the article's, for the session user: no other card that is on sells it, and the user may write the
	prices. An article the site keeps for itself has none a till changes (`system_records`)."""
	from pos_next import system_records

	if not (frappe.has_permission("Item Price", "write") and frappe.has_permission("Item Price", "create")):
		return False
	if not frappe.db.exists("Item", {"name": item_code, **system_records.of_the_shop()}):
		return False
	others = frappe.get_all(
		"Restaurant Card Item",
		filters={"item": item_code, "item_type": "Item", "parent": ["!=", card_name]},
		pluck="parent",
	)
	return not (others and frappe.db.exists("Restaurant Card", {"name": ["in", others], "is_active": 1}))


def write_from_the_card(item_code, card_name, price, pos_profile=None) -> bool:
	"""The price just changed on a card, written as the article's when it is (`is_the_articles`). Says whether it was."""
	if flt(price) <= 0 or not is_the_articles(item_code, card_name):
		return False
	if not pos_profile:
		restaurant = frappe.db.get_value("Restaurant Card", card_name, "restaurant")
		pos_profile = restaurant and frappe.db.get_value(
			"POS Settings", {"restaurant": restaurant, "enabled": 1}, "pos_profile"
		)
	price_list = price_list_of(pos_profile)
	if not price_list:
		return False
	write(item_code, price_list, price)
	return True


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
	items = {
		row.name: row
		for row in frappe.get_all(
			"Item",
			filters={"name": ["in", codes]},
			fields=["name", "stock_uom", "standard_rate"],
			limit_page_length=0,
		)
	}
	price_list = price_list_of(pos_profile)
	if price_list:
		rows = frappe.get_all(
			"Item Price",
			filters={"item_code": ["in", codes], "price_list": price_list, "selling": 1},
			fields=[
				"item_code",
				"price_list_rate",
				"uom",
				"customer",
				"supplier",
				"batch_no",
				"valid_from",
				"valid_upto",
			],
			order_by="valid_from desc",
			limit_page_length=0,
		)
		for row in rows:
			if row.item_code in rates or flt(row.price_list_rate) <= 0:
				continue
			# The price of a carton, or the one agreed with one customer, was read as the dish's (30.12.2026)
			if row.item_code not in items or not _is_everyones(row, items[row.item_code].stock_uom):
				continue
			if not _is_in_force(row):
				continue
			rates[row.item_code] = flt(row.price_list_rate)
	for code, item in items.items():
		rates.setdefault(code, flt(item.standard_rate))
	return {code: rates.get(code, 0.0) for code in codes}


def keep_standard_rate(item_code, price) -> None:
	"""Give an item made with a price in the list the same standard rate, when it has none (the product screen and the lists beside it read that one)."""
	if flt(price) > 0 and flt(frappe.db.get_value("Item", item_code, "standard_rate")) <= 0:
		frappe.db.set_value("Item", item_code, "standard_rate", flt(price), update_modified=False)
