# //// Neoffice — added file (no upstream equivalent). From the shopping list to the order a supplier receives (NeoResto purchases, lot D,
# //// 22.12.2026, asked the same day: « pouvoir commander »). Study: Obsidian `Neoffice/NeoResto/14-…` (the three ways to order).
"""The order a restaurant places with one supplier, from what its shopping list holds for him.

Two ways to order: by e-mail (the ERP's Purchase Order, sent from its own form) and by phone (the same order, and its text to read out or
to send). What is bought on site is no order: it stays a list to tick. The document is ERPNext's own Purchase Order, made as a DRAFT under
the user's rights: he checks it, submits it and sends it; nothing leaves the restaurant from here.

- a line of the list becomes a line of the order, in its packaging, with the last known price (in the company's money: the order of a supplier
  who bills in another currency is in his, and carries no price of ours);
- a free line (« 3 rolls of gift wrap ») has no article, which a Purchase Order asks for on every line: they go together on the site's default
  article (the one of the scanned invoices), as its description; where the site has none, they are said and left to the text;
- the lines ordered say so and name their order; an order that is deleted or cancelled gives them back to the list.
"""

import frappe
from frappe import _
from frappe.utils import flt, formatdate, getdate, nowdate

from pos_next.restaurant import permissions, shopping, supply_catalogue
from pos_next.restaurant.mode import require_neoresto

ORDER = "Purchase Order"
LINE = "Restaurant Shopping List Line"
WAYS = ("Email", "Phone")
OPEN_STATES = ("To order", "To buy")


def _open_lines(doc, supplier: str) -> list:
	"""What the list still has to order from a supplier: neither ordered, nor bought, nor put aside."""
	return [
		line
		for line in doc.lines
		if line.supplier == supplier and line.line_state in OPEN_STATES and not line.purchase_order
	]


def _read(list_name: str, supplier: str):
	doc = shopping._list(list_name)
	if not isinstance(supplier, str) or not frappe.db.exists("Supplier", supplier):
		frappe.throw(_("The supplier {0} does not exist.").format(supplier or ""), frappe.DoesNotExistError)
	return doc, _open_lines(doc, supplier)


def _amount(value) -> str:
	return f"{flt(value):g}"


def _quantity(line) -> str:
	"""How much of a line, in words: a packaging is counted (two cases of 24), a unit of the article is a measure (3 Kg)."""
	unit = (line.uom if line.item else line.unit_text) or ""
	packaging = line.item and unit and unit != frappe.get_cached_value("Item", line.item, "stock_uom")
	return " ".join(part for part in (_amount(line.qty), "\u00d7" if packaging else "", unit) if part)


def _line_text(line) -> str:
	return f"{_quantity(line)} {line.item_name or line.free_text}"


def _text(lines, company: str, delivery_date) -> str:
	"""The order as it is read out on the phone, or sent as a message."""
	head = (
		_("Order of {0}, for delivery on {1}:").format(company, formatdate(delivery_date))
		if delivery_date
		else _("Order of {0}:").format(company)
	)
	return "\n".join([head, *(f"- {_line_text(line)}" for line in lines)])


def sheet(list_name: str, supplier: str, delivery_date=None) -> dict:
	"""What the window shows before an order is made: its lines, its text, and how this supplier is ordered from."""
	permissions.require(shopping.DOCTYPE, "write", list_name)
	require_neoresto()
	supply_catalogue.require_purchases()
	doc, lines = _read(list_name, supplier)
	details = frappe.db.get_value(
		"Supplier",
		supplier,
		["supplier_name", "order_mode", "order_email", "usual_delivery", "email_id", "mobile_no"],
		as_dict=True,
	)
	return {
		"supplier": supplier,
		"supplier_name": details.supplier_name or supplier,
		"mode": details.order_mode if details.order_mode in WAYS else None,
		"email": details.order_email or details.email_id or None,
		"phone": details.mobile_no or None,
		"delivery": details.usual_delivery or None,
		"lines": [
			{
				"label": line.item_name or line.free_text,
				"quantity": _quantity(line),
				"amount": round(flt(line.qty) * flt(line.estimated_rate), 2)
				if flt(line.estimated_rate)
				else None,
				"free": not line.item,
			}
			for line in lines
		],
		"text": _text(lines, doc.company, delivery_date),
		"can_order": bool(frappe.has_permission(ORDER, "create")),
		# How he is ordered from is kept by whoever makes the order and may write the supplier (see _remember)
		"can_remember": bool(
			frappe.has_permission(ORDER, "create") and frappe.has_permission("Supplier", "write", supplier)
		),
	}


def make(list_name: str, supplier: str, delivery_date, mode: str, email: str | None = None) -> dict:
	"""Make the draft order of a supplier from the list's lines, which then say they are ordered; answers its name."""
	permissions.require(shopping.DOCTYPE, "write", list_name)
	permissions.require(ORDER, "create")
	require_neoresto()
	supply_catalogue.require_purchases()
	if mode not in WAYS:
		frappe.throw(_("Say whether the order goes by e-mail or by phone."))
	if not delivery_date or getdate(delivery_date) < getdate(nowdate()):
		frappe.throw(_("The delivery date is today or later."))
	email = (email or "").strip()
	if mode == "Email":
		frappe.utils.validate_email_address(email, throw=True)
	doc, lines = _read(list_name, supplier)
	if not lines:
		frappe.throw(_("The list has nothing left to order from {0}.").format(supplier))
	articles = [line for line in lines if line.item]
	free = [line for line in lines if not line.item]
	carrier = _default_item(supplier, doc.company) if free else None
	if not articles and not carrier:
		frappe.throw(_("Only free lines are left, and an order needs an article: order them with the text."))
	order = _order(doc, supplier, getdate(delivery_date), articles, free if carrier else [], carrier)
	if mode == "Email":
		order.contact_email = email
	order.insert()
	ordered = articles + (free if carrier else [])
	for line in ordered:
		line.purchase_order = order.name
		line.line_state = "Ordered"
	doc.save()
	_remember(supplier, mode, email)
	return {
		"order": order.name,
		"lines": len(ordered),
		"left": [line.free_text for line in free] if not carrier else [],
	}


