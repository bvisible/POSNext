# //// Neoffice — added file (no upstream equivalent).
"""What a return gives back to the gift card that paid the sale, said to the till before the cashier accepts it (29.12.2026, neoffice-maintenance#4340).

The card pays in the form of a discount: a sale it paid whole has a total of nothing and no payment, and the refund window took it for a sale put on
account. The window asks here what the card has back and what it then holds, counted by the code that writes it on the card when the return is booked
(pos_next/api/gift_cards.py). The code of the card is never said: whoever holds it can spend it.
"""

import frappe
from frappe.utils import flt

from pos_next.api import gift_cards
from pos_next.api.cash_entry import require_document_till
from pos_next.api.return_points import _credit_note_of, _quantities


@frappe.whitelist()
def get_what_goes_back_on_the_card(invoice_name: str, items: str | list) -> dict:
	"""`items`: [{sales_invoice_item, qty}], what the cashier has chosen. Writes nothing."""
	require_document_till("Sales Invoice", invoice_name)
	chosen = _quantities(items)
	sale = frappe.get_doc("Sales Invoice", invoice_name)
	card = gift_cards._card_that_paid(sale, for_update=False) if chosen else None
	if not card:
		return {"amount": 0, "holds": 0}
	holds = gift_cards._what_the_card_then_holds(card, _credit_note_of(invoice_name, chosen), sale)
	return {"amount": flt(holds - flt(card.gift_card_amount), 2), "holds": flt(holds, 2)}


def what_a_card_paid(invoice_name: str) -> dict | None:
	"""What a gift card paid of a sale, and what its earlier returns gave back to it; None when no card paid it."""
	sale = frappe.get_doc("Sales Invoice", invoice_name)
	card = gift_cards._card_that_paid(sale, for_update=False)
	gave = gift_cards._what_the_card_gave(sale) if card else 0
	if gave <= 0:
		return None
	notes = gift_cards._other_returns(frappe._dict(doctype=sale.doctype, name="", return_against=sale.name))
	return {"amount": flt(gave, 2), "given_back": flt(sum(gift_cards._given_by(note, sale) for note in notes), 2)}
