# //// Neoffice — added file (no upstream equivalent).
"""A till whose prices exclude the VAT gives back what a sale with a discount on its whole was paid (seen on 27.12.2026, merging upstream's develop).

The return dialog took each line at its net price, in which ERPNext has already spread the discount of the sale, and the credit note took
that discount once more (return_discount.py): the customer got back less than what the sale had cost. Upstream found the same on its side.
The line now goes back at the price it was sold at and the discount stays a figure of its own; a discount taken off the net takes its VAT with it.

The till's own server path makes the sale and the returns, in the cashier's session; the scenery is the takeaway tax suite's, the till
switched to prices without the VAT. Rolled back.
"""

import json

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt

from pos_next.api import invoices
from pos_next.tests.test_takeaway_tax_category import TakeawayTill
from pos_next.tests.test_till_writes_need_the_till import TILL

DISCOUNT = 1.62


def _due(doc):
	"""What the till takes for a sale: its rounded total where it rounds, else its total."""
	return flt(doc.rounded_total) or flt(doc.grand_total)


class TestAnExclusiveTillRefundsADiscountedSaleWhole(TakeawayTill, FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		cls.make_till(enable_restaurant_mode=1, tax_inclusive=0)

	def sold(self, discount_on):
		sale = self.sale([self.food, self.dessert], discount_amount=DISCOUNT, apply_discount_on=discount_on)
		frappe.set_user(TILL)
		try:
			draft = invoices.update_invoice(json.dumps(sale))
			total = _due(frappe.get_doc("Sales Invoice", draft["name"]))
			paid = {**sale, "name": draft["name"], "payments": [{"mode_of_payment": self.fx.mode, "amount": total}]}
			invoices.update_invoice(json.dumps(paid))
			invoices.submit_invoice(invoice=json.dumps({"doctype": "Sales Invoice", "name": draft["name"]}), data="{}")
		finally:
			frappe.set_user("Administrator")
		sold = frappe.get_doc("Sales Invoice", draft["name"])
		self.assertEqual(flt(sold.discount_amount), DISCOUNT)
		self.assertGreater(flt(sold.total_taxes_and_charges), 0)
		return sold

	def prepared(self, sold):
		"""What the dialog is given for the return, and the refund it shows for everything (ReturnInvoiceDialog.vue, returnTotal)."""
		frappe.set_user(TILL)
		try:
			answer = invoices.prepare_return_invoice(sold.name)
		finally:
			frappe.set_user("Administrator")
		return answer, lambda lines: flt(
			sum(flt(line["remaining_qty"]) * flt(line["rate_with_tax"]) for line in lines)
			- sum(flt(line["remaining_qty"]) * flt(line["invoice_discount_per_unit"]) for line in lines),
			2,
		)

	def give_back(self, sold, lines, refund):
		"""The return as the dialog sends it, at the prices it was given."""
		returned = {
			"doctype": "Sales Invoice",
			"pos_profile": self.till,
			"customer": sold.customer,
			"company": sold.company,
			"is_return": 1,
			"return_against": sold.name,
			"update_outstanding_for_self": 0,
			"is_pos": 1,
			"update_stock": 1,
			"items": [
				{
					"item_code": line["item_code"],
					"item_name": line["item_name"],
					"qty": -1,
					"rate": line["rate"],
					"price_list_rate": line["price_list_rate"],
					"warehouse": line["warehouse"],
					"uom": line["uom"],
					"conversion_factor": 1,
					"sales_invoice_item": line["sales_invoice_item"],
				}
				for line in lines
			],
			"payments": [{"mode_of_payment": self.fx.mode, "amount": -refund}],
		}
		frappe.set_user(TILL)
		try:
			done = invoices.submit_invoice(invoice=json.dumps(returned), data="{}")
		finally:
			frappe.set_user("Administrator")
		return frappe.get_doc("Sales Invoice", done["name"])

	def test_the_dialog_offers_what_the_sale_cost(self):
		for discount_on in ("Grand Total", "Net Total"):
			with self.subTest(discount_on=discount_on):
				sold = self.sold(discount_on)
				answer, refund = self.prepared(sold)
				self.assertAlmostEqual(refund(answer["items"]), flt(sold.grand_total), delta=0.011)

	def test_everything_given_back_is_the_whole_sale(self):
		for discount_on in ("Grand Total", "Net Total"):
			with self.subTest(discount_on=discount_on):
				sold = self.sold(discount_on)
				answer, _refund = self.prepared(sold)
				credit = self.give_back(sold, answer["items"], _due(sold))

				self.assertAlmostEqual(flt(credit.grand_total), -flt(sold.grand_total), delta=0.011)
				self.assertAlmostEqual(
					flt(credit.total_taxes_and_charges), -flt(sold.total_taxes_and_charges), delta=0.011
				)
				self.assertEqual(flt(credit.discount_amount), -DISCOUNT)
				self.assertEqual(flt(credit.outstanding_amount), 0)

	def test_given_back_line_by_line_it_is_the_whole_sale_too(self):
		sold = self.sold("Grand Total")
		given_back = 0
		for _turn in range(2):
			answer, refund = self.prepared(sold)
			line = answer["items"][:1]
			credit = self.give_back(sold, line, refund(line))
			self.assertAlmostEqual(flt(credit.grand_total), -refund(line), delta=0.011)
			given_back += flt(credit.grand_total)

		self.assertAlmostEqual(given_back, -flt(sold.grand_total), delta=0.021)
