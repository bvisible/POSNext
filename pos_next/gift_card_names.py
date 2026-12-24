# //// Neoffice — added file (no upstream equivalent). The name of a gift card no longer says its code (24.12.2026).
"""A gift card is spent by its code, so the code is money. Its name is not: carts, orders, invoices and tickets say the card
by its name, and whoever reads them reads the name without any right on the cards.

Every maker of cards (the till, the shop, their import, the desk) wrote the whole code in the name. The rule stands here once,
at the birth of the card: the code in the name gives way to its last signs, as many as the shop shows, and a draw.
"""

import re

import frappe
from frappe.utils import cstr

from pos_next.api.gift_cards import generate_gift_card_code, is_gift_card
from pos_next.api.sales_invoice_hooks import resolve_coupon_document_name

NAME_LENGTH = 140


def get_code_end(code: str) -> str:
	"""Enough to tell two cards apart, never more than half of the code: an old shop's code can be four signs long."""
	return code[len(code) - min(4, len(code) // 2) :]


def replace_code(text: str | None, code: str | None, by: str) -> str | None:
	"""`text` with `by` where it says the code, None when it does not say it."""
	text, code = cstr(text), cstr(code).strip()
	said = re.compile(re.escape(code), re.IGNORECASE)
	return said.sub(lambda _match: by, text) if code and said.search(text) else None


def get_name_without_code(name: str | None, code: str | None) -> str | None:
	"""A name that no longer says the code, None when it does not say it."""
	end = f"{get_code_end(cstr(code).strip())} {frappe.generate_hash(length=6)}".strip()
	name = replace_code(cstr(name).strip(), code, end)
	return f"Gift Card {end}" if name and (name == end or len(name) > NAME_LENGTH) else name


def name_new_card(doc, method=None):
	"""`before_insert` of Coupon Code, which Frappe runs before it names the document. The code of a promotion is no secret: its
	name is left as it is."""
	if not is_gift_card(doc):
		return
	if not doc.coupon_code and doc.coupon_type != "Gift Card":
		# ERPNext would make the code of it out of the first letters of its name
		doc.coupon_code = generate_gift_card_code()
	# An import can give the name of the document itself
	for field in ("coupon_name", "name"):
		doc.set(field, get_name_without_code(doc.get(field), doc.coupon_code) or doc.get(field))


def name_card_on_invoice(doc, method=None):
	"""`validate` of Sales Invoice: the till posts the code the cashier typed, the invoice keeps the name of its card."""
	if doc.get("posa_coupon_code"):
		doc.posa_coupon_code = resolve_coupon_document_name(doc.posa_coupon_code)
