# //// Neoffice — added file (no upstream equivalent).
"""A sale paid in part with points comes back in part: its part of the points, and the rest in money (25.12.2026).

Measured that day: 60.00 paid by 100 points (10.00) and 50.00 in cash, one article of 10.00 taken back in cash. The 100 points came back
beside the 10.00, 9.00 too many; and once no point came back, all of it was cash, points being changed for money.

What the return window asks is held on any site. What is written needs the app that keeps the points (neoffice_theme/loyalty/returns.py).
The cashier sells and takes back through the till's own server path, the head accountant undoes at the desk. Everything is rolled back.
"""

import json
import unittest
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.utils import add_days, flt, nowdate

from pos_next.api import invoices, return_points, shifts
from pos_next.api import wallet as wallet_api
from pos_next.tests.test_till_writes_need_the_till import OTHER_TILL
from pos_next.tests.wallet_till_case import MARIE, WALLET_MODE, WalletTillCase

HOOK = "neo_return_given_otherwise"


def seventeen_points(note):
	"""What an app that keeps the points answers, and what it was asked about."""
	seventeen_points.asked.append(
		(note.is_pos, [row.qty for row in note.items], flt(note.grand_total), len(note.payments))
	)
	return [{"amount": 1.7, "said": "17 points"}]


class PointsTill(WalletTillCase):
	def setUp(self):
		super().setUp()
		self.make_customer()
		self.session = self.as_cashier(
			shifts.create_opening_shift,
			self.fx.profile,
			self.here,
			json.dumps([{"mode_of_payment": self.fx.mode, "opening_amount": 100}]),
		)["pos_opening_shift"]["name"]

	def stop_taking_wallets(self):
		till = frappe.get_doc("POS Profile", self.fx.profile)
		till.payments = [row for row in till.payments if row.mode_of_payment != WALLET_MODE]
		till.save(ignore_permissions=True)

	def give_points(self, points, company=None, days_left=30):
		entry = frappe.get_doc(
			{
				"doctype": "Loyalty Point Entry",
				"company": company or self.here,
				"loyalty_program": self.program,
				"loyalty_program_tier": "All",
				"customer": MARIE,
				"invoice_type": "Sales Invoice",
				"loyalty_points": points,
				"purchase_amount": points,
				"posting_date": nowdate(),
				"expiry_date": add_days(nowdate(), days_left),
			}
		)
		return entry.insert(ignore_permissions=True)

	def sell_for_points(self, amount=60, points=100, **data):
		"""Ten points a franc; what they do not pay is paid in cash."""
		self.before = self.give_points(points)
		self.offered = self.as_cashier(wallet_api.get_loyalty_details, MARIE, self.here)
		return self.sell(MARIE, amount, points=self.offered, **data)

	def ask(self, sale, qty=1):
		row = frappe.get_doc("Sales Invoice", sale).items[0]
		chosen = json.dumps([{"sales_invoice_item": row.name, "qty": qty}])
		return self.as_cashier(return_points.get_what_goes_back_as_points, sale, chosen)


