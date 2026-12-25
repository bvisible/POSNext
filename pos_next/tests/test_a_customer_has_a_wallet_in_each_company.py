# //// Neoffice — added file (no upstream equivalent).
"""A customer has one wallet in each company they buy from (25.12.2026).

A wallet is looked for by customer and company, but `Wallet.customer` alone was unique: whoever had a wallet in one company never got one in
another. At a till of the second company the points were not turned into balance, a return « on account » was not credited, the balance
read 0, and an error was logged at each cart and each sale.

Two companies, a till in one of them (HERE) and nothing but wallets in the other (ELSEWHERE). The cashier sells and takes back through the
till's own server path, the head accountant gives money, a sales manager merges customers. Everything is rolled back.
"""

import json
from unittest.mock import patch

import frappe
from erpnext.accounts.utils import FiscalYearError, get_fiscal_year
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import nowdate

from pos_next.api import invoices
from pos_next.api import wallet as wallet_api
from pos_next.pos_next.doctype.wallet.wallet import create_customer_wallet, get_pending_wallet_payments
from pos_next.pos_next.doctype.wallet_transaction.wallet_transaction import create_wallet_credit
from pos_next.tests.test_till_writes_need_the_till import (
	CASHIER_ROLE,
	OTHER_TILL,
	TILL,
	_sale,
	_till_fixture,
	_user,
)

WALLET_MODE = "_PNXT Wallet Mode"
MARIE = "_PNXT Marie"
MARIE_TWICE = "_PNXT Marie Twice"


def another_company(first):
	"""A second company whose books are open today: the site's, else one made here."""
	for name in frappe.get_all(
		"Company",
		{"name": ["!=", first], "default_receivable_account": ["is", "set"]},
		pluck="name",
		order_by="creation",
	):
		try:
			get_fiscal_year(nowdate(), company=name, verbose=0)
			return name
		except FiscalYearError:
			continue
	like = frappe.get_doc("Company", first)
	return (
		frappe.get_doc(
			{
				"doctype": "Company",
				"company_name": "_PNXT Second Company",
				"abbr": "_P2C",
				"default_currency": like.default_currency,
				"country": like.country,
				"chart_of_accounts": "Standard",
			}
		)
		.insert(ignore_permissions=True)
		.name
	)


