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
		walk_in = customer == profile_customer
		doc = frappe.new_doc("Sales Invoice")
		doc.__class__ = CustomSalesInvoice
		doc.update({"is_pos": 1, "pos_profile": "Any profile", "customer": customer, "loyalty_program": "Any program"})
		self.enterContext(patch.object(frappe.db, "exists", return_value=walk_in))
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

	def test_the_hook_that_enrols_a_customer_on_its_first_sale_leaves_the_walk_in_alone(self):
		from pos_next.api import sales_invoice_hooks

		doc = self.invoice("Walk-in")
		doc.pos_profile = "Any profile"
		with patch("pos_next.integrations.registry.is_external_loyalty_mode", return_value=False), patch.object(
			frappe.db, "set_value"
		) as enrol:
			sales_invoice_hooks.auto_assign_loyalty_program_on_invoice(doc)
		enrol.assert_not_called()
		self.assertFalse(doc.loyalty_program)

	def test_an_invoice_made_by_hand_to_the_walk_in_customer_earns_nothing_either(self):
		doc = self.invoice("Walk-in")
		doc.is_pos = 0
		doc.pos_profile = None
		with patch.object(SalesInvoice, "make_loyalty_point_entry") as entry:
			doc.make_loyalty_point_entry()
		entry.assert_not_called()

	def test_the_customer_flagged_used_by_the_system_is_the_walk_in_customer(self):
		from pos_next.api.sales_invoice_hooks import is_walk_in_customer

		with patch.object(frappe, "get_meta") as meta, patch.object(frappe.db, "get_value", return_value=1), patch.object(
			frappe.db, "exists", return_value=False
		):
			meta.return_value.has_field.return_value = True
			self.assertTrue(is_walk_in_customer("Anything"))

	def test_a_sale_to_a_named_customer_still_earns(self):
		doc = self.invoice("Jane Doe")
		with patch.object(SalesInvoice, "make_loyalty_point_entry") as entry, patch.object(
			SalesInvoice, "set_loyalty_program_tier"
		) as tier:
			doc.make_loyalty_point_entry()
			doc.set_loyalty_program_tier()
		entry.assert_called_once()
		tier.assert_called_once()
