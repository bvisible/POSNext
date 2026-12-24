# //// Neoffice — added file (no upstream equivalent).
"""A customer brings one article back, then another one of the same ticket (found on 2026-12-24).

The second return could not be opened, twice over: ERPNext makes it with what is left of the lines and the payments of the whole sale, this
app's check of the refund took those for what the cashier asks, and the window took the first return off what was left a second time. The
refund that is asked is still checked. The suite rolls everything back.
"""

import frappe
from erpnext.accounts.doctype.sales_invoice.sales_invoice import make_sales_return
from frappe import _
from frappe.utils import flt

from pos_next.api import invoices
from pos_next.tests.test_a_refund_goes_back_in_the_currency_it_was_paid_in import TillThatRefunds
from pos_next.tests.test_till_closing_needs_the_till import TILL, _as

HALF = 6.25
SOLD = 3


class TestATicketIsReturnedInTwoTimes(TillThatRefunds):
	def setUp(self):
		super().setUp()
		self.shift = self.open()
		self.ticket = self.pay(
			self.shift,
			self.cash_row(20),
			price=HALF,
			items=[{"item_code": self.item, "qty": SOLD, "rate": HALF, "price_list_rate": HALF}],
		)

	def words(self):
		return _("Paid amount + Write Off Amount can not be greater than Grand Total")

	def cash_row(self, amount):
		return {"mode_of_payment": self.cash, "amount": amount, "type": "Cash"}

	def offered_lines(self):
		return _as(TILL, invoices.prepare_return_invoice, self.ticket.name, self.shift.name)["items"]

	def left(self):
		return [
			(
				flt(row["original_qty"]),
				flt(row["already_returned"]),
				flt(row["remaining_qty"]),
				flt(row["qty"]),
			)
			for row in self.offered_lines()
		]

	def test_each_return_opens_with_what_is_left(self):
		self.assertEqual(self.left(), [(3, 0, 3, -3)])
		self.refund(self.shift, self.ticket, self.cash_row(HALF), price=HALF)
		self.assertEqual(self.left(), [(3, 1, 2, -2)])
		second = self.refund(self.shift, self.ticket, self.cash_row(2 * HALF), price=HALF, qty=2)
		self.assertEqual((flt(second.grand_total, 2), flt(second.paid_amount, 2)), (-2 * HALF, -2 * HALF))
		with self.assertRaises(frappe.ValidationError) as error:
			self.left()
		self.assertIn(_("All items from this invoice have already been returned"), str(error.exception))

	def test_the_price_of_a_line_stays_the_same_from_one_return_to_the_next(self):
		def price():
			return [(row["rate"], row["tax_per_unit"], row["rate_with_tax"]) for row in self.offered_lines()]

		first = price()
		self.refund(self.shift, self.ticket, self.cash_row(HALF), price=HALF)
		self.assertEqual(price(), first)

	def test_more_than_what_is_returned_is_still_refused(self):
		self.refund(self.shift, self.ticket, self.cash_row(HALF), price=HALF)
		self.refund_refused(self.words(), self.shift, self.ticket, self.cash_row(2 * HALF), price=HALF)

	def test_the_return_erpnext_prepared_is_checked_like_any_other_once_changed(self):
		prepared = _as(TILL, make_sales_return, self.ticket.name)
		prepared.payments[0].amount = -20
		with self.assertRaises(frappe.ValidationError) as error:
			prepared.calculate_taxes_and_totals()
		self.assertIn(self.words(), str(error.exception))
