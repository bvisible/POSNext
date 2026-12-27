# //// Neoffice — added file (no upstream equivalent). The till's « Max Discount Percentage Allowed » holds the discount a cashier types on a line (product owner, 27.12.2026).
# //// Upstream refuses it in the middle of a layer we did not take: its server works every price out again from the price list (`_check_paid_row_discounts`), and would refuse a
# //// restaurant's card, a takeaway price or a package. The measure of the discount and the words of the refusal are upstream's (`_manual_discount_problem`, develop 74d22c81);
# //// what is ours is how a line says that nobody typed its discount. To remove the day upstream's layer is taken.
"""The largest discount a cashier may type on a line of the till, checked by the server when it saves the sale.

0 is no limit. The reduction measured is the whole of it, from the list price of the line to its rate: a price lowered by hand and a discount on top count together. The screen
refuses the same thing in the window of the line and before the payment window opens (POS/src/utils/lineBeyondTheLimit.js), before any money is taken.

The limit is about what the cashier types. A line that names what gave its discount is left alone; so is a return, and a line of a stored order that had that discount already.
"""

import math

import frappe
from frappe import _
from frappe.utils import cint, flt, fmt_money

from pos_next.utils import log_error_without_telemetry

LIMIT = "max_discount_allowed"
# The source the till's window writes on a line whose discount was typed (EditItemDialog.vue)
TYPED = "manual_discount"
# Upstream's title for the same note
UNEXPLAINED_DISCOUNT_LOG_TITLE = "Unexplained discount"


def is_given_by_the_house(row) -> bool:
	"""Whether a line names what gave its discount: an offer, a coupon, « Offered », a package, a free line, or a source of the till's other than the hand."""
	from erpnext.accounts.doctype.pricing_rule.utils import get_applied_pricing_rules

	return bool(
		cint(row.get("is_free_item"))
		or cint(row.get("posa_is_offered"))
		or row.get("customer_package")
		or row.get("posnext_coupon_code")
		or get_applied_pricing_rules(row.get("pricing_rules"))
		or (row.get("discount_source") or TYPED) != TYPED
	)


def _problem(row, list_price, unexplained, tolerance, limit) -> str | None:
	"""Why a cashier may not take ``unexplained`` (per unit) off ``list_price``, or None: the last part of upstream's ``_manual_discount_problem``.

	Its first part (a line discounted at a till whose cashiers may not, a price changed at one whose cashiers may not) is not here: the window of the line keeps to these two rights.
	"""
	taken = flt(unexplained / list_price * 100, 2)
	# The lowest rate the limit allows, at the rate's own precision: the maximum typed
	# exactly and rounded to the cent (50% of 20.01 is 10.00) is never over it.
	precision = -round(math.log10(tolerance)) if tolerance > 0 else 2
	lowest = flt(list_price * (1 - limit / 100), precision)
	if limit > 0 and flt(lowest - (list_price - unexplained), precision + 2) > tolerance:
		return _(
			"Row {0}: item {1} is reduced from {2} to {3} ({4}%), above the maximum allowed discount of {5}%."
		).format(
			row.idx,
			row.get("item_name") or row.item_code,
			fmt_money(list_price, precision),
			fmt_money(list_price - unexplained, precision),
			f"{taken:g}",
			f"{limit:g}",
		)
	return None


def _reductions_of_the_stored_lines(invoice_doc) -> dict:
	"""The largest part of its list price each article had lost in the draft as it is stored, before this save: ``{item_code: 0.5}``."""
	if not invoice_doc.get("name"):
		return {}
	reductions = {}
	for row in frappe.get_all(
		f"{invoice_doc.doctype} Item",
		filters={"parent": invoice_doc.name, "price_list_rate": [">", 0]},
		fields=["item_code", "price_list_rate", "rate"],
	):
		lost = 1 - flt(row.rate) / flt(row.price_list_rate)
		reductions[row.item_code] = max(lost, reductions.get(row.item_code, 0))
	return reductions


def hold(invoice_doc, rows, pos_profile) -> list[str]:
	"""Refuses a line of ``rows`` (those no offer, coupon… explains) reduced beyond the limit of the till. Gives what was kept beyond it, for ``say_what_was_kept``.

	Kept, and said:

	- a sale the device made without the network: it is paid, and refusing it would lose it;
	- a line the till says nobody typed the discount of, and that names nothing: a sale of the queue taken up again after its offer ended.

	Kept in silence: a line whose article the stored draft already had at that reduction, an order opened before the limit was set or lowered.
	"""
	if invoice_doc.get("is_return"):
		return []
	below = []
	for row in rows:
		list_price = flt(row.get("price_list_rate"))
		# The shop's share of the line is the shop's (pos_next/shop_discounts.py): the rest is what was typed
		unexplained = flt(list_price - flt(row.get("custom_code_discount")) - flt(row.rate), 6)
		if list_price > 0 and flt(row.qty) > 0 and unexplained > 0:
			below.append((row, list_price, unexplained))
	limit = below and flt(frappe.db.get_value("POS Settings", {"pos_profile": pos_profile}, LIMIT))
	if not limit or limit <= 0:
		return []

	kept, stored = [], None
	for row, list_price, unexplained in below:
		precision = row.precision("rate")
		tolerance = 10 ** -cint(2 if precision is None else precision)
		problem = _problem(row, list_price, unexplained, tolerance, limit)
		if not problem:
			continue
		if stored is None:
			stored = _reductions_of_the_stored_lines(invoice_doc)
		if stored.get(row.item_code, 0) * list_price + tolerance >= unexplained:
			continue
		# A till that says nothing at all of the source (a page opened before the update) is held as if it said « typed »
		typed = row.get("discount_source") in (None, TYPED)
		if typed and not invoice_doc.flags.pos_offline_sync:
			frappe.throw(problem)
		kept.append(problem)
	return kept


def say_what_was_kept(invoice_doc, kept) -> None:
	"""One line in the Error Log for the sale whose discounts were kept beyond the limit: what a manager looks up."""
	if kept:
		log_error_without_telemetry(
			UNEXPLAINED_DISCOUNT_LOG_TITLE, "\n".join([f"{invoice_doc.doctype} {invoice_doc.name}", *kept])
		)
