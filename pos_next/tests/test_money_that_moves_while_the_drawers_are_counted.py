# //// Neoffice — added file (no upstream equivalent).
"""Money that moves while the drawers are being counted (26.12.2026).

A closing window shows what each drawer should hold, and stays open for as long as somebody counts. An expense, a cash movement, a
sale or a payment that another device records meanwhile is in none of those amounts. The closing of every session read them again by
itself and closed: a drawer counted right was said to be 10.00 too much, and nobody was told. The closing of one session knew the
movements, the payments and the expenses, not the sales.

The session whose money moved is left open, the reason names what moved, and the others are closed. Asked again on the new amounts,
it is closed.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.utils import flt

from pos_next import cash_movement
from pos_next.api import cash_entry, expenses, open_shifts, shifts
from pos_next.cash_movement import CashMovementsChanged
from pos_next.tests import test_the_money_of_each_drawer_leaves_at_the_closing as withdrawal_scene
from pos_next.tests import test_the_shops_money_at_the_counter_is_in_the_tills_day as counter_scene
from pos_next.tests.test_a_sale_is_paid_in_another_currency import TillPaidInAnotherCurrency
from pos_next.tests.test_each_drawer_opens_and_closes_in_its_currency import MODE
from pos_next.tests.test_till_cash_movements import CashMovementFixture, _fixture_fields
from pos_next.tests.test_till_closing_needs_the_till import MANAGER, OTHER_TILL, PROFILE, TILL

OPERATION = withdrawal_scene.WITHDRAWAL
CLOSING_MODULE = "pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift"


class TestMoneyThatMovesWhileTheDrawersAreCounted(TillPaidInAnotherCurrency):
	_account, _group, _template = (
		CashMovementFixture._account,
		CashMovementFixture._group,
		CashMovementFixture._template,
	)
	_read_the_templates_declared = (
		withdrawal_scene.TestTheMoneyOfEachDrawerLeavesAtTheClosing._read_the_templates_declared
	)
	money = counter_scene.TestTheShopsMoneyAtTheCounterIsInTheTillsDay.money

	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		_fixture_fields()
		counter_scene._the_field()

	def setUp(self):
		super().setUp()
		self.definitions, self.cached_accounts = {}, []
		self.addCleanup(CashMovementFixture._forget_accounts, self)
		CashMovementFixture._use_company(self, self.till.company)
		self._till_takes_money_out()
		self.supplies = self._account("Supplies", "Expense")
		self.ana = self.open(TILL).name
		self.bea = self.open(OTHER_TILL, home=100, other=20).name

	def _till_takes_money_out(self):
		"""Its cashiers write expenses and take cash to the bank, during the day and at the closing."""
		drawer = cash_movement.till_cash_account(PROFILE, self.till.company)
		self._template(
			"Takings to the bank", drawer, self._account("Takings on their way", "Asset"), "Credit", 1
		)
		self._read_the_templates_declared()
		till = frappe.get_doc("POS Profile", PROFILE)
		till.append("posa_cash_entry_templates", {"journal_entry_template": OPERATION})
		till.update({"posa_allow_pos_expense": 1, "posa_maximum_expense_amount": 100})
		till.save(ignore_permissions=True)
		settings = frappe.db.get_value("POS Settings", {"pos_profile": PROFILE}) or (
			frappe.get_doc({"doctype": "POS Settings", "pos_profile": PROFILE})
			.insert(ignore_permissions=True)
			.name
		)
		frappe.db.set_value(
			"POS Settings", settings, {"enabled": 1, "closing_withdrawal_template": OPERATION}
		)

	# ------------------------------------------------------------------------------------------------ helpers
	def recap(self):
		"""What the window reads when it opens, and each time it reads its amounts again."""
		with as_role(MANAGER):
			return open_shifts.get_open_shifts_recap(PROFILE)

	def shown(self, recap):
		"""{session: {payment mode: what its drawer should hold, in its currency}}, as the window shows it."""
		return {
			row["opening_shift"]: {
				pay["mode_of_payment"]: flt(pay.get("expected_in_currency", pay["expected_amount"]))
				for pay in row["payments"]
			}
			for row in recap["shifts"]
		}

	def close_all(self, recap, counted=None, **more):
		"""The button of the window: every drawer counted as it says, unless told otherwise."""
		shown = self.shown(recap)
		amounts = {name: {**modes, **(counted or {}).get(name, {})} for name, modes in shown.items()}
		with as_role(MANAGER):
			return open_shifts.close_open_shifts(
				PROFILE, json.dumps(amounts), shown=json.dumps(shown), **more
			)

	def status(self, shift):
		return frappe.db.get_value("POS Opening Shift", shift, "status")

	def closed(self, shift, mode=None):
		"""(expected, counted, difference) of a drawer, as its closing keeps them."""
		row = frappe.db.get_value(
			"POS Closing Shift Detail",
			{
				"parent": frappe.db.get_value("POS Opening Shift", shift, "pos_closing_shift"),
				"mode_of_payment": mode or self.cash,
			},
			["expected_amount", "closing_amount", "difference"],
			as_dict=True,
		)
		return tuple(flt(amount, 2) for amount in row.values())

	def spend(self, amount):
		with as_role(OTHER_TILL):
			expenses.create_pos_expense(self.bea, PROFILE, self.supplies, amount, self.cash, remarks="Soap")

	def sell(self, *payments):
		with as_role(OTHER_TILL):
			return self.pay(
				frappe._dict(name=self.bea),
				*(payments or [{"mode_of_payment": self.cash, "amount": 12.5, "type": "Cash"}]),
				user=OTHER_TILL,
				price=12.5,
			)

	def left_open(self, answer, *said):
		"""Bea's session is left open and said so, Ana's is closed; what the reason names."""
		self.assertEqual([row["opening_shift"] for row in answer["closed"]], [self.ana])
		(refused,) = answer["failed"]
		self.assertEqual((refused["opening_shift"], refused["user"]), (self.bea, OTHER_TILL))
		self.assertTrue(refused["figures_moved"])
		for words in said:
			self.assertIn(words, refused["error"])
		self.assertEqual((self.status(self.ana), self.status(self.bea)), ("Closed", "Open"))
		self.assertEqual(frappe.db.count("POS Closing Shift", {"pos_opening_shift": self.bea}), 0)

	def and_closes_once_read_again(self, expected, counted=100, mode=None):
		"""The window reads its amounts again, keeps the count, and is asked again: the gap is the real one, on amounts it has shown."""
		again = self.close_all(self.recap(), {self.bea: {mode or self.cash: counted}})
		self.assertEqual(again["failed"], [])
		self.assertEqual([row["opening_shift"] for row in again["closed"]], [self.bea])
		self.assertEqual(self.closed(self.bea, mode)[0], expected)

	# ------------------------------------------------------------------------------------------------ every session
	def test_an_expense_of_another_device_leaves_its_session_open(self):
		recap = self.recap()
		self.spend(10)

		self.left_open(self.close_all(recap), self.cash, "100.00", "90.00")

		self.and_closes_once_read_again(90)
		self.assertEqual(self.closed(self.bea), (90, 100, 10))
		self.assertEqual(self.closed(self.ana), (200, 200, 0))

	def test_so_does_a_cash_movement(self):
		recap = self.recap()
		with as_role(OTHER_TILL):
			cash_entry.create_cash_entry(self.bea, OPERATION, 10)

		self.left_open(self.close_all(recap), self.cash, "100.00", "90.00")

		self.and_closes_once_read_again(90)

	def test_so_does_a_sale(self):
		recap = self.recap()
		self.sell()

		self.left_open(self.close_all(recap), self.cash, "100.00", "112.50")

		self.and_closes_once_read_again(112.5, counted=112.5)

	def test_so_does_a_payment_taken_at_the_counter(self):
		recap = self.recap()
		self.shift = self.bea
		self.money(62)

		self.left_open(self.close_all(recap), self.cash, "100.00", "162.00")

		self.and_closes_once_read_again(162, counted=162)

	def test_so_do_the_notes_of_another_currency_said_in_it(self):
		recap = self.recap()
		self.sell(self.notes(20))

		# 20 more in that drawer, and the change given out of the other one
		self.left_open(self.close_all(recap), MODE, "20.00", "40.00", "100.00", "93.90")

		again = self.close_all(self.recap())
		self.assertEqual(again["failed"], [])
		self.assertEqual(self.closed(self.bea)[2], 0)

	def test_a_drawer_the_window_did_not_ask_to_count_does_not_stop_the_others(self):
		"""Empty when the window opened, it was not counted: « count every payment mode » refused the whole till for it."""
		self.close_one(self._counted_right(self.bea))
		self.bea = self.open(OTHER_TILL, home=100, other=0).name
		recap = self.recap()
		self.sell(self.notes(20))
		shown = self.shown(recap)
		counted = {self.ana: shown[self.ana], self.bea: {self.cash: 100}}

		with as_role(MANAGER):
			answer = open_shifts.close_open_shifts(PROFILE, json.dumps(counted), shown=json.dumps(shown))

		self.left_open(answer, MODE)

	def test_a_session_opened_meanwhile_is_not_closed_unseen(self):
		"""With an empty drawer it had nothing to count: it was closed with the others, minutes after somebody opened it."""
		self.close_one(self._counted_right(self.bea))
		recap = self.recap()
		self.bea = self.open(OTHER_TILL, home=0, other=0).name

		self.left_open(self.close_all(recap))

	def test_money_that_moves_during_the_closing_itself_is_said_the_same_way(self):
		"""Committed after the amounts were compared: the closing of that session refuses it, once it holds the session."""
		from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import submit_closing_shift as real

		def refuses_bea(closing_shift):
			if json.loads(closing_shift)["pos_opening_shift"] == self.bea:
				frappe.throw("The figures have changed", exc=CashMovementsChanged)
			return real(closing_shift)

		recap = self.recap()
		with patch(f"{CLOSING_MODULE}.submit_closing_shift", refuses_bea):
			answer = self.close_all(recap)

		self.left_open(answer)
		self.assertNotIn("The figures have changed", answer["failed"][0]["error"])

	def test_only_what_left_a_closed_drawer_is_said_to_have_left(self):
		recap = self.recap()
		self.spend(10)

		answer = self.close_all(recap, withdrawal=250)

		self.left_open(answer)
		self.assertEqual((answer["cash_withdrawn"], answer["drawers"][0]["withdrawn"]), (200, 200))
		again = self.close_all(self.recap(), withdrawal=50)
		self.assertEqual((again["failed"], again["cash_withdrawn"]), ([], 50))

	def test_nothing_moved_every_session_is_closed(self):
		self.spend(10)
		self.sell()

		answer = self.close_all(self.recap())

		self.assertEqual((len(answer["closed"]), answer["failed"]), (2, []))

	def test_a_window_loaded_before_this_change_still_closes(self):
		"""It does not say what it showed: nothing is compared, as until then."""
		counted = self.shown(self.recap())

		with as_role(MANAGER):
			answer = open_shifts.close_open_shifts(PROFILE, json.dumps(counted))

		self.assertEqual((len(answer["closed"]), answer["failed"]), (2, []))

	# ------------------------------------------------------------------------------------------------ one session
	def _counted_right(self, shift):
		with as_role(OTHER_TILL):
			figures = shifts.get_closing_shift_data(shift)
		for row in figures["payment_reconciliation"]:
			row["closing_amount"] = row["expected_amount"]
			if row.get("currency"):
				row["closing_in_currency"] = row["expected_in_currency"]
		return figures

	def close_one(self, figures):
		with as_role(OTHER_TILL):
			return shifts.submit_closing_shift(json.dumps(figures))["name"]

	def test_a_sale_of_another_device_is_not_lost_by_the_closing_of_one_session(self):
		figures = self._counted_right(self.bea)
		sale = self.sell()

		with self.assertRaisesRegex(CashMovementsChanged, "A sale was recorded or cancelled"):
			self.close_one(figures)
		self.assertEqual(self.status(self.bea), "Open")

		closing = frappe.get_doc("POS Closing Shift", self.close_one(self._counted_right(self.bea)))
		self.assertEqual([row.sales_invoice for row in closing.pos_transactions], [sale.name])
		self.assertEqual(self.closed(self.bea), (112.5, 112.5, 0))

	def test_a_sale_cancelled_meanwhile_is_no_longer_counted_by_it(self):
		sale = self.sell()
		figures = self._counted_right(self.bea)
		with as_role("head_accountant"):
			frappe.get_doc("Sales Invoice", sale.name).cancel()

		with self.assertRaisesRegex(CashMovementsChanged, "A sale was recorded or cancelled"):
			self.close_one(figures)

		self.close_one(self._counted_right(self.bea))
		self.assertEqual(self.closed(self.bea), (100, 100, 0))
