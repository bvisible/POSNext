# //// Neoffice — added file (no upstream equivalent).
"""A sale prepared before its payment is collected once, and the second till is told in words (28.12.2026).

The appointment of a salon and the cart of a customer's phone exist as drafts before anybody pays them, and two tills may hold one at the same moment. The second till saved a sale that was
submitted already: the document refused it in its own technical words, after a card had been charged. It asks first now (`pos_next.api.invoices.sale_to_collect`), and is refused here when a
colleague was faster.
"""

from html import unescape

import frappe
from frappe import _
from frappe.utils import format_time, formatdate, get_fullname, getdate, nowdate


class SaleAlreadyCollectedError(frappe.ValidationError):
	pass


def state_of(name: str, lock: bool = False) -> dict:
	"""Where a prepared sale stands: `{"state": "open", "paid_amount"}`, or `collected`, `cancelled`, `gone` with `why`, a sentence for the cashier."""
	row = frappe.db.get_value(
		"Sales Invoice",
		name,
		["docstatus", "paid_amount", "posting_date", "posting_time", "posa_pos_opening_shift"],
		as_dict=True,
		for_update=lock,
	)
	if not row:
		return {
			"state": "gone",
			"why": _("This sale no longer exists: it was cancelled or made again meanwhile."),
		}
	if row.docstatus == 2:
		return {
			"state": "cancelled",
			"why": _("This sale was collected, then cancelled: invoice {0}.").format(name),
		}
	if row.docstatus == 1:
		return {"state": "collected", "why": _said_of(name, row)}
	return {"state": "open", "paid_amount": row.paid_amount or 0}


def refuse_what_is_collected(name: str) -> None:
	"""A sale that is saved for its payment must still be a draft: held for the save that follows."""
	stands = state_of(name, lock=True)
	if stands["state"] in ("collected", "cancelled"):
		_refuse(stands["why"])


def refuse_what_a_colleague_collected(invoice_doc) -> None:
	"""A submitted sale sent again by the till that made it is answered as it was; sent by somebody else it is a second payment of the same sale."""
	seller = _seller_of(invoice_doc.get("posa_pos_opening_shift"))
	if seller and seller != frappe.session.user:
		_refuse(_said_of(invoice_doc.name, invoice_doc))


# The subject of the comment that says so on the second sale
TWICE = "collected_twice"


def note_a_second_sale(invoice: str, first: str) -> None:
	"""A till without the network collected an appointment a colleague had collected meanwhile (29.12.2026). The money was taken, so the sale is booked: its invoice says that the customer has
	paid twice and how to give it back, and the till that made it is told (`second_sale`).
	"""
	frappe.get_doc(
		{
			"doctype": "Comment",
			"comment_type": "Comment",
			"reference_doctype": "Sales Invoice",
			"reference_name": invoice,
			"subject": TWICE,
			"content": _(
				"This appointment had already been collected: invoice {0}. To give the money back, make a return of invoice {1}."
			).format(first, invoice),
		}
	).insert(ignore_permissions=True)


def second_sale(invoice: str) -> dict:
	"""What the till is told of a sale of its own that was the second one of an appointment: `{"collected_before": why}`, nothing for any other."""
	why = frappe.db.get_value(
		"Comment",
		{"reference_doctype": "Sales Invoice", "reference_name": invoice, "subject": TWICE},
		"content",
	)
	return {"collected_before": unescape(why)} if why else {}


def _refuse(why: str) -> None:
	frappe.throw(why, exc=SaleAlreadyCollectedError, title=_("Sale already collected"))


def _seller_of(shift) -> str | None:
	return frappe.db.get_value("POS Opening Shift", shift, "user") if shift else None


def _said_of(name: str, row) -> str:
	hour = format_time(row.posting_time, "HH:mm")
	when = (
		hour if getdate(row.posting_date) == getdate(nowdate()) else f"{formatdate(row.posting_date)} {hour}"
	)
	seller = _seller_of(row.posa_pos_opening_shift)
	if seller:
		return _("This sale was already collected by {0} ({1}): invoice {2}.").format(
			get_fullname(seller), when, name
		)
	return _("This sale was already collected ({0}): invoice {1}.").format(when, name)
