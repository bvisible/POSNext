# //// Neoffice — added file (no upstream equivalent). A person of a till may work without a cash float of their own (asked on 24.12.2026:
# //// the takings of a waiter's phone go to the till, and a float typed there was counted a second time at the closing). A tick per person on
# //// the till's list of users (« No cash float »), so that a waiter with a float of their own and one without work at the same till.
"""Who holds no cash float at a till."""

import frappe

FIELD = "posa_no_cash_float"


def holds_no_float(pos_profile, user):
	"""Whether `user` works at `pos_profile` without a cash float. No while the field is not there yet (code deployed, not migrated)."""
	if not (pos_profile and user and frappe.get_meta("POS Profile User").has_field(FIELD)):
		return False
	return bool(frappe.db.exists("POS Profile User", {"parent": pos_profile, "user": user, FIELD: 1}))


def open_without_float(opening):
	"""Before an opening is saved: a person without a float opens every drawer at zero, whatever was sent."""
	if not holds_no_float(opening.pos_profile, opening.user):
		return
	for row in opening.balance_details:
		row.amount = 0
		row.amount_in_currency = 0
