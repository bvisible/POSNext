# //// Neoffice — added file (no upstream equivalent).
"""A till says in which money a sale paid in another currency is refunded (asked on 2026-12-24): the company's, or that currency.

The setting is what the refund window starts from; the cashier may take the other money for one refund. A refund in the currency gives back
at the rate of the TICKET what the customer paid (13.45 for 12.50 at 0.93), never more than what the sale left in the drawer. The credit
note stays in the company's money, as the sale: its payment says what left the drawer in the currency, the closing counts it, and the
conversion takes it out of that drawer. The till's word is checked. The suite rolls everything back.
"""

import json
from unittest.mock import patch

import frappe
from frappe import _
from frappe.model.meta import Meta
from frappe.utils import flt

from pos_next import currency_drawers
from pos_next.api import invoices
from pos_next.api.pos_profile import get_payment_methods
from pos_next.currency_payments import on_the_ticket
from pos_next.tests.test_a_sale_is_paid_in_another_currency import PRICE, TillPaidInAnotherCurrency
from pos_next.tests.test_each_drawer_opens_and_closes_in_its_currency import (
	MODE,
	OFFICE,
	PORTAL_USER,
	RATE,
)
from pos_next.tests.test_till_closing_needs_the_till import MANAGER, PROFILE, TILL, _as
from pos_next.till_settings import currencies


class TillThatRefunds(TillPaidInAnotherCurrency):
	def refund_in_it(self, wanted=1, user=MANAGER):
		return _as(user, currencies.set_till_currency_refund, PROFILE, self.other, wanted)

	def offered(self, invoice, shift, user=TILL):
		"""What the refund window is told of the currency the sale was paid in."""
		prepared = _as(user, invoices.prepare_return_invoice, invoice.name, shift.name)
		return prepared["_original_invoice"]["in_currency"]

	def back(self, notes=13.45, amount=PRICE, rate=RATE, **changes):
		"""The refund as the till sends it: positive, what leaves the drawer and what it is worth."""
		return self.notes(notes, rate=rate, **{"amount": amount, **changes})

	def refund(self, shift, invoice, *payments, price=PRICE, qty=1, user=TILL, **changes):
		sent = self.sale(
			shift,
			list(payments),
			is_return=1,
			update_outstanding_for_self=0,
			items=[
				{
					"item_code": self.item,
					"qty": -qty,
					"rate": price,
					"price_list_rate": price,
					"sales_invoice_item": invoice.items[0].name,
				}
			],
			**{"return_against": invoice.name, **changes},
		)
		done = _as(user, invoices.submit_invoice, json.dumps(sent), "{}")
		return frappe.get_doc("Sales Invoice", done["name"])

	def refund_refused(self, words, shift, invoice, *payments, **changes):
		with self.assertRaises(frappe.ValidationError) as error:
			self.refund(shift, invoice, *payments, **changes)
		self.assertIn(words, str(error.exception))


