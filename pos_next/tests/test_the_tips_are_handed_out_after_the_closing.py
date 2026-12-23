# //// Neoffice — added file (no upstream equivalent).
"""The tips handed out after the closing, from the « Tips » tab (asked on 22.12.2026).

The guests pay by card more and more: the tips reach the bank, and the manager gives them in cash later, by the week or by the month. Two
ways: to each person their own, or the whole sum shared between the people of the house, the cook and the dishwasher included, in amounts
that can be given in coins. The money comes from the drawer of an open session (its closing counts it), from another account, or was given
already. In each case a document keeps the trace: which day, who gave, to whom, how much, and the sheet they signed.
"""

import json
from functools import partial

import frappe
from frappe import _
from frappe.tests.utils import FrappeTestCase
from frappe.utils import add_days, flt, nowdate

from pos_next import tips_payout
from pos_next.api import shifts, tips
from pos_next.tests import test_the_tips_leave_the_drawer_at_the_closing as closing_scene
from pos_next.tests.test_the_closing_report_belongs_to_its_cashier import _open
from pos_next.tests.test_the_tickets_of_a_session_are_listed_for_searching import _sold
from pos_next.tests.test_till_closing_needs_the_till import MANAGER, OTHER_TILL, TILL, _as, _closing


class TestTheTipsAreHandedOutAfterTheClosing(FrappeTestCase):
	_the_till_takes_tips = closing_scene.TestTheTipsLeaveTheDrawerAtTheClosing._the_till_takes_tips
	_tip = closing_scene.TestTheTipsLeaveTheDrawerAtTheClosing._tip
	tearDown = closing_scene.TestTheTipsLeaveTheDrawerAtTheClosing.tearDown

	def setUp(self):
		# 5.00 in cash and 4.00 by card rung up by one person, in a session still open; then 12.00 by card by another
		closing_scene.TestTheTipsLeaveTheDrawerAtTheClosing.setUp(self)
		self.other_tip = self._tip(
			_sold(self.till, self.shift, 50, {self.card: 50}).name, 12, self.card, server=OTHER_TILL
		)
		self.company = self.till.company
		self.name = frappe.utils.get_fullname(TILL)
		self.other_name = frappe.utils.get_fullname(OTHER_TILL)

	def _overview(self):
		return _as(MANAGER, tips.overview, nowdate(), nowdate(), self.company)

	def _safe(self):
		# In the company's money: a new site has bank accounts in euros and in dollars beside it (ERPNext's own test accounts)
		of_the_house = {
			"company": self.company,
			"is_group": 0,
			"disabled": 0,
			"root_type": "Asset",
			"account_currency": frappe.get_cached_value("Company", self.company, "default_currency"),
		}
		return frappe.db.get_value(
			"Account", {**of_the_house, "account_type": "Bank"}
		) or frappe.db.get_value("Account", of_the_house)

	def _bank_in_another_currency(self):
		"""The first bank account of the company by its number, kept in dollars or in euros."""
		home = frappe.get_cached_value("Company", self.company, "default_currency")
		parent = frappe.db.get_value(
			"Account", {"company": self.company, "is_group": 1, "root_type": "Asset"}, order_by="lft desc"
		)
		return (
			frappe.get_doc(
				{
					"doctype": "Account",
					"account_name": "_Test Tips Bank In Another Currency",
					"account_number": "0001",
					"company": self.company,
					"parent_account": parent,
					"account_type": "Bank",
					"account_currency": "USD" if home == "EUR" else "EUR",
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def _hand_out(
		self, who=None, total=21, share="Each their own", money_from="Other account", user=MANAGER, **more
	):
		# The browser sends an empty text for what the window leaves out, never nothing (seen on screen on 22.12.2026)
		more = {"group": "", "opening_shift": "", "account": "", **more}
		if money_from == "Other account" and not more["account"]:
			more["account"] = self._safe()
		call = partial(
			tips.hand_out,
			from_date=nowdate(),
			to_date=nowdate(),
			company=self.company,
			who=json.dumps(who or [self.name, self.other_name]),
			total=total,
			share=share,
			money_from=money_from,
			**more,
		)
		answer = _as(user, call)
		return frappe.get_doc("Tip Payout", answer["name"])

	def _tip_of(self, name):
		return frappe.db.get_value(
			"Restaurant Tip", name, ["status", "payout", "payout_entry", "distribution_date"], as_dict=True
		)

	def _lines(self, entry):
		return {
			row.account: flt(row.debit) - flt(row.credit)
			for row in frappe.get_doc("Journal Entry", entry).accounts
		}

	# ------------------------------------------------------------------------------------------------ what waits
	def test_the_tab_says_what_waits_by_person_and_where_it_is(self):
		waits = self._overview()["waiting"]

		self.assertEqual((waits["count"], waits["total"], waits["cash"], waits["other"]), (3, 21, 5, 16))
		self.assertEqual(
			[(row["who"], row["count"], row["cash"], row["other"], row["total"]) for row in waits["people"]],
			[(self.other_name, 1, 0, 12, 12), (self.name, 2, 5, 4, 9)],
		)
		self.assertEqual([mode["way"] for mode in waits["modes"]], ["cash", "other"])

	def test_the_tips_waiting_since_before_the_period_are_not_forgotten(self):
		# A copy of a real site has old tips of its own: what counts is what this one adds to them
		others = self._overview()["older"] or {}
		long_ago = str(add_days(nowdate(), -40))
		frappe.db.set_value("Restaurant Tip", self.other_tip, "tip_date", long_ago)

		held = self._overview()

		self.assertEqual(held["waiting"]["total"], 9)
		self.assertEqual(held["older"]["total"], flt(flt(others.get("total")) + 12, 2))
		self.assertEqual(held["older"]["since"], min(long_ago, str(others.get("since") or long_ago)))

	# ------------------------------------------------------------------------------------------------ each their own
	def test_each_person_receives_their_own_and_the_books_say_where_the_money_came_from(self):
		payout = self._hand_out()

		self.assertEqual(payout.docstatus, 1)
		self.assertEqual(payout.handed_by, MANAGER)
		self.assertEqual(
			[(row.person_name, row.cash, row.other, row.amount) for row in payout.people],
			[(self.other_name, 0, 12, 12), (self.name, 5, 4, 9)],
		)
		self.assertEqual(self._lines(payout.journal_entry), {self.tip_account: 21, self._safe(): -21})
		for tip in (self.cash_tip, self.card_tip, self.other_tip):
			said = self._tip_of(tip)
			self.assertEqual(
				(said.status, said.payout, said.payout_entry),
				("Distributed", payout.name, payout.journal_entry),
			)
		held = self._overview()
		self.assertEqual(held["waiting"]["total"], 0)
		self.assertEqual(held["handed"]["total"], 21)
		self.assertEqual(held["handed"]["list"][0]["name"], payout.name)

	def test_only_the_people_ticked_are_paid(self):
		payout = self._hand_out(who=[self.name], total=9)

		self.assertEqual([row.person_name for row in payout.people], [self.name])
		self.assertEqual(self._tip_of(self.other_tip).status, "Collected")

	def test_a_tip_rung_up_meanwhile_is_never_paid_without_being_seen(self):
		self._tip(_sold(self.till, self.shift, 10, {self.card: 10}).name, 3, self.card)

		with self.assertRaises(frappe.ValidationError):
			self._hand_out(total=21)

		self.assertEqual(self._tip_of(self.cash_tip).status, "Collected")

	# ------------------------------------------------------------------------------------------------ shared
	def test_a_sum_is_shared_in_amounts_that_can_be_given_in_coins(self):
		six = tips_payout.share_out(872, [1] * 6)

		self.assertEqual(six, [145.35, 145.35, 145.35, 145.35, 145.3, 145.3])
		self.assertEqual(flt(sum(six), 2), 872)
		# Half a part for somebody who works half the time
		self.assertEqual(tips_payout.share_out(100, [1, 1, 0.5]), [40, 40, 20])
		# A cent no coin can pay goes to the first
		self.assertEqual(tips_payout.share_out(10.02, [1, 1]), [5.02, 5])
		self.assertEqual(tips_payout.share_out(10, [0, 0]), [0, 0])
		for total, parts in ((0.05, [1, 1, 1]), (61.35, [1, 0.5, 0.25, 1]), (999.99, [1] * 7)):
			with self.subTest(total=total):
				self.assertEqual(flt(sum(tips_payout.share_out(total, parts)), 2), total)

	def test_the_kitchen_has_its_part_of_a_shared_sum(self):
		group = [
			{"name": "The cook", "parts": 1},
			{"name": "The dishwasher", "parts": 0.5},
			{"name": self.name, "parts": 1},
		]

		payout = self._hand_out(share=tips_payout.SHARED, group=json.dumps(group))

		self.assertEqual(
			[(row.person_name, row.amount) for row in payout.people],
			[("The cook", 8.4), ("The dishwasher", 4.2), (self.name, 8.4)],
		)
		self.assertEqual(self._lines(payout.journal_entry)[self.tip_account], 21)
		# The next time proposes the same people, with the same parts
		proposed = _as(MANAGER, tips.ways, self.company)
		self.assertEqual(proposed["share"], tips_payout.SHARED)
		self.assertEqual(
			[(p["name"], p["parts"]) for p in proposed["group"] if p["ticked"]],
			[("The cook", 1), ("The dishwasher", 0.5), (self.name, 1)],
		)

	def test_a_shared_sum_needs_somebody_to_receive_it(self):
		with self.assertRaises(frappe.ValidationError):
			self._hand_out(share=tips_payout.SHARED, group="[]")

	# ------------------------------------------------------------------------------------------------ where the money comes from
	def test_the_money_of_an_open_session_is_counted_by_its_closing(self):
		payout = self._hand_out(money_from="Till", opening_shift=self.shift)

		self.assertEqual(self._lines(payout.journal_entry)[self.tip_account], 21)
		data = _as(TILL, shifts.get_closing_shift_data, self.shift)
		cash = next(row for row in data["payment_reconciliation"] if row["mode_of_payment"] == self.cash)
		# The float of 20 and the 30 received, less the 21 handed out
		self.assertEqual(cash["expected_amount"], 29)
		self.assertEqual((data["tips_to_pay"]["cash"], data["tips_to_pay"]["other"]), (0, 0))

	def test_a_session_that_is_closed_pays_nothing_and_keeps_what_it_paid(self):
		payout = self._hand_out(who=[self.name], total=9, money_from="Till", opening_shift=self.shift)
		_as(TILL, shifts.submit_closing_shift, json.dumps(_closing(TILL, self.shift, self.till), default=str))

		with self.assertRaises(frappe.ValidationError):
			payout.reload()
			payout.cancel()
		with self.assertRaises(frappe.ValidationError):
			self._hand_out(who=[self.other_name], total=12, money_from="Till", opening_shift=self.shift)

	def test_money_already_given_is_written_down_and_books_nothing(self):
		payout = self._hand_out(money_from="Already given")

		self.assertFalse(payout.journal_entry)
		self.assertEqual(self._tip_of(self.cash_tip).status, "Distributed")

	def test_the_money_never_comes_from_the_account_the_tips_wait_on(self):
		with self.assertRaises(frappe.ValidationError):
			self._hand_out(account=self.tip_account)

	# ------------------------------------------------------------------------------------------------ the trace
	def test_a_payout_cancelled_gives_the_tips_back_to_hand_out(self):
		payout = self._hand_out()
		entry = payout.journal_entry

		frappe.set_user(MANAGER)
		payout.cancel()
		frappe.set_user("Administrator")

		self.assertEqual(frappe.db.get_value("Journal Entry", entry, "docstatus"), 2)
		self.assertEqual(
			self._tip_of(self.other_tip),
			{"status": "Collected", "payout": None, "payout_entry": None, "distribution_date": None},
		)

	def test_a_tip_that_was_paid_is_not_put_back_by_hand(self):
		self._hand_out()
		tip = frappe.get_doc("Restaurant Tip", self.cash_tip)
		tip.status = "Collected"

		with self.assertRaises(frappe.ValidationError):
			_as(MANAGER, tip.save)

	def test_the_money_never_comes_from_an_account_in_another_currency(self):
		"""The sum is in the company's money: ERPNext refused the entry with « Please check Multi Currency option » (seen in CI on 2026-12-23)."""
		abroad = self._bank_in_another_currency()
		self.assertNotEqual(self._safe(), abroad)
		self.assertNotEqual(_as(MANAGER, tips.ways, self.company)["account"], abroad)
		with self.assertRaisesRegex(frappe.ValidationError, "is not kept in|n'est pas tenu en"):
			self._hand_out(account=abroad)
		self.assertFalse(frappe.db.exists("Tip Payout", {"account": abroad}))

	def test_the_sheet_has_a_place_to_sign_for_each_person(self):
		payout = self._hand_out()

		html = tips.payout_sheet_html(payout)

		for said in (self.name, self.other_name, _("Signature"), payout.name):
			self.assertIn(said, html)
		self.assertEqual(html.count('<td class="sign">'), 2)

	def test_the_signed_sheet_is_kept_with_the_payout(self):
		payout = self._hand_out()
		with self.assertRaises(frappe.ValidationError):
			_as(MANAGER, tips.file_the_signed_sheet, payout.name, "/private/files/elsewhere.pdf")
		paper = frappe.get_doc(
			{
				"doctype": "File",
				"file_name": "signed.txt",
				"content": "signed",
				"is_private": 1,
				"attached_to_doctype": "Tip Payout",
				"attached_to_name": payout.name,
			}
		).insert(ignore_permissions=True)

		_as(MANAGER, tips.file_the_signed_sheet, payout.name, paper.file_url)

		self.assertEqual(self._overview()["handed"]["list"][0]["signed"], paper.file_url)

	def test_a_cashier_hands_nothing_out(self):
		for call in (
			lambda: self._hand_out(user=TILL),
			lambda: _as(TILL, tips.ways, self.company),
			lambda: _as(TILL, tips.shares, 100, [1, 1]),
		):
			with self.assertRaises(frappe.PermissionError):
				call()

	def test_a_cashier_does_not_read_what_everybody_received(self):
		"""The tab, its sheet and its workbook name each person and their amount: they are for whoever may read the payouts."""
		for call in (tips.overview, tips.waiting_sheet, tips.workbook):
			with self.assertRaises(frappe.PermissionError):
				_as(TILL, call, nowdate(), nowdate(), self.company)

	def test_the_drawer_proposed_is_the_readers_own_never_a_colleagues(self):
		"""Seen on screen on 22.12.2026: the oldest session was chosen beforehand, whoever it belonged to."""
		self.assertFalse(any(row["mine"] for row in _as(MANAGER, tips.ways, self.company)["sessions"]))
		own = _open(MANAGER, self.till)

		sessions = _as(MANAGER, tips.ways, self.company)["sessions"]

		self.assertEqual((sessions[0]["name"], sessions[0]["mine"]), (own, True))
		self.assertIn((self.shift, False), [(row["name"], row["mine"]) for row in sessions])
		self.assertFalse(any(row["mine"] for row in sessions[1:]))

	def test_the_form_alone_pays_nobody(self):
		with self.assertRaises(frappe.ValidationError):
			frappe.get_doc(
				{
					"doctype": "Tip Payout",
					"company": self.company,
					"posting_date": nowdate(),
					"share": tips_payout.SHARED,
					"money_from": "Already given",
					"people": [{"person_name": "Somebody", "amount": 9}],
				}
			).insert(ignore_permissions=True)
