# //// Neoffice — added file (no upstream equivalent). Who reads a shift in the desk (13.12.2026).
"""A cashier reads, writes and cancels the shifts of their own only.

The doctypes POS Opening Shift and POS Closing Shift give the cashier role read, write, create and submit with no « if owner » (the
till opens and closes shifts with permissions off, so the right is the desk's). Measured on a site with several cashiers: a cashier's
desk list showed the shifts and closings of every user and every till, its print view printed the end-of-day report of a colleague,
and the permission check said yes to cancelling a colleague's closing. The rule here narrows what a cashier-only reader sees to the
shifts that are theirs (`user` is the person the shift was opened for, also when a manager closed it for them).

Whoever holds another role that reads these doctypes (a till manager, the customer's administrator, a sales or accounts manager, the
system) is not narrowed: nothing changes for them. The till's own endpoints keep their own rule (pos_closing_shift.require_shift_access).
"""

import frappe

from pos_next.has_permission_answer import no_objection

CASHIER = "POSNext Cashier"
SHIFTS = ("POS Opening Shift", "POS Closing Shift")


def _is_narrowed(user, doctype) -> bool:
	"""Whether this user reads the doctype through the cashier role alone."""
	if not user or user == "Administrator":
		return False
	roles = set(frappe.get_roles(user))
	if CASHIER not in roles:
		return False
	from pos_next.api.cash_entry import TILL_MANAGER_ROLES

	wide = set(frappe.permissions.get_doctype_roles(doctype, "read")) - {CASHIER}
	return not (roles & (wide | set(TILL_MANAGER_ROLES)))


def _own_shifts(doctype, user=None) -> str:
	user = user or frappe.session.user
	if not _is_narrowed(user, doctype):
		return ""
	return f"`tab{doctype}`.`user` = {frappe.db.escape(user)}"


def opening_shifts_query_conditions(user=None, doctype=None):
	"""`permission_query_conditions` of POS Opening Shift."""
	return _own_shifts("POS Opening Shift", user)


def closing_shifts_query_conditions(user=None, doctype=None):
	"""`permission_query_conditions` of POS Closing Shift."""
	return _own_shifts("POS Closing Shift", user)


def may_work_on_shift(doc, ptype=None, user=None, debug=False):
	"""`has_permission` of both shift doctypes: False refuses a shift that is not the cashier's own. It never grants (None lets the
	other rules decide), and it leaves a creation alone: the till creates its shifts itself, with permissions off."""
	user = user or frappe.session.user
	if ptype == "create" or not _is_narrowed(user, doc.get("doctype")):
		return no_objection()
	if doc.get("user") and doc.get("user") != user:
		return False
	return no_objection()
