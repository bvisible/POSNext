# //// Neoffice — added file (no upstream equivalent). Ordering from the card (NeoResto, 22.12.2026, asked the same day: « pouvoir commander
# //// des recettes […] les lasagnes, les pâtes, les carottes, la viande hachée » and « tout ce qui se trouve sur la carte, le café, le thé, les
# //// infusions, les boissons »). The shopping list, its packagings and the rule of « add a dish » are the purchases' (lots B and E,
# //// `shopping.py`, `recipe_shopping.py`, `supply_catalogue.py`): nothing of them is redone here.
"""What the card of a restaurant can be ordered as, and the lines that ordering it puts on the shopping list.

The card is never poured into the list (a hundred lines nobody asked for): it is the CATALOGUE the person picks from. Each article of a card
orders in one of three ways, told in the answer as `how`:

- `supply`: the article is bought as it is sold (a coffee, a tea, a bottled beer). It has a packaging at a supplier, so the quantity asked is a
  number of packagings and the line goes on the list with the usual packaging, supplier and last price.
- `recipe`: the article is a dish that follows a recipe, or has its own list of ingredients. The quantity asked is a number of portions and
  the lines are the ingredients, as `recipe_shopping.plan_of` works them out (rounded UP to the packaging, what cannot be worked out is said
  and left off, never a quantity of ours).
- `none`: nothing says where it is bought. It is shown with the way to say so once (`set_supply`: a supplier, a packaging, a price when known).

`plan` WRITES NOTHING; `add` works the plan out again and writes it (never what a screen sent). The figure of what an article sold in the last
seven days is shown beside it so that the person knows what is moving; it never becomes a quantity.
"""

import json
import math

import frappe
from frappe import _
from frappe.utils import add_days, cint, flt, nowdate

from pos_next.restaurant import (
	dishes,
	permissions,
	recipe_shopping,
	recipes,
	shopping,
	spoken_list,
	supplies,
	supply_catalogue,
)
from pos_next.restaurant.mode import require_neoresto

CARD = "Restaurant Card"
LIST = shopping.DOCTYPE
MOST_ROWS = 300
SOLD_DAYS = 7
MOST_SUPPLIERS = 300
# What one packaging makes, and how many are asked at once: beyond, a digit was typed twice
MOST_IN_A_PACK = 100000
MOST_PACKS = 9999


def _rows(value) -> list[dict]:
	"""The rows asked, as a list of objects: `{item, qty}` for an article of the card, `{recipe, qty}` for a recipe of the restaurant."""
	if isinstance(value, str):
		try:
			value = json.loads(value)
		except ValueError:
			frappe.throw(_("The rows to order are not readable."))
	if not isinstance(value, list):
		frappe.throw(_("The rows to order are not readable."))
	if len(value) > MOST_ROWS:
		frappe.throw(_("At most {0} rows can be ordered at once.").format(MOST_ROWS))
	out = []
	for row in value:
		if not isinstance(row, dict):
			frappe.throw(_("The rows to order are not readable."))
		item, recipe = row.get("item"), row.get("recipe")
		if bool(item) == bool(recipe) or not isinstance(item or recipe, str):
			frappe.throw(_("Each row names an article or a recipe."))
		qty = flt(row.get("qty"))
		if qty <= 0:
			continue
		out.append({"item": item, "recipe": recipe, "qty": qty})
	return out


def _packs(qty: float, title: str) -> float:
	if qty > MOST_PACKS:
		frappe.throw(_("«{0}»: at most {1} packagings at once.").format(title, MOST_PACKS))
	return qty


def _portions(qty: float, title: str) -> float:
	if qty > recipes.MOST_PORTIONS:
		frappe.throw(
			_("«{0}»: say the number of portions (between 1 and {1}).").format(title, recipes.MOST_PORTIONS)
		)
	return qty


def _currency() -> str | None:
	company = frappe.defaults.get_user_default("Company") or frappe.db.get_single_value(
		"Global Defaults", "default_company"
	)
	if company and frappe.db.exists("Company", company):
		return frappe.get_cached_value("Company", company, "default_currency")
	return frappe.db.get_single_value("Global Defaults", "default_currency")


def _sold_lately(codes: list[str]) -> dict[str, float] | None:
	"""What the tills sold of each article in the last week, or None where this person may not read the sales."""
	if not codes or not frappe.has_permission("Sales Invoice", "read"):
		return None
	rows = frappe.db.sql(
		"""
		select line.item_code as item, sum(line.qty) as qty
		from `tabSales Invoice Item` line
		join `tabSales Invoice` invoice on invoice.name = line.parent
		where invoice.docstatus = 1 and invoice.is_pos = 1 and invoice.posting_date >= %(since)s
			and line.item_code in %(codes)s
		group by line.item_code
		""",
		{"since": add_days(nowdate(), -SOLD_DAYS), "codes": tuple(codes)},
		as_dict=True,
	)
	return {row.item: flt(row.qty) for row in rows if flt(row.qty) > 0}


