# //// Neoffice — added file (no upstream equivalent).
"""A gift card has back what it paid of the lines taken back, loses it again if the return is cancelled, and pays only what it took off
(neoffice-maintenance#4340, 29.12.2026).

- A card that had paid a sale of 150.00 whole had its 150.00 back when a care of 50.00 alone was returned: the share was read on a total of nothing.
- A return that was cancelled left on the card what it had put there: the credit note names no card.
- An offer on the whole ticket takes the place of a card in the total, and the card was still told to have paid.
"""

import json

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt

from pos_next.api import invoices
from pos_next.tests.test_a_coupon_used_without_the_network_is_counted import CARE, CUT, CouponsAtTheTill

CUT_LINE, CARE_LINE = 0, 1


class TestAGiftCardHasBackWhatItGave(CouponsAtTheTill, FrappeTestCase):
	def a_sale_paid_by(self, holding, off):
		card = self.gift_card(holding)
		sale = self.sold(self.paid_with(card, off=off))
		self.assertEqual(self.held(card), holding - off)
		return card, sale

	def desk_note(self, sale, *kept, discount=None):
		"""The credit note the accountant makes at the desk of some lines; ERPNext copies the whole discount of the sale on it."""
		from erpnext.accounts.doctype.sales_invoice.sales_invoice import make_sales_return

		with as_role("accountant"):
			note = make_sales_return(sale["name"])
			note.items = [row for place, row in enumerate(note.items) if place in kept]
			if discount is not None:
				note.discount_amount = discount
			for way in note.payments:
				way.amount = 0
			note.run_method("calculate_taxes_and_totals")
			for way in note.payments[:1]:
				way.amount = note.rounded_total or note.grand_total
			note.insert()
			note.submit()
		return note

	def cancelled(self, note):
		with as_role("head_accountant"):
			frappe.get_doc("Sales Invoice", note.get("name")).cancel()

	# A part of the sale

	def test_a_part_of_a_sale_the_card_paid_whole_gives_back_that_part(self):
		card, sale = self.a_sale_paid_by(200, off=CUT + CARE)

		self.returned(sale, CARE_LINE)
		self.assertEqual(self.held(card), 100.0, "50.00 of care came back, not the 150.00 of the sale")

		self.returned(sale, CUT_LINE)
		self.assertEqual(self.held(card), 200.0)

	def test_a_part_of_a_sale_paid_by_the_card_and_in_cash(self):
		card, sale = self.a_sale_paid_by(60, off=40)

		self.returned(sale, CARE_LINE)
		self.assertEqual(self.held(card), 33.33)

		self.returned(sale, CUT_LINE)
		self.assertEqual(self.held(card), 60.0)

	def test_a_note_of_the_desk_gives_the_card_the_discount_it_took_back(self):
		"""ERPNext copies the whole discount of the sale, whatever lines are kept: 40.00 to the card and 10.00 in cash for a care of 50.00."""
		card, sale = self.a_sale_paid_by(60, off=40)

		self.desk_note(sale, CARE_LINE)
		self.assertEqual(self.held(card), 60.0)

		self.desk_note(sale, CUT_LINE, discount=0)
		self.assertEqual(self.held(card), 60.0, "it had everything back already")

	def test_a_note_of_the_desk_that_gives_all_in_money_gives_the_card_nothing(self):
		card, sale = self.a_sale_paid_by(60, off=40)

		self.desk_note(sale, CARE_LINE, discount=0)

		self.assertEqual(self.held(card), 20.0, "her 50.00 were given back in cash")

	# The return is cancelled

	def test_a_return_that_is_cancelled_takes_back_what_the_card_had(self):
		card, sale = self.a_sale_paid_by(60, off=40)
		note = self.returned(sale)
		self.assertEqual(self.held(card), 60.0)

		self.cancelled(note)

		self.assertEqual(self.held(card), 20.0)
		self.assertEqual(flt(frappe.db.get_value("Pricing Rule", card.pricing_rule, "discount_amount")), 20.0)
		self.returned(sale)
		self.assertEqual(self.held(card), 60.0)

	def test_the_return_of_a_part_too(self):
		card, sale = self.a_sale_paid_by(200, off=CUT + CARE)
		self.returned(sale, CUT_LINE)
		note = self.returned(sale, CARE_LINE)
		self.assertEqual(self.held(card), 200.0)

		self.cancelled(note)

		self.assertEqual(self.held(card), 150.0)

	def test_a_return_made_before_this_was_kept(self):
		card, sale = self.a_sale_paid_by(60, off=40)
		note = self.returned(sale, CARE_LINE)
		frappe.db.set_value("Sales Invoice", note["name"], "posa_gift_card_amount_used", 0)

		self.cancelled(note)

		self.assertEqual(self.held(card), 20.0)

	def test_a_return_made_before_this_had_given_everything(self):
		"""The card had 150.00 back for a care of 50.00: the cut returned today gives it nothing more, and its cancel takes nothing."""
		card, sale = self.a_sale_paid_by(200, off=CUT + CARE)
		first = self.returned(sale, CARE_LINE)
		frappe.db.set_value("Sales Invoice", first["name"], "posa_gift_card_amount_used", 0)
		frappe.db.set_value("Coupon Code", card.name, "gift_card_amount", 200)

		second = self.returned(sale, CUT_LINE)
		self.assertEqual(self.held(card), 200.0)
		self.cancelled(second)
		self.assertEqual(self.held(card), 200.0)

		self.cancelled(first)
		self.assertEqual(self.held(card), 50.0)

	def test_a_return_corrected_after_its_cancel_gives_what_it_takes_back_now(self):
		"""The form copies the whole document, with what the first one had given: 150.00 again for a care of 50.00."""
		card, sale = self.a_sale_paid_by(200, off=CUT + CARE)
		note = self.desk_note(sale, CUT_LINE, CARE_LINE)
		self.assertEqual(self.held(card), 200.0)
		self.cancelled(note)
		self.assertEqual(self.held(card), 50.0)

		again = frappe.copy_doc(frappe.get_doc("Sales Invoice", note.name))
		self.assertEqual(flt(again.posa_gift_card_amount_used), -150.0)
		again.docstatus, again.amended_from = 0, note.name
		again.items = [again.items[CARE_LINE]]
		again.discount_amount = -CARE
		with as_role("accountant"):
			again.insert()
			again.submit()

		self.assertEqual(self.held(card), 100.0)

	def test_the_card_was_spent_since_and_the_return_stands(self):
		card, sale = self.a_sale_paid_by(60, off=40)
		note = self.returned(sale)
		self.sold(self.paid_with(card, off=50))
		self.assertEqual(self.held(card), 10.0)

		frappe.db.savepoint("before_the_cancel")
		with self.assertRaises(frappe.ValidationError) as refused:
			self.cancelled(note)
		frappe.db.rollback(save_point="before_the_cancel")

		self.assertIn("40.00", str(refused.exception))
		self.assertIn("10.00", str(refused.exception))
		self.assertIn(note["name"], str(refused.exception))
		self.assertNotIn(card.coupon_code, str(refused.exception), "the code of a card is money")
		self.assertEqual(self.held(card), 10.0)
		self.assertEqual(frappe.db.get_value("Sales Invoice", note["name"], "docstatus"), 1)

	def test_a_return_of_a_sale_no_card_paid_is_cancelled_as_before(self):
		coupon = self.coupon()
		sale = self.sold(self.paid_with(coupon))

		self.cancelled(self.returned(sale))

		self.assertEqual(self.used(coupon), 1)

	# An offer on the whole ticket is in its place

	def test_a_card_an_offer_took_the_place_of_keeps_its_money(self):
		"""As the till says it: a draft made with the card, then the offer, and the card is named no more."""
		card = self.gift_card(60)
		draft = self.as_the_cashier(self.saved, sale=self.paid_with(card, off=40))
		self.assertEqual(frappe.db.get_value("Sales Invoice", draft, "coupon_code"), card.name)

		without = self.paid_with(card, off=10, coupon_code=None, posa_coupon_code=None, posa_gift_card_amount_used=0)
		booked = self.sold({**without, "name": draft})

		self.assertBooked(booked, 140.0)
		self.assertEqual(self.held(card), 60.0)
		self.assertFalse(frappe.db.get_value("Sales Invoice", booked["name"], "posa_coupon_code"))

	def test_a_card_never_pays_more_than_what_was_taken_off_the_sale(self):
		"""A till page opened before the fix says the card paid 40.00 of a sale 10.00 cheaper."""
		card = self.gift_card(60)

		for sell in (self.sold, self.replayed):
			with self.subTest(sell=sell.__name__):
				before = self.held(card)
				booked = sell(self.paid_with(card, off=10, posa_gift_card_amount_used=40))
				self.assertBooked(booked, 140.0)
				self.assertEqual(self.held(card), before - 10)

				self.returned(booked)
				self.assertEqual(self.held(card), before)

	def saved(self, sale):
		return invoices.update_invoice(data=json.dumps(sale))["name"]
