# //// Neoffice — added file (no upstream equivalent).
"""The mark of an internal item, for the tests that read or write it (`Item.is_internal_item`: the tip, a gift card).

Every instance gets this Custom Field from the hub; a fresh CI site never had it. A test that needs it asks for it itself: left to the class
that happened to run before, it was green or red according to the order of the modules (24.12.2026, Frappe 16).
"""

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_field


def an_item_can_be_internal():
	"""To call in `setUpClass`, before any write: the change of the schema commits."""
	if not frappe.db.has_column("Item", "is_internal_item"):
		frappe.set_user("Administrator")
		create_custom_field(
			"Item",
			{"fieldname": "is_internal_item", "label": "Is Internal Item", "fieldtype": "Check", "hidden": 1},
		)
