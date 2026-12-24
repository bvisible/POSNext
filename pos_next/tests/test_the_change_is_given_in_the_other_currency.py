# //// Neoffice — added file (no upstream equivalent).
"""A till that takes another currency may give the change in it (asked on 2026-12-22, coins taken then too: 2026-12-24).

A sale of 12.50 at 0.93 asks 13.45 in the other currency. 20 are handed over, 6.55 go back in it: the drawer keeps 13.45, which pay the
12.50, and nothing leaves the drawer of the company's money. The payment says what the drawer keeps and what was given back; the closing,
the books and the list of the tickets then read it as any payment. The till manager chooses at any time how the change is given, and the
sales already made stay as they are. The suite rolls everything back.
"""

import json
from unittest.mock import patch

import frappe
from frappe import _
from frappe.model.meta import Meta
from frappe.utils import flt

from pos_next import currency_drawers
from pos_next.api import invoices, open_shifts, shift_tickets
from pos_next.api.pos_profile import get_payment_methods
from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import _get_cash_mode_of_payment
from pos_next.tests.test_a_sale_is_paid_in_another_currency import PRICE, TillPaidInAnotherCurrency
from pos_next.tests.test_each_drawer_opens_and_closes_in_its_currency import (
	MODE,
	OFFICE,
	PORTAL_USER,
	RATE,
)
from pos_next.tests.test_till_closing_needs_the_till import MANAGER, OTHER_TILL, PROFILE, TILL, _as
from pos_next.till_settings import currencies


class TillThatGivesChangeInTheOtherCurrency(TillPaidInAnotherCurrency):
	def setUp(self):
		super().setUp()
		self.once_accepted = self.record().change_in_currency
		self.give_change_in_it()

	def give_change_in_it(self, wanted=1, user=MANAGER):
		return _as(user, currencies.set_till_currency_change, PROFILE, self.other, wanted)

	def paid(self, handed=20, back=6.55, rate=RATE, amount=PRICE, **changes):
		"""The payment as the till sends it: what the drawer keeps, and what went back in the same currency."""
		return self.notes(
			flt(handed - back, 2), rate=rate, **{"amount": amount, "drawer_change": back, **changes}
		)


class TestTheSettingOfTheChange(TillThatGivesChangeInTheOtherCurrency):
	def said(self, answer):
		return next(one for one in answer["accepted"] if one["currency"] == self.other)["change_in_currency"]

	def test_the_till_manager_chooses_and_changes_his_mind(self):
		self.assertEqual(self.said(_as(MANAGER, currencies.get_till_currencies, PROFILE)), 1)
		self.assertEqual(self.said(self.give_change_in_it(0)), 0)
		self.assertEqual(self.said(self.give_change_in_it("1")), 1)
		self.assertEqual(self.record().change_in_currency, 1)

	def test_a_currency_just_accepted_gives_the_change_in_the_company_s_money(self):
		self.assertEqual(self.once_accepted, 0)

	def test_nobody_else_chooses(self):
		for user in (TILL, PORTAL_USER, "Guest"):
			with self.subTest(user=user), self.assertRaises(frappe.PermissionError):
				self.give_change_in_it(0, user=user)
		self.assertEqual(self.record().change_in_currency, 1)

	def test_a_currency_the_till_does_not_accept_has_no_change(self):
		_as(OFFICE, currencies.stop_till_currency, PROFILE, self.other)
		with self.assertRaises(frappe.DoesNotExistError):
			self.give_change_in_it(0)

	def test_choosing_writes_no_rate(self):
		before = len(self.record().rates)
		self.give_change_in_it(0)
		self.assertEqual(len(self.record().rates), before)

	def test_the_till_is_told_with_its_methods(self):
		def told():
			methods = _as(TILL, get_payment_methods, PROFILE)
			return {method["mode_of_payment"]: method.get("change_in_currency") for method in methods}

		self.open()
		self.assertEqual((told()[MODE], told()[self.cash]), (1, None))
		self.give_change_in_it(0)
		self.assertEqual(told()[MODE], 0)

	def test_a_till_copied_from_this_one_gives_the_change_the_same_way(self):
		copied = frappe.copy_doc(frappe.get_doc("POS Profile", PROFILE))
		copied.applicable_for_users = []
		copied.insert(ignore_permissions=True, set_name=f"{PROFILE} copied")
		self.assertEqual(
			frappe.db.get_value(
				currencies.RECORD,
				{"pos_profile": copied.name, "currency": self.other},
				"change_in_currency",
			),
			1,
		)

	def test_a_site_not_migrated_yet_still_answers(self):
		real = Meta.has_field
		before = patch.object(
			Meta,
			"has_field",
			autospec=True,
			side_effect=lambda meta, name: name != currencies.CHANGE and real(meta, name),
		)
		with before:
			(drawer,) = currency_drawers.accepted(PROFILE).values()
		self.assertEqual((drawer.currency, drawer.get("change_in_currency")), (self.other, None))


