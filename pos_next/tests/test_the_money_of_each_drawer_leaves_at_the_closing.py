# //// Neoffice — added file (no upstream equivalent).
"""The money of each drawer leaves at the closing, in its own currency (asked on 2026-12-21, design validated on 2026-12-23).

Until then the closing took francs out only: the euros it had counted stayed in the till. It now takes an amount out of each drawer, in
the drawer's currency, never more than what was counted in it. The euros go where the francs go, to the account of the till's withdrawal
template, for what the books say they are worth: the value the sales gave them, a rate nobody chooses. One entry for a session closed
alone, one for all the sessions closed together, with a line for each person and each drawer. What stays is proposed at the next opening,
and the paper says what left and what stays in each currency. The suite rolls everything back.
"""

import json
from unittest.mock import patch

import frappe
from frappe import _
from frappe.tests.roles import as_role
from frappe.utils import flt, getdate

from pos_next import cash_movement, reopening
from pos_next.api import eod_report, open_shifts, shifts
from pos_next.tests import test_the_notes_of_a_closed_session_are_converted as conversion_scene
from pos_next.tests.test_a_sale_is_paid_in_another_currency import TillPaidInAnotherCurrency
from pos_next.tests.test_each_drawer_opens_and_closes_in_its_currency import MODE, RATE
from pos_next.tests.test_till_cash_movements import CashMovementFixture, _fixture_fields
from pos_next.tests.test_till_closing_needs_the_till import MANAGER, OTHER_TILL, PROFILE, TILL, _as
from pos_next.till_settings import currencies

WITHDRAWAL = "_PNXT cashmove Takings to the bank"