class TestTheSettingOfTheRefund(TillThatRefunds):
	def said(self, answer):
		return next(one for one in answer["accepted"] if one["currency"] == self.other)["refund_in_currency"]

	def test_a_currency_just_accepted_is_refunded_in_the_company_s_money(self):
		self.assertEqual(self.said(_as(MANAGER, currencies.get_till_currencies, PROFILE)), 0)

	def test_the_till_manager_chooses_and_changes_his_mind(self):
		self.assertEqual(self.said(self.refund_in_it()), 1)
		self.assertEqual(self.record().refund_in_currency, 1)
		self.assertEqual(self.said(self.refund_in_it("0")), 0)

	def test_the_change_and_the_refund_are_two_choices(self):
		self.refund_in_it()
		self.assertEqual(self.record().change_in_currency, 0)
		_as(MANAGER, currencies.set_till_currency_change, PROFILE, self.other, 1)
		self.refund_in_it(0)
		self.assertEqual(self.record().change_in_currency, 1)

	def test_nobody_else_chooses(self):
		for user in (TILL, PORTAL_USER, "Guest"):
			with self.subTest(user=user), self.assertRaises(frappe.PermissionError):
				self.refund_in_it(user=user)
		self.assertEqual(self.record().refund_in_currency, 0)

	def test_a_currency_the_till_does_not_accept_has_no_refund(self):
		_as(OFFICE, currencies.stop_till_currency, PROFILE, self.other)
		with self.assertRaises(frappe.DoesNotExistError):
			self.refund_in_it()

	def test_a_till_copied_from_this_one_refunds_the_same_way(self):
		self.refund_in_it()
		copied = frappe.copy_doc(frappe.get_doc("POS Profile", PROFILE))
		copied.applicable_for_users = []
		copied.insert(ignore_permissions=True, set_name=f"{PROFILE} copied")
		self.assertEqual(
			frappe.db.get_value(
				currencies.RECORD, {"pos_profile": copied.name, "currency": self.other}, "refund_in_currency"
			),
			1,
		)

	def test_a_site_not_migrated_yet_still_answers(self):
		real = Meta.has_field
		before = patch.object(
			Meta,
			"has_field",
			autospec=True,
			side_effect=lambda meta, name: name != currencies.REFUND and real(meta, name),
		)
		shift = self.open()
		invoice = self.pay(shift, self.notes())
		with before:
			(drawer,) = currency_drawers.accepted(PROFILE).values()
			self.assertEqual((drawer.currency, drawer.get("refund_in_currency")), (self.other, None))
			self.assertEqual(self.offered(invoice, shift)["by_default"], 0)


class TestWhatTheRefundWindowIsTold(TillThatRefunds):
	def test_the_currency_the_rate_of_the_ticket_and_what_the_sale_left(self):
		shift = self.open()
		invoice = self.pay(shift, self.notes())
		# The rate moves after the sale: the refund gives back at the one of the ticket
		self.set_rate(currencies.FIXED, 0.95, user=MANAGER)

		told = self.offered(invoice, shift)
		self.assertEqual(
			(told["mode_of_payment"], told["currency"], told["symbol"]), (MODE, self.other, self.symbol)
		)
		self.assertEqual((told["rate"], told["left"], told["paid"]), (RATE, 20, PRICE))
		self.assertEqual((told["by_default"], told["with_coins"]), (0, 0))

	def test_it_follows_the_two_settings(self):
		shift = self.open()
		invoice = self.pay(shift, self.notes())
		self.refund_in_it()
		_as(MANAGER, currencies.set_till_currency_change, PROFILE, self.other, 1)
		told = self.offered(invoice, shift)
		self.assertEqual((told["by_default"], told["with_coins"]), (1, 1))

	def test_the_rows_it_starts_from_stay_in_the_company_s_money(self):
		self.refund_in_it()
		shift = self.open()
		invoice = self.pay(
			shift, self.notes(10), {"mode_of_payment": self.cash, "amount": 3.2, "type": "Cash"}
		)
		prepared = _as(TILL, invoices.prepare_return_invoice, invoice.name, shift.name)
		(row,) = prepared["_original_invoice"]["payments"]
		self.assertEqual((row["mode_of_payment"], flt(row["amount"], 2)), (self.cash, PRICE))
		self.assertEqual(prepared["_original_invoice"]["in_currency"]["left"], 10)

	def test_the_change_gone_in_the_company_s_money_is_no_part_of_what_was_paid(self):
		shift = self.open()
		invoice = self.pay(shift, self.notes(10), {"mode_of_payment": self.cash, "amount": 5, "type": "Cash"})
		self.assertEqual(flt(invoice.change_amount, 2), 1.8)
		prepared = _as(TILL, invoices.prepare_return_invoice, invoice.name, shift.name)
		(row,) = prepared["_original_invoice"]["payments"]
		self.assertEqual((row["mode_of_payment"], flt(row["amount"], 2)), (self.cash, PRICE))
		told = prepared["_original_invoice"]["in_currency"]
		self.assertEqual((told["left"], told["paid"], told["home_mode"]), (10, 7.5, self.cash))

	def test_what_already_went_back_is_taken_off(self):
		shift = self.open()
		invoice = self.pay(shift, self.notes(), price=6.25, items=self.two(6.25))
		self.refund(shift, invoice, self.back(6.75, 6.25), price=6.25)
		self.assertEqual(self.offered(invoice, shift)["left"], 13.25)

	def two(self, price):
		return [{"item_code": self.item, "qty": 2, "rate": price, "price_list_rate": price}]

	def test_a_sale_paid_in_the_company_s_money_is_refunded_in_it(self):
		self.refund_in_it()
		shift = self.open()
		invoice = self.pay(shift, {"mode_of_payment": self.cash, "amount": 20, "type": "Cash"})
		self.assertIsNone(self.offered(invoice, shift))

	def test_a_session_without_that_drawer_refunds_in_the_company_s_money(self):
		self.refund_in_it()
		shift = self.open()
		invoice = self.pay(shift, self.notes())
		self.close(shift, home=193.9, other=70)
		_as(OFFICE, currencies.stop_till_currency, PROFILE, self.other)
		later = self.open_with([{"mode_of_payment": self.cash, "opening_amount": 200}])
		self.assertIsNone(self.offered(invoice, later))
		# Accepted again since: the session under way still has no drawer to take the notes from
		self.accept()
		self.assertIsNone(self.offered(invoice, later))


