# //// Neoffice — added file (no upstream equivalent). What the closing of a till says of its tickets and of the tips in
# //// them (asked on 13.12.2026: « le ticket moyen », « les pourboires […] par personne connectée, comme pour le reste »).
"""The average ticket of a shift, and the tips it holds.

A tip is not takings: the till books it as a line of the TIP item on the sale (transit account), so it sits in the sale's total,
in the expected amount of the mode it was paid with, and in the grand total of the closing, with nothing to tell it from a sale.
The cashier counting a drawer then cannot tell how much of it is tips to hand out, and an average ticket taken on the grand total
would be raised by them. The records that say whose a tip is (`Restaurant Tip`, one per sale and per person it is for) are the
source here: the closing's total of tips, the part of each mode, and the part of each person.

The average ticket is the takings (the sales of the shift, returns left out, tips left out) divided by the number of those
sales. A shift with no sale has an average of 0.
"""

import frappe
from frappe import _
from frappe.utils import cint, flt, get_fullname

CANCELLED = "Cancelled"


def _tip_records(invoice_names, *, listed_for_the_reader=False, more_fields=()):
	"""The tip records of some sales, the cancelled ones left out.

	`listed_for_the_reader` reads them the way the reader may see them (a till set to « each their own share » narrows the list down,
	pos_next.till_tips.tips_query_conditions); the totals are read whole: a shift's takings are the shift's, whoever the tip is for.
	"""
	names = [name for name in invoice_names if name]
	if not names or not frappe.db.table_exists("Restaurant Tip"):
		return []
	read = frappe.get_list if listed_for_the_reader else frappe.get_all
	return read(
		"Restaurant Tip",
		filters={"sales_invoice": ["in", names], "status": ["!=", CANCELLED]},
		fields=[
			"sales_invoice",
			"amount",
			"payment_method",
			"server",
			"sales_person",
			"employee",
			"common_pot",
			*more_fields,
		],
		limit_page_length=0,
	)


def _who(tip) -> str:
	"""The label a tip is listed under: the pot, the person of the sale, the employee, else the user who rang it up."""
	if cint(tip.get("common_pot")):
		return _("Common pot")
	if tip.get("sales_person"):
		return tip.get("sales_person")
	if tip.get("employee"):
		return frappe.db.get_value("Employee", tip.get("employee"), "employee_name") or tip.get("employee")
	return get_fullname(tip.get("server")) if tip.get("server") else ""


def _cash_modes(modes) -> set[str]:
	"""Those of the modes that are cash: a tip paid with one is in the drawer, any other reached the bank (22.12.2026)."""
	named = [mode for mode in modes if mode]
	cash = set(
		frappe.get_all("Mode of Payment", filters={"name": ["in", named], "type": "Cash"}, pluck="name")
		if named
		else []
	)
	# What the till writes on the tip of a sale that has no payment line (api/invoices.py, _add_tip_to_invoice)
	return cash | {"Cash"}


def figures_of(transactions, paid_closing=None) -> frappe._dict:
	"""The tickets, the average ticket and the tips of the transactions of a closing (child rows or dicts with `sales_invoice`,
	`grand_total` and `is_return`).

	`tips_by_mode` maps a mode of payment to the tips paid with it; `tips_in_cash` is the part of them the drawer holds;
	`tips_by_person` lists who they are for (`amount`, and `in_cash` for the part in the drawer), in the order of the largest first.
	`paid_closing` is the closing that handed tips out: each person's line then says how much of theirs it paid (`paid`), whatever was
	paid since from elsewhere, so that a Z printed again says what it said the first time.
	"""
	rows = list(transactions or [])
	sales = [row for row in rows if not cint(row.get("is_return"))]
	sale_names = {row.get("sales_invoice") for row in sales if row.get("sales_invoice")}

	every_tip = _tip_records({row.get("sales_invoice") for row in rows})
	tips_total = sum(flt(tip.amount) for tip in every_tip)
	tips_by_mode: dict[str, float] = {}
	for tip in every_tip:
		mode = tip.payment_method or ""
		tips_by_mode[mode] = flt(tips_by_mode.get(mode, 0) + flt(tip.amount), 2)

	cash_modes = _cash_modes(tips_by_mode)
	by_person: dict[str, float] = {}
	in_cash: dict[str, float] = {}
	paid: dict[str, float] = {}
	for tip in _tip_records(
		{row.get("sales_invoice") for row in rows},
		listed_for_the_reader=True,
		more_fields=("paid_closing",) if paid_closing else (),
	):
		who = _who(tip)
		by_person[who] = flt(by_person.get(who, 0) + flt(tip.amount), 2)
		if tip.payment_method in cash_modes:
			in_cash[who] = flt(in_cash.get(who, 0) + flt(tip.amount), 2)
		if paid_closing and tip.paid_closing == paid_closing:
			paid[who] = flt(paid.get(who, 0) + flt(tip.amount), 2)

	tips_of_sales = sum(flt(tip.amount) for tip in every_tip if tip.sales_invoice in sale_names)
	takings = sum(flt(row.get("grand_total")) for row in sales) - tips_of_sales
	return frappe._dict(
		tickets=len(sales),
		average_ticket=flt(takings / len(sales), 2) if sales else 0.0,
		tips_total=flt(tips_total, 2),
		tips_by_mode=tips_by_mode,
		tips_in_cash=flt(sum(amount for mode, amount in tips_by_mode.items() if mode in cash_modes), 2),
		tips_by_person=[
			{"person": who, "amount": amount, "in_cash": in_cash.get(who, 0.0), "paid": paid.get(who, 0.0)}
			for who, amount in sorted(by_person.items(), key=lambda item: (-item[1], item[0]))
		],
	)


def get_closing_figures(doc) -> frappe._dict:
	"""The figures of a POS Closing Shift (a document or its name), for its printed report (a Jinja method)."""
	if isinstance(doc, str):
		doc = frappe.get_doc("POS Closing Shift", doc)
	return figures_of(doc.get("pos_transactions") or [], doc.name if tips_paid(doc) else None)


def tips_paid(doc) -> float:
	"""The tips a closing handed out from its drawer, before its Z (22.12.2026)."""
	return flt(flt(doc.get("tips_paid_cash")) + flt(doc.get("tips_paid_other")), 2)
