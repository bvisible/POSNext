# Copyright (c) 2020, Youssef Restom and Contributors
# See license.txt

# //// Neoffice — the stub test upstream left here now holds the tests of the two changes made to this doctype: a cancelled
# //// shift says « Cancelled », and the client's « Admin » may delete one (a cancelled one: Frappe refuses to delete a
# //// submitted document, and a shift that sales or a closing point to is refused by the link check).
import json
import os
from unittest.mock import patch

# //// Neoffice — the imports of the tests below (upstream's stub test imported nothing).
import frappe
from frappe.tests.utils import FrappeTestCase


# //// Neoffice — the tests of the two changes made to this doctype replace upstream's empty test class (see the note at the top of the file).
class TestPOSOpeningShift(FrappeTestCase):
	def _shift(self, docstatus, closing=None):
		shift = frappe.new_doc("POS Opening Shift")
		shift.docstatus = docstatus
		shift.pos_closing_shift = closing
		return shift

	def test_the_status_follows_the_docstatus(self):
		for docstatus, closing, expected in (
			(0, None, "Draft"),
			(1, None, "Open"),
			(1, "POSA-CS-26-0000001", "Closed"),
			(2, None, "Cancelled"),
		):
			shift = self._shift(docstatus, closing)
			shift.set_status()
			self.assertEqual(shift.status, expected, f"docstatus {docstatus}")

	def test_a_cancelled_shift_writes_its_status(self):
		"""Frappe runs no validate on a cancel: without on_cancel the list kept saying « Open »."""
		shift = self._shift(2)
		shift.name = "POSA-OS-26-9999999"
		with patch("frappe.db.set_value") as set_value:
			shift.on_cancel()
		set_value.assert_called_once_with("POS Opening Shift", shift.name, "status", "Cancelled")

	def test_the_client_admin_may_delete_a_shift(self):
		path = os.path.join(os.path.dirname(__file__), "pos_opening_shift.json")
		with open(path) as handle:
			rows = json.load(handle)["permissions"]
		admin = [row for row in rows if row.get("role") == "Admin"]
		self.assertEqual(len(admin), 1)
		self.assertEqual(admin[0].get("delete"), 1)
		# The right to delete comes with the right to cancel: an Admin deletes what it has cancelled, never more.
		self.assertEqual(admin[0].get("cancel"), 1)


class TestTheAdminMayDeleteAnOpeningShift(FrappeTestCase):
	"""The patch carries the right to delete to the sites whose Custom DocPerm rows replace the doctype's JSON."""

	DOCTYPE = "POS Opening Shift"

	def _patch(self):
		from pos_next.patches import the_admin_may_delete_an_opening_shift

		return the_admin_may_delete_an_opening_shift

	def _customised_without_an_admin_rule(self):
		from frappe.permissions import setup_custom_perms

		if not frappe.db.exists("Custom DocPerm", {"parent": self.DOCTYPE}):
			setup_custom_perms(self.DOCTYPE)
		frappe.db.delete("Custom DocPerm", {"parent": self.DOCTYPE, "role": "Admin"})

	def _admin_rule(self):
		return frappe.db.get_value(
			"Custom DocPerm",
			{"parent": self.DOCTYPE, "role": "Admin", "permlevel": 0},
			["read", "write", "create", "submit", "cancel", "delete"],
			as_dict=True,
		)

	def test_a_read_only_rule_gains_the_right_to_delete_and_nothing_else(self):
		self._customised_without_an_admin_rule()
		frappe.get_doc(
			{
				"doctype": "Custom DocPerm",
				"parent": self.DOCTYPE,
				"parenttype": "DocType",
				"parentfield": "permissions",
				"role": "Admin",
				"permlevel": 0,
				"read": 1,
			}
		).insert(ignore_permissions=True)

		self._patch().execute()

		rule = self._admin_rule()
		self.assertEqual(rule.delete, 1)
		self.assertEqual((rule.read, rule.write, rule.create, rule.submit, rule.cancel), (1, 0, 0, 0, 0))

	def test_a_customised_doctype_with_no_rule_for_the_admin_gets_read_and_delete(self):
		self._customised_without_an_admin_rule()

		self._patch().execute()

		rule = self._admin_rule()
		self.assertEqual((rule.read, rule.delete), (1, 1))
		self.assertEqual((rule.write, rule.create, rule.submit, rule.cancel), (0, 0, 0, 0))

	def test_a_doctype_the_site_never_customised_is_left_to_its_json(self):
		frappe.db.delete("Custom DocPerm", {"parent": self.DOCTYPE})

		self._patch().execute()

		self.assertFalse(frappe.db.exists("Custom DocPerm", {"parent": self.DOCTYPE}))

	def test_a_rule_that_already_deletes_is_left_alone(self):
		self._customised_without_an_admin_rule()
		self._patch().execute()
		before = frappe.db.get_value(
			"Custom DocPerm", {"parent": self.DOCTYPE, "role": "Admin"}, ["name", "modified"]
		)

		self._patch().execute()

		self.assertEqual(
			frappe.db.get_value(
				"Custom DocPerm", {"parent": self.DOCTYPE, "role": "Admin"}, ["name", "modified"]
			),
			before,
		)