class TestWhatTheReturnWindowAsks(PointsTill):
	def answered_by(self, *paths):
		get_hooks = frappe.get_hooks
		seventeen_points.asked = []
		answer = lambda hook=None, *args, **kw: (  # noqa: E731
			list(paths) if hook == HOOK else get_hooks(hook, *args, **kw)
		)
		self.enterContext(patch.object(frappe, "get_hooks", answer))

	def test_the_app_that_keeps_the_points_is_asked_about_the_goods_chosen(self):
		sale = self.sell_for_points()
		self.answered_by(f"{__name__}.seventeen_points")
		notes = frappe.db.count("Sales Invoice")

		self.assertEqual(self.ask(sale), {"amount": 1.7, "said": "17 points"})

		self.assertEqual(seventeen_points.asked, [(1, [-1], -10, 0)])
		self.assertEqual(frappe.db.count("Sales Invoice"), notes, "nothing is written")

	def test_a_sale_without_points_asks_nobody(self):
		sale = self.sell(MARIE, 60)
		self.answered_by(f"{__name__}.seventeen_points")

		self.assertEqual((self.ask(sale)["amount"], seventeen_points.asked), (0, []))

	def test_where_no_app_answers_everything_goes_back_in_money(self):
		sale = self.sell_for_points()
		self.answered_by()

		self.assertEqual(self.ask(sale), {"amount": 0, "said": ""})

	def test_somebody_without_the_till_is_told_nothing(self):
		sale = self.sell_for_points()
		frappe.set_user(OTHER_TILL)

		with self.assertRaises(frappe.PermissionError):
			return_points.get_what_goes_back_as_points(sale, "[]")

	def test_the_window_knows_what_was_paid_in_points(self):
		"""A sale paid whole with points has no payment and owes nothing: the window took it for a sale on account."""
		told = [
			self.as_cashier(invoices.prepare_return_invoice, sale)["_original_invoice"]
			for sale in (self.sell_for_points(), self.sell_for_points(10), self.sell(MARIE, 10))
		]

		self.assertEqual([one["paid_with_points"] for one in told], [10, 10, 0])
		self.assertEqual([flt(one["outstanding_amount"]) for one in told], [0, 0, 0])


