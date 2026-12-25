# //// Neoffice — added file (no upstream equivalent).
"""A customer has one wallet in each company they buy from (25.12.2026).

A wallet is looked for by customer and company, but `Wallet.customer` alone was unique: whoever had a wallet in one company never got one in
another. At a till of the second company the points were not turned into balance, a return « on account » was not credited, the balance
read 0, and an error was logged at each cart and each sale.

The cashier sells and takes back through the till's own server path, the head accountant gives money, a sales manager merges customers.
"""

from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role

from pos_next.api import wallet as wallet_api
from pos_next.pos_next.doctype.wallet.wallet import get_pending_wallet_payments
from pos_next.tests.wallet_till_case import MARIE, WALLET_MODE, WalletTillCase

MARIE_TWICE = "_PNXT Marie Twice"


class TestACustomerHasAWalletInEachCompany(WalletTillCase):
	def test_the_points_of_a_sale_become_balance_where_it_is_made(self):
		self.make_customer(elsewhere=20)

		self.sell(MARIE, 100)

		self.assert_nothing_went_wrong()
		self.assertEqual(self.balances(), {self.here: 10, self.elsewhere: 20})

	def test_a_return_on_account_is_credited_where_it_is_made_and_spent_there(self):
		self.make_customer(elsewhere=20)
		sale = self.sell(MARIE, 100)

		self.take_back_on_account(sale, 5)

		self.assert_nothing_went_wrong()
		# 10 of points, less the 5 of the half taken back, and the 50 of the return
		self.assertEqual(self.shown_at_the_till(MARIE), (True, 55))
		self.sell(MARIE, 50, mode=WALLET_MODE)
		# The sale gave 5 of points
		self.assertEqual(self.shown_at_the_till(MARIE), (True, 10))
		self.assertEqual(self.balances()[self.elsewhere], 20)

	def test_opening_a_cart_gives_her_a_wallet_here_once(self):
		self.make_customer(elsewhere=20)

		self.assertEqual(self.shown_at_the_till(MARIE), (True, 0))
		self.assertEqual(self.shown_at_the_till(MARIE), (True, 0))

		self.assert_nothing_went_wrong()
		self.assertEqual(self.balances(), {self.here: 0, self.elsewhere: 20})

	def test_the_money_of_one_company_does_not_pay_in_another(self):
		self.make_customer(elsewhere=20)

		with self.assertRaisesRegex(frappe.ValidationError, "Insufficient wallet balance"):
			self.sell(MARIE, 10, mode=WALLET_MODE)

	def test_the_office_gives_money_in_a_second_company(self):
		self.make_customer(elsewhere=20)

		with as_role("head_accountant"):
			wallet_api.create_manual_wallet_credit(MARIE, self.here, 5)

		self.assertEqual(self.balances(), {self.here: 5, self.elsewhere: 20})

	def test_a_return_on_account_makes_the_wallet_it_is_credited_to(self):
		self.make_customer()
		frappe.db.set_value("POS Settings", self.settings, "auto_create_wallet", 0)
		sale = self.sell(MARIE, 100)

		self.take_back_on_account(sale, 5)

		self.assert_nothing_went_wrong()
		self.assertEqual(self.balances(), {self.here: 50})

	def test_what_waits_at_a_till_of_one_company_is_not_taken_off_the_other(self):
		self.make_customer(here=30, elsewhere=20)
		waiting = self.sell(MARIE, 10, mode=WALLET_MODE)
		frappe.db.set_value("Sales Invoice", waiting, "outstanding_amount", 10)

		self.assertEqual(get_pending_wallet_payments(MARIE), 10)
		self.assertEqual(wallet_api.get_customer_wallet_balance(MARIE, self.elsewhere), 20)
		wallet = frappe.get_doc("Wallet", {"customer": MARIE, "company": self.elsewhere})
		self.assertEqual(wallet.get_available_balance(), 20)

	def test_the_first_wallet_keeps_its_name_and_the_second_says_its_company(self):
		self.make_customer(elsewhere=0, here=0)

		abbr = frappe.get_cached_value("Company", self.here, "abbr")
		self.assertEqual(
			dict(frappe.get_all("Wallet", {"customer": MARIE}, ["company", "name"], as_list=True)),
			{self.elsewhere: f"{MARIE}-WALLET", self.here: f"{MARIE}-{abbr}-WALLET"},
		)

	def test_the_database_refuses_a_second_wallet_in_the_same_company(self):
		self.make_customer(here=0)
		(first,) = frappe.get_all("Wallet", {"customer": MARIE}, ["*"])

		with self.assertRaises(Exception) as refusal:
			frappe.get_doc({**first, "doctype": "Wallet", "name": "_PNXT Another"}).db_insert()
		self.assertTrue(isinstance(refusal.exception, frappe.UniqueValidationError), repr(refusal.exception))

	def test_a_wallet_the_other_window_has_just_made_is_taken_without_a_word(self):
		"""The cart and the payment window ask at the same moment: the second one looked before the first had made it."""
		self.make_customer(here=0)
		made = frappe.db.get_value("Wallet", {"customer": MARIE})
		read = frappe.db.get_value
		looked = []

		def too_early(doctype, *args, **kwargs):
			if doctype == "Wallet" and not kwargs.get("for_update") and not looked:
				looked.append(doctype)
				return None
			return read(doctype, *args, **kwargs)

		frappe.clear_messages()
		with (
			patch.object(frappe.local.db, "get_value", too_early),
			patch("pos_next.pos_next.doctype.wallet.wallet.Wallet.validate_duplicate_wallet"),
		):
			wallet = wallet_api.get_or_create_wallet(MARIE, self.here, force_create=True)

		self.assertEqual((looked, wallet.name), (["Wallet"], made))
		self.assertEqual(frappe.message_log, [])
		self.assert_nothing_went_wrong()

	def merge(self, going, kept):
		with as_role("sales_manager"):
			frappe.rename_doc("Customer", going, kept, merge=True)

	def test_two_customers_merged_keep_one_wallet_in_each_company(self):
		self.make_customer(MARIE_TWICE, here=5, elsewhere=7)
		self.make_customer(MARIE, here=30, elsewhere=20)

		self.merge(MARIE_TWICE, MARIE)

		self.assertEqual(frappe.db.count("Wallet", {"customer": MARIE}), 2)
		self.assertEqual(self.balances(), {self.here: 35, self.elsewhere: 27})

	def test_a_wallet_of_a_company_where_the_one_who_stays_has_none_follows(self):
		self.make_customer(MARIE_TWICE, here=5, elsewhere=7)
		self.make_customer(MARIE, elsewhere=20)

		self.merge(MARIE_TWICE, MARIE)

		self.assertEqual(self.balances(), {self.here: 5, self.elsewhere: 27})
