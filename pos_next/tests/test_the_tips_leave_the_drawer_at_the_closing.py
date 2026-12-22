# //// Neoffice — added file (no upstream equivalent).
"""The tips handed out at the closing leave the drawer before the Z (asked on 22.12.2026).

The whole drawer is counted, tips included. Then the closing offers to take the tips out: the ones paid in cash, which the drawer holds,
and the ones paid by card or Twint, which reached the bank and are paid with the cash of the drawer. What is handed out is booked from the
till's cash to the tip account, marked on each tip, taken off what stays in the drawer (the float the next opening proposes) and said by
the Z, with who it was for. What is not handed out stays to hand out, and is paid later.
"""

import json
from unittest.mock import patch

import frappe
from frappe import _
from frappe.tests.utils import FrappeTestCase
from frappe.utils import add_days, flt, getdate, nowdate

from pos_next import cash_movement, till_tips, tips_payout
from pos_next.api import eod_report, open_shifts, shifts, tips
from pos_next.tests.test_the_closing_report_belongs_to_its_cashier import _open
from pos_next.tests.test_the_tickets_of_a_session_are_listed_for_searching import _card_mode, _sold
from pos_next.tests.test_till_closing_needs_the_till import (
	CASHIER_ROLE,
	MANAGER,
	MANAGER_ROLE,
	OTHER_TILL,
	PROFILE,
	TILL,
	_as,
	_closing,
	_till,
)
from pos_next.tests.test_till_writes_need_the_till import _item, _user
from pos_next.tests.test_tips_at_a_shop_till import a_parent_for_the_tip_account


