# //// Neoffice — added file (no upstream equivalent).
"""What the cashier reads before she accepts a return of a sale a gift card paid is what the card then has (neoffice-maintenance#4340, 29.12.2026).

A sale the card paid whole has a total of nothing: the refund window said « put on account, 0.00 », and the card had its 50.00 without a word.
"""

import json

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase

from pos_next.api.invoices import prepare_return_invoice
from pos_next.api.return_card import get_what_goes_back_on_the_card
from pos_next.tests.test_a_coupon_used_without_the_network_is_counted import CARE, CUT, CouponsAtTheTill

CUT_LINE, CARE_LINE = 0, 1


class TestTheReturnWindowSaysWhatTheGiftCardHasBack(CouponsAtTheTill, FrappeTestCase):
	def a_sale_paid_by(self, holding, off):
		card = self.gift_card(holding)
		return card, self.sold(self.paid_with(card, off=off))

	def said(self, sale, *lines):
		names = frappe.get_all(
			"Sales Invoice Item", {"parent": sale["name"]}, pluck="name", order_by="idx asc", limit=0
		)
		chosen = [{"sales_invoice_item": names[line], "qty": 1} for line in lines]
		return self.as_the_cashier(get_what_goes_back_on_the_card, invoice_name=sale["name"], items=json.dumps(chosen))

	def paid(self, sale):
		return self.as_the_cashier(prepare_return_invoice, invoice_name=sale["name"])["_original_invoice"]["paid_with_card"]

	def test_a_sale_the_card_paid_whole_line_after_line(self):
		card, sale = self.a_sale_paid_by(200, off=CUT + CARE)
		self.assertEqual(self.paid(sale), {"amount": CUT + CARE, "given_back": 0})

		self.assertEqual(self.said(sale, CARE_LINE), {"amount": CARE, "holds": 100.0})
		self.assertEqual(self.held(card), 50.0, "asking writes nothing")

		self.returned(sale, CARE_LINE)
		self.assertEqual(self.held(card), 100.0)
		self.assertEqual(self.paid(sale), {"amount": CUT + CARE, "given_back": CARE})

		self.assertEqual(self.said(sale, CUT_LINE), {"amount": CUT, "holds": 200.0})
		self.returned(sale, CUT_LINE)
		self.assertEqual(self.held(card), 200.0)

	def test_a_sale_it_paid_a_part_of(self):
		card, sale = self.a_sale_paid_by(60, off=40)

		self.assertEqual(self.said(sale, CARE_LINE), {"amount": 13.33, "holds": 33.33})
		self.returned(sale, CARE_LINE)
		self.assertEqual(self.held(card), 33.33)

		self.assertEqual(self.said(sale, CUT_LINE), {"amount": 26.67, "holds": 60.0})
		self.returned(sale, CUT_LINE)
		self.assertEqual(self.held(card), 60.0)

	def test_never_more_than_it_was_sold_for(self):
		card, sale = self.a_sale_paid_by(60, off=40)
		frappe.db.set_value("Coupon Code", card.name, "gift_card_amount", 55)

		self.assertEqual(self.said(sale, CUT_LINE, CARE_LINE), {"amount": 5.0, "holds": 60.0})
		self.returned(sale)
		self.assertEqual(self.held(card), 60.0)

	def test_no_card_paid_it(self):
		for coupon in (None, self.coupon()):
			with self.subTest(coupon=bool(coupon)):
				asked = self.paid_with(coupon or self.gift_card(60))
				if not coupon:
					asked.update(coupon_code=None, posa_coupon_code=None, posa_gift_card_amount_used=0)
				sale = self.sold(asked)

				self.assertIsNone(self.paid(sale))
				self.assertEqual(self.said(sale, CARE_LINE), {"amount": 0, "holds": 0})

	def test_nothing_chosen_and_nothing_said(self):
		_card, sale = self.a_sale_paid_by(60, off=40)
		self.assertEqual(self.said(sale), {"amount": 0, "holds": 0})

	def test_the_code_of_the_card_is_not_said(self):
		card, sale = self.a_sale_paid_by(60, off=40)

		answers = json.dumps([self.said(sale, CARE_LINE), self.paid(sale)])

		self.assertNotIn(card.coupon_code, answers, "whoever holds the code can spend it")

	def test_a_customer_of_the_portal_is_refused(self):
		_card, sale = self.a_sale_paid_by(60, off=40)

		with as_role("portal_customer", customer=self.fx.customer):
			with self.assertRaises(frappe.PermissionError):
				get_what_goes_back_on_the_card(sale["name"], "[]")
