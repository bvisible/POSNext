# //// Neoffice — added file (no upstream equivalent).
"""A restaurant manager without a buying role: he sees the order of a supplier, may note that it was placed, and makes no document.

The shop's manager bundle (POSNext Manager, POSNext Cashier, Retail) writes the shopping list and holds no right on a Purchase Order:
his window says « Mark as ordered », the lines say it, and nothing else is written (22.12.2026). Free lines only, so that the test
needs no article and no warehouse.
"""

from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import add_days, nowdate

from pos_next.api import shopping as api
from pos_next.restaurant import shopping

SUPPLIER = "_Test NPO Wholesaler"


class TestTheManagerWhoMakesNoPurchaseOrder(FrappeTestCase):
	def setUp(self):
		super().setUp()
		patcher = patch.dict(frappe.conf, {"neoresto_active": 1})
		patcher.start()
		self.addCleanup(patcher.stop)
		if not frappe.db.exists("Supplier", SUPPLIER):
			group = frappe.db.get_value("Supplier Group", {"is_group": 0}, "name")
			frappe.get_doc(
				{"doctype": "Supplier", "supplier_name": SUPPLIER, "supplier_group": group}
			).insert(ignore_permissions=True)
		with as_role("client_admin"):
			self.list = shopping.new_list(company=frappe.db.get_value("Company", {}, "name"))
			shopping.add_free_line(self.list, "Gift wrap", 3, "roll", SUPPLIER)

	def line(self):
		return frappe.get_doc(shopping.DOCTYPE, self.list).lines[0]

	def test_the_window_offers_to_mark_and_not_to_order(self):
		with as_role("till_manager"):
			shown = api.get_supplier_order(self.list, SUPPLIER, add_days(nowdate(), 1))
		self.assertFalse(shown["can_order"])
		self.assertEqual(len(shown["lines"]), 1)

	def test_the_order_is_refused_to_him_and_marking_it_writes_no_document(self):
		before = frappe.db.count("Purchase Order")
		started = self.line().line_state
		with as_role("till_manager"), self.assertRaises(frappe.PermissionError):
			api.make_supplier_order(self.list, SUPPLIER, add_days(nowdate(), 1), "Phone")
		self.assertEqual(self.line().line_state, started)
		with as_role("till_manager"):
			self.assertEqual(api.mark_supplier_ordered(self.list, SUPPLIER), 1)
		self.assertEqual((self.line().line_state, self.line().purchase_order), ("Ordered", None))
		self.assertEqual(frappe.db.count("Purchase Order"), before)