class TestTheTipsLeaveTheDrawerAtTheClosing(FrappeTestCase):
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
		self._the_till_takes_tips()
		self.shift = _open(TILL, self.till)
		# 30.00 in cash of which 5.00 of tip, 40.00 by card of which 4.00: the drawer holds 20 + 30
		self.cash_tip = self._tip(_sold(self.till, self.shift, 30, {self.cash: 30}).name, 5, self.cash)
		self.card_tip = self._tip(_sold(self.till, self.shift, 40, {self.card: 40}).name, 4, self.card)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	def _the_till_takes_tips(self):
		a_parent_for_the_tip_account(self.till.company)
		self.tip_account = till_tips.ensure_tip_account(self.till.company)
		settings = frappe.db.get_value("POS Settings", {"pos_profile": PROFILE}) or (
			frappe.get_doc({"doctype": "POS Settings", "pos_profile": PROFILE})
			.insert(ignore_permissions=True)
			.name
		)
		self.settings = settings
		frappe.db.set_value(
			"POS Settings",
			settings,
			{
				"enabled": 1,
				"enable_till_tips": 1,
				"till_tip_item": _item(self.till.company),
				"till_tip_account": self.tip_account,
				"closing_withdrawal_template": "",
			},
		)

	def _tip(self, invoice, amount, mode, server=TILL):
		return (
			frappe.get_doc(
				{
					"doctype": "Restaurant Tip",
					"tip_date": nowdate(),
					"amount": amount,
					"sales_invoice": invoice,
					"payment_method": mode,
					"server": server,
					"pos_profile": PROFILE,
					"status": "Collected",
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def _close(self, tips_out=None, withdrawal=0, **more):
		"""The cashier closes their own session, everything counted as expected."""
		payload = _closing(TILL, self.shift, self.till)
		payload.update({"tips_out": tips_out, "cash_withdrawal_amount": withdrawal, **more})
		payload["cash_remaining_balance"] -= withdrawal
		answer = _as(TILL, shifts.submit_closing_shift, json.dumps(payload, default=str))
		return frappe.get_doc("POS Closing Shift", answer["name"] if isinstance(answer, dict) else answer)

	def _state(self, tip):
		return frappe.db.get_value(
			"Restaurant Tip",
			tip,
			["status", "paid_closing", "payout_entry", "distribution_date"],
			as_dict=True,
		)

	def _entries(self, closing, docstatus=1):
		return frappe.get_all(
			"Journal Entry",
			filters={"posa_cash_movement_closing": closing, "docstatus": docstatus},
			pluck="name",
		)

	# ------------------------------------------------------------------------------------------------ what is offered
	def test_the_closing_offers_the_tips_of_the_session_and_says_which_the_drawer_holds(self):
		data = _as(TILL, shifts.get_closing_shift_data, self.shift)

		self.assertEqual(data["tips_to_pay"], {"cash": 5, "other": 4, "problem": None})

	def test_a_tip_already_handed_out_is_not_offered_again(self):
		frappe.db.set_value("Restaurant Tip", self.cash_tip, "status", "Distributed")

		data = _as(TILL, shifts.get_closing_shift_data, self.shift)

		self.assertEqual((data["tips_to_pay"]["cash"], data["tips_to_pay"]["other"]), (0, 4))

	def test_a_till_with_no_tip_account_says_why_it_cannot_pay_them(self):
		frappe.db.set_value("POS Settings", self.settings, "till_tip_account", None)

		data = _as(TILL, shifts.get_closing_shift_data, self.shift)

		self.assertTrue(data["tips_to_pay"]["problem"])
		with self.assertRaises(frappe.ValidationError):
			self._close(["cash"])

	# ------------------------------------------------------------------------------------------------ what is paid
	def test_the_tips_are_booked_marked_and_taken_off_what_stays_in_the_drawer(self):
		closing = self._close(["cash", "other"])

		self.assertEqual((closing.tips_paid_cash, closing.tips_paid_other), (5, 4))
		# Counted 50 (the float of 20 and the 30 received), less the 9 handed out
		self.assertEqual(closing.cash_remaining_balance, 41)
		(entry,) = self._entries(closing.name)
		rows = {
			row.account: (flt(row.debit_in_account_currency), flt(row.credit_in_account_currency))
			for row in frappe.get_doc("Journal Entry", entry).accounts
		}
		till_cash = cash_movement.till_cash_account(PROFILE, self.till.company)
		self.assertEqual(rows, {self.tip_account: (9, 0), till_cash: (0, 9)})
		for tip in (self.cash_tip, self.card_tip):
			state = self._state(tip)
			self.assertEqual(
				(state.status, state.paid_closing, state.payout_entry),
				("Distributed", closing.name, entry),
			)
			self.assertEqual(getdate(state.distribution_date), getdate(closing.posting_date))

	def test_the_next_opening_proposes_the_float_without_the_tips(self):
		self._close(["cash", "other"])

		proposed = _as(TILL, shifts.get_suggested_opening_balance, PROFILE)

		self.assertEqual(flt(proposed["suggested_amount"]), 41)

	def test_the_tips_not_ticked_stay_to_hand_out(self):
		closing = self._close(["cash"])

		self.assertEqual((closing.tips_paid_cash, closing.tips_paid_other), (5, 0))
		self.assertEqual(closing.cash_remaining_balance, 45)
		self.assertEqual(self._state(self.cash_tip).status, "Distributed")
		self.assertEqual(self._state(self.card_tip).status, "Collected")

	def test_nothing_is_paid_unless_it_is_asked_whatever_the_amounts_sent(self):
		closing = self._close(None, tips_paid_cash=5, tips_paid_other=400)

		self.assertEqual((closing.tips_paid_cash, closing.tips_paid_other), (0, 0))
		self.assertEqual(closing.cash_remaining_balance, 50)
		self.assertEqual(self._entries(closing.name), [])
		self.assertEqual(self._state(self.cash_tip).status, "Collected")

	def test_the_tips_and_the_withdrawal_together_never_exceed_the_cash_counted(self):
		with self.assertRaises(frappe.ValidationError):
			self._close(["cash", "other"], withdrawal=45)

		self.assertEqual(frappe.db.get_value("POS Opening Shift", self.shift, "status"), "Open")
		self.assertEqual(self._state(self.cash_tip).status, "Collected")

	def test_a_closing_cancelled_gives_the_tips_back_to_hand_out(self):
		closing = self._close(["cash", "other"])
		(entry,) = self._entries(closing.name)

		_as(MANAGER, lambda: frappe.get_doc("POS Closing Shift", closing.name).cancel())

		self.assertEqual(frappe.db.get_value("Journal Entry", entry, "docstatus"), 2)
		for tip in (self.cash_tip, self.card_tip):
			self.assertEqual(
				tuple(self._state(tip).values()),
				("Collected", None, None, None),
				"the tip is to hand out again",
			)

	# ------------------------------------------------------------------------------------------------ the whole till
	def _with_a_second_session(self, tip=30):
		"""A colleague who sold by card only: 20.00 in the drawer, and `tip` of tips that reached the bank."""
		self.other_shift = _open(OTHER_TILL, self.till)
		sale = _sold(self.till, self.other_shift, 60, {self.card: 60})
		self.other_tip = self._tip(sale.name, tip, self.card, server=OTHER_TILL)

	def _close_all(self, tips_out, withdrawal=0):
		counted = {
			self.shift: {self.cash: 50, self.card: 40},
			self.other_shift: {self.cash: 20, self.card: 60},
		}
		return _as(
			MANAGER,
			open_shifts.close_open_shifts,
			PROFILE,
			json.dumps(counted),
			withdrawal,
			json.dumps(tips_out),
		)

	def test_the_closing_of_every_session_pays_each_ones_tips_from_their_own_drawer(self):
		self._with_a_second_session(tip=12)

		result = self._close_all(["cash", "other"])

		self.assertEqual(result["failed"], [])
		self.assertEqual(result["tips_paid"], 21)
		self.assertEqual(
			{row["user"]: row["tips_paid"] for row in result["closed"]}, {TILL: 9, OTHER_TILL: 12}
		)
		left = {
			row["user"]: frappe.db.get_value(
				"POS Closing Shift", row["closing_shift"], "cash_remaining_balance"
			)
			for row in result["closed"]
		}
		self.assertEqual(left, {TILL: 41, OTHER_TILL: 8})

	def test_a_drawer_that_does_not_hold_its_tips_keeps_them_to_hand_out_and_the_others_are_paid(self):
		self._with_a_second_session(tip=30)

		recap = _as(MANAGER, open_shifts.get_open_shifts_recap, PROFILE)
		result = self._close_all(["cash", "other"])

		self.assertEqual(
			{row["user"]: row["tips_to_pay"]["other"] for row in recap["shifts"]}, {TILL: 4, OTHER_TILL: 30}
		)
		self.assertEqual(result["failed"], [])
		self.assertEqual(result["tips_paid"], 9)
		self.assertEqual(self._state(self.other_tip).status, "Collected")

	def test_the_cash_withdrawn_is_taken_from_what_the_tips_leave(self):
		self._with_a_second_session(tip=12)

		with self.assertRaises(frappe.ValidationError):
			self._close_all(["cash", "other"], withdrawal=50)

		self.assertEqual(frappe.db.get_value("POS Opening Shift", self.shift, "status"), "Open")

	# ------------------------------------------------------------------------------------------------ the Z
	def _z(self, closing):
		return open_shifts.build_recap_report([closing], False, PROFILE)

	def test_the_z_takes_the_tips_out_of_the_drawer_step_by_step(self):
		closing = self._close(["cash", "other"])

		steps = {step["label"]: step["amount"] for step in self._z(closing)["sheet"]["drawer"]}

		self.assertEqual(steps[_("Counted in the drawer")], 50)
		self.assertEqual(steps[_("Tips handed out")], 9)
		# The amount before the tips, the amount after them, then what is withdrawn (asked on 22.12.2026)
		self.assertEqual(steps[_("After the tips")], 41)
		self.assertEqual(steps[_("Left in the drawer")], 41)

	def test_the_roll_says_the_cash_before_and_after_the_tips_then_the_withdrawal(self):
		closing = self._close(["cash", "other"])
		closing.cash_withdrawal_amount, closing.cash_remaining_balance = 21, 20

		rows = [(row["label"], row["value"]) for row in eod_report.rows_of_the_cash_taken_out([closing])]

		self.assertEqual(
			rows,
			[
				(_("Counted in the drawer"), "50.00"),
				(_("Tips handed out"), "-9.00"),
				(_("After the tips"), "41.00"),
				(_("Cash Withdrawal"), "-21.00"),
				(_("Remaining Cash Balance"), "20.00"),
			],
		)

	def test_the_z_says_who_the_tips_were_handed_to_and_what_is_left_to_hand_out(self):
		closing = self._close(["cash"])

		report = self._z(closing)

		self.assertEqual(
			report["sheet"]["tips"],
			[{"person": frappe.utils.get_fullname(TILL), "cash": 5, "other": 4, "paid": 5}],
		)
		sheet = open_shifts.render_report_html(report)
		self.assertIn(_("Left to hand out"), sheet)

	def test_a_tip_paid_later_leaves_the_z_of_its_closing_as_it_was(self):
		closing = self._close(["cash"])
		before = self._z(closing)["sheet"]["tips"]

		frappe.db.set_value("Restaurant Tip", self.card_tip, "status", "Distributed")

		self.assertEqual(self._z(closing)["sheet"]["tips"], before)

	# ------------------------------------------------------------------------------------------------ handed out before the closing
	def _hand_out_the_cash_tip(self, money_from=tips_payout.GIVEN):
		"""The manager hands the tip in cash out from the « Tips » tab, while the session is still open."""
		frappe.db.set_value("Restaurant Tip", self.card_tip, "tip_date", add_days(nowdate(), -3))
		return _as(
			MANAGER,
			lambda: tips.hand_out(
				from_date=nowdate(),
				to_date=nowdate(),
				company=self.till.company,
				who=json.dumps([frappe.utils.get_fullname(TILL)]),
				total=5,
				share=tips_payout.EACH_THEIR_OWN,
				money_from=money_from,
				opening_shift=self.shift if money_from == tips_payout.FROM_TILL else "",
			),
		)

	def test_a_tip_handed_out_before_the_closing_is_never_said_to_hand_out_again(self):
		"""Seen on screen on 22.12.2026: the closing and its Z still asked for a tip the manager had paid an hour before."""
		self._hand_out_the_cash_tip()

		data = _as(TILL, shifts.get_closing_shift_data, self.shift)
		self.assertEqual((data["tips_total"], data["tips_handed_out"]), (9, 5))
		so_far = open_shifts.build_recap_report([open_shifts._the_shift_so_far(self.shift)], True, PROFILE)
		self.assertEqual(so_far["sheet"]["tips"][0]["paid"], 5)

		report = self._z(self._close())

		self.assertEqual(report["sheet"]["tips"][0]["paid"], 5)
		self.assertIn(_("Left to hand out"), open_shifts.render_report_html(report))
		tile = next(
			tile for tile in report["sheet"]["tiles"] if tile["label"] == _("Tips", context="Closing")
		)
		self.assertEqual(tile["note"], f"{_('Handed out')} 5.00")
		# The closing itself paid nothing: its drawer says no tip taken out after the count
		self.assertNotIn(_("Tips handed out"), [step["label"] for step in report["sheet"]["drawer"]])

	def test_the_tips_taken_out_of_the_drawer_during_the_session_are_named_there(self):
		self._hand_out_the_cash_tip(tips_payout.FROM_TILL)
		closing = self._close()

		taken_out = next(
			step
			for step in self._z(closing)["sheet"]["drawer"]
			if step["label"] == _("Cash taken out during the session")
		)

		self.assertEqual((taken_out["amount"], taken_out["note"]), (5, f"{_('of which tips')} 5.00"))

	def test_the_roll_of_one_session_says_what_was_handed_out_before_it(self):
		self._hand_out_the_cash_tip()
		closing = self._close()

		report = eod_report.build_ticket_report(closing)

		rows = [row for section in report["sections"] for row in section["rows"]]
		said = {row.get("label"): row.get("value") for row in rows}
		self.assertEqual((said[_("Handed out")], said[_("Left to hand out")]), ("5.00", "4.00"))

	def test_a_drawer_is_never_counted_below_zero(self):
		payload = _closing(TILL, self.shift, self.till)
		for row in payload["payment_reconciliation"]:
			if row["mode_of_payment"] == self.cash:
				row["closing_amount"] = -5

		with self.assertRaises(frappe.ValidationError):
			_as(TILL, shifts.submit_closing_shift, json.dumps(payload, default=str))

	def test_the_ways_a_drawer_covers_are_the_cash_tips_first(self):
		to_pay = {"cash": 5, "other": 4}

		self.assertEqual(tips_payout.ways_covered(to_pay, 9, ["cash", "other"]), ["cash", "other"])
		self.assertEqual(tips_payout.ways_covered(to_pay, 8, ["cash", "other"]), ["cash"])
		self.assertEqual(tips_payout.ways_covered(to_pay, 8, ["other"]), ["other"])
		self.assertEqual(tips_payout.ways_covered(to_pay, 100, []), [])
