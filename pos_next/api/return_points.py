# //// Neoffice — added file (no upstream equivalent).
"""What a return gives back as loyalty points, said to the till before the cashier hands the money over (25.12.2026).

A sale of 60.00 paid by 10.00 in points and 50.00 in cash comes back in part: its part of the points, and the rest in money. The till gave
the whole price of the articles in cash, points being changed for money. The app that keeps the points writes their part on the credit note
and says it beforehand (hook `neo_return_given_otherwise`, neoffice_theme/loyalty/returns.py): the return window asks here, and offers the
rest. On a site where no app answers, everything goes back in money, as before.
"""

import json

import frappe
from frappe.utils import flt

from pos_next.api.cash_entry import require_document_till
from pos_next.return_discount import carry_the_discount_of_the_returned_sale


@frappe.whitelist()
def get_what_goes_back_as_points(invoice_name: str, items: str | list) -> dict:
	"""`items`: [{sales_invoice_item, qty}], what the cashier has chosen. Writes nothing."""
	require_document_till("Sales Invoice", invoice_name)
	answers = frappe.get_hooks("neo_return_given_otherwise")
	chosen = _quantities(items)
	if not answers or not chosen or not _was_paid_with_points(invoice_name):
		return {"amount": 0, "said": ""}
	note = _credit_note_of(invoice_name, chosen)
	parts = [part for path in answers for part in frappe.get_attr(path)(note) or []]
	return {
		"amount": flt(sum(flt(part["amount"]) for part in parts), 2),
		"said": ", ".join(part["said"] for part in parts),
	}


def points_that_paid(invoice) -> float:
	"""What the points paid of a sale, in the currency of the sale."""
	if not invoice.redeem_loyalty_points:
		return 0.0
	return flt(flt(invoice.loyalty_amount) / (flt(invoice.conversion_rate) or 1), 2)


def _was_paid_with_points(invoice_name) -> bool:
	paid = frappe.db.get_value("Sales Invoice", invoice_name, ["redeem_loyalty_points", "loyalty_amount"])
	return bool(paid and paid[0] and flt(paid[1]) > 0)


def _quantities(items) -> dict:
	rows = json.loads(items) if isinstance(items, str) else items
	found = {}
	for row in rows if isinstance(rows, list) else []:
		if isinstance(row, dict) and isinstance(row.get("sales_invoice_item"), str) and flt(row.get("qty")):
			line = row["sales_invoice_item"]
			found[line] = found.get(line, 0) + abs(flt(row["qty"]))
	return found


def _credit_note_of(invoice_name, chosen):
	"""The credit note the till would write, in memory: the lines chosen, their part of the sale's discount, no money yet."""
	from erpnext.accounts.doctype.sales_invoice.sales_invoice import make_sales_return

	note = make_sales_return(invoice_name)
	note.is_pos = 1  # as the return window sends it, whatever the sale was
	note.items = [row for row in note.items if chosen.get(row.sales_invoice_item)]
	for row in note.items:
		row.qty = -min(chosen[row.sales_invoice_item], abs(flt(row.qty)))
	note.payments = []
	carry_the_discount_of_the_returned_sale(note)
	note.run_method("calculate_taxes_and_totals")
	return note