class TestTheMoneyOfEachDrawerLeavesAtTheClosing(TillPaidInAnotherCurrency):
	balance = conversion_scene.TestTheNotesOfAClosedSessionAreConverted.balance
	two_sessions = conversion_scene.TestTheNotesOfAClosedSessionAreConverted.two_sessions
	_account, _group, _template = (
		CashMovementFixture._account,
		CashMovementFixture._group,
		CashMovementFixture._template,
	)

	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		_fixture_fields()

	def setUp(self):
		super().setUp()
		self.accounts = self.record()
		self.definitions, self.cached_accounts = {}, []
		self.addCleanup(CashMovementFixture._forget_accounts, self)
		CashMovementFixture._use_company(self, self.till.company)
		self.drawer_at_home = cash_movement.till_cash_account(PROFILE, self.till.company)
		self.transfer = self._account("Takings on their way", "Asset")
		self._template("Takings to the bank", self.drawer_at_home, self.transfer, "Credit", 1)
		self._read_the_templates_declared()
		self.settings = frappe.db.get_value("POS Settings", {"pos_profile": PROFILE}) or (
			frappe.get_doc({"doctype": "POS Settings", "pos_profile": PROFILE})
			.insert(ignore_permissions=True)
			.name
		)
		self.withdraws_with(WITHDRAWAL)

	# ------------------------------------------------------------------------------------------------ helpers
	def _read_the_templates_declared(self):
		"""A site without the theme has no direction on a template: it is given the definitions declared here."""
		real = cash_movement.template_definition
		declared = patch.object(
			cash_movement,
			"template_definition",
			side_effect=lambda name: self.definitions.get(name) or real(name),
		)
		declared.start()
		self.addCleanup(declared.stop)

	def withdraws_with(self, template):
		frappe.db.set_value(
			"POS Settings", self.settings, {"enabled": 1, "closing_withdrawal_template": template}
		)

	def take_out(self, shift, home=0, other=0, counted=(193.9, 70), user=TILL):
		"""Close a session as the till does, some money taken out of each of its drawers."""
		figures = self.figures(shift, user)
		in_home, in_other = counted
		for row in figures.payment_reconciliation:
			if row["mode_of_payment"] == MODE:
				row.update(
					{"closing_in_currency": in_other, "closing_amount": 0, "withdrawn_in_currency": other}
				)
			else:
				row["closing_amount"] = (
					in_home if row["mode_of_payment"] == self.cash else row["expected_amount"]
				)
		figures.cash_withdrawal_amount = home
		figures.cash_remaining_balance = in_home - home
		return frappe.get_doc(
			"POS Closing Shift", _as(user, shifts.submit_closing_shift, json.dumps(figures))["name"]
		)

	def withdrawals(self):
		"""The submitted entries that took money to the transfer account, oldest first."""
		return frappe.get_all(
			"Journal Entry",
			filters=[
				["Journal Entry Account", "account", "=", self.transfer],
				["Journal Entry", "docstatus", "=", 1],
			],
			pluck="name",
			order_by="`tabJournal Entry`.creation asc",
			distinct=True,
		)

	def the_withdrawal(self):
		(name,) = self.withdrawals()
		return frappe.get_doc("Journal Entry", name)

	def lines(self, entry, account):
		"""What an entry did to an account: (in its currency, worth) line by line."""
		return [
			(
				flt(row.debit_in_account_currency) - flt(row.credit_in_account_currency),
				flt(flt(row.debit) - flt(row.credit), 2),
			)
			for row in entry.accounts
			if row.account == account
		]

	def closed(self, shift):
		return frappe.get_doc(
			"POS Closing Shift", frappe.db.get_value("POS Opening Shift", shift.name, "pos_closing_shift")
		)

	def close_all(self, counts, home=0, other=None):
		return _as(
			MANAGER,
			open_shifts.close_open_shifts,
			PROFILE,
			json.dumps(dict(counts)),
			home,
			None,
			json.dumps({MODE: other}) if other else None,
		)

	# ------------------------------------------------------------------------------------------------ one session
	def test_each_drawer_gives_what_was_taken_out_of_it_to_the_same_account(self):
		shift = self.open(other=0)
		self.pay(shift, self.notes())
		home_before = self.balance(self.drawer_at_home)[0]

		closing = self.take_out(shift, home=150, other=20, counted=(193.9, 20))

		entry = self.the_withdrawal()
		self.assertEqual(self.lines(entry, self.drawer_at_home), [(-150, -150)])
		self.assertEqual(self.lines(entry, self.accounts.cash_account), [(-20, -18.6)])
		self.assertEqual(self.lines(entry, self.transfer), [(150, 150), (18.6, 18.6)])
		self.assertEqual(self.balance(self.accounts.cash_account), (0, 0))
		self.assertEqual(self.balance(self.drawer_at_home)[0], flt(home_before - 150, 2))
		self.assertEqual((entry.multi_currency, entry.cheque_no), (1, closing.name))
		self.assertEqual(getdate(entry.posting_date), getdate(closing.posting_date))
		self.assertEqual(flt(self.drawer(closing).withdrawn_in_currency), 20)

	def test_the_notes_leave_for_what_the_sales_gave_them_whatever_the_rate_is_now(self):
		shift = self.open(other=0)
		self.pay(shift, self.notes())
		self.set_rate(currencies.FIXED, 0.95)
		self.pay(shift, self.notes(10, rate=0.95), price=9)

		self.take_out(shift, other=15, counted=(180, 30))

		# 30 notes worth 28.10: half of them leave for half of it, the rest stays at the same value
		self.assertEqual(self.lines(self.the_withdrawal(), self.accounts.cash_account), [(-15, -14.05)])
		self.assertEqual(self.balance(self.accounts.cash_account), (14.05, 15))

	def test_notes_the_books_do_not_know_leave_at_the_rate_of_the_session(self):
		# 50 were in the drawer when it opened, and no entry ever put them there
		shift = self.open()
		self.pay(shift, self.notes())

		self.take_out(shift, other=70)

		self.assertEqual(
			self.lines(self.the_withdrawal(), self.accounts.cash_account), [(-70, flt(-18.6 - 50 * RATE, 2))]
		)

	def test_francs_alone_leave_as_they_did(self):
		shift = self.open()

		closing = self.take_out(shift, home=40, counted=(200, 50))

		entry = self.the_withdrawal()
		self.assertEqual((entry.multi_currency, len(entry.accounts)), (0, 2))
		self.assertEqual(self.lines(entry, self.drawer_at_home), [(-40, -40)])
		self.assertEqual(entry.posa_cash_movement_closing, closing.name)
		self.assertFalse(entry.accounts[0].user_remark)

	def test_nothing_taken_out_books_nothing(self):
		self.take_out(self.open(), counted=(200, 50))

		self.assertEqual(self.withdrawals(), [])

	def test_what_stays_in_each_drawer_is_proposed_at_the_next_opening(self):
		self.take_out(self.open(), home=150, other=30, counted=(200, 50))

		proposed = _as(TILL, shifts.get_suggested_opening_balance, PROFILE)

		self.assertEqual(proposed["by_mode"], {self.cash: 50, MODE: 20})

	def test_a_drawer_emptied_is_not_proposed(self):
		self.take_out(self.open(), other=50, counted=(200, 50))

		self.assertEqual(
			_as(TILL, shifts.get_suggested_opening_balance, PROFILE)["by_mode"], {self.cash: 200}
		)

	# ------------------------------------------------------------------------------------------------ what is refused
	def test_no_more_leaves_a_drawer_than_was_counted_in_it(self):
		shift = self.open()

		for amount in (50.05, -1):
			with self.subTest(amount=amount), self.assertRaises(frappe.ValidationError) as error:
				self.take_out(shift, other=amount, counted=(200, 50))
			self.assertIn(MODE, str(error.exception))

		self.assertEqual(frappe.db.get_value("POS Opening Shift", shift.name, "status"), "Open")

	def test_no_more_francs_leave_than_were_counted_nor_less_than_none(self):
		"""The window of the till never sends such an amount; a call that does is refused too (24.12.2026)."""
		shift = self.open()

		for amount in (200.05, -10):
			with self.subTest(amount=amount), self.assertRaises(frappe.ValidationError) as error:
				self.take_out(shift, home=amount, counted=(200, 50))
			self.assertIn(self.cash, str(error.exception))

		self.assertEqual(frappe.db.get_value("POS Opening Shift", shift.name, "status"), "Open")
		self.assertEqual(self.withdrawals(), [])

	def test_a_till_with_no_template_takes_no_notes_out(self):
		self.withdraws_with("")

		with self.assertRaises(frappe.ValidationError):
			self.take_out(self.open(), other=20, counted=(200, 50))

	def test_the_till_cannot_say_that_the_entry_is_made_with_the_others(self):
		"""Only the closing of every session books them together: a closing sent alone books its own, whatever it says."""
		shift = self.open()
		figures = self.figures(shift)
		for row in figures.payment_reconciliation:
			row["closing_amount"] = row["expected_amount"]
		figures.update({"cash_withdrawal_amount": 40, "cash_remaining_balance": 160})
		figures.update({"converted_together": True, "closed_together": True})

		_as(TILL, shifts.submit_closing_shift, json.dumps(figures))

		self.assertEqual(len(self.withdrawals()), 1)

	# ------------------------------------------------------------------------------------------------ every session
	def test_the_sessions_closed_together_make_one_entry_with_a_line_for_each_person(self):
		first, second, counts = self.two_sessions()

		result = self.close_all(counts, home=250, other=100)

		self.assertEqual(result["failed"], [])
		entry = self.the_withdrawal()
		self.assertEqual(self.lines(entry, self.drawer_at_home), [(-193.9, -193.9), (-56.1, -56.1)])
		# 30 of the notes are in the books for 27.90, the 70 the drawers opened with are not
		worth = flt(27.9 + 70 * RATE, 2)
		notes = self.lines(entry, self.accounts.cash_account)
		self.assertEqual([line[0] for line in notes], [-70, -30])
		self.assertEqual(flt(sum(line[1] for line in notes), 2), -worth)
		self.assertEqual(flt(sum(line[1] for line in self.lines(entry, self.transfer)), 2), 250 + worth)
		said = [row.user_remark for row in entry.accounts if row.account == self.accounts.cash_account]
		for shift, line in zip((first, second), said, strict=True):
			closing = self.closed(shift)
			self.assertIn(closing.name, line)
			self.assertIn(frappe.db.get_value("User", closing.user, "full_name"), line)
		self.assertEqual(
			[flt(self.drawer(self.closed(shift)).withdrawn_in_currency) for shift in (first, second)],
			[70, 30],
		)

	def test_the_oldest_session_gives_its_notes_first(self):
		first, second, counts = self.two_sessions()

		result = self.close_all(counts, other=80)

		self.assertEqual(
			[flt(self.drawer(self.closed(shift)).withdrawn_in_currency) for shift in (first, second)],
			[70, 10],
		)
		self.assertEqual(
			[
				(row["mode_of_payment"], row["symbol"], row["withdrawn"], row["left"])
				for row in result["drawers"]
			],
			[(self.cash, "", 0, flt(193.9 + 99.7, 2)), (MODE, self.symbol, 80, 20)],
		)

	def test_the_whole_till_gives_no_more_than_was_counted_in_it(self):
		first, second, counts = self.two_sessions()

		for asked in (100.05, -5):
			with self.subTest(asked=asked), self.assertRaises(frappe.ValidationError):
				self.close_all(counts, other=asked)
		self.withdraws_with("")
		with self.assertRaises(frappe.ValidationError):
			self.close_all(counts, other=20)

		for shift in (first, second):
			self.assertEqual(frappe.db.get_value("POS Opening Shift", shift.name, "status"), "Open")

	def test_only_a_drawer_of_the_till_gives_money(self):
		first, _second, counts = self.two_sessions()
		# Counted, so that the refusal is about the mode of payment and not about the amount
		counts = dict(counts)
		counts[first.name] = {**counts[first.name], "Card": 20}

		with self.assertRaises(frappe.ValidationError):
			_as(
				MANAGER,
				open_shifts.close_open_shifts,
				PROFILE,
				json.dumps(counts),
				0,
				None,
				json.dumps({"Card": 20}),
			)

	# ------------------------------------------------------------------------------------------------ a closing cancelled
	def test_a_closing_cancelled_puts_the_money_back_in_each_drawer(self):
		shift = self.open(other=0)
		self.pay(shift, self.notes())
		closing = self.take_out(shift, home=150, other=20, counted=(193.9, 20))
		entry = self.the_withdrawal()

		_as(MANAGER, reopening.reopen_the_day, closing.name, "Counted wrong")

		self.assertEqual(frappe.db.get_value("Journal Entry", entry.name, "docstatus"), 2)
		self.assertEqual((self.withdrawals(), self.balance(self.transfer)[0]), ([], 0))

	def test_one_of_the_closings_made_together_cancelled_leaves_the_others_taken_out(self):
		for cancelled, kept in ((0, 1), (1, 0)):
			with self.subTest(cancelled=cancelled):
				sessions = self.two_sessions()
				self.close_all(sessions[2], home=293.6, other=100)
				common = self.withdrawals()[-1]
				closing, other = self.closed(sessions[cancelled]), self.closed(sessions[kept])

				_as(MANAGER, reopening.reopen_the_day, closing.name, "Counted wrong")

				self.assertEqual(frappe.db.get_value("Journal Entry", common, "docstatus"), 2)
				entry = frappe.get_doc("Journal Entry", self.withdrawals()[-1])
				self.assertEqual(entry.cheque_no, other.name)
				self.assertEqual(
					self.lines(entry, self.drawer_at_home),
					[(-flt(other.cash_withdrawal_amount), -flt(other.cash_withdrawal_amount))],
				)
				self.assertEqual(
					[line[0] for line in self.lines(entry, self.accounts.cash_account)],
					[-flt(self.drawer(other).withdrawn_in_currency)],
				)
				# The next pair starts with no session open
				_as(MANAGER, reopening.reopen_the_day, other.name, "Counted wrong")
				for shift in sessions[:2]:
					frappe.db.set_value("POS Opening Shift", shift.name, "status", "Closed")

	def test_the_entry_of_several_closings_is_cancelled_by_a_closing_never_alone(self):
		"""« Cancel all », on the form of a closing, cancels the entry first: the money of the others was gone from the books (24.12.2026)."""
		first, second, counts = self.two_sessions()
		self.close_all(counts, home=250, other=100)
		entry = self.the_withdrawal()

		with as_role("accountant"), self.assertRaises(frappe.ValidationError) as error:
			entry.cancel()

		for shift in (first, second):
			self.assertIn(self.closed(shift).name, str(error.exception))
		self.assertEqual(frappe.db.get_value("Journal Entry", entry.name, "docstatus"), 1)

	def test_a_closing_among_three_cancelled_makes_the_entry_again_for_the_two_others(self):
		"""Two closings keep the entry they share: the closing cancelled takes it back all the same, whether it hangs on that one or not."""
		for cancelled in (0, 1):
			with self.subTest(cancelled=cancelled):
				first, second, counts = self.two_sessions()
				third = self.open(MANAGER, home=50, other=10)
				self.close_all([*counts, (third.name, {self.cash: 50, MODE: 10})], home=343.6, other=110)
				closings = [self.closed(shift) for shift in (first, second, third)]
				gone = closings.pop(cancelled)

				_as(MANAGER, reopening.reopen_the_day, gone.name, "Counted wrong")

				entry = frappe.get_doc("Journal Entry", self.withdrawals()[-1])
				self.assertEqual(
					[line[0] for line in self.lines(entry, self.drawer_at_home)],
					[-flt(closing.cash_withdrawal_amount) for closing in closings],
				)
				self.assertEqual(
					[line[0] for line in self.lines(entry, self.accounts.cash_account)],
					[-flt(self.drawer(closing).withdrawn_in_currency) for closing in closings],
				)
				# The next three start with no session open
				for closing in closings:
					_as(MANAGER, reopening.reopen_the_day, closing.name, "Counted wrong")
				self.assertEqual(self.withdrawals(), [])
				for shift in (first, second, third):
					frappe.db.set_value("POS Opening Shift", shift.name, "status", "Closed")

	def test_the_entry_of_one_closing_is_still_cancelled_alone(self):
		# Francs and euros: its lines say the closing, as those of an entry several closings share
		self.take_out(self.open(), home=40, other=20, counted=(200, 50))
		entry = self.the_withdrawal()

		with as_role("accountant"):
			entry.cancel()

		self.assertEqual(self.withdrawals(), [])

	# ------------------------------------------------------------------------------------------------ the paper
	def test_the_sheet_says_what_left_each_drawer_and_what_stays_in_it(self):
		closing = self.take_out(self.open(), home=150, other=30, counted=(200, 50))

		sheet = _as(MANAGER, open_shifts.get_recap_report, PROFILE, json.dumps([closing.name]))["sheet"]

		(drawer,) = sheet["drawers_in_currency"]
		said = [(step["label"], step["amount"]) for step in drawer["steps"]]
		self.assertEqual(said[-2:], [(_("Taken out of the drawer"), 30), (_("Left in the drawer"), 20)])
		tile = next(tile for tile in sheet["tiles"] if tile["label"] == _("Cash Withdrawal"))
		self.assertIn(f"30.00 {self.symbol}", tile["value"])
		self.assertIn(f"20.00 {self.symbol}", tile["note"])

	def test_the_x_takes_nothing_out(self):
		shift = self.open()

		sheet = _as(
			MANAGER, open_shifts.get_recap_report, PROFILE, None, 0, json.dumps({shift.name: {MODE: 50}})
		)["sheet"]

		(drawer,) = sheet["drawers_in_currency"]
		self.assertNotIn(_("Taken out of the drawer"), [step["label"] for step in drawer["steps"]])

	def test_the_roll_says_it_too(self):
		closing = self.take_out(self.open(), other=30, counted=(200, 50))

		rows = eod_report.rows_of_the_cash_taken_out([closing])

		self.assertEqual(
			# What the day brought and its rate come after (24.12.2026: test_the_z_says_each_drawer_in_its_money)
			[(row.get("text") or row["label"], row.get("value")) for row in rows][2:5],
			[
				(MODE, None),
				(_("Cash Withdrawal"), f"30.00 {self.other}"),
				(_("Remaining Cash Balance"), f"20.00 {self.other}"),
			],
		)
		sections = eod_report.build_ticket_report(closing)["sections"]
		self.assertIn(_("Cash Withdrawal"), [section["title"] for section in sections])
