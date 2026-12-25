# //// Neoffice — added file (no upstream equivalent).
"""A till that takes another currency reads its invoices with their total in it too (asked on 2026-12-25).

A sale of 12.50 reads « 13.45 » in the other currency, whatever it was paid with: at the rate it was paid at, else at the one its session
took at that moment, never today's. A till that takes no other currency, or that stopped, says nothing of it; a payment made in that
currency still says the notes that were handed over. The suite rolls everything back.
"""

from datetime import datetime
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt

from pos_next import total_in_currency
from pos_next.api import invoices, partial_payments, shift_tickets
from pos_next.tests.test_a_refund_goes_back_in_the_currency_it_was_paid_in import TillThatRefunds
from pos_next.tests.test_each_drawer_opens_and_closes_in_its_currency import MODE, OFFICE, RATE
from pos_next.tests.test_the_change_is_given_in_the_other_currency import (
	TillThatGivesChangeInTheOtherCurrency,
)
from pos_next.tests.test_till_closing_needs_the_till import PROFILE, TILL, _as
from pos_next.till_settings import currencies


class TestWhatATotalIsInAnotherCurrency(FrappeTestCase):
	def test_it_covers_the_total_to_the_5_cents_as_it_is_asked(self):
		for total, rate, asked in (
			(12.5, 0.93, 13.45),
			(9.3, 0.93, 10),
			(12.5, 1.08, 11.6),
			(-12.5, 0.93, -13.45),
			(0, 0.93, 0),
			(12.5, 0, 0),
		):
			with self.subTest(total=total, rate=rate):
				self.assertEqual(total_in_currency.asked_in(total, rate), asked)

	def test_the_rate_is_the_one_of_the_moment_of_the_sale(self):
		rates = [
			{"rate": 0.93, "since": "2026-12-25 08:00:00"},
			{"rate": 0.95, "since": "2026-12-25 11:30:00.250000"},
		]
		for moment, rate in (
			(datetime(2026, 12, 25, 9), 0.93),
			(datetime(2026, 12, 25, 11, 30, 0, 250000), 0.95),
			(datetime(2026, 12, 25, 18), 0.95),
			# A sale written a moment before its session: the rate it opened at
			(datetime(2026, 12, 25, 7, 59), 0.93),
		):
			with self.subTest(moment=moment):
				self.assertEqual(total_in_currency.rate_at(rates, moment), rate)