class TestACustomerHasAWalletInEachCompany(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		# The till's submit commits: nothing of a test may stay
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		self.addCleanup(wallet_api.clear_wallet_payment_modes_cache)
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(frappe.set_user, "Administrator")
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, ["Blogger"], "System User")
		self.fx = _till_fixture()
		self.here = self.fx.company
		self.elsewhere = another_company(self.here)
		self.purse = {company: self.make_purse(company) for company in (self.here, self.elsewhere)}
		self.make_the_till_take_wallets()
		self.logged_before = self.errors_logged()

	def make_purse(self, company):
		beside = {"company": company, "account_type": "Receivable", "is_group": 0}
		return (
			frappe.get_doc(
				{
					"doctype": "Account",
					"account_name": "_PNXT Purse",
					"company": company,
					"parent_account": frappe.db.get_value("Account", beside, "parent_account"),
					"account_type": "Receivable",
					"account_currency": frappe.get_cached_value("Company", company, "default_currency"),
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def make_the_till_take_wallets(self):
		frappe.get_doc(
			{
				"doctype": "Mode of Payment",
				"mode_of_payment": WALLET_MODE,
				"type": "General",
				"enabled": 1,
				"is_wallet_payment": 1,
				"accounts": [{"company": self.here, "default_account": self.purse[self.here]}],
			}
		).insert(ignore_permissions=True)
		wallet_api.clear_wallet_payment_modes_cache()
		till = frappe.get_doc("POS Profile", self.fx.profile)
		till.append("payments", {"mode_of_payment": WALLET_MODE})
		till.save(ignore_permissions=True)
		# One point per franc, ten points a franc
		self.program = (
			frappe.get_doc(
				{
					"doctype": "Loyalty Program",
					"loyalty_program_name": "_PNXT Points",
					"loyalty_program_type": "Single Tier Program",
					"from_date": "2020-01-01",
					"company": self.here,
					"conversion_factor": 0.1,
					"expiry_duration": 365,
					"expense_account": frappe.get_cached_value(
						"Company", self.here, "default_expense_account"
					),
					"cost_center": frappe.get_cached_value("Company", self.here, "cost_center"),
					"collection_rules": [{"tier_name": "All", "collection_factor": 1, "min_spent": 0}],
				}
			)
			.insert(ignore_permissions=True)
			.name
		)
		self.settings = frappe.db.get_value("POS Settings", {"pos_profile": self.fx.profile}) or (
			frappe.get_doc({"doctype": "POS Settings", "pos_profile": self.fx.profile})
			.insert(ignore_permissions=True)
			.name
		)
		frappe.db.set_value(
			"POS Settings",
			self.settings,
			{
				"enable_loyalty_program": 1,
				"default_loyalty_program": self.program,
				"loyalty_to_wallet": 1,
				"auto_create_wallet": 1,
				"wallet_account": self.purse[self.here],
			},
		)

	def make_customer(self, name=MARIE, **money):
		"""A customer with a wallet in the companies named (`here`, `elsewhere`) and that much in it."""
		# Without the wallet the site's own till would give at birth
		with patch.object(wallet_api, "is_external_loyalty_mode", return_value=True):
			frappe.get_doc(
				{
					"doctype": "Customer",
					"customer_name": name,
					"customer_type": "Individual",
					"customer_group": invoices._leaf_customer_group(),
					"territory": frappe.db.get_value("Territory", {"is_group": 0}, "name")
					or "All Territories",
					"loyalty_program": self.program,
				}
			).insert(ignore_permissions=True, set_name=name)
		for where, amount in money.items():
			company = getattr(self, where)
			wallet = create_customer_wallet(name, company, self.purse[company])
			if amount:
				with as_role("head_accountant"):
					create_wallet_credit(wallet.name, amount)
		return name

	def as_cashier(self, gesture, *args, **kwargs):
		frappe.clear_messages()
		frappe.set_user(TILL)
		try:
			return gesture(*args, **kwargs)
		finally:
			frappe.set_user("Administrator")

	def sell(self, customer, amount, mode=None):
		line = {"item_code": self.fx.item, "qty": amount / 10, "rate": 10, "price_list_rate": 10}
		payments = [{"mode_of_payment": mode or self.fx.mode, "amount": amount}]
		sale = _sale(self.fx, customer=customer, items=[line], payments=payments)
		return self.as_cashier(invoices.submit_invoice, invoice=json.dumps(sale), data="{}")["name"]

	def take_back_on_account(self, sale, qty):
		sold = frappe.get_doc("Sales Invoice", sale)
		row = sold.items[0]
		returned = {
			"doctype": "Sales Invoice",
			"pos_profile": self.fx.profile,
			"customer": sold.customer,
			"company": sold.company,
			"is_return": 1,
			"return_against": sold.name,
			"update_outstanding_for_self": 0,
			"is_pos": 1,
			"update_stock": 1,
			"items": [
				{
					"item_code": row.item_code,
					"item_name": row.item_name,
					"qty": -qty,
					"rate": row.rate,
					"warehouse": row.warehouse,
					"uom": row.uom,
					"conversion_factor": 1,
					"sales_invoice_item": row.name,
				}
			],
			"add_to_customer_balance": True,
			"payments": [],
		}
		return self.as_cashier(invoices.submit_invoice, invoice=json.dumps(returned), data="{}")["name"]

	def shown_at_the_till(self, customer):
		info = self.as_cashier(wallet_api.get_wallet_info, customer, self.here, self.fx.profile)
		return info["wallet_exists"], info["wallet_balance"]

	def balances(self, customer=MARIE):
		rows = frappe.get_all("Wallet", {"customer": customer}, ["company", "current_balance"])
		return {row.company: row.current_balance for row in rows}

	def errors_logged(self):
		"""The table is not transactional: what an earlier run logged is still there."""
		return set(frappe.get_all("Error Log", {"error": ["like", "%\\_PNXT%"]}, pluck="name"))

	def assert_nothing_went_wrong(self):
		self.assertEqual(self.errors_logged() - self.logged_before, set())
		self.assertNotIn("already exists", str(frappe.message_log))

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
