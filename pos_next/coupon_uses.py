# //// Neoffice — added file (no upstream equivalent).
"""What a coupon owes to a sale made without the network, and to a sale taken back (29.12.2026).

A sale made in a cut has already happened: the customer paid the price the coupon made, and left. The till sends it with its code once the
network is back. Whatever became of the coupon meanwhile (used elsewhere, ended, deleted, kept for somebody else), the sale is booked at that
price, and what the shop has lost is said: to the till that sends it, and on the invoice for the office. Refused, it would stay on the device.

A coupon is given back by the return of the whole sale, as a gift card gets its money back: the customer paid nothing less in the end.
"""

from html import unescape

import frappe
from frappe import _
from frappe.utils import cint, flt, fmt_money

# The subject of the comment that says so on the sale
SAID = "about_its_coupon"


def name_it_on(invoice_doc, code: str) -> None:
	"""The coupon or the gift card of a sale made without the network, by its name, with none of the checks of a sale to come."""
	from pos_next.api.sales_invoice_hooks import resolve_coupon_document_name

	name = resolve_coupon_document_name(code)
	if not frappe.db.exists("Coupon Code", name):
		name = None
	invoice_doc.coupon_code = invoice_doc.posa_coupon_code = name


def say_it_is_gone(invoice_doc, code: str | None) -> None:
	"""A sale made without the network whose coupon was deleted meanwhile. Its code is not repeated: it may be the one of a gift card."""
	if code and not invoice_doc.get("coupon_code"):
		_say(invoice_doc, _("The coupon of this sale no longer exists. The sale keeps the price the customer paid."))


def say_what_is_wrong(invoice_doc, coupon) -> None:
	"""A sale made without the network with a coupon that had no use left, or that was kept for another customer."""
	if cint(coupon.maximum_use) and cint(coupon.used) >= cint(coupon.maximum_use):
		first = frappe.db.get_value(
			"Sales Invoice",
			{"coupon_code": coupon.name, "docstatus": 1, "is_return": 0, "name": ["!=", invoice_doc.name]},
			"name",
			order_by="creation desc",
		)
		_say(
			invoice_doc,
			_("The coupon {0} had already served elsewhere, on invoice {1}. This sale keeps the price the customer paid.").format(
				coupon.name, first
			)
			if first
			else _("The coupon {0} had already served elsewhere. This sale keeps the price the customer paid.").format(coupon.name),
		)
	elif coupon.customer and coupon.customer != invoice_doc.customer:
		_say(
			invoice_doc,
			_("The coupon {0} is kept for another customer. This sale keeps the price the customer paid.").format(coupon.name),
		)


def say_what_the_card_lacked(invoice_doc, held: float, asked: float) -> None:
	"""A sale made without the network with a gift card that was spent elsewhere meanwhile."""
	held, asked, missing = (
		fmt_money(amount, currency=invoice_doc.currency) for amount in (max(held, 0), asked, asked - max(held, 0))
	)
	_say(
		invoice_doc,
		_("The gift card of this sale held {0} instead of {1}: {2} could not be taken from it.").format(held, asked, missing),
	)


def _say(invoice_doc, why: str) -> None:
	frappe.get_doc(
		{
			"doctype": "Comment",
			"comment_type": "Comment",
			"reference_doctype": "Sales Invoice",
			"reference_name": invoice_doc.name,
			"subject": SAID,
			"content": why,
		}
	).insert(ignore_permissions=True)


def said_of(invoice: str) -> dict:
	"""What the till is told of the coupon of a sale it made without the network: `{"about_its_coupon": why}`, nothing for any other."""
	why = frappe.db.get_value(
		"Comment", {"reference_doctype": "Sales Invoice", "reference_name": invoice, "subject": SAID}, "content"
	)
	return {SAID: unescape(why)} if why else {}


def settle_a_return(credit_note, cancelled: bool = False) -> None:
	"""The return that completes the taking back of a sale gives its coupon back; cancelled, it takes it again."""
	from pos_next.api.gift_cards import is_gift_card
	from pos_next.api.sales_invoice_hooks import uses_the_coupon_up

	sale = credit_note.get("return_against")
	name = sale and frappe.db.get_value("Sales Invoice", sale, "coupon_code")
	if not name:
		return
	# The row first: of two returns of the sale at the same moment, the second reads what the first has taken back
	coupon = frappe.db.get_value(
		"Coupon Code", name, ["coupon_type", "pos_next_gift_card", "used"], as_dict=True, for_update=True
	)
	# A gift card has its money back from its own hook (gift_cards._process_gift_card_return)
	if not coupon or is_gift_card(coupon):
		return
	sold = frappe.get_doc("Sales Invoice", sale)
	if uses_the_coupon_up(sold) and _completes_the_return(sold, credit_note.name):
		frappe.db.set_value("Coupon Code", name, "used", max(cint(coupon.used) + (1 if cancelled else -1), 0))


def _completes_the_return(sale, credit_note: str) -> bool:
	"""Whether the sale is whole back with this return, and was not without it."""
	from pos_next.api.invoices import _tip_settings_of

	tip = _tip_settings_of(sale).get("tip_item")
	# What was given with the sale, and the tip, may stay with the customer: the lines that cost something are the sale
	sold = [row for row in sale.items if flt(row.amount) and row.item_code != tip] or sale.items
	back = [row for row in _rows_back(sale.name, credit_note) if row.item_code != tip]
	return _is_whole(sold, back) and not _is_whole(sold, [row for row in back if row.parent != credit_note])


def _rows_back(sale: str, credit_note: str) -> list:
	"""The lines of this return, being cancelled or not, and of the others, those booked while it waited for its turn included."""
	from pos_next.api.invoices import _read_committed

	note, line = frappe.qb.DocType("Sales Invoice"), frappe.qb.DocType("Sales Invoice Item")
	query = (
		frappe.qb.from_(line)
		.join(note)
		.on(line.parent == note.name)
		.select(line.name, line.parent, line.item_code, line.sales_invoice_item, line.stock_qty, line.net_amount)
		.where((note.return_against == sale) & (note.is_return == 1) & ((note.docstatus == 1) | (note.name == credit_note)))
	)
	rows = {row.name: row for row in (_read_committed(query) if frappe.db.db_type == "mariadb" else [])}
	return list({**rows, **{row.name: row for row in query.run(as_dict=True)}}.values())


def _is_whole(sold: list, back: list) -> bool:
	"""Each line sold has come back, by its own name, or by its article on a credit note written by hand, and for what it cost."""
	# A gesture on the price has every article on its credit note and leaves the sale as it is; the centimes lost by rounding are not one
	if abs(sum(flt(row.net_amount) for row in back)) < 0.99 * sum(flt(row.net_amount) for row in sold):
		return False
	of_the_sale = {row.name for row in sold}
	named, loose = {}, {}
	for row in back:
		kept, key = (named, row.sales_invoice_item) if row.sales_invoice_item in of_the_sale else (loose, row.item_code)
		if kept is named or not row.sales_invoice_item:
			kept[key] = kept.get(key, 0) + abs(flt(row.stock_qty))
	for row in sold:
		missing = abs(flt(row.stock_qty)) - named.get(row.name, 0)
		if missing > 0:
			loose[row.item_code] = loose.get(row.item_code, 0) - missing
	return all(left > -0.0001 for left in loose.values())