class TestTheChangeIsGivenInTheOtherCurrency(TillThatGivesChangeInTheOtherCurrency):
	# ------------------------------------------------------------------------------------------------ the sale
	def test_the_payment_is_what_is_owed_and_says_what_stays_and_what_went_back(self):
		invoice = self.pay(self.open(), self.paid())

		(row,) = invoice.payments
		self.assertEqual((row.mode_of_payment, flt(row.amount, 2)), (MODE, PRICE))
		self.assertEqual(
			(row.drawer_currency, flt(row.drawer_amount, 2), flt(row.drawer_change, 2)),
			(self.other, 13.45, 6.55),
		)
		self.assertEqual(
			(flt(invoice.paid_amount, 2), flt(invoice.change_amount, 2), flt(invoice.outstanding_amount, 2)),
			(PRICE, 0, 0),
		)

	def test_the_exact_amount_in_coins_gives_nothing_back(self):
		invoice = self.pay(self.open(), self.paid(13.45, 0))
		(row,) = invoice.payments
		self.assertEqual((flt(row.drawer_amount, 2), flt(row.drawer_change, 2)), (13.45, 0))

	def test_a_sale_sent_whole_as_an_offline_one_keeps_what_went_back(self):
		sale = self.sale(self.open(), [self.paid()])
		# The manager changed his mind before the till was online again: the sale is made
		self.give_change_in_it(0)
		done = _as(TILL, invoices.submit_invoice, json.dumps(sale), "{}")
		(row,) = frappe.get_doc("Sales Invoice", done["name"]).payments
		self.assertEqual((flt(row.drawer_amount, 2), flt(row.drawer_change, 2)), (13.45, 6.55))

	def test_this_sale_only_gives_the_change_in_the_company_s_money(self):
		shift = self.open()
		invoice = self.pay(shift, self.notes())
		(row,) = invoice.payments
		self.assertEqual((flt(row.drawer_amount), flt(row.drawer_change)), (20, 0))
		self.assertEqual(flt(invoice.change_amount, 2), 6.1)
		self.assertEqual(flt(self.counted(shift, self.cash)["expected_amount"], 2), 193.9)

	def test_only_the_transit_account_is_booked(self):
		invoice = self.pay(self.open(), self.paid())
		self.assertEqual(
			{account: amount for account, amount in self.booked(invoice).items() if amount > 0},
			{invoice.payments[0].account: PRICE},
		)
		self.assertNotIn(invoice.account_for_change_amount, self.booked(invoice))

	def test_the_company_s_money_gives_nothing_back_in_another_currency(self):
		invoice = self.pay(self.open(), self.paid(mode_of_payment=self.cash))
		self.assertEqual(flt(invoice.payments[0].drawer_change), 0)

	# ------------------------------------------------------------------------------------------------ what the till says is checked
	def test_what_stays_in_the_drawer_pays_the_sale(self):
		shift = self.open()
		# The whole 20 kept for a sale of 12.50, or less kept than the sale is worth
		self.refused("18.60", shift, self.paid(back=0, drawer_change=6.55))
		self.refused("9.77", shift, self.paid(back=9.5))

	def test_less_than_nothing_never_goes_back(self):
		self.refused(
			_("What is given back in {0} cannot be less than zero.").format(self.other),
			self.open(),
			self.paid(13.45, 0, drawer_change=-5),
		)

	def test_five_cents_of_a_dearer_currency_are_worth_more_than_five_centimes(self):
		self.set_rate(currencies.FIXED, 1.13)
		# 12.44 / 1.13 is 11.0089: 11.05 are asked, worth 12.4865
		shift = self.open()
		invoice = self.pay(
			shift, self.paid(20, 8.95, rate=1.13, amount=12.43), price=12.43, rounding_adjustment=0
		)
		self.assertEqual(flt(invoice.payments[0].drawer_amount, 2), 11.05)
		self.refused("12.49", shift, self.paid(20, 8.95, rate=1.13, amount=12.4), price=12.4)

	# ------------------------------------------------------------------------------------------------ the closing
	def test_the_drawer_expects_what_came_in_less_what_went_back(self):
		shift = self.open()
		self.pay(shift, self.paid())

		self.assertEqual(self.counted(shift)["expected_in_currency"], 63.45)
		self.assertEqual(flt(self.counted(shift, self.cash)["expected_amount"], 2), 200)
		closing = self.close(shift, home=200, other=63.45)
		drawer = self.drawer(closing)
		self.assertEqual((flt(drawer.difference_in_currency), flt(drawer.difference)), (0, 0))

	def test_the_closing_moves_what_stays_to_its_drawer(self):
		shift = self.open()
		self.pay(shift, self.paid())
		self.close(shift, home=200, other=63.45)

		record = self.record()
		moved = frappe.get_all(
			"GL Entry",
			filters={"account": record.cash_account, "is_cancelled": 0},
			fields=["debit", "debit_in_account_currency"],
		)
		self.assertEqual(
			[(flt(r.debit, 2), flt(r.debit_in_account_currency, 2)) for r in moved], [(PRICE, 13.45)]
		)
		left = frappe.db.sql(
			"select sum(debit - credit) from `tabGL Entry` where account = %s and is_cancelled = 0",
			record.transit_account,
		)[0][0]
		self.assertEqual(flt(left, 2), 0)

	def test_the_windows_of_the_closing_know_which_drawer_gives_change(self):
		shift = self.open()
		self.assertEqual(self.figures(shift).change_in_currency, [MODE])
		together = _as(MANAGER, open_shifts.get_open_shifts_recap, PROFILE)
		self.assertEqual(together["change_in_currency"], [MODE])
		self.give_change_in_it(0)
		self.assertEqual(self.figures(shift).change_in_currency, [])
		self.assertEqual(_as(MANAGER, open_shifts.get_open_shifts_recap, PROFILE)["change_in_currency"], [])

	def test_the_list_of_the_tickets_takes_nothing_off_the_cash(self):
		shift = self.open()
		invoice = self.pay(shift, self.paid())
		listed = _as(TILL, shift_tickets.get_shift_tickets, PROFILE)
		ticket = next(one for one in listed["tickets"] if one["name"] == invoice.name)
		self.assertEqual(
			[(row["mode_of_payment"], row["amount"]) for row in ticket["payments"]], [(MODE, PRICE)]
		)

	def test_a_refund_still_goes_back_in_the_company_s_money(self):
		shift = self.open()
		invoice = self.pay(shift, self.paid())
		prepared = _as(TILL, invoices.prepare_return_invoice, invoice.name, shift.name)
		(row,) = prepared["_original_invoice"]["payments"]
		self.assertEqual((row["mode_of_payment"], flt(row["amount"], 2)), (self.cash, PRICE))
		self.assertEqual(self.cash, _get_cash_mode_of_payment(PROFILE))

	def test_two_cashiers_each_give_their_own_change(self):
		mine, hers = self.open(), self.open(OTHER_TILL, home=100, other=20)
		self.pay(mine, self.paid())
		self.pay(hers, self.paid(50, 36.55), user=OTHER_TILL)
		self.assertEqual(self.counted(mine)["expected_in_currency"], 63.45)
		figures = self.figures(hers, OTHER_TILL)
		drawer = next(row for row in figures.payment_reconciliation if row["mode_of_payment"] == MODE)
		self.assertEqual(drawer["expected_in_currency"], 33.45)
