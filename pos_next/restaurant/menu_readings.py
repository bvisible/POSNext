# //// Neoffice — added file (no upstream equivalent). How many people read a restaurant's menu by its QR code (asked on 26.12.2026). Upstream POSNext
# //// has no public menu.
"""The readings of a restaurant's public menu, counted by day.

The guest's phone says it shows the menu, and whether this is its first time today, which it keeps for itself: the site adds one to a number and never
learns who reads. No address, no identifier, no cookie is stored."""

import frappe
from frappe.utils import cint, now, nowdate

from pos_next.pos_next.doctype.restaurant_menu_reading.restaurant_menu_reading import name_of

DOCTYPE = "Restaurant Menu Reading"


def add(restaurant, first_today):
	"""One more reading of this restaurant's menu today, by a person already counted today or not."""
	day = nowdate()
	name = name_of(restaurant, day)
	if not frappe.db.exists(DOCTYPE, name):
		# Two phones may open the first menu of the day together: the second row is not written
		frappe.get_doc({"doctype": DOCTYPE, "restaurant": restaurant, "reading_date": day}).insert(
			ignore_permissions=True, ignore_if_duplicate=True
		)
	# Added by the database, never read then written: no phone's reading is lost when several come at once
	table = frappe.qb.DocType(DOCTYPE)
	(
		frappe.qb.update(table)
		.set(table.readings, table.readings + 1)
		.set(table.people, table.people + (1 if cint(first_today) else 0))
		.set(table.modified, now())
		.where(table.name == name)
	).run()


def leave_with(restaurant):
	"""A restaurant deleted takes its counted days along: a number is no reason to keep a restaurant its owner deletes."""
	frappe.db.delete(DOCTYPE, {"restaurant": restaurant})


def any_menu_is_public():
	"""Whether a restaurant of the site publishes its menu: without one there is nothing to count, nor to show."""
	return bool(frappe.db.exists("Restaurant", {"enabled": 1, "enable_public_menu": 1}))
