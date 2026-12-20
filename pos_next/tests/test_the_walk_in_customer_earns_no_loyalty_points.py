# //// Neoffice — added file (no upstream equivalent).
"""The walk-in customer of the till earns no loyalty points (asked on 20.12.2026: « il y a des points de fidélité qu'il ne devrait pas y avoir »).

The program is on every customer record by default, so every anonymous sale to the profile's default customer added
entries to one account. A sale to that customer now writes no entry and sets no tier; a named customer still earns.
"""

from unittest.mock import patch

import frappe
from erpnext.accounts.doctype.sales_invoice.sales_invoice import SalesInvoice
from frappe.tests.utils import FrappeTestCase

from pos_next.overrides.sales_invoice import CustomSalesInvoice


class TestTheWalkInCustomerEarnsNoLoyaltyPoints(FrappeTestCase):
	def invoice(self, customer, profile_customer="Walk-in"):
		doc = frappe.new_doc("Sales Invoice")
		doc.__class__ = CustomSalesInvoice
		doc.update({"is_pos": 1, "pos_profile": "Any profile", "customer": customer, "loyalty_program": "Any program"})
		self.enterContext(patch.object(frappe.db, "get_value", return_value=profile_customer))
		return doc

	def test_a_sale_to_the_walk_in_customer_writes_no_entry_and_no_tier(self):
		doc = self.invoice("Walk-in")
		with patch.object(SalesInvoice, "make_loyalty_point_entry") as entry, patch.object(
			SalesInvoice, "set_loyalty_program_tier"
		) as tier:
			doc.make_loyalty_point_entry()
			doc.set_loyalty_program_tier()
		entry.assert_not_called()
		tier.assert_not_called()

	def test_a_sale_to_a_named_customer_still_earns(self):
		doc = self.invoice("Jane Doe")
		with patch.object(SalesInvoice, "make_loyalty_point_entry") as entry, patch.object(
			SalesInvoice, "set_loyalty_program_tier"
		) as tier:
			doc.make_loyalty_point_entry()
			doc.set_loyalty_program_tier()
		entry.assert_called_once()
		tier.assert_called_once()
