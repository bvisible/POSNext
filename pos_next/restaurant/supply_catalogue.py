# //// Neoffice — added file (no upstream equivalent). The purchase catalogue of a restaurant, as the Achats screen reads it
# //// (NeoResto, purchases, lot A). Study: Obsidian `Neoffice/NeoResto/14-…` and `18-…`.
"""The articles a restaurant buys, with who sells them, in which packaging and at what price.

Nothing here is stored: it is read from the ERP's own fiches, in a handful of queries however many articles there are.
- the articles are the Items ticked « Restaurant Supply » (the owner's regular purchases), not disabled;
- a packaging is a row of the item's table of suppliers (`supply_uom`), worth `conversion_factor` of the item's stock unit;
- its price is the LAST PRICE PAID at that supplier (the last submitted purchase invoice line of that unit), else the
  catalogue price (the buying Item Price of that supplier and unit), else none: an owner who never types a price still
  has a catalogue, and an estimate that says on how many lines it rests (the Achats screen's total).
"""

from collections import Counter

import frappe
from frappe import _
from frappe.utils import flt
from frappe.utils.nestedset import get_descendants_of

from pos_next import article_search
from pos_next.restaurant import permissions
from pos_next.restaurant.mode import neoresto_active

# The former site key of the Achats screen, read by nothing since 15.12.2026 (N4): the purchases show wherever NeoResto runs.
# Named by the tests that prove a 0 left in a site's configuration changes nothing.
SITE_FLAG = "neoresto_purchases_active"


def purchases_active() -> bool:
	"""Whether the site shows the purchases of the restaurant: wherever NeoResto runs (no site key since 15.12.2026)."""
	return neoresto_active()


# The spoken shopping list reads an article as the list's own form does (maintenance#2605; no site key since 15.12.2026): a
# person who may SELECT the articles without reading them (a restaurant manager alone: the ERP's `Desk User` row of Item gives
# select to every desk account) is read the restaurant supplies by code, name and family, as Frappe gives them to a link field,
# with no packaging, supplier, price or stock; and the article that person confirms goes on the list as the form puts it, with
# no supplier and no price. Only the spoken list's calls do so: the Achats screen reads prices and asks for read.


def selects_only(item: str | None = None) -> bool:
	"""Whether the person may select the articles (or the article named, with its document rules) and may not read them.
	An article named by anything but its code is never one: the caller's own check (`item_packs`, read) refuses it."""
	if item is not None and not isinstance(item, str):
		return False
	return not frappe.has_permission("Item", "read", doc=item) and bool(
		frappe.has_permission("Item", "select", doc=item)
	)


def require_purchases() -> None:
	"""Refuse, with a short message, a call of the Achats screen where the site does not show the purchases."""
	if not purchases_active():
		frappe.throw(_("Purchases are not available"), frappe.PermissionError)


# What the screen may ask for: every article, what is sold as it is bought (« on the menu »), or what is only bought
SCOPES = {"menu": 1, "supplies": 0}
LIMIT = 300


def catalogue(search=None, supplier=None, item_group=None, scope=None, limit=LIMIT) -> dict:
	"""The restaurant's articles for the Achats screen: `rows`, the `families` and the `suppliers` to filter by, and `total`.

	`search` matches the name or the code; `supplier` keeps the articles that supplier sells; `item_group` keeps a family and
	the families under it; `scope` is `menu` (sold as bought), `supplies` (bought, never sold) or nothing (all).
	"""
	permissions.require("Item", "read")
	base = {"is_restaurant_supply": 1, "disabled": 0}
	filters = dict(base)
	if scope in SCOPES:
		filters["is_sales_item"] = SCOPES[scope]
	if item_group:
		filters["item_group"] = ["in", [item_group, *get_descendants_of("Item Group", item_group)]]
	# In every way the word is written (`pos_next/spellings.py`)
	names = article_search.names_holding(search, ("item_name", "name"))
	if supplier:
		sold = frappe.get_all(
			"Item Supplier", filters={"parenttype": "Item", "supplier": supplier}, pluck="parent"
		)
		names = sold if names is None else list(set(names) & set(sold))
	if names is not None:
		filters["name"] = ["in", names or [""]]
	items = _readable_items(
		filters,
		["name", "item_name", "item_group", "stock_uom", "is_sales_item", "supply_place"],
		min(int(limit or LIMIT), 1000),
	)
	rows = _with_packs(items)
	# the filters name the families and the suppliers of the articles this person reads, no others
	readable = {**base, "name": ["in", [row.name for row in _readable_items(base)] or [""]]}
	return {
		"rows": rows,
		"total": len(rows),
		"families": _facets("Item", "item_group", readable),
		"suppliers": _supplier_facets(readable),
	}


def _readable_items(filters, fields=("name",), limit=0) -> list:
	"""The articles of `filters` this person may read, by name. A role that reads the articles is bounded by the list
	itself (user permissions); without such a role, the right on the doctype says nothing of the next article, so each
	one is asked (maintenance#3565)."""
	rights = frappe.permissions.get_role_permissions(frappe.get_meta("Item"))
	by_role = bool(rights.get("read")) and not rights.get("if_owner", {}).get("read")
	items = frappe.get_list(
		"Item",
		filters=filters,
		fields=list(fields),
		order_by="item_name asc",
		limit_page_length=limit if by_role else 0,
	)
	if by_role:
		return items
	items = [item for item in items if frappe.has_permission("Item", "read", doc=item.name)]
	return items[:limit] if limit else items


