# //// Neoffice — added file (no upstream equivalent).
"""The refund window is told which articles come back by whole units only (29.12.2026).

ERPNext refuses 0.5 of a unit that « must be a whole number » when the credit note is written. The till's window had shown the amount of the half by
then, and the cashier read the name of a setting. The window now receives `comes_back_whole` with each line and keeps to whole ones.
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.api import invoices
from pos_next.tests.test_a_return_carries_the_discount_of_its_sale import TestAReturnCarriesTheDiscountOfItsSale as _Sales
from pos_next.tests.test_takeaway_tax_category import TakeawayTill
from pos_next.tests.test_till_writes_need_the_till import TILL

sold_with_a_discount = _Sales.sold_with_a_discount
del _Sales  # its own tests are not played again here


class TestAUnitThatCannotBeCutComesBackWhole(TakeawayTill, FrappeTestCase):
	def the_unit_is_whole(self, unit, whole):
		frappe.db.set_value("UOM", unit, "must_be_whole_number", int(whole))
		frappe.clear_document_cache("UOM", unit)
		self.addCleanup(frappe.clear_document_cache, "UOM", unit)

	def offered(self, sale):
		frappe.set_user(TILL)
		try:
			return [item["comes_back_whole"] for item in invoices.prepare_return_invoice(sale)["items"]]
		finally:
			frappe.set_user("Administrator")

	def test_the_window_is_told_of_a_unit_that_cannot_be_cut_and_of_one_that_can(self):
		sold = sold_with_a_discount(self)
		unit = sold.items[0].uom

		self.the_unit_is_whole(unit, True)
		self.assertEqual(self.offered(sold.name), [True, True])

		self.the_unit_is_whole(unit, False)
		self.assertEqual(self.offered(sold.name), [False, False])

	def test_a_carton_that_can_be_cut_is_cut_though_its_bottle_cannot(self):
		"""Half a carton of 24 is twelve bottles."""
		sold = sold_with_a_discount(self)
		bottle = sold.items[0].stock_uom
		self.the_unit_is_whole(bottle, True)
		carton = frappe.get_doc({"doctype": "UOM", "uom_name": "_PNXT Carton", "must_be_whole_number": 0}).insert()

		line = {"uom": carton.name, "stock_uom": bottle, "conversion_factor": 24}
		self.assertFalse(invoices._comes_back_whole(line))
		self.assertTrue(invoices._comes_back_whole({"uom": bottle, "stock_uom": bottle, "conversion_factor": 1}))
