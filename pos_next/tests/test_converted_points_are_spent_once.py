# //// Neoffice — added file (no upstream equivalent).
"""The points of a sale turned into wallet balance are no longer points (25.12.2026, neoffice-maintenance#374).

The till credited the wallet of the value of the points a sale earned, and left the points: 100 points gave 10.00 in the wallet and 10.00 more
as points. What is spent on one side is no longer there on the other, whatever happens to the sale next. A till without a wallet keeps its
points as ERPNext writes them, row for row.

The cashier sells and takes back through the till's own server path, the head accountant undoes at the desk. Everything is rolled back.
"""

from unittest.mock import patch

import frappe
from erpnext.controllers.sales_and_purchase_return import make_return_doc
from frappe.tests.roles import as_role
from frappe.utils import add_days, nowdate

from pos_next.api import wallet as wallet_api
from pos_next.tests.wallet_till_case import MARIE, WALLET_MODE, WalletTillCase

EARNED_BEFORE = "_PNXT earned before"


class TestConvertedPointsAreSpentOnce(WalletTillCase):
	def setUp(self):
		super().setUp()
		self.make_customer()

	def stop_taking_wallets(self):
		"""The till of a shop that has loyalty on and no wallet: the settings a new profile gets, and no wallet mode of payment."""
		till = frappe.get_doc("POS Profile", self.fx.profile)
		till.payments = [row for row in till.payments if row.mode_of_payment != WALLET_MODE]
		till.save(ignore_permissions=True)

	def give_points(self, points, company=None):
		"""Points of a time before this till turned them into balance."""
		frappe.get_doc(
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
				"expiry_date": add_days(nowdate(), 30),
			}
		).insert(ignore_permissions=True)

	def points(self):
		"""What the payment window offers of her points."""
		return self.as_cashier(wallet_api.get_loyalty_details, MARIE, self.here)

	def offered(self):
		"""What the payment window offers her: (her wallet, the value of her points)."""
		return self.shown_at_the_till(MARIE)[1], self.points()["max_redeemable_amount"]

	def ledger(self):
		"""Below zero, what she may spend; above, what she owes."""
		rows = frappe.get_all(
			"GL Entry",
			{"party": MARIE, "account": self.purse[self.here], "is_cancelled": 0},
			["debit", "credit"],
		)
		return round(sum(row.debit - row.credit for row in rows), 2)

	def rows(self):
		"""Her points as the register holds them: (sale, points, the sale whose points are taken)."""
		rows = frappe.get_all(
			"Loyalty Point Entry",
			{"customer": MARIE},
			["name", "invoice", "loyalty_points", "redeem_against"],
		)
		sale = {row.name: row.invoice for row in rows}
		return sorted((row.invoice or "", row.loyalty_points, sale.get(row.redeem_against)) for row in rows)

	def credits(self, sale, docstatus=1):
		return frappe.get_all(
			"Wallet Transaction", {"reference_name": sale, "docstatus": docstatus}, pluck="name"
		)

	def cancel_at_the_desk(self, doctype, name):
		with as_role("head_accountant"):
			frappe.get_doc(doctype, name).cancel()

	# Spent on one side, no longer there on the other

	def test_a_hundred_points_are_worth_ten_francs_once(self):
		self.sell(MARIE, 100)

		self.assert_nothing_went_wrong()
		self.assertEqual(self.offered(), (10, 0))

	def test_points_spent_by_the_wallet_do_not_pay_as_points(self):
		self.sell(MARIE, 100)
		stale = {
			**self.points(),
			"loyalty_program": self.program,
			"loyalty_points": 100,
			"max_redeemable_amount": 10,
		}
		stale["loyalty_redemption_account"] = frappe.db.get_value(
			"Loyalty Program", self.program, "expense_account"
		)
		stale["loyalty_redemption_cost_center"] = frappe.db.get_value(
			"Loyalty Program", self.program, "cost_center"
		)

		self.sell(MARIE, 10, mode=WALLET_MODE)

		self.assertEqual(self.offered(), (1, 0))
		# A payment window left open since, or a sale made offline
		with self.assertRaisesRegex(frappe.ValidationError, "enough Loyalty Points"):
			self.sell(MARIE, 50, points=stale)

	def test_points_spent_as_points_never_reach_the_wallet(self):
		self.give_points(100)
		self.assertEqual(self.offered(), (0, 10))

		self.sell(MARIE, 60, points=self.points())

		self.assert_nothing_went_wrong()
		# What the 50.00 paid in cash earned, and nothing of the hundred
		self.assertEqual(self.offered(), (5, 0))

	def test_the_points_she_had_before_stay_hers(self):
		self.give_points(100)

		self.sell(MARIE, 100)

		self.assertEqual(self.offered(), (10, 10))

	def test_the_other_company_keeps_its_points(self):
		self.give_points(70, self.elsewhere)

		self.sell(MARIE, 100)

		self.assertEqual(self.offered(), (10, 0))
		elsewhere = {"customer": MARIE, "company": self.elsewhere}
		self.assertEqual(frappe.get_all("Loyalty Point Entry", elsewhere, pluck="loyalty_points"), [70])
		self.assertNotIn(self.elsewhere, self.balances())

	def test_a_sale_made_offline_and_sent_twice_gives_its_points_once(self):
		sale = self.sell(MARIE, 100, offline_id="_PNXT-points-1")
		self.assertEqual(self.sell(MARIE, 100, offline_id="_PNXT-points-1"), sale)

		self.assertEqual(self.offered(), (10, 0))
		self.assertEqual(len(self.credits(sale)), 1)

	# The sale is taken back

	def test_half_of_it_taken_back_leaves_half_the_value(self):
		sale = self.sell(MARIE, 100)

		self.take_back(sale, 5)
		self.assertEqual(self.offered(), (5, 0))
		self.take_back(sale, 5)

		self.assert_nothing_went_wrong()
		self.assertEqual((self.offered(), self.ledger()), ((0, 0), 0))

	def test_all_of_it_taken_back_leaves_nothing(self):
		sale = self.sell(MARIE, 100)

		self.take_back(sale, 10)

		self.assert_nothing_went_wrong()
		self.assertEqual((self.offered(), self.ledger()), ((0, 0), 0))

	def test_half_taken_back_once_the_value_is_spent_is_owed(self):
		"""As when all of it is taken back: what she spent too much comes off what she gets next."""
		sale = self.sell(MARIE, 100)
		self.sell(MARIE, 10, mode=WALLET_MODE)

		self.take_back(sale, 5)

		self.assert_nothing_went_wrong()
		self.assertEqual((self.offered(), self.ledger()), ((0, 0), 4))
		self.take_back_on_account(self.sell(MARIE, 10), 1)
		self.assertEqual((self.offered(), self.ledger()), ((6, 0), -6))

	def test_a_return_made_at_the_desk_takes_the_value_back_too(self):
		sale = self.sell(MARIE, 100)

		with as_role("head_accountant"):
			back = make_return_doc("Sales Invoice", sale)
			back.items[0].qty = -5
			back.payments[0].amount = -50
			back.insert()
			back.submit()

		self.assertEqual((self.offered(), self.ledger()), ((5, 0), -5))

	def test_a_return_cancelled_gives_the_value_back_once(self):
		sale = self.sell(MARIE, 100)
		back = self.take_back(sale, 5)

		for name in self.credits(back):
			self.cancel_at_the_desk("Wallet Transaction", name)
		self.cancel_at_the_desk("Sales Invoice", back)

		self.assertEqual(self.offered(), (10, 0))

	def test_a_full_return_cancelled_gives_the_value_back_once(self):
		sale = self.sell(MARIE, 100)
		back = self.take_back(sale, 10)

		self.cancel_at_the_desk("Sales Invoice", back)

		self.assertEqual(sum(self.offered()), 10)

	# The sale is cancelled

	def test_a_sale_is_not_cancelled_under_its_credit(self):
		"""Frappe asks for what hangs on the sale to be cancelled with it: the desk offers to, and the next test does."""
		sale = self.sell(MARIE, 100)

		with self.assertRaises(frappe.LinkExistsError):
			self.cancel_at_the_desk("Sales Invoice", sale)

	def test_the_credit_cancelled_gives_the_points_back(self):
		sale = self.sell(MARIE, 100)

		for name in self.credits(sale):
			self.cancel_at_the_desk("Wallet Transaction", name)
		self.assertEqual(self.offered(), (0, 10))

		self.cancel_at_the_desk("Sales Invoice", sale)
		self.assertEqual((self.offered(), self.rows()), ((0, 0), []))

	# The credit does not go through

	def test_a_credit_that_fails_leaves_the_points_and_the_sale(self):
		ledger = "pos_next.pos_next.doctype.wallet_transaction.wallet_transaction.WalletTransaction.make_gl_entries"
		with patch(ledger, side_effect=frappe.ValidationError("the books are closed")):
			sale = self.sell(MARIE, 100)

		self.assertEqual(frappe.db.get_value("Sales Invoice", sale, "docstatus"), 1)
		self.assertEqual(self.offered(), (0, 10))
		self.assertEqual(self.credits(sale), [])

	# A till without a wallet

	def test_a_till_without_a_wallet_keeps_its_points_as_erpnext_writes_them(self):
		self.stop_taking_wallets()

		first = self.sell(MARIE, 100)
		self.assertEqual((self.offered(), self.rows()), ((0, 10), [(first, 100, None)]))

		second = self.sell(MARIE, 60, points=self.points())
		spent = sorted([(first, 100, None), (second, 50, None), (second, -100, first)])
		self.assertEqual((self.offered(), self.rows()), ((0, 5), spent))

		# Its points are spent: ERPNext refuses to take the first sale back. An app that keeps the points lets it through (neoffice_theme/loyalty/sales.py)
		if "neoffice_theme" not in frappe.get_installed_apps():
			with self.assertRaisesRegex(frappe.ValidationError, "has been redeemed"):
				self.take_back(first, 5)

		self.assertEqual(frappe.get_all("Wallet Transaction", {"customer": MARIE}), [])

	def test_a_till_without_a_wallet_takes_a_sale_back_as_erpnext_does(self):
		self.stop_taking_wallets()
		sale = self.sell(MARIE, 100)

		back = self.take_back(sale, 5)
		self.assertEqual((self.offered(), self.rows()), ((0, 5), [(sale, 50, None)]))

		self.cancel_at_the_desk("Sales Invoice", back)
		self.assertEqual((self.offered(), self.rows()), ((0, 10), [(sale, 100, None)]))

		self.cancel_at_the_desk("Sales Invoice", sale)
		self.assertEqual((self.offered(), self.rows()), ((0, 0), []))
		self.assert_nothing_went_wrong()
		self.assertEqual(frappe.get_all("Wallet Transaction", {"customer": MARIE}), [])