def _facts_of(codes: list[str]) -> dict[str, dict]:
	"""For each article: its name, unit, packagings, and what it orders as (see the module's docstring)."""
	if not codes:
		return {}
	fields = ["name", "item_name", "item_group", "stock_uom", "is_sales_item", "supply_place"]
	has_recipe = frappe.get_meta("Item").has_field(recipes.ITEM_FIELD)
	if has_recipe:
		fields.append(recipes.ITEM_FIELD)
	items = frappe.get_all("Item", filters={"name": ["in", codes]}, fields=fields, limit_page_length=0)
	packs = {row["item"]: row["packs"] for row in supply_catalogue._with_packs(items)}
	own = set(
		frappe.get_all(
			dishes.DISH_DOCTYPE,
			filters={"parenttype": "Item", "parentfield": "dish_ingredients", "parent": ["in", codes]},
			pluck="parent",
		)
	)
	facts = {}
	for item in items:
		item_packs = [p for p in packs.get(item.name, []) if p.get("supplier")]
		recipe = item.get(recipes.ITEM_FIELD) if has_recipe else None
		if recipe or item.name in own:
			how = "recipe"
		elif item_packs:
			how = "supply"
		else:
			how = "none"
		pack = recipe_shopping._usual_pack(item_packs) if item_packs else None
		facts[item.name] = {
			"item": item.name,
			"item_name": item.item_name,
			"item_group": item.item_group,
			"stock_uom": item.stock_uom,
			"how": how,
			"recipe": recipe or None,
			"pack": {
				"supplier": pack["supplier"],
				"uom": pack["uom"],
				"content": pack["content"],
				"price": pack["price"],
			}
			if pack and how == "supply"
			else None,
		}
	return facts


def overview(card: str) -> dict:
	"""The articles of a card, by heading, each with how it orders, and the suppliers a packaging can be given from."""
	permissions.require(CARD, "read", card)
	permissions.require("Item", "read")
	require_neoresto()
	supply_catalogue.require_purchases()
	if not isinstance(card, str) or not frappe.db.exists(CARD, card):
		frappe.throw(_("There is no card named «{0}».").format(card), frappe.DoesNotExistError)
	doc = frappe.get_doc(CARD, card)
	ordered = sorted(doc.items, key=lambda row: (cint(row.sort_order), row.idx))
	codes = []
	for row in ordered:
		if row.item_type == "Item" and row.item and not cint(row.disabled) and row.item not in codes:
			codes.append(row.item)
	facts = _facts_of(codes)
	sold = _sold_lately(codes)
	sections, current = [], None
	for row in ordered:
		if cint(row.disabled):
			continue
		if row.item_type == "Category":
			current = {"label": row.label or "", "sub": bool(cint(row.is_subcategory)), "items": []}
			sections.append(current)
			continue
		if row.item_type != "Item" or row.item not in facts:
			continue
		if current is None:
			current = {"label": "", "sub": False, "items": []}
			sections.append(current)
		if any(entry["item"] == row.item for entry in current["items"]):
			continue
		current["items"].append({**facts[row.item], "sold": None if sold is None else sold.get(row.item, 0)})
	suppliers = []
	if frappe.has_permission("Supplier", "read"):
		suppliers = frappe.get_list(
			"Supplier",
			filters={"disabled": 0},
			fields=["name", "supplier_name"],
			order_by="supplier_name asc",
			limit_page_length=MOST_SUPPLIERS,
		)
	return {
		"card": doc.name,
		"card_name": doc.card_name or doc.name,
		"currency": _currency(),
		"sold_days": SOLD_DAYS,
		"sections": [section for section in sections if section["items"]],
		"suppliers": [{"name": s.name, "supplier_name": s.supplier_name or s.name} for s in suppliers],
		"can_order": permissions.can("manage_shopping"),
		# The three fiches of `set_supply` are the ERP's, and so are their rights: offered to whoever may write them all
		"can_set_supply": permissions.can("edit_items")
		and bool(suppliers)
		and bool(frappe.has_permission("UOM", "create")),
		"can_set_price": permissions.can("edit_prices"),
	}


