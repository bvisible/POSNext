# //// Neoffice — added file (no upstream equivalent).
"""« Sales Invoice Reference » is the name of a table of this app and, since Frappe 16, of a table of ERPNext too (27.12.2026).

Frappe knows a DocType by its name alone, so a site holds one definition for both, ours, as this app comes after ERPNext. ERPNext's own closing
(POS Closing Entry) writes two fields ours did not have, and lost them without a word. Ours carries them all, so either app finds what it writes.
"""

import json
from pathlib import Path

import frappe
from frappe.tests.utils import FrappeTestCase

NAME = "Sales Invoice Reference"
LAYOUT = {"Column Break", "Section Break", "Tab Break"}


def fields_of(path):
	return {
		field["fieldname"]: field["fieldtype"]
		for field in json.loads(Path(path).read_text(encoding="utf-8"))["fields"]
		if field["fieldtype"] not in LAYOUT
	}


class TestTheTableOfAClosingsSalesServesERPNextToo(FrappeTestCase):
	def setUp(self):
		self.ours = fields_of(
			frappe.get_app_path("pos_next", "pos_next", "doctype", "sales_invoice_reference", "sales_invoice_reference.json")
		)

	def test_it_has_the_two_fields_of_a_return(self):
		self.assertEqual(self.ours.get("is_return"), "Check")
		self.assertEqual(self.ours.get("return_against"), "Link")

	def test_it_has_every_field_of_erpnexts_where_erpnext_has_one(self):
		theirs = Path(
			frappe.get_app_path("erpnext", "accounts", "doctype", "sales_invoice_reference", "sales_invoice_reference.json")
		)
		expected = fields_of(theirs) if theirs.exists() else {}  # ERPNext 15 has no such table
		self.assertEqual({name: self.ours.get(name) for name in expected}, expected)
