# //// Neoffice — added file (no upstream equivalent).
"""The notes of another currency a session took are converted when it closes (asked on 2026-12-21).

A sale paid in euros books its worth, in the company's money, on the till's transit account. The closing empties that account into the
drawer in euros, which is an account in euros: the notes that came in, for what the sales booked. Nobody chooses a rate: it is the one
the sales give (30 € worth 28.10 is 0.936667). One entry for a session closed alone, one for all the sessions closed together, with a
line for each cashier. A closing is never held back by that entry: what could not be converted waits for the next closing of the till.
The suite rolls everything back.
"""

import json
from unittest.mock import patch

import frappe
from frappe import _
from frappe.utils import flt, getdate

from pos_next import currency_conversion, reopening
from pos_next.api import invoices, open_shifts
from pos_next.tests.test_a_sale_is_paid_in_another_currency import TillPaidInAnotherCurrency
from pos_next.tests.test_each_drawer_opens_and_closes_in_its_currency import MODE, OFFICE, RATE
from pos_next.tests.test_till_closing_needs_the_till import MANAGER, OTHER_TILL, PROFILE, TILL, _as
from pos_next.till_settings import currencies


class TestTheNotesOfAClosedSessionAreConverted(TillPaidInAnotherCurrency):
	def setUp(self):
		super().setUp()
		self.accounts = self.record()

	# ------------------------------------------------------------------------------------------------ helpers
	def entries(self):
		"""The submitted entries that moved the drawer in the other currency, oldest first."""
		return frappe.get_all(
			"Journal Entry",
			filters=[
				["Journal Entry Account", "account", "=", self.accounts.cash_account],
				["Journal Entry", "docstatus", "=", 1],
			],
			pluck="name",
			order_by="`tabJournal Entry`.creation asc",
			distinct=True,
		)

	def the_entry(self):
		(name,) = self.entries()
		return frappe.get_doc("Journal Entry", name)

	def balance(self, account):
		"""(in the company's money, in the account's own currency) of an account, of these sales only: it was made for this till."""
		row = frappe.db.sql(
			"""select sum(debit - credit), sum(debit_in_account_currency - credit_in_account_currency)
			from `tabGL Entry` where account = %s and is_cancelled = 0""",
			account,
		)[0]
		return flt(row[0], 2), flt(row[1], 2)

	def in_the_drawer(self):
		return self.balance(self.accounts.cash_account)

	def in_transit(self):
		return self.balance(self.accounts.transit_account)[0]

	def close_all(self, *counts):
		return _as(MANAGER, open_shifts.close_open_shifts, PROFILE, json.dumps(dict(counts)))

	def two_sessions(self):
		"""20 at 0.93 for one cashier, 10 for the other."""
		first, second = self.open(), self.open(OTHER_TILL, home=100, other=20)
		self.pay(first, self.notes())
		self.pay(second, self.notes(10), user=OTHER_TILL, price=9)
		counts = (
			(first.name, {self.cash: 193.9, MODE: 70}),
			(second.name, {self.cash: 99.7, MODE: 30}),
		)
		return first, second, counts

	# ------------------------------------------------------------------------------------------------ one session
	def test_the_closing_moves_the_notes_from_the_transit_account_to_their_drawer(self):
		shift = self.open()
		self.pay(shift, self.notes())
		self.assertEqual((self.in_transit(), self.in_the_drawer()), (18.6, (0, 0)))

		closing = self.close(shift, home=193.9, other=70)

		self.assertEqual((self.in_transit(), self.in_the_drawer()), (0, (18.6, 20)))
		entry = self.the_entry()
		self.assertEqual((entry.cheque_no, entry.multi_currency), (closing.name, 1))
		self.assertEqual(getdate(entry.posting_date), getdate(closing.posting_date))
		self.assertEqual(flt(entry.total_debit, 2), 18.6)

	def test_the_rate_is_the_one_the_sales_give(self):
		shift = self.open()
		self.pay(shift, self.notes())
		self.set_rate(currencies.FIXED, 0.95)
		self.pay(shift, self.notes(10, rate=0.95), price=9)

		self.close(shift, other=80)

		self.assertEqual((self.in_transit(), self.in_the_drawer()), (0, (28.1, 30)))
		line = next(row for row in self.the_entry().accounts if row.account == self.accounts.cash_account)
		self.assertAlmostEqual(line.exchange_rate, 28.1 / 30, places=8)

	def test_a_currency_worth_as_much_as_the_company_s_is_not_given_the_rate_of_the_day(self):
		self.set_rate(currencies.FIXED, 1)
		shift = self.open()
		self.pay(shift, self.notes(rate=1))

		with patch(
			"erpnext.accounts.doctype.journal_entry.journal_entry.get_exchange_rate", return_value=0.9
		):
			self.close(shift, other=70)

		self.assertEqual((self.in_transit(), self.in_the_drawer()), (0, (20, 20)))

	def test_what_the_sales_brought_is_converted_whatever_was_counted(self):
		shift = self.open()
		self.pay(shift, self.notes())

		self.close(shift, home=193.9, other=65)

		self.assertEqual((self.in_transit(), self.in_the_drawer()), (0, (18.6, 20)))

	def test_a_session_without_notes_books_nothing(self):
		shift = self.open()
		self.pay(shift, {"mode_of_payment": self.cash, "amount": 12.5, "type": "Cash"})

		self.close(shift, home=212.5)

		self.assertEqual(self.entries(), [])

	def test_notes_are_converted_once(self):
		first = self.open()
		self.pay(first, self.notes())
		self.close(first, other=70)
		second = self.open(other=70)
		self.pay(second, self.notes(10), price=9)

		self.close(second, other=80)

		self.assertEqual(len(self.entries()), 2)
		self.assertEqual((self.in_transit(), self.in_the_drawer()), (0, (27.9, 30)))

	def test_a_sale_made_offline_that_comes_after_the_closing_waits_for_the_next_one(self):
		shift = self.open()
		self.pay(shift, self.notes())
		self.close(shift, other=70)
		late = self.sale(shift, [self.notes(10)], price=9, offline_id="pos_offline_test-late-notes")
		_as(TILL, invoices.submit_invoice, json.dumps(late), "{}")
		self.assertEqual(self.in_transit(), 9.3)

		self.close(self.open(OTHER_TILL), user=OTHER_TILL)

		self.assertEqual((self.in_transit(), self.in_the_drawer()), (0, (27.9, 30)))

	def test_a_session_still_open_keeps_its_notes(self):
		open_one = self.open(OTHER_TILL, home=100, other=20)
		self.pay(open_one, self.notes(10), user=OTHER_TILL, price=9)
		shift = self.open()
		self.pay(shift, self.notes())

		self.close(shift, other=70)

		self.assertEqual((self.in_transit(), self.in_the_drawer()), (9.3, (18.6, 20)))

	def test_the_till_cannot_say_that_notes_are_converted_already(self):
		shift = self.open()
		self.pay(shift, self.notes(drawer_entry="ACC-JV-ANY"))

		self.close(shift, other=70)

		self.assertEqual(self.in_transit(), 0)

	# ------------------------------------------------------------------------------------------------ every session
	def test_the_sessions_closed_together_make_one_entry_with_a_line_for_each_cashier(self):
		first, second, counts = self.two_sessions()

		result = self.close_all(*counts)

		self.assertEqual(result["failed"], [])
		self.assertEqual((self.in_transit(), self.in_the_drawer()), (0, (27.9, 30)))
		lines = [row for row in self.the_entry().accounts if row.account == self.accounts.cash_account]
		self.assertEqual([flt(row.debit_in_account_currency) for row in lines], [20, 10])
		for shift, line in zip((first, second), lines, strict=True):
			closing = frappe.db.get_value("POS Opening Shift", shift.name, "pos_closing_shift")
			self.assertIn(closing, line.user_remark)

	# ------------------------------------------------------------------------------------------------ a closing cancelled
	def test_a_closing_cancelled_takes_its_notes_back_and_the_next_one_converts_them(self):
		shift = self.open()
		self.pay(shift, self.notes())
		closing = self.close(shift, other=70)

		_as(MANAGER, reopening.reopen_the_day, closing.name, "Counted wrong")

		self.assertEqual((self.in_transit(), self.in_the_drawer()), (18.6, (0, 0)))
		self.close(shift, other=70)
		self.assertEqual((self.in_transit(), self.in_the_drawer()), (0, (18.6, 20)))
		self.assertEqual(len(self.entries()), 1)

	def test_one_of_the_closings_made_together_cancelled_leaves_the_others_converted(self):
		first, second, counts = self.two_sessions()
		self.close_all(*counts)
		common = self.the_entry()
		closing = frappe.get_doc("POS Closing Shift", {"pos_opening_shift": first.name, "docstatus": 1})

		_as(MANAGER, reopening.reopen_the_day, closing.name, "Counted wrong")

		self.assertEqual(frappe.db.get_value("Journal Entry", common.name, "docstatus"), 2)
		self.assertEqual((self.in_transit(), self.in_the_drawer()), (18.6, (9.3, 10)))
		other = frappe.db.get_value("POS Opening Shift", second.name, "pos_closing_shift")
		self.assertEqual(self.the_entry().cheque_no, other)

	def test_a_closing_is_cancelled_even_when_the_entry_of_the_others_is_refused(self):
		first, _second, counts = self.two_sessions()
		self.close_all(*counts)
		closing = frappe.get_doc("POS Closing Shift", {"pos_opening_shift": first.name, "docstatus": 1})

		with patch.object(currency_conversion, "_book", side_effect=frappe.ValidationError("refused")):
			_as(MANAGER, reopening.reopen_the_day, closing.name, "Counted wrong")

		self.assertEqual(frappe.db.get_value("POS Closing Shift", closing.name, "docstatus"), 2)
		self.assertEqual((self.in_transit(), self.in_the_drawer()), (27.9, (0, 0)))

	def test_the_entry_is_not_cancelled_apart_from_its_closing(self):
		shift = self.open()
		self.pay(shift, self.notes())
		closing = self.close(shift, other=70)

		with self.assertRaises(frappe.ValidationError) as error:
			_as(OFFICE, self.the_entry().cancel)

		self.assertIn(closing.name, str(error.exception))
		self.assertEqual(self.in_transit(), 0)

	# ------------------------------------------------------------------------------------------------ an entry that cannot be made
	def test_the_till_closes_even_when_the_entry_is_refused_and_the_next_closing_makes_it(self):
		shift = self.open()
		self.pay(shift, self.notes())
		frappe.db.set_value("Account", self.accounts.cash_account, "disabled", 1)
		frappe.clear_document_cache("Account", self.accounts.cash_account)
		said = len(frappe.local.message_log)

		with patch.object(currency_conversion.frappe, "log_error") as log:
			closing = self.close(shift, other=70)

		self.assertEqual(closing.docstatus, 1)
		self.assertEqual((self.entries(), self.in_transit()), ([], 18.6))
		log.assert_called_once()
		self.assertIn(PROFILE, log.call_args.args[0])
		self.assertEqual(
			len(frappe.local.message_log), said, "the cashier is not told what only the office can solve"
		)

		frappe.db.set_value("Account", self.accounts.cash_account, "disabled", 0)
		frappe.clear_document_cache("Account", self.accounts.cash_account)
		self.close(self.open(OTHER_TILL), user=OTHER_TILL)
		self.assertEqual((self.in_transit(), self.in_the_drawer()), (0, (18.6, 20)))