def plan(rows) -> dict:
	"""The lines the shopping list would get for what is asked, and nothing written.

	Answers `lines` (each with its `line`, what `spoken_list.add` writes, and its `estimated` price), `groups` (the lines by supplier, with
	their total), `left_out` (what cannot be worked out, and why), `not_orderable` (the articles that say nowhere where they are bought) and the
	estimated total."""
	permissions.require(shopping.DOCTYPE, "write")
	permissions.require("Item", "read")
	require_neoresto()
	supply_catalogue.require_purchases()
	asked = _rows(rows)
	items = [row["item"] for row in asked if row["item"]]
	facts = _facts_of(items)
	lines, left_out, not_orderable, wanted = [], [], [], []
	for row in asked:
		if row["recipe"]:
			title = frappe.db.get_value(recipes.DOCTYPE, row["recipe"], "recipe_name")
			if not title:
				frappe.throw(
					_("There is no recipe named «{0}».").format(row["recipe"]), frappe.DoesNotExistError
				)
			found = {"kind": "recipe", "recipe": row["recipe"], "title": title, "dish": None}
			wanted.append((found, _portions(row["qty"], title)))
			continue
		fact = facts.get(row["item"])
		if not fact:
			frappe.throw(_("There is no article named «{0}».").format(row["item"]), frappe.DoesNotExistError)
		if fact["how"] == "recipe":
			# The dish is named by its code, never by its words: a dish may have the name of another one's recipe
			found = {
				"kind": "recipe" if fact["recipe"] else "dish",
				"recipe": fact["recipe"],
				"title": fact["item_name"],
				"dish": fact["item"],
			}
			wanted.append((found, _portions(row["qty"], fact["item_name"])))
		elif fact["how"] == "supply":
			pack = fact["pack"]
			price = pack["price"]
			_packs(row["qty"], fact["item_name"])
			lines.append(
				{
					"text": fact["item_name"],
					"qty": row["qty"],
					"unit": pack["uom"] or fact["stock_uom"],
					"item": fact["item"],
					"item_name": fact["item_name"],
					"pack": {"supplier": pack["supplier"], "uom": pack["uom"], "price": price},
					"from": [],
					"estimated": round(row["qty"] * price, 2) if price is not None else None,
					"line": {
						"item": fact["item"],
						"qty": row["qty"],
						"supplier": pack["supplier"],
						"uom": pack["uom"],
						"origin": "Manual",
					},
				}
			)
		else:
			not_orderable.append({"item": fact["item"], "item_name": fact["item_name"]})
	if wanted:
		worked = recipe_shopping.plan_of(wanted)
		lines.extend(worked["lines"])
		left_out.extend(worked["left_out"])
	total = round(sum(line["estimated"] for line in lines if line.get("estimated") is not None), 2)
	partial = any(line.get("estimated") is None for line in lines)
	return {
		"lines": lines,
		"groups": _groups(lines),
		"left_out": left_out,
		"not_orderable": not_orderable,
		"estimated_total": total if lines else None,
		"estimated_partial": partial,
		"currency": _currency(),
	}


def _groups(lines: list[dict]) -> list[dict]:
	"""The lines by supplier (the one of the packaging, else « nobody yet »), with what each supplier's lines come to and how it is ordered from."""
	by_supplier: dict[str, dict] = {}
	for line in lines:
		supplier = ((line.get("pack") or {}).get("supplier")) or ""
		group = by_supplier.setdefault(
			supplier, {"supplier": supplier, "lines": 0, "total": 0.0, "partial": False}
		)
		group["lines"] += 1
		if line.get("estimated") is None:
			group["partial"] = True
		else:
			group["total"] = round(group["total"] + line["estimated"], 2)
	out = []
	for supplier, group in by_supplier.items():
		group["supplier_name"] = (
			frappe.db.get_value("Supplier", supplier, "supplier_name") or supplier if supplier else ""
		)
		group["mode"] = shopping.order_mode_of(supplier) if supplier else None
		out.append(group)
	return sorted(out, key=lambda g: (g["supplier"] == "", g["supplier_name"].lower()))


def add(rows, list_name=None) -> dict:
	"""Put what is asked on the shopping list in progress (or the list named; one is made when there is none), as worked out here again."""
	permissions.require(shopping.DOCTYPE, "write")
	worked = plan(rows)
	if not worked["lines"]:
		frappe.throw(_("Nothing to put on the shopping list: say how much of what is needed."))
	if list_name is not None and not isinstance(list_name, str):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	written = spoken_list.add([line["line"] for line in worked["lines"]], list_name or None)
	return {
		**written,
		"estimated_total": worked["estimated_total"],
		"left_out": worked["left_out"],
		"not_orderable": worked["not_orderable"],
	}


def _number(value) -> float | None:
	"""A number as it was typed (« 25,50 »), or None for what is not one: read as 0, « abc » became a price of nothing."""
	try:
		number = float(str(value).strip().replace(",", "."))
	except ValueError:
		return None
	return number if math.isfinite(number) else None


def set_supply(item: str, supplier: str, pack_name: str, content, price=None) -> dict:
	"""Say once where an article of the card is bought: a packaging at a supplier (and its price, when known), and the article becomes one the
	restaurant buys (`is_restaurant_supply`), so that the purchases' catalogue lists it as well."""
	permissions.require("Item", "write", item)
	require_neoresto()
	supply_catalogue.require_purchases()
	content = _number(content)
	if content is None or not 0 < content <= MOST_IN_A_PACK:
		frappe.throw(_("Say how many one packaging makes, from 1 to {0}.").format(MOST_IN_A_PACK))
	if price is not None and str(price).strip() != "":
		price = _number(price)
		if price is None or price < 0:
			frappe.throw(_("The price is a number of zero or more."))
	written = supplies.add_supply_pack(item, supplier, pack_name, content, price, make_usual=1)
	if not cint(frappe.db.get_value("Item", item, "is_restaurant_supply")):
		frappe.db.set_value("Item", item, "is_restaurant_supply", 1, update_modified=False)
	return written
