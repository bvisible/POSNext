# //// Neoffice — added file (no upstream equivalent). The client's « Admin » may delete a POS Opening Shift: the doctype's JSON
# //// says so since this change, but Frappe reads a doctype's rules from its Custom DocPerm rows alone as soon as the site
# //// has one, and on the fleet this doctype has some (our theme gave the customer's administrator READ on every doctype), so
# //// the JSON never reached a site. The right to delete is added to the administrator's own rule, and to nothing else: no
# //// other right is widened, no other role touched, a doctype the site never customised keeps reading its JSON.
"""Give the client's « Admin » the right to delete a POS Opening Shift where the site customised the doctype's rules."""

import frappe

from pos_next.restaurant.permissions import ADMIN_ROLE, _level_zero, _widen

DOCTYPE = "POS Opening Shift"
RIGHTS = {"delete": 1}


def execute():
	"""Once (the Patch Log); nothing is done where the doctype is unknown or the site never customised its rules."""
	if not frappe.db.exists("DocType", DOCTYPE) or not frappe.db.exists(
		"Custom DocPerm", {"parent": DOCTYPE}
	):
		return
	if not _widen(DOCTYPE, ADMIN_ROLE, RIGHTS) and not frappe.db.exists(
		"Custom DocPerm", _level_zero(DOCTYPE, ADMIN_ROLE)
	):
		# The site customised the rules and gave its administrator none: he gets what the JSON gives him, as read and delete
		# are the two rights this change is about
		frappe.get_doc(
			{
				"doctype": "Custom DocPerm",
				"parent": DOCTYPE,
				"parenttype": "DocType",
				"parentfield": "permissions",
				"role": ADMIN_ROLE,
				"permlevel": 0,
				"if_owner": 0,
				"read": 1,
				**RIGHTS,
			}
		).insert(ignore_permissions=True)
	frappe.clear_cache(doctype=DOCTYPE)