def mark_ordered(list_name: str, supplier: str) -> int:
	"""The order was placed outside of the ERP (whoever makes no Purchase Order): the lines say it, and nothing else is written."""
	permissions.require(shopping.DOCTYPE, "write", list_name)
	require_neoresto()
	supply_catalogue.require_purchases()
	doc, lines = _read(list_name, supplier)
	for line in lines:
		line.line_state = "Ordered"
	if lines:
		doc.save()
	return len(lines)


def _order(doc, supplier: str, delivery_date, articles: list, free: list, carrier: str | None):
	currency = frappe.get_cached_value("Company", doc.company, "default_currency")
	# The list's prices are in the company's money: they are no price for a supplier who bills in another
	theirs = frappe.db.get_value("Supplier", supplier, "default_currency") or currency
	ours = theirs == currency
	order = frappe.new_doc(ORDER)
	order.update(
		{
			"supplier": supplier,
			"company": doc.company,
			"transaction_date": nowdate(),
			"schedule_date": delivery_date,
			"currency": theirs,
			# A new document comes with the rate of the company's own money: the ERP looks up the one of theirs
			"conversion_rate": 1 if ours else None,
		}
	)
	common = {"schedule_date": delivery_date}
	if doc.cost_center:
		common["cost_center"] = doc.cost_center
	for line in articles:
		row = {"item_code": line.item, "qty": flt(line.qty), "uom": line.uom, **common}
		if ours and flt(line.estimated_rate) > 0:
			row.update({"rate": flt(line.estimated_rate), "price_list_rate": flt(line.estimated_rate)})
		order.append("items", row)
	if free:
		order.append(
			"items",
			{
				"item_code": carrier,
				"qty": 1,
				"description": "<br>".join(frappe.utils.escape_html(_line_text(line)) for line in free),
				**common,
			},
		)
	order.set_missing_values()
	if not ours and order.price_list_currency != theirs:
		# Read from our price list and converted, a price of the catalogue would pass for the supplier's
		for row in order.items:
			row.rate = row.price_list_rate = 0
	_give_a_warehouse(order)
	return order


def _give_a_warehouse(order) -> None:
	"""An article that is kept in stock is refused without a warehouse: one that names none is received where the company's till sells from."""
	missing = [row for row in order.items if not row.warehouse]
	stocked = set(
		frappe.get_all(
			"Item",
			filters={"name": ["in", [row.item_code for row in missing] or [""]], "is_stock_item": 1},
			pluck="name",
		)
	)
	if not stocked:
		return
	warehouse = frappe.db.get_value(
		"POS Profile", {"company": order.company, "disabled": 0, "warehouse": ["is", "set"]}, "warehouse"
	)
	for row in missing:
		if row.item_code in stocked:
			row.warehouse = warehouse


def _default_item(supplier: str, company: str) -> str | None:
	"""The article a line without one is written on: the site's own choice for the scanned invoices (the supplier's, the company's, the
	setting's), read where the site has those fields."""
	choices = (("Supplier", supplier, "product_default"), ("Company", company, "default_expense_item"))
	for doctype, name, field in choices:
		if frappe.get_meta(doctype).has_field(field):
			item = frappe.db.get_value(doctype, name, field)
			if item and frappe.db.exists("Item", {"name": item, "disabled": 0}):
				return item
	if frappe.db.exists("DocType", "ERPNextSwiss Settings"):
		item = frappe.db.get_single_value("ERPNextSwiss Settings", "scanning_default_item")
		if item and frappe.db.exists("Item", {"name": item, "disabled": 0}):
			return item
	return None


def _remember(supplier: str, mode: str, email: str) -> None:
	"""How this supplier is ordered from is said once: the next list starts from it, where the person may write the supplier."""
	if not frappe.has_permission("Supplier", "write", supplier):
		return
	values = {"order_mode": mode}
	if mode == "Email":
		values["order_email"] = email
	frappe.db.set_value("Supplier", supplier, values)


def give_the_lines_back(order, method=None) -> None:
	"""An order that is deleted or cancelled is no longer placed: the lines it was made from go back to the list (hooks.py). It runs before
	Frappe looks for what still names the order, which would otherwise refuse to delete it."""
	lines = frappe.get_all(
		LINE, filters={"purchase_order": order.name}, fields=["name", "parent", "supplier", "line_state"]
	)
	for line in lines:
		values = {"purchase_order": None}
		if line.line_state == "Ordered":
			values["line_state"] = shopping.starting_state(line.supplier)
		frappe.db.set_value(LINE, line.name, values, update_modified=False)
	for name in {line.parent for line in lines}:
		frappe.get_doc(shopping.DOCTYPE, name).notify_update()