class TestAnInvoiceSaysItsTotal(TillThatGivesChangeInTheOtherCurrency, TillThatRefunds):
	# ------------------------------------------------------------------------------------------------ helpers
	def francs(self, amount=12.5):
		return {"mode_of_payment": self.cash, "amount": amount, "type": "Cash"}

	def read(self, invoice):
		"""The invoice as each window of the till reads it: the invoice alone, the history, the tickets of the session."""
		history = _as(TILL, invoices.get_invoices, PROFILE)
		tickets = _as(TILL, shift_tickets.get_shift_tickets, PROFILE, invoice.posa_pos_opening_shift)
		return {
			"the invoice": _as(TILL, invoices.get_invoice, invoice.name),
			"the history": next(one for one in history if one.name == invoice.name),
			"the tickets": next(one for one in tickets["tickets"] if one["name"] == invoice.name),
		}

	def assertSays(self, invoice, amount, rate=RATE):
		said = [{"currency": self.other, "symbol": self.symbol, "amount": amount, "rate": rate}]
		for window, sale in self.read(invoice).items():
			with self.subTest(window):
				self.assertEqual(sale["in_currencies"], said if amount else [])

	# ------------------------------------------------------------------------------------------------ the total
	def test_whatever_it_was_paid_with(self):
		shift = self.open()
		self.assertSays(self.pay(shift, self.francs()), 13.45)
		self.assertSays(self.pay(shift, self.paid()), 13.45)

	def test_it_is_what_was_asked_the_rounded_total(self):
		invoice = self.pay(self.open(), self.francs(), price=12.52)
		self.assertEqual((flt(invoice.grand_total, 2), flt(invoice.rounded_total, 2)), (12.52, 12.5))
		self.assertSays(invoice, 13.45)

	def test_a_rate_changed_since_is_for_the_sales_that_follow(self):
		shift = self.open()
		before = self.pay(shift, self.francs())
		self.set_rate(currencies.FIXED, 0.95)
		after = self.pay(shift, self.francs())
		self.assertSays(before, 13.45)
		self.assertSays(after, 13.2, rate=0.95)

	def test_a_refund_says_it_below_zero(self):
		shift = self.open()
		self.assertSays(self.refund(shift, self.pay(shift, self.paid()), self.back()), -13.45)

	# ------------------------------------------------------------------------------------------------ the payment
	def test_a_payment_says_the_notes_and_what_went_back(self):
		invoice = self.pay(self.open(), self.paid())
		for window, sale in self.read(invoice).items():
			with self.subTest(window):
				(row,) = sale["payments"]
				self.assertEqual(
					(row["mode_of_payment"], flt(row["amount"], 2), row["drawer_currency"], row["symbol"]),
					(MODE, 12.5, self.other, self.symbol),
				)
				self.assertEqual(
					(flt(row["drawer_amount"]), flt(row["drawer_change"]), flt(row["drawer_rate"], 6)),
					(13.45, 6.55, RATE),
				)

	def test_a_payment_in_the_company_s_money_says_no_currency(self):
		for window, sale in self.read(self.pay(self.open(), self.francs())).items():
			with self.subTest(window):
				(row,) = sale["payments"]
				self.assertFalse(row.get("drawer_currency") or row.get("symbol"))

	# ------------------------------------------------------------------------------------------------ the setting
	def test_a_till_that_stopped_says_no_total_and_its_payments_still_say_the_notes(self):
		shift = self.open()
		invoice = self.pay(shift, self.paid())
		self.close(shift, other=63.45, home=200)
		_as(OFFICE, currencies.stop_till_currency, PROFILE, self.other)
		self.assertSays(invoice, None)
		for sale in self.read(invoice).values():
			self.assertEqual(flt(sale["payments"][0]["drawer_amount"]), 13.45)

	def test_a_sale_of_before_the_currency_says_nothing_of_it(self):
		_as(OFFICE, currencies.stop_till_currency, PROFILE, self.other)
		shift = self.open_with([{"mode_of_payment": self.cash, "opening_amount": 200}])
		invoice = self.pay(shift, self.francs())
		self.close(shift, home=212.5)
		self.accept()
		self.assertSays(invoice, None)

	def test_a_site_not_migrated_yet_still_lists_its_invoices(self):
		invoice = self.pay(self.open(), self.francs())
		real = frappe.db.has_column
		without = patch.object(
			frappe.local.db,
			"has_column",
			side_effect=lambda doctype, column: not column.startswith("drawer_") and real(doctype, column),
		)
		with without:
			(row,) = self.read(invoice)["the history"]["payments"]
		self.assertEqual(flt(row["amount"]), 12.5)

	# ------------------------------------------------------------------------------------------------ the invoices still to pay
	def test_an_invoice_still_to_pay_says_its_total_and_the_notes_already_given(self):
		frappe.db.set_value("POS Settings", {"pos_profile": PROFILE}, "allow_partial_payment", 1)
		invoice = self.pay(self.open(), self.notes(10))
		listed = _as(TILL, partial_payments.get_unpaid_invoices, PROFILE)
		sale = next(one for one in listed if one["name"] == invoice.name)
		self.assertEqual([one["amount"] for one in sale["in_currencies"]], [13.45])
		(row,) = sale["payments"]
		self.assertEqual(
			(flt(row["amount"], 2), row["mode_of_payment"], flt(row["drawer_amount"]), row["symbol"]),
			(9.3, MODE, 10, self.symbol),
		)

	def test_an_invoice_of_the_desk_has_no_session_to_say_a_rate(self):
		invoice = frappe.get_doc(self.sale(frappe._dict(name=None), [], is_pos=0))
		invoice.insert(ignore_permissions=True)
		invoice.submit()
		self.open()
		listed = _as(TILL, partial_payments.get_external_unpaid_invoices, PROFILE, 500)
		sale = next(one for one in listed if one["name"] == invoice.name)
		self.assertEqual(sale["in_currencies"], [])
