# //// Neoffice — added file (no upstream equivalent).
"""The count in notes and coins, the gap that is booked, and the day closed by mistake that is opened again (asked on 2026-12-23).

A cashier counts the drawer piece by piece or as a total; what misses is said with its reason and leaves the till's account for the one of
the cash differences, chosen once. A till manager opens the day again, with a reason, as long as nobody opened the till since: the closing
stays, cancelled with its entries, and the next one says which it replaces.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt

from pos_next import cash_gap, cash_movement, reopening
from pos_next.api import eod_report, open_shifts, shifts
from pos_next.tests.test_the_closing_report_belongs_to_its_cashier import _open
from pos_next.tests.test_the_tickets_of_a_session_are_listed_for_searching import _card_mode, _sold
from pos_next.tests.test_till_closing_needs_the_till import (
	CASHIER_ROLE,
	MANAGER,
	MANAGER_ROLE,
	OTHER_TILL,
	PORTAL,
	PROFILE,
	TILL,
	_as,
	_closing,
	_till,
)
from pos_next.tests.test_till_writes_need_the_till import _user
from pos_next.till_settings import api as till_settings


class TheTill(FrappeTestCase):
	"""A session that opened with 20.00 and sold 30.00 in cash and 40.00 by card: the drawer holds 50.00."""

	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, [CASHIER_ROLE], "System User")
		_user(MANAGER, [MANAGER_ROLE], "System User")
		self.till = _till()
		self.cash = self.till.mode
		self.card = _card_mode(self.till.company)
		self.settings = frappe.db.get_value("POS Settings", {"pos_profile": PROFILE}) or (
			frappe.get_doc({"doctype": "POS Settings", "pos_profile": PROFILE})
			.insert(ignore_permissions=True)
			.name
		)
		self._set(
			enabled=1, closing_withdrawal_template="", cash_gap_account=None, cash_count_way="Free choice"
		)
		# No other till of the company lends its account to this one
		frappe.db.sql(
			"update `tabPOS Settings` set cash_gap_account = null where ifnull(cash_gap_account, '') != ''"
		)
		self.gap_account = self._an_account("_PNXT cash differences")
		self.till_account = cash_movement.till_cash_account(PROFILE, self.till.company)
		self.shift = _open(TILL, self.till)
		self.sale = _sold(self.till, self.shift, 30, {self.cash: 30}).name
		_sold(self.till, self.shift, 40, {self.card: 40})

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	def _set(self, **values):
		frappe.db.set_value("POS Settings", self.settings, values)

	def _an_account(self, title):
		known = frappe.db.get_value("Account", {"account_name": title, "company": self.till.company})
		if known:
			return known
		parent = frappe.db.get_value(
			"Account",
			{
				"company": self.till.company,
				"is_group": 1,
				"root_type": "Expense",
				"parent_account": ["is", "set"],
			},
		)
		return (
			frappe.get_doc(
				{
					"doctype": "Account",
					"company": self.till.company,
					"account_name": title,
					"parent_account": parent,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def _payload(self, counted=None, pieces=None, **more):
		payload = _closing(TILL, self.shift, self.till)
		for row in payload["payment_reconciliation"]:
			if row["mode_of_payment"] == self.cash and counted is not None:
				row["closing_amount"] = counted
				payload["cash_remaining_balance"] = counted
			if row["mode_of_payment"] == self.cash and pieces is not None:
				row["pieces"] = json.dumps(pieces)
		return {**payload, **more}

	def _close(self, counted=None, pieces=None, **more):
		answer = _as(
			TILL, shifts.submit_closing_shift, json.dumps(self._payload(counted, pieces, **more), default=str)
		)
		return frappe.get_doc("POS Closing Shift", answer["name"] if isinstance(answer, dict) else answer)

	def _reopen(self, closing, reason="Counted wrong", note=None, user=MANAGER):
		return _as(user, reopening.reopen_the_day, closing.name, reason, note)

	def _entries(self, closing, docstatus=1):
		return frappe.get_all(
			"Journal Entry",
			filters={"posa_cash_movement_closing": closing.name, "docstatus": docstatus},
			pluck="name",
		)

	def _balance(self, account):
		row = frappe.db.sql(
			"select sum(debit - credit) from `tabGL Entry` where account = %s and is_cancelled = 0", account
		)
		return flt(row[0][0], 2)

	def _cash_row(self, closing):
		return next(row for row in closing.payment_reconciliation if row.mode_of_payment == self.cash)


class TestTheCashIsCountedInNotesAndCoins(TheTill):
	def test_the_closing_keeps_how_many_of_each_note_and_coin(self):
		closing = self._close(50, {"2000": 2, "500": 1, "100": 5, "20": 0})

		self.assertEqual(json.loads(self._cash_row(closing).pieces), {"2000": 2, "500": 1, "100": 5})
		self.assertEqual(
			cash_gap.said_in_pieces(self._cash_row(closing).pieces),
			"2 \u00d7 20 \u00b7 1 \u00d7 5 \u00b7 5 \u00d7 1",
		)

	def test_pieces_that_do_not_make_the_amount_counted_are_refused(self):
		with self.assertRaises(frappe.ValidationError):
			self._close(50, {"2000": 2})
		self.assertEqual(frappe.db.get_value("POS Opening Shift", self.shift, "status"), "Open")

	def test_pieces_that_cannot_be_read_are_refused(self):
		for pieces in ({"2000": -1}, {"note": 2}, {"0": 3}, ["2000"], {"2000": "two"}):
			with self.subTest(pieces=pieces), self.assertRaises(frappe.ValidationError):
				cash_gap.read_pieces(pieces)

	def test_a_drawer_counted_as_a_total_keeps_no_piece(self):
		self.assertFalse(self._cash_row(self._close(50)).pieces)

	def test_the_way_of_counting_a_till_imposes_is_told_to_the_closing_window(self):
		for chosen, told in (("Free choice", ""), ("The total", "total"), ("Notes and coins", "pieces")):
			self._set(cash_count_way=chosen)
			with self.subTest(chosen=chosen):
				data = _as(TILL, shifts.get_closing_shift_data, self.shift)
				self.assertEqual(data["cash_count_way"], told)

	def test_the_papers_of_the_closing_say_the_notes_and_coins(self):
		self._set(cash_gap_account=self.gap_account)
		closing = self._close(
			45, {"2000": 2, "500": 1}, gap_reason="Change given wrong", gap_note="a 5 too many"
		)
		said = "2 \u00d7 20 \u00b7 1 \u00d7 5"

		ticket = json.dumps(eod_report.build_ticket_report(closing), ensure_ascii=False)
		recap = open_shifts.build_recap_report([closing], False, PROFILE)

		self.assertIn(said, ticket)
		self.assertIn("a 5 too many", ticket)
		counted = next(step for step in recap["sheet"]["drawer"] if step.get("note") == said)
		self.assertEqual(flt(counted["amount"]), 45)
		self.assertIn("a 5 too many", json.dumps(recap["sheet"]["drawer"]))
		from pos_next.api.closing_sheet import render

		self.assertIn(said, render(recap))
		with open(
			frappe.get_app_path(
				"pos_next", "pos_next", "print_format", "pos_next_eod_report", "pos_next_eod_report.json"
			),
			encoding="utf-8",
		) as shipped:
			html = frappe.render_template(json.load(shipped)["html"], {"doc": closing, "no_letterhead": 1})
		self.assertIn(said, html)
		self.assertIn("a 5 too many", html)


class TestTheCashThatMissesIsBooked(TheTill):
	def test_what_misses_leaves_the_till_for_the_account_of_the_differences(self):
		self._set(cash_gap_account=self.gap_account)
		before = self._balance(self.till_account)

		closing = self._close(47.1, gap_reason="Change given wrong", gap_note="  20 instead of 10 ")

		self.assertEqual(closing.cash_gap, -2.9)
		self.assertEqual((closing.gap_account, closing.gap_unbooked), (self.gap_account, None))
		self.assertEqual((closing.gap_reason, closing.gap_note), ("Change given wrong", "20 instead of 10"))
		(entry,) = self._entries(closing)
		rows = frappe.get_all(
			"Journal Entry Account",
			filters={"parent": entry},
			fields=["account", "debit", "credit", "cost_center"],
			order_by="idx",
		)
		self.assertEqual(
			[(row.account, row.debit, row.credit) for row in rows],
			[(self.gap_account, 2.9, 0), (self.till_account, 0, 2.9)],
		)
		self.assertTrue(rows[0].cost_center)
		self.assertEqual(self._balance(self.till_account), flt(before - 2.9, 2))
		self.assertIn("20 instead of 10", frappe.db.get_value("Journal Entry", entry, "user_remark"))

	def test_what_is_too_much_goes_the_other_way(self):
		self._set(cash_gap_account=self.gap_account)
		before = self._balance(self.till_account)

		closing = self._close(52, gap_reason="Not known")

		self.assertEqual(closing.cash_gap, 2)
		self.assertEqual(self._balance(self.till_account), flt(before + 2, 2))
		self.assertEqual(self._balance(self.gap_account), -2)

	def test_a_drawer_counted_right_books_nothing_and_keeps_no_reason(self):
		self._set(cash_gap_account=self.gap_account)

		closing = self._close(50, gap_reason="Not known", gap_note="nothing")

		self.assertEqual((closing.cash_gap, closing.gap_reason, closing.gap_note), (0, None, None))
		self.assertEqual(self._entries(closing), [])

	def test_a_gap_of_the_card_is_not_cash_and_is_not_booked(self):
		self._set(cash_gap_account=self.gap_account)
		payload = self._payload(50)
		for row in payload["payment_reconciliation"]:
			if row["mode_of_payment"] == self.card:
				row["closing_amount"] = 35

		answer = _as(TILL, shifts.submit_closing_shift, json.dumps(payload, default=str))
		closing = frappe.get_doc("POS Closing Shift", answer["name"] if isinstance(answer, dict) else answer)

		self.assertEqual(closing.cash_gap, 0)
		self.assertEqual(self._entries(closing), [])

	def test_without_an_account_the_day_closes_and_nothing_is_booked(self):
		closing = self._close(47.1)

		self.assertEqual((closing.docstatus, closing.cash_gap, closing.gap_account), (1, -2.9, None))
		self.assertEqual(self._entries(closing), [])

	def test_books_that_refuse_never_keep_a_till_open(self):
		self._set(cash_gap_account=self.gap_account)
		with patch.object(cash_gap, "_book", side_effect=frappe.ValidationError("The books are frozen")):
			closing = self._close(47.1)

		self.assertEqual(closing.docstatus, 1)
		self.assertEqual((closing.gap_account, closing.gap_unbooked), (None, "The books are frozen"))

	def test_a_till_takes_the_account_another_till_of_its_company_chose(self):
		other = "_PNXT other till of the company"
		if not frappe.db.exists("POS Profile", other):
			copy = frappe.copy_doc(frappe.get_doc("POS Profile", PROFILE))
			copy.name, copy.__newname, copy.applicable_for_users = other, other, []
			copy.insert(ignore_permissions=True)
		# A till has its settings as soon as it exists
		if not frappe.db.exists("POS Settings", {"pos_profile": other}):
			frappe.get_doc({"doctype": "POS Settings", "pos_profile": other}).insert(ignore_permissions=True)
		frappe.db.set_value("POS Settings", {"pos_profile": other}, "cash_gap_account", self.gap_account)

		self.assertEqual(cash_gap.account_of(PROFILE, self.till.company), self.gap_account)
		# A closed account is not taken any more
		frappe.db.set_value("Account", self.gap_account, "disabled", 1)
		self.assertIsNone(cash_gap.account_of(PROFILE, self.till.company))

	def test_a_till_manager_takes_the_account_proposed_in_one_click_and_a_cashier_does_not(self):
		data = _as(TILL, shifts.get_closing_shift_data, self.shift)
		self.assertEqual(data["gap_booking"]["account"], "")
		self.assertTrue(data["gap_booking"]["proposal"])
		self.assertFalse(data["gap_booking"]["may_choose"])
		with self.assertRaises(frappe.PermissionError):
			_as(TILL, cash_gap.choose_gap_account, PROFILE)

		self.assertTrue(_as(MANAGER, cash_gap.offer, PROFILE, self.till.company)["may_choose"])
		answer = _as(MANAGER, cash_gap.choose_gap_account, PROFILE)

		account = cash_gap.account_of(PROFILE, self.till.company)
		self.assertTrue(account)
		self.assertEqual(answer, {"account": cash_gap.label_of(account), "proposal": "", "may_choose": False})
		self.assertEqual(frappe.db.get_value("Account", account, "report_type"), "Profit and Loss")
		# Asked twice, the same account
		_as(MANAGER, cash_gap.choose_gap_account, PROFILE)
		self.assertEqual(cash_gap.account_of(PROFILE, self.till.company), account)
		self.assertTrue(self._entries(self._close(47.1)))

	def test_the_reason_is_said_after_the_closing_once_by_whoever_may_close_the_session(self):
		closing = self._close(47.1)
		with self.assertRaises(frappe.PermissionError):
			_as(OTHER_TILL, cash_gap.say_where_the_gap_comes_from, closing.name, "Not known")
		with self.assertRaises(frappe.ValidationError):
			_as(TILL, cash_gap.say_where_the_gap_comes_from, closing.name, "Stolen by Paul")

		_as(TILL, cash_gap.say_where_the_gap_comes_from, closing.name, "Expense not written down", "bread")

		closing.reload()
		self.assertEqual((closing.gap_reason, closing.gap_note), ("Expense not written down", "bread"))
		with self.assertRaises(frappe.ValidationError):
			_as(TILL, cash_gap.say_where_the_gap_comes_from, closing.name, "Not known")

	def test_the_settings_of_the_till_offer_the_way_and_the_account(self):
		shown = _as(MANAGER, till_settings.get_till_settings, PROFILE)
		text = json.dumps(shown, default=str)
		self.assertIn("cash_count_way", text)
		self.assertIn(self.gap_account, text)

	def test_the_closing_of_every_session_keeps_each_ones_pieces_and_reason(self):
		self._set(cash_gap_account=self.gap_account)
		other = _open(OTHER_TILL, self.till)
		_sold(self.till, other, 10, {self.cash: 10})

		answer = _as(
			MANAGER,
			open_shifts.close_open_shifts,
			PROFILE,
			json.dumps({self.shift: {self.cash: 47, self.card: 40}, other: {self.cash: 30}}),
			0,
			None,
			None,
			json.dumps({other: {self.cash: {"2000": 1, "1000": 1}}}),
			json.dumps({self.shift: {"reason": "Not known", "note": "to look at"}}),
		)

		self.assertEqual(answer["failed"], [])
		closings = {
			doc.pos_opening_shift: doc
			for doc in (
				frappe.get_doc("POS Closing Shift", name)
				for name in frappe.get_all(
					"POS Closing Shift",
					filters={"pos_opening_shift": ["in", [self.shift, other]], "docstatus": 1},
					pluck="name",
				)
			)
		}
		self.assertEqual((closings[self.shift].cash_gap, closings[self.shift].gap_note), (-3, "to look at"))
		self.assertEqual(json.loads(self._cash_row(closings[other]).pieces), {"2000": 1, "1000": 1})
		self.assertEqual(len(self._entries(closings[self.shift])), 1)
		self.assertEqual(self._entries(closings[other]), [])


class TestADayClosedByMistakeIsReopened(TheTill):
	def test_a_till_manager_gives_the_session_back_and_the_closing_says_who_and_why(self):
		self._set(cash_gap_account=self.gap_account)
		before = self._balance(self.till_account)
		closing = self._close(47.1, gap_reason="Not known")
		(entry,) = self._entries(closing)

		answer = self._reopen(closing, "Counted wrong", " a roll of coins forgotten ")

		self.assertEqual((answer["opening_shift"], answer["mine"]), (self.shift, False))
		opening = frappe.get_doc("POS Opening Shift", self.shift)
		self.assertEqual((opening.status, opening.pos_closing_shift or ""), ("Open", ""))
		closing.reload()
		self.assertEqual(closing.docstatus, 2)
		self.assertEqual(
			(closing.reopened_by, closing.reopened_reason, closing.reopened_note),
			(MANAGER, "Counted wrong", "a roll of coins forgotten"),
		)
		self.assertTrue(closing.reopened_on)
		# The count stays readable, the entry is cancelled with the closing and the books are as before it
		self.assertEqual(self._cash_row(closing).closing_amount, 47.1)
		self.assertEqual(frappe.db.get_value("Journal Entry", entry, "docstatus"), 2)
		self.assertEqual(self._balance(self.till_account), before)
		self.assertEqual(frappe.db.get_value("Sales Invoice", self.sale, "docstatus"), 1)

	def test_the_closing_made_next_says_which_one_it_replaces(self):
		first = self._close(47.1)
		self._reopen(first, "Counted wrong", "a roll of coins forgotten")
		data = _as(TILL, shifts.get_closing_shift_data, self.shift)
		self.assertEqual(data["reopened"]["closing"], first.name)

		second = self._close(50)

		self.assertEqual(second.replaces_closing, first.name)
		self.assertIsNone(second.reopened_on)
		self.assertEqual(second.cash_gap, 0)
		line = reopening.what_it_replaces(second)
		self.assertIn(first.name, line)
		self.assertIn("a roll of coins forgotten", line)
		recap = open_shifts.build_recap_report([second], False, PROFILE)
		self.assertIn(first.name, json.dumps(recap["sheet"]["people"], default=str))
		# The tickets of the day are counted once, in the closing that stands
		history = _as(TILL, lambda: shifts.get_shift_history(pos_profile=PROFILE))
		self.assertEqual(
			[row.closing_shift_name for row in history["rows"] if row.opening_shift_name == self.shift],
			[second.name],
		)
		self.assertEqual(history["totals"]["total_sales"], 70)

	def test_a_cashier_does_not_reopen_a_day_even_their_own(self):
		closing = self._close(50)
		for user in (TILL, OTHER_TILL):
			with self.subTest(user=user), self.assertRaises(frappe.PermissionError):
				self._reopen(closing, user=user)
		with self.assertRaises(frappe.PermissionError):
			_as(TILL, lambda: frappe.get_doc("POS Closing Shift", closing.name).cancel())
		self.assertEqual(frappe.db.get_value("POS Closing Shift", closing.name, "docstatus"), 1)

	def test_a_portal_account_reopens_nothing(self):
		_user(PORTAL, [], "Website User")
		closing = self._close(50)
		with self.assertRaises(frappe.PermissionError):
			self._reopen(closing, user=PORTAL)

	def test_a_day_is_not_reopened_without_a_reason(self):
		closing = self._close(50)
		for reason, note in (("", None), ("Because", None), ("Other", "  ")):
			with self.subTest(reason=reason), self.assertRaises(frappe.ValidationError):
				self._reopen(closing, reason, note)
		with self.assertRaises(frappe.ValidationError):
			_as(MANAGER, lambda: frappe.get_doc("POS Closing Shift", closing.name).cancel())
		self.assertEqual(frappe.db.get_value("POS Closing Shift", closing.name, "docstatus"), 1)

	def test_a_till_opened_again_since_keeps_the_day_closed(self):
		closing = self._close(50)
		self.assertEqual(
			[row["closing"] for row in _as(MANAGER, reopening.get_the_closed_day, PROFILE)], [closing.name]
		)
		_open(OTHER_TILL, self.till)

		with self.assertRaises(frappe.ValidationError):
			self._reopen(closing)

		self.assertEqual(frappe.db.get_value("POS Closing Shift", closing.name, "docstatus"), 1)
		self.assertEqual(_as(MANAGER, reopening.get_the_closed_day, PROFILE), [])

	def test_the_opening_window_shows_the_closed_day_to_a_manager_only(self):
		closing = self._close(50)

		(row,) = _as(MANAGER, reopening.get_the_closed_day, PROFILE)
		self.assertEqual((row["closing"], row["tickets"], row["refused"]), (closing.name, 2, ""))
		self.assertEqual(_as(TILL, reopening.get_the_closed_day, PROFILE), [])

	def test_the_desk_says_the_same_of_the_closing_on_screen(self):
		closing = self._close(50)
		(row,) = _as(MANAGER, reopening.get_the_closed_day, PROFILE)
		self.assertEqual(_as(MANAGER, reopening.before_reopening, closing.name), row)
		self.assertIsNone(_as(TILL, reopening.before_reopening, closing.name))

		_open(OTHER_TILL, self.till)
		self.assertIn(
			"opened this till again", _as(MANAGER, reopening.before_reopening, closing.name)["refused"]
		)

	def test_the_float_proposed_after_a_reopening_is_not_the_one_of_the_cancelled_closing(self):
		first = self._close(47)
		self._reopen(first)
		self._close(50)

		proposed = _as(TILL, shifts.get_suggested_opening_balance, PROFILE)

		self.assertIn("50", json.dumps(proposed, default=str))
		self.assertNotIn("47", json.dumps(proposed, default=str))


# The scene is read through its three classes, never played alone
del TheTill