def rows_for_the_spoken_list(limit=LIMIT) -> list[dict]:
	"""The articles the spoken list matches what was said against: the catalogue's rows, or, where the person may only select
	the articles, their code, name and family alone, as a link field gives them (maintenance#2605)."""
	if not selects_only():
		return catalogue(limit=limit)["rows"]
	items = frappe.get_list(
		"Item",
		filters={"is_restaurant_supply": 1, "disabled": 0},
		fields=["name", "item_name", "item_group"],
		order_by="item_name asc",
		limit_page_length=min(int(limit or LIMIT), 1000),
	)
	return [
		{
			"item": row.name,
			"item_name": row.item_name,
			"item_group": row.item_group,
			"packs": [],
			"by_select": True,
		}
		for row in items
	]


def packs_for_the_spoken_list(item: str) -> list[dict] | None:
	"""The packagings `add` picks from for an article the person confirmed: the catalogue's, or None where the person may only
	select this article (its line then goes on with no packaging, supplier or price, as the form puts it)."""
	if selects_only(item):
		return None
	return item_packs(item)


def item_packs(item: str) -> list[dict]:
	"""The packagings of ONE article, as the catalogue shows them: who sells it, in which unit, at what price (the shopping
	list reads them to pick a packaging and a supplier for a line)."""
	permissions.require("Item", "read", item)
	row = frappe.get_all(
		"Item",
		filters={"name": item},
		fields=["name", "item_name", "item_group", "stock_uom", "is_sales_item", "supply_place"],
	)
	return _with_packs(row)[0]["packs"] if row else []


def _facets(doctype, field, filters):
	# Counted here: Frappe 16 refuses a SQL function written as text in `fields`, and Frappe 15 refuses 16's form of it. The
	# database gives them in its own order, the one of the screen: a Counter keeps it.
	values = frappe.get_all(doctype, filters=filters, pluck=field, order_by=f"{field} asc", limit_page_length=0)
	return [{"name": value, "count": count} for value, count in Counter(values).items() if value]


def _supplier_facets(base):
	names = frappe.get_all("Item", filters=base, pluck="name")
	if not names:
		return []
	rows = frappe.get_all(
		"Item Supplier",
		filters={"parenttype": "Item", "parent": ["in", names]},
		fields=["supplier", "parent"],
		order_by="supplier asc",
		limit_page_length=0,
	)
	sold = Counter(supplier for supplier, _item in dict.fromkeys((row.supplier, row.parent) for row in rows))
	return [{"name": supplier, "count": count} for supplier, count in sold.items()]


def _with_packs(items) -> list[dict]:
	if not items:
		return []
	codes = [item.name for item in items]
	suppliers = frappe.get_all(
		"Item Supplier",
		filters={"parenttype": "Item", "parent": ["in", codes]},
		fields=["parent", "supplier", "supply_uom", "supplier_part_no"],
		order_by="parent asc, idx asc",
	)
	factors = {
		(row.parent, row.uom): flt(row.conversion_factor)
		for row in frappe.get_all(
			"UOM Conversion Detail",
			filters={"parenttype": "Item", "parent": ["in", codes]},
			fields=["parent", "uom", "conversion_factor"],
		)
	}
	catalogue_prices = {
		(row.item_code, row.supplier, row.uom): flt(row.price_list_rate)
		for row in frappe.get_all(
			"Item Price",
			filters={"item_code": ["in", codes], "buying": 1, "supplier": ["is", "set"]},
			fields=["item_code", "supplier", "uom", "price_list_rate"],
			order_by="valid_from asc, creation asc",
		)
	}
	paid = _last_paid(codes)
	usual = {
		row.parent: row.default_supplier
		for row in frappe.get_all(
			"Item Default",
			filters={"parenttype": "Item", "parent": ["in", codes], "default_supplier": ["is", "set"]},
			fields=["parent", "default_supplier"],
			order_by="idx desc",
		)
	}
	packs = {code: [] for code in codes}
	for row in suppliers:
		content = factors.get((row.parent, row.supply_uom)) if row.supply_uom else None
		last = paid.get((row.parent, row.supplier, row.supply_uom))
		catalogue_price = catalogue_prices.get((row.parent, row.supplier, row.supply_uom))
		price, source = (
			(last["rate"], "invoice")
			if last
			else (catalogue_price, "catalogue")
			if catalogue_price is not None
			else (None, None)
		)
		packs[row.parent].append(
			{
				"supplier": row.supplier,
				"uom": row.supply_uom,
				"content": content,
				"part_no": row.supplier_part_no,
				"price": price,
				"price_source": source,
				"paid_on": str(last["date"]) if last else None,
				"unit_price": round(price / content, 4) if price is not None and content else None,
				"usual": usual.get(row.parent) == row.supplier,
			}
		)
	return [
		{
			"item": item.name,
			"item_name": item.item_name,
			"item_group": item.item_group,
			"stock_uom": item.stock_uom,
			"sold": bool(item.is_sales_item),
			"place": item.supply_place,
			"packs": packs[item.name],
		}
		for item in items
	]


def _last_paid(codes) -> dict:
	"""{(item, supplier, unit): {rate, date}} from the last submitted purchase invoice line of each, in the company's money."""
	found = {}
	rows = frappe.db.sql(
		"""select line.item_code, invoice.supplier, line.uom, line.base_rate as rate, invoice.posting_date as date
		from `tabPurchase Invoice Item` line
		join `tabPurchase Invoice` invoice on invoice.name = line.parent
		where invoice.docstatus = 1 and invoice.is_return = 0 and line.item_code in %(codes)s
		order by invoice.posting_date desc, invoice.creation desc""",
		{"codes": tuple(codes)},
		as_dict=True,
	)
	for row in rows:
		found.setdefault((row.item_code, row.supplier, row.uom), {"rate": flt(row.rate), "date": row.date})
	return found
