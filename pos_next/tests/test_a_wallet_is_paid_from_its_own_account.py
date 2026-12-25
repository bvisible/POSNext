# //// Neoffice — added file (no upstream equivalent).
"""The wallet mode of payment takes the money from the account the wallets are kept on (25.12.2026).

On another account the balance never goes down, and the same 50.00 pay for ever. The head accountant sets the mode of payment, the manager
of the till sets the till, the cashier sells through the till's own server path. Everything is rolled back.
"""

import frappe
from frappe.tests.roles import as_role
from frappe.utils import flt

from pos_next.api import wallet as wallet_api
from pos_next.pos_next.doctype.wallet.wallet import get_customer_wallet_balance
from pos_next.pos_next.doctype.wallet_transaction.wallet_transaction import create_wallet_credit
from pos_next.tests.wallet_till_case import MARIE, WALLET_MODE, WalletTillCase


class TestAWalletIsPaidFromItsOwnAccount(WalletTillCase):
	def setUp(self):
		super().setUp()
		self.another = self.make_receivable("_PNXT Another Purse")

	def make_receivable(self, name):
		beside = frappe.get_doc("Account", self.purse[self.here])
		return (
			frappe.get_doc(
				{
					"doctype": "Account",
					"account_name": name,
					"company": self.here,
					"parent_account": beside.parent_account,
					"account_type": "Receivable",
					"account_currency": beside.account_currency,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def set_the_mode_on(self, account):
		"""As the accountant does at the desk, on the page of the mode of payment"""
		with as_role("head_accountant"):
			mode = frappe.get_doc("Mode of Payment", WALLET_MODE)
			mode.accounts[0].default_account = account
			mode.save()

	def leave_the_mode_on(self, account):
		"""As it was set before the check existed"""
		frappe.db.set_value("Mode of Payment Account", {"parent": WALLET_MODE}, "default_account", account)
		frappe.clear_document_cache("Mode of Payment", WALLET_MODE)

	def set_the_till(self, **values):
		with as_role("till_manager"):
			till = frappe.get_doc("POS Settings", self.settings)
			till.update(values)
			till.save(ignore_permissions=False)

	def leave_the_till_on(self, account):
		frappe.db.set_value("POS Settings", self.settings, "wallet_account", account)

	def leave_the_till_without_the_mode(self):
		frappe.db.delete("POS Payment Method", {"parent": self.fx.profile, "mode_of_payment": WALLET_MODE})
		frappe.clear_document_cache("POS Profile", self.fx.profile)

	def add_the_mode_to_the_till(self):
		with as_role("head_accountant"):
			till = frappe.get_doc("POS Profile", self.fx.profile)
			till.append("payments", {"mode_of_payment": WALLET_MODE})
			till.save()

	def account_of(self, customer=MARIE):
		return frappe.db.get_value("Wallet", {"customer": customer, "company": self.here}, "account")

	# ---------------------------------------------------------------- the sale

	def test_a_sale_is_not_paid_from_another_account_than_the_wallet(self):
		self.make_customer(here=50)
		self.leave_the_mode_on(self.another)
		sales = frappe.db.count("Sales Invoice", {"customer": MARIE, "docstatus": 1})

		with self.assertRaisesRegex(frappe.ValidationError, "is kept on"):
			self.sell(MARIE, 50, mode=WALLET_MODE)

		self.assertEqual(frappe.db.count("Sales Invoice", {"customer": MARIE, "docstatus": 1}), sales)
		self.assertEqual(flt(get_customer_wallet_balance(MARIE, self.here)), 50)

	def test_a_sale_paid_from_the_account_of_the_wallet_lowers_it(self):
		self.make_customer(here=50)
		self.sell(MARIE, 50, mode=WALLET_MODE)
		# The 50.00 are gone; what is there is the value of the 50 points of this sale
		self.assertEqual(self.shown_at_the_till(MARIE)[1], 5)

	def test_a_sale_paid_otherwise_does_not_look_at_the_wallet(self):
		self.make_customer(here=50)
		self.leave_the_mode_on(self.another)
		self.assertTrue(self.sell(MARIE, 20))

	def test_the_return_of_an_old_sale_is_not_held(self):
		self.make_customer(here=50)
		sale = frappe.get_doc("Sales Invoice", self.sell(MARIE, 50, mode=WALLET_MODE))
		self.leave_the_mode_on(self.another)
		sale.is_return = 1
		sale.set_account_for_mode_of_payment()
		sale.refuse_a_payment_beside_the_wallet()

	# ---------------------------------------------------------------- the mode of payment

	def test_the_mode_is_not_set_beside_wallets_that_hold_money(self):
		self.make_customer(here=50)
		self.leave_the_till_on(None)
		with self.assertRaisesRegex(frappe.ValidationError, "already hold money"):
			self.set_the_mode_on(self.another)

	def test_the_mode_is_not_set_beside_the_account_a_till_names(self):
		with self.assertRaisesRegex(frappe.ValidationError, "keeps the wallets"):
			self.set_the_mode_on(self.another)

	def test_a_till_that_does_not_take_the_mode_does_not_hold_it(self):
		self.leave_the_till_without_the_mode()
		self.set_the_mode_on(self.another)

	def test_a_wallet_nobody_used_follows_the_mode_with_its_first_money(self):
		self.make_customer(here=0)
		self.set_the_till(wallet_account=None)
		self.set_the_mode_on(self.another)
		self.assertEqual(self.account_of(), self.purse[self.here])

		wallet = frappe.db.get_value("Wallet", {"customer": MARIE, "company": self.here})
		with as_role("head_accountant"):
			create_wallet_credit(wallet, 50)

		self.assertEqual(self.account_of(), self.another)
		self.sell(MARIE, 50, mode=WALLET_MODE)
		self.assertEqual(self.shown_at_the_till(MARIE)[1], 5)

	def test_a_wallet_in_use_stays_where_its_money_is(self):
		self.make_customer(here=50)
		self.leave_the_mode_on(self.another)
		with as_role("head_accountant"):
			create_wallet_credit(frappe.db.get_value("Wallet", {"customer": MARIE, "company": self.here}), 10)
		self.assertEqual(self.account_of(), self.purse[self.here])

	def test_a_wallet_is_born_on_the_account_of_the_mode_when_the_till_names_none(self):
		self.make_customer()
		self.set_the_till(wallet_account=None)
		self.set_the_mode_on(self.another)
		self.shown_at_the_till(MARIE)
		self.assertEqual(self.account_of(), self.another)

	def test_another_mode_of_payment_goes_where_it_wants(self):
		self.make_customer(here=50)
		with as_role("head_accountant"):
			mode = frappe.get_doc("Mode of Payment", WALLET_MODE)
			mode.is_wallet_payment = 0
			mode.accounts[0].default_account = self.another
			mode.save()
		self.assertEqual(self.account_of(), self.purse[self.here])

	# ---------------------------------------------------------------- the till

	def test_a_till_does_not_keep_its_wallets_beside_the_mode(self):
		with self.assertRaisesRegex(frappe.ValidationError, "takes the money of the wallets from"):
			self.set_the_till(wallet_account=self.another)

	def test_a_till_set_so_before_keeps_its_other_settings_open(self):
		self.leave_the_till_on(self.another)
		self.set_the_till(max_discount_allowed=12)
		self.assertEqual(frappe.db.get_value("POS Settings", self.settings, "max_discount_allowed"), 12)

	def test_the_mode_is_not_added_to_a_till_that_keeps_its_wallets_elsewhere(self):
		self.leave_the_till_without_the_mode()
		self.leave_the_till_on(self.another)
		with self.assertRaisesRegex(frappe.ValidationError, "keeps the wallets"):
			self.add_the_mode_to_the_till()
		self.set_the_till(wallet_account=None)
		self.add_the_mode_to_the_till()

	def test_without_a_wallet_mode_the_till_chooses(self):
		frappe.db.set_value("Mode of Payment", WALLET_MODE, "enabled", 0)
		wallet_api.clear_wallet_payment_modes_cache()
		self.set_the_till(wallet_account=self.another)
		self.assertEqual(frappe.db.get_value("POS Settings", self.settings, "wallet_account"), self.another)
