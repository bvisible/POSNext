# //// Neoffice — added file (no upstream equivalent).
"""A till that takes wallets and turns points into balance, for the tests of the wallets.

Two companies, a till in one of them (HERE) and nothing but wallets in the other (ELSEWHERE). One point a franc, ten points a franc of
balance. The cashier sells and takes back through the till's own server path. Everything is rolled back.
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
from pos_next.pos_next.doctype.wallet.wallet import create_customer_wallet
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


class WalletTillCase(FrappeTestCase):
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

	def sell(self, customer, amount, mode=None, points=None, **data):
		"""`points`: what the payment window says of her points when the cashier takes them off the sale."""
		line = {"item_code": self.fx.item, "qty": amount / 10, "rate": 10, "price_list_rate": 10}
		if points:
			data["loyalty"] = {**points, "loyalty_amount": points["max_redeemable_amount"]}
			amount -= points["max_redeemable_amount"]
		payments = [{"mode_of_payment": mode or self.fx.mode, "amount": amount}]
		sale = _sale(self.fx, customer=customer, items=[line], payments=payments)
		return self.as_cashier(invoices.submit_invoice, invoice=json.dumps(sale), data=json.dumps(data))[
			"name"
		]

	def take_back(self, sale, qty, on_account=False, cash=None):
		"""That many pieces of 10.00, given back in cash or on her account. `cash`: what the cashier hands over, else their whole price."""
		sold = frappe.get_doc("Sales Invoice", sale)
		row = sold.items[0]
		money = 0 if on_account else qty * row.rate if cash is None else cash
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
			"add_to_customer_balance": on_account,
			"payments": [{"mode_of_payment": self.fx.mode, "amount": -money}] if money else [],
			"posa_pos_opening_shift": getattr(self, "session", None),
		}
		return self.as_cashier(invoices.submit_invoice, invoice=json.dumps(returned), data="{}")["name"]

	def take_back_on_account(self, sale, qty):
		return self.take_back(sale, qty, on_account=True)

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