class TestARefundGoesBackInTheCurrency(TillThatRefunds):
	def sold(self, *payments, **changes):
		shift = self.open()
		return shift, self.pay(shift, *(payments or [self.notes()]), **changes)

	def balance(self, account):
		"""(in the company's money, in the account's own currency), of these sales only: the account was made for this till."""
		row = frappe.db.sql(
			"""select sum(debit - credit), sum(debit_in_account_currency - credit_in_account_currency)
			from `tabGL Entry` where account = %s and is_cancelled = 0""",
			account,
		)[0]
		return flt(row[0], 2), flt(row[1], 2)

	# ------------------------------------------------------------------------------------------------ the credit note
	def test_the_credit_note_stays_in_the_company_s_money_and_says_what_left_the_drawer(self):
		shift, invoice = self.sold()
		note = self.refund(shift, invoice, self.back())

		self.assertEqual((note.docstatus, note.currency, flt(note.grand_total, 2)), (1, self.home, -PRICE))
		(row,) = note.payments
		self.assertEqual((row.mode_of_payment, flt(row.amount, 2)), (MODE, -PRICE))
		self.assertEqual(
			(row.drawer_currency, flt(row.drawer_amount, 2), flt(row.drawer_change), flt(row.drawer_rate, 6)),
			(self.other, -13.45, 0, RATE),
		)
		self.assertEqual((flt(note.change_amount), flt(note.outstanding_amount, 2)), (0, 0))

	def test_the_books_take_it_off_the_account_the_sale_was_booked_on(self):
		shift, invoice = self.sold()
		note = self.refund(shift, invoice, self.back())
		booked = self.booked(note)
		self.assertEqual(booked[invoice.payments[0].account], -PRICE)
		self.assertEqual(booked[note.debit_to], 0)
		self.assertNotIn(invoice.account_for_change_amount, booked)

	def test_a_draft_then_its_submission_say_the_same(self):
		shift, invoice = self.sold()
		sent = self.sale(
			shift,
			[self.back()],
			is_return=1,
			return_against=invoice.name,
			update_outstanding_for_self=0,
			items=[
				{
					"item_code": self.item,
					"qty": -1,
					"rate": PRICE,
					"price_list_rate": PRICE,
					"sales_invoice_item": invoice.items[0].name,
				}
			],
		)
		draft = _as(TILL, invoices.update_invoice, json.dumps(sent))
		done = _as(TILL, invoices.submit_invoice, json.dumps({**sent, "name": draft["name"]}), "{}")
		(row,) = frappe.get_doc("Sales Invoice", done["name"]).payments
		self.assertEqual((flt(row.amount, 2), flt(row.drawer_amount, 2)), (-PRICE, -13.45))

	def test_notes_only_and_the_rest_in_the_company_s_money(self):
		shift, invoice = self.sold()
		note = self.refund(
			shift,
			invoice,
			self.back(10, 9.3),
			{"mode_of_payment": self.cash, "amount": 3.2, "type": "Cash"},
		)
		self.assertEqual(
			[(row.mode_of_payment, flt(row.amount, 2), flt(row.drawer_amount, 2)) for row in note.payments],
			[(MODE, -9.3, -10), (self.cash, -3.2, 0)],
		)

	# ------------------------------------------------------------------------------------------------ the closing
	def test_the_closing_expects_what_is_left_in_each_drawer(self):
		_as(MANAGER, currencies.set_till_currency_change, PROFILE, self.other, 1)
		shift, invoice = self.sold(self.notes(13.45, amount=PRICE, drawer_change=6.55))
		self.assertEqual(self.counted(shift)["expected_in_currency"], 63.45)

		self.refund(shift, invoice, self.back())
		self.assertEqual(self.counted(shift)["expected_in_currency"], 50)
		self.assertEqual(flt(self.counted(shift, self.cash)["expected_amount"], 2), 200)

	def test_the_conversion_takes_it_out_of_the_drawer_at_the_rate_of_the_ticket(self):
		# Sold at 0.93 the day before, refunded in a session that takes the currency at 0.95
		first, invoice = self.sold()
		self.close(first, home=193.9, other=70)
		self.set_rate(currencies.FIXED, 0.95, user=MANAGER)
		second = self.open(other=70)
		self.pay(second, self.notes(20, rate=0.95), price=19)
		self.refund(second, invoice, self.back())
		self.close(second, home=200, other=76.55)

		self.assertEqual(self.balance(self.record().transit_account), (0, 0))
		# 18.60 + 19.00 - 12.50, and 20 + 20 - 13.45
		self.assertEqual(self.balance(self.record().cash_account), (25.1, 26.55))

	def test_as_many_notes_in_as_out_at_two_rates_are_converted(self):
		first, invoice = self.sold(self.notes(20, amount=18.6), price=18.6)
		self.close(first, home=200, other=70)
		self.set_rate(currencies.FIXED, 0.95, user=MANAGER)
		second = self.open(other=70)
		sold = self.pay(second, self.notes(20, rate=0.95), price=19)
		note = self.refund(second, invoice, self.back(20, 18.6), price=18.6)
		self.close(second, home=200, other=70)

		entries = {
			frappe.db.get_value("Sales Invoice Payment", {"parent": name}, "drawer_entry")
			for name in (sold.name, note.name)
		}
		(entry,) = entries
		self.assertEqual(len(frappe.get_doc("Journal Entry", entry).accounts), 4)
		self.assertEqual(self.balance(self.record().transit_account), (0, 0))
		self.assertEqual(self.balance(self.record().cash_account), (19, 20))

	def test_a_session_that_only_refunds_is_converted_too(self):
		first, invoice = self.sold()
		self.close(first, home=193.9, other=70)
		second = self.open(other=70)
		note = self.refund(second, invoice, self.back())
		self.close(second, home=200, other=56.55)

		entry = frappe.get_doc(
			"Journal Entry",
			frappe.db.get_value("Sales Invoice Payment", {"parent": note.name}, "drawer_entry"),
		)
		drawer, transit = entry.accounts
		self.assertEqual((flt(drawer.credit_in_account_currency, 2), flt(drawer.credit, 2)), (13.45, PRICE))
		self.assertEqual(flt(transit.debit, 2), PRICE)

	# ------------------------------------------------------------------------------------------------ what the server refuses
	def test_the_rate_is_the_one_of_the_ticket(self):
		shift, invoice = self.sold()
		self.set_rate(currencies.FIXED, 0.95, user=MANAGER)
		words = _("The ticket {0} was not paid at this rate.").format(invoice.name)
		self.refund_refused(words, shift, invoice, self.back(13.15, rate=0.95))

	def test_no_more_goes_back_than_the_sale_left(self):
		shift, invoice = self.sold(
			self.notes(10), {"mode_of_payment": self.cash, "amount": 3.2, "type": "Cash"}
		)
		words = _("{0} {1} of the ticket {2} can still be given back, not {3}.").format(
			"10.00", self.other, invoice.name, "13.45"
		)
		self.refund_refused(words, shift, invoice, self.back())

	def test_no_more_goes_back_than_what_an_earlier_refund_left(self):
		shift, invoice = self.sold(
			self.notes(13.45, amount=PRICE),
			price=6.25,
			items=[{"item_code": self.item, "qty": 2, "rate": 6.25, "price_list_rate": 6.25}],
		)
		self.refund(shift, invoice, self.back(6.75, 6.25), price=6.25)
		words = _("{0} {1} of the ticket {2} can still be given back, not {3}.").format(
			"6.70", self.other, invoice.name, "6.75"
		)
		self.refund_refused(words, shift, invoice, self.back(6.75, 6.25), price=6.25)
		self.refund(shift, invoice, self.back(6.7, 6.25), price=6.25)

	def test_a_refund_without_its_ticket_is_in_the_company_s_money(self):
		shift, invoice = self.sold()
		words = _("{0} is not used for a refund without its ticket: give the money back in {1}.").format(
			MODE, self.home
		)
		self.refund_refused(words, shift, invoice, self.back(), return_against=None)

	def test_the_amount_is_what_the_notes_are_worth(self):
		shift, invoice = self.sold()
		self.refund_refused(self.other, shift, invoice, self.back(5))
		words = _("Say how much is given back in {0}, or give the money back in {1}.").format(
			self.other, self.home
		)
		self.refund_refused(words, shift, invoice, self.back(0))

	def test_a_sign_sent_with_it_changes_nothing(self):
		shift, invoice = self.sold()
		note = self.refund(shift, invoice, self.back(-13.45, drawer_change=-3))
		self.assertEqual(
			(flt(note.payments[0].drawer_amount, 2), flt(note.payments[0].drawer_change)), (-13.45, 0)
		)

	def test_a_sale_paid_in_the_company_s_money_gives_none_back(self):
		shift, invoice = self.sold({"mode_of_payment": self.cash, "amount": 20, "type": "Cash"})
		words = _("The ticket {0} was not paid in {1}: give the money back in {2}.").format(
			invoice.name, self.other, self.home
		)
		self.refund_refused(words, shift, invoice, self.back())

	def test_the_setting_is_what_the_window_starts_from_not_a_rule(self):
		# In the company's money while the till refunds in the currency, and the other way round (every other test)
		self.refund_in_it()
		shift, invoice = self.sold()
		note = self.refund(shift, invoice, {"mode_of_payment": self.cash, "amount": PRICE, "type": "Cash"})
		self.assertFalse(note.payments[0].drawer_currency)

	# ------------------------------------------------------------------------------------------------ its ticket
	def test_the_ticket_of_the_refund_says_what_went_back(self):
		shift, invoice = self.sold()
		said = on_the_ticket(self.refund(shift, invoice, self.back()))
		((line,),) = said.rows
		self.assertEqual((line.label, line.value), (MODE, f"-13.45 {self.other}"))
		self.assertEqual((said.change, said.rates), (None, [f"1 {self.other} = 0.93 {self.home}"]))
		self.assertEqual(said.under_the_total, [])
