# Copyright (c) 2020, Youssef Restom and Contributors
# See license.txt

# //// Neoffice — the stub test upstream left here now holds the tests of the two changes made to this doctype: a cancelled
# //// shift says « Cancelled », and the client's « Admin » may delete one (a cancelled one: Frappe refuses to delete a
# //// submitted document, and a shift that sales or a closing point to is refused by the link check).
import json
import os
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase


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