class TestWhatTheReturnWrites(PointsTill):
	def setUp(self):
		if "neoffice_theme" not in frappe.get_installed_apps():
			raise unittest.SkipTest("the part of the points is written by neoffice_theme")
		super().setUp()

	def spent(self):
		"""Of the points she had before the sale."""
		used = {"customer": MARIE, "redeem_against": self.before.name}
		return -sum(frappe.get_all("Loyalty Point Entry", used, pluck="loyalty_points"))

	def give_back(self, sale, qty=1, **how):
		"""As the window does: it asks, and hands over the rest. (points said, money, credit note)"""
		part = self.ask(sale, qty)
		money = flt(qty * 10 - part["amount"], 2)
		return part["said"], money, self.take_back(sale, qty, cash=money, **how)

	def on_the_note(self, note):
		"""(points, their value, money)"""
		written = frappe.get_doc("Sales Invoice", note)
		money = sum(row.amount for row in written.payments)
		return -written.loyalty_points, -flt(written.loyalty_amount, 2), -flt(money, 2)

	def owed(self, *names):
		return [flt(frappe.db.get_value("Sales Invoice", name, "outstanding_amount"), 2) for name in names]

	def a_sixth_comes_back(self):
		sale = self.sell_for_points()

		said, money, note = self.give_back(sale)

		self.assertEqual((said, money, self.spent()), ("17 points", 8.3, 83))
		self.assertEqual(self.owed(sale, note), [0, 0])
		self.assert_nothing_went_wrong()

	def test_a_sixth_of_the_goods_gives_a_sixth_of_the_points(self):
		self.a_sixth_comes_back()

	def test_the_same_at_a_till_that_takes_no_wallet(self):
		self.stop_taking_wallets()
		self.a_sixth_comes_back()

	def test_a_sale_made_offline_gives_back_the_same_parts(self):
		"""The till had no network: its queue sends the sale whole, and here it sends it twice."""
		sale = self.sell_for_points(offline_id="_PNXT-points-back")
		again = self.sell(MARIE, 60, points=self.offered, offline_id="_PNXT-points-back")
		self.assertEqual((again, self.spent()), (sale, 100))

		self.assertEqual(self.give_back(sale)[:2], ("17 points", 8.3))
		self.assertEqual((self.give_back(sale, 5)[:2], self.spent()), (("83 points", 41.7), 0))
		self.assertEqual(self.owed(sale), [0])
		self.assert_nothing_went_wrong()

	def test_the_points_of_the_other_company_are_never_touched(self):
		"""Hers there would be the first to go: they expire before those of here."""
		self.stop_taking_wallets()
		there = self.give_points(70, self.elsewhere, days_left=5)
		sale = self.sell_for_points()

		note = self.give_back(sale)[2]
		with as_role("head_accountant"):
			frappe.get_doc("Sales Invoice", note).cancel()
		self.assertEqual(self.spent(), 100)
		self.assertEqual((self.give_back(sale, 6)[:2], self.spent()), (("100 points", 50), 0))

		rows = frappe.get_all(
			"Loyalty Point Entry", {"company": self.elsewhere, "customer": MARIE}, ["name", "loyalty_points"]
		)
		self.assertEqual(rows, [{"name": there.name, "loyalty_points": 70}])
		self.assert_nothing_went_wrong()

	def test_piece_by_piece_the_customer_ends_with_what_she_had(self):
		self.stop_taking_wallets()
		sale = self.sell_for_points()

		money = [self.give_back(sale)[1] for _ in range(6)]

		self.assertEqual((flt(sum(money), 2), self.spent()), (50, 0))
		self.assertEqual(self.owed(sale), [0])
		offered = self.as_cashier(wallet_api.get_loyalty_details, MARIE, self.here)
		self.assertEqual(offered["loyalty_points"], 100, "and nothing of what the sale gave")

	def test_all_of_it_at_once(self):
		sale = self.sell_for_points()

		said, money, note = self.give_back(sale, 6)

		self.assertEqual((said, money, self.spent()), ("100 points", 50, 0))
		self.assertEqual(self.owed(sale, note), [0, 0])
		self.assertEqual(self.balances()[self.here], 0, "nor the value of the points the sale gave")
		self.assert_nothing_went_wrong()

	def test_piece_by_piece_the_wallet_ends_with_nothing_of_the_sale(self):
		"""The sale gave 50 points, 5.00 in the wallet: each return left them there, a sale of 60 less 10 being worth 50 points still."""
		sale = self.sell_for_points()
		self.assertEqual(self.balances()[self.here], 5)

		left = []
		for _ in range(6):
			self.give_back(sale)
			left.append(flt(self.balances()[self.here], 2))

		self.assertEqual(left, [4.1, 3.3, 2.5, 1.6, 0.8, 0])
		offered = self.as_cashier(wallet_api.get_loyalty_details, MARIE, self.here)
		self.assertEqual(
			offered["loyalty_points"], 100, "hers of before, and none of the sale beside the balance"
		)
		self.assert_nothing_went_wrong()

	def test_a_sale_paid_whole_with_points_gives_no_money(self):
		sale = self.sell_for_points(20, points=200)

		said, money, note = self.give_back(sale)

		self.assertEqual((said, money, self.spent()), ("100 points", 0, 100))
		self.assertEqual(self.owed(sale, note), [0, 0])

	def test_what_goes_to_her_account_is_the_money_alone(self):
		sale = self.sell_for_points()
		before = self.balances()[self.here]

		note = self.take_back_on_account(sale, 1)

		self.assertEqual(self.on_the_note(note), (17, 1.7, 0))
		# 8.30 of money; and the wallet had the value of the 50 points this sale gave, a sixth of which goes
		gone = flt(before - self.balances()[self.here] + 8.3, 2)
		self.assertAlmostEqual(gone, 0.8, delta=0.1)
		self.assert_nothing_went_wrong()

	def test_a_window_of_before_gives_all_of_it_in_cash_and_no_point_beside(self):
		sale = self.sell_for_points()

		note = self.take_back(sale, 1)

		self.assertEqual((self.on_the_note(note), self.spent()), ((0, 0, 10), 100))

	def test_a_return_cancelled_takes_its_points_again(self):
		self.stop_taking_wallets()
		sale = self.sell_for_points()
		note = self.give_back(sale)[2]

		with as_role("head_accountant"):
			frappe.get_doc("Sales Invoice", note).cancel()

		self.assertEqual((self.spent(), self.owed(sale)), (100, [0]))
