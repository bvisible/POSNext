# //// Neoffice — added file (no upstream equivalent). What a till and a pad say once their session is closed (validated on 28.12.2026: « on reste sur la clôture »). The till
# //// opened the window of the next session half a second after the closing, the evening itself, with the money just counted; and a pad closed from the main till learned it at
# //// the next payment only.
"""The end of a session, as its screen says it: who closed it and when, the figures of its Z, and what its person hands in.

The figures are those of the Z (``open_shifts.build_recap_report``): the screen and the paper cannot say two different things. A session closed with the others of its till says
those of all of them to a till manager, and its own to its person, as the Z does (``open_shifts.closings_of_the_z``).
"""

import frappe
from frappe.utils import flt, get_fullname

from pos_next import currency_drawers
from pos_next.cash_float import holds_no_float
from pos_next.closing_figures import get_closing_figures, tips_paid

EVENT = "pos_session_closed"


def tell_its_person(doc, method=None):
	"""On the closing of a session: the screens of its person are told, so that a pad closed from the main till says it at once."""
	if doc.user:
		frappe.publish_realtime(
			EVENT, {"opening_shift": doc.pos_opening_shift}, user=doc.user, after_commit=True
		)


def _in_hand(doc):
	"""The cash a session was counted with: what a person without a drawer hands in, ``{symbol, amount}`` for each money, the company's first (no symbol), less the tips paid from it."""
	from pos_next.api.open_shifts import _is_cash

	own, others = 0, {}
	for row in doc.payment_reconciliation:
		if row.get("currency"):
			others[row.currency] = others.get(row.currency, 0) + flt(row.closing_in_currency)
		elif _is_cash(row.mode_of_payment):
			own += flt(row.closing_amount)
	return [
		{"symbol": "", "amount": flt(own - tips_paid(doc), 2)},
		*(
			{"symbol": currency_drawers.symbol_of(currency), "amount": flt(amount, 2)}
			for currency, amount in others.items()
		),
	]


def _said_of(doc):
	"""What the screen says of one of the people closed together: the gap in each money, never their sum (5 € missing were « -4.75 »)."""
	figures = get_closing_figures(doc)
	home = frappe.get_cached_value("Company", doc.company, "default_currency")
	return {
		"name": get_fullname(doc.user),
		"tickets": figures.tickets,
		"sales": flt(flt(doc.grand_total) - flt(figures.tips_total), 2),
		"differences": currency_drawers.differences(doc.payment_reconciliation, home),
	}


@frappe.whitelist()
def get_closed_session(opening_shift: str):
	"""What the screen of a session says once it is closed; None while it is open.

	``{pos_profile, closing_shift, person, closed_by, closed_on, tiles, people, without_float, in_hand}``: ``closed_by`` names who closed it when it was somebody else, ``tiles``
	are those of the Z, ``people`` the sessions closed with this one when there are several, ``in_hand`` the cash to hand in for a person who holds no float, ``can_reopen`` whether the reader may open the day again.
	"""
	from pos_next import reopening
	from pos_next.api.cash_entry import is_till_manager
	from pos_next.api.open_shifts import build_recap_report, closings_of_the_z
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import require_shift_access

	opening = require_shift_access(opening_shift)
	closing = opening.pos_closing_shift and frappe.db.get_value(
		"POS Closing Shift",
		{"name": opening.pos_closing_shift, "docstatus": 1},
		["name", "owner", "creation"],
		as_dict=True,
	)
	if not closing:
		return None

	pos_profile, names = closings_of_the_z(closing.name)
	docs = [frappe.get_doc("POS Closing Shift", name) for name in names]
	own = next((doc for doc in docs if doc.name == closing.name), docs[0])
	without_float = holds_no_float(pos_profile, opening.user)
	return {
		"opening_shift": opening_shift,
		"pos_profile": pos_profile,
		"closing_shift": closing.name,
		"person": get_fullname(opening.user),
		"closed_by": get_fullname(closing.owner) if closing.owner != opening.user else "",
		"closed_on": closing.creation,
		"tiles": build_recap_report(docs, False, pos_profile)["sheet"]["tiles"],
		"people": [_said_of(doc) for doc in docs] if len(docs) > 1 else [],
		"without_float": without_float,
		"in_hand": _in_hand(own) if without_float else [],
		"can_reopen": is_till_manager() and not reopening.refusal(own),
	}
