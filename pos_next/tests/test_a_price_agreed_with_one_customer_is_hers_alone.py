# //// Neoffice — added file (no upstream equivalent).
"""A pricing rule made for one customer (« always 10 % » on her file, a price agreed with one buyer) applies to her, everywhere, and to nobody else (23.12.2026).

- the invoice the desk, the shop or a booking writes gives it to her: this app adds a « customer » to each row, empty outside the till, and that empty
  field hid the customer of the invoice from ERPNext's lookup;
- the till is told whom the offer is for, so that it gives it to her alone when it applies the offers itself, without the network;
- a row already given whole (a session settled by a package, a gift) stays given.
"""

import frappe
from frappe.utils import flt

from pos_next.api import offers
from pos_next.test_promotions import CUSTOMER, ITEM_A
from pos_next.tests.test_apply_offers import _OffersBase, _percent_off


class TestAPriceAgreedWithOneCustomerIsHersAlone(_OffersBase):
	def setUp(self):
		super().setUp()
		self.other = frappe.get_doc(
			{
				"doctype": "Customer",
				"customer_name": "_PNXT_TEST Another Buyer",
				"customer_type": "Individual",
				"customer_group": frappe.db.get_value("Customer", CUSTOMER, "customer_group"),
				"territory": frappe.db.get_value("Customer", CUSTOMER, "territory"),
			}
		).insert(ignore_permissions=True)
		self.rule = _percent_off(
			"_PNXT_TEST_HersAlone", ITEM_A, 10, applicable_for="Customer", customer=CUSTOMER
		)

	def invoice(self, customer, **row):
		invoice = frappe.new_doc("Sales Invoice")
		invoice.update({"customer": customer, "company": self.ctx.company, "currency": self.ctx.currency})
		invoice.append("items", {"item_code": ITEM_A, "qty": 1, **row})
		invoice.set_missing_values()
		return invoice.items[0]

	def test_an_invoice_written_outside_the_till_gives_it_to_her_and_to_nobody_else(self):
		hers, another = self.invoice(CUSTOMER), self.invoice(self.other.name)

		self.assertEqual(flt(hers.discount_percentage), 10)
		self.assertEqual(flt(another.discount_percentage), 0)
		self.assertFalse(hers.get("customer"), "the row keeps no customer: it is an accounting dimension")

	def test_a_row_given_whole_stays_given(self):
		self.assertEqual(flt(self.invoice(CUSTOMER, discount_percentage=100).discount_percentage), 100)

	def test_the_till_is_told_whom_the_offer_is_for(self):
		everybody = _percent_off("_PNXT_TEST_Everybody", ITEM_A, 5)

		told = {row["name"]: row["customer"] for row in offers.get_offers(self.ctx.pos_profile)}

		self.assertEqual((told[self.rule], told[everybody]), (CUSTOMER, None))

	def test_the_cart_of_another_customer_does_not_take_it(self):
		self.assertEqual(self._discounts(self._offers(self._cart(ITEM_A, customer=CUSTOMER))), [10])
		self.assertEqual(self._discounts(self._offers(self._cart(ITEM_A, customer=self.other.name))), [0])
