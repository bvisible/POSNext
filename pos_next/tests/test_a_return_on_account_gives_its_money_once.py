# //// Neoffice — added file (no upstream equivalent).
"""A return « on account » gives its money once: in the wallet where the till spends wallets, else as customer credit (25.12.2026).

The return left its credit open on the sale, and the same amount went to the wallet by an entry that named neither: a till that takes
both offered the money twice, and a customer who gave 50 back bought for 100. The cashier sells, takes back and spends through the till's
own server path; the head accountant undoes. Everything is rolled back.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt

from pos_next.api import credit_sales, invoices
from pos_next.api import wallet as wallet_api
from pos_next.pos_next.doctype.wallet_transaction.wallet_transaction import credit_return_to_wallet
from pos_next.tests.test_till_writes_need_the_till import (
	CASHIER_ROLE,
	OTHER_TILL,
	TILL,
	_sale,
	_till_fixture,
	_user,
)

WALLET_MODE = "_PNXT Purse Mode"
LINA = "_PNXT Lina"


class TestAReturnOnAccountGivesItsMoneyOnce(FrappeTestCase):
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
		self.debtors = frappe.get_cached_value("Company", self.fx.company, "default_receivable_account")
		self.purse = self.make_receivable("_PNXT Purse")
		self.make_the_till_take_both()
		with patch.object(wallet_api, "is_external_loyalty_mode", return_value=True):
			frappe.get_doc(
				{
					"doctype": "Customer",
					"customer_name": LINA,
					"customer_type": "Individual",
					"customer_group": invoices._leaf_customer_group(),
					"territory": frappe.db.get_value("Territory", {"is_group": 0}, "name")
					or "All Territories",
				}
			).insert(ignore_permissions=True, set_name=LINA)

	def make_receivable(self, name):
		return (
			frappe.get_doc(
				{
					"doctype": "Account",
					"account_name": name,
					"company": self.fx.company,
					"parent_account": frappe.db.get_value("Account", self.debtors, "parent_account"),
					"account_type": "Receivable",
					"account_currency": self.fx.currency,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def make_the_till_take_both(self):
		frappe.get_doc(
			{
				"doctype": "Mode of Payment",
				"mode_of_payment": WALLET_MODE,
				"type": "General",
				"enabled": 1,
				"is_wallet_payment": 1,
				"accounts": [{"company": self.fx.company, "default_account": self.purse}],
			}
		).insert(ignore_permissions=True)
		wallet_api.clear_wallet_payment_modes_cache()
		till = frappe.get_doc("POS Profile", self.fx.profile)
		till.append("payments", {"mode_of_payment": WALLET_MODE})
		till.save(ignore_permissions=True)
		if not frappe.db.exists("POS Settings", {"pos_profile": self.fx.profile}):
			frappe.get_doc({"doctype": "POS Settings", "pos_profile": self.fx.profile}).insert(
				ignore_permissions=True
			)
		self.set_till(
			enable_loyalty_program=1,
			loyalty_to_wallet=0,
			wallet_account=self.purse,
			allow_customer_credit_payment=1,
			allow_credit_sale=1,
			allow_return=1,
		)

	def set_till(self, **settings):
		frappe.db.set_value("POS Settings", {"pos_profile": self.fx.profile}, settings)

	# What the cashier does

	def as_cashier(self, gesture, *args, **kwargs):
		frappe.clear_messages()
		frappe.set_user(TILL)
		try:
			return gesture(*args, **kwargs)
		finally:
			frappe.set_user("Administrator")

	def submit(self, invoice, **data):
		return self.as_cashier(invoices.submit_invoice, invoice=json.dumps(invoice), data=json.dumps(data))[
			"name"
		]

	def sell(self, amount, payments=None, rate=10, **data):
		line = {"item_code": self.fx.item, "qty": amount / rate, "rate": rate, "price_list_rate": rate}
		if payments is None:
			payments = [{"mode_of_payment": self.fx.mode, "amount": amount}]
		return self.submit(_sale(self.fx, customer=LINA, items=[line], payments=payments), **data)

	def take_back(self, sale, amount, on_account=True, **changes):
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
					"qty": -amount / row.rate,
					"rate": row.rate,
					"warehouse": row.warehouse,
					"uom": row.uom,
					"conversion_factor": 1,
					"sales_invoice_item": row.name,
				}
			],
			"add_to_customer_balance": on_account,
			"payments": [] if on_account else [{"mode_of_payment": self.fx.mode, "amount": amount}],
			**changes,
		}
		return self.submit(returned)

	def pay_with_credit(self, amount, origin):
		credit = [{"type": "Invoice", "credit_origin": origin, "credit_to_redeem": amount}]
		return self.sell(amount, payments=[], redeemed_customer_credit=amount, customer_credit_dict=credit)

	# What the till and the books say

	def offered(self):
		"""What the payment window offers her: (her wallet, her customer credit)."""
		info = self.as_cashier(wallet_api.get_wallet_info, LINA, self.fx.company, self.fx.profile)
		sources = self.as_cashier(credit_sales.get_available_credit, LINA, self.fx.company, self.fx.profile)
		return info["wallet_balance"], sum(source["available_credit"] for source in sources)

	def owed(self):
		"""What the ledger says she owes on every account: below zero, what she may still spend."""
		rows = frappe.get_all(
			"GL Entry", {"party": LINA, "party_type": "Customer", "is_cancelled": 0}, ["debit", "credit"]
		)
		return flt(sum(row.debit - row.credit for row in rows), 2)

	def outstanding(self, invoice):
		return frappe.db.get_value("Sales Invoice", invoice, "outstanding_amount")

	def transactions(self):
		return frappe.get_all("Wallet Transaction", {"customer": LINA}, ["name", "amount", "docstatus"])

	def assert_no_error_logged(self):
		self.assertNotIn("contact administrator", str(frappe.message_log))

	def test_the_money_in_the_wallet_is_not_offered_as_credit_too(self):
		sale = self.sell(100)
		self.assertEqual(self.offered(), (0, 0))

		self.take_back(sale, 50)

		self.assert_no_error_logged()
		self.assertEqual(self.offered(), (50, 0))
		self.assertEqual(self.outstanding(sale), 0)
		self.assertEqual(self.owed(), -50)
		balance = self.as_cashier(credit_sales.get_customer_balance, LINA, self.fx.company)
		self.assertEqual((balance["total_credit"], balance["total_outstanding"]), (0, 0))

	def test_the_money_is_spent_once(self):
		sale = self.sell(100)
		self.take_back(sale, 50)

		self.sell(50, payments=[{"mode_of_payment": WALLET_MODE, "amount": 50}])

		self.assertEqual(self.offered(), (0, 0))
		with self.assertRaisesRegex(frappe.ValidationError, "Insufficient credit|Crédit"):
			self.pay_with_credit(50, sale)

	def test_a_till_without_a_wallet_keeps_the_money_as_credit(self):
		"""The wallet is spent at no till there: moved to it, her money would be out of reach."""
		till = frappe.get_doc("POS Profile", self.fx.profile)
		till.set("payments", [row for row in till.payments if row.mode_of_payment != WALLET_MODE])
		till.save(ignore_permissions=True)
		sale = self.sell(100)

		self.take_back(sale, 50)

		self.assertEqual(self.offered(), (0, 50))
		self.assertEqual(self.transactions(), [])
		self.pay_with_credit(50, sale)
		self.assertEqual(self.offered(), (0, 0))
		self.assertEqual(self.owed(), 0)

	def test_a_till_whose_wallet_is_not_shown_keeps_the_money_as_credit(self):
		"""The payment window shows the wallet only with the loyalty of the till on."""
		self.set_till(enable_loyalty_program=0)
		sale = self.sell(100)

		self.take_back(sale, 50)

		self.assertEqual(self.offered(), (0, 50))
		self.assertEqual(self.transactions(), [])

	def test_her_wallet_is_on_the_account_of_the_till_that_takes_back(self):
		"""Born on the account of the company's oldest till, the wallet was never emptied: this till spends from its own."""
		older = frappe.copy_doc(frappe.get_doc("POS Profile", self.fx.profile))
		older.set("applicable_for_users", [])
		older.insert(ignore_permissions=True, set_name="_PNXT Older Till")
		older.db_set("creation", "2000-01-01 00:00:00", update_modified=False)
		older_purse = self.make_receivable("_PNXT Older Purse")
		settings = frappe.db.get_value("POS Settings", {"pos_profile": older.name}) or (
			frappe.get_doc({"doctype": "POS Settings", "pos_profile": older.name})
			.insert(ignore_permissions=True)
			.name
		)
		frappe.db.set_value("POS Settings", settings, "wallet_account", older_purse)

		self.take_back(self.sell(100), 50)
		self.assertEqual(frappe.db.get_value("Wallet", {"customer": LINA}, "account"), self.purse)

		self.sell(50, payments=[{"mode_of_payment": WALLET_MODE, "amount": 50}])
		self.assertEqual(self.offered(), (0, 0))

	def test_two_returns_of_one_sale(self):
		sale = self.sell(100)

		self.take_back(sale, 30)
		self.take_back(sale, 20)
		self.assertEqual(self.offered(), (50, 0))

		self.take_back(sale, 50, on_account=False)
		self.assertEqual(self.offered(), (50, 0))
		self.assertEqual(self.outstanding(sale), 0)

	def test_what_she_had_not_paid_is_taken_off_her_debt_and_not_given(self):
		sale = self.sell(100, payments=[], is_credit_sale=1)
		self.assertEqual(self.outstanding(sale), 100)

		self.take_back(sale, 40)

		self.assertEqual(self.offered(), (0, 0))
		self.assertEqual(self.outstanding(sale), 60)
		self.assertEqual(self.owed(), 60)

	def test_a_sale_paid_in_part_gives_only_what_she_paid_too_much(self):
		sale = self.sell(100, payments=[{"mode_of_payment": self.fx.mode, "amount": 70}])
		self.assertEqual(self.outstanding(sale), 30)

		self.take_back(sale, 50)

		self.assertEqual(self.offered(), (20, 0))
		self.assertEqual(self.outstanding(sale), 0)
		self.assertEqual(self.owed(), -20)

	def test_a_return_rounded_to_five_centimes_leaves_no_centime_open(self):
		frappe.db.set_value("POS Profile", self.fx.profile, "disable_rounded_total", 0)
		frappe.db.set_value("Currency", self.fx.currency, "smallest_currency_fraction_value", 0.05)
		frappe.clear_document_cache("Currency", self.fx.currency)
		sale = self.sell(49.93, [{"mode_of_payment": self.fx.mode, "amount": 49.95}], rate=49.93)
		self.assertEqual(self.outstanding(sale), 0)

		back = self.take_back(sale, 49.93)

		self.assertEqual(frappe.db.get_value("Sales Invoice", back, "rounded_total"), -49.95)
		self.assertEqual(self.offered(), (49.95, 0))

	def test_a_refund_paid_into_the_wallet_is_not_given_again(self):
		"""The cashier may also give back by the wallet as a means of payment: that money is in it already."""
		sale = self.sell(100)
		into_the_wallet = [{"mode_of_payment": WALLET_MODE, "amount": 30}]

		self.take_back(sale, 20)
		self.take_back(sale, 30, on_account=False, payments=into_the_wallet)
		self.assertEqual(self.offered(), (50, 0))

		self.take_back(sale, 10)
		self.assertEqual(self.offered(), (60, 0))
		self.assertEqual(sorted(row.amount for row in self.transactions()), [10, 20])
		self.assertEqual(self.owed(), -60)

	def test_a_return_without_its_sale(self):
		sale = self.sell(100)

		back = self.take_back(sale, 50, return_against=None)

		self.assertEqual(self.offered(), (50, 0))
		self.assertEqual(self.outstanding(back), 0)
		self.assertEqual(self.owed(), -50)

	def test_the_receivable_of_the_sale_is_the_one_emptied(self):
		"""A customer whose own receivable account is not the company's."""
		own = self.make_receivable("_PNXT Debtors Apart")
		customer = frappe.get_doc("Customer", LINA)
		customer.append("accounts", {"company": self.fx.company, "account": own})
		customer.save(ignore_permissions=True)
		sale = self.sell(100)
		self.assertEqual(frappe.db.get_value("Sales Invoice", sale, "debit_to"), own)

		self.take_back(sale, 50)

		self.assertEqual(self.offered(), (50, 0))
		self.assertEqual(
			frappe.get_all("GL Entry", {"party": LINA, "account": self.debtors, "is_cancelled": 0}), []
		)

	def test_undone_the_money_is_back_where_it_was(self):
		sale = self.sell(100)
		back = self.take_back(sale, 50)
		(credit,) = self.transactions()

		# Frappe refuses to cancel a return whose money is still in the wallet
		with as_role("head_accountant"), self.assertRaises(frappe.LinkExistsError):
			frappe.db.savepoint("refused")
			frappe.get_doc("Sales Invoice", back).cancel()
		frappe.db.rollback(save_point="refused")

		frappe.get_doc("Wallet Transaction", credit.name).cancel()
		self.assertEqual(self.offered(), (0, 50))
		self.assertEqual(self.outstanding(sale), -50)

		with as_role("head_accountant"):
			frappe.get_doc("Sales Invoice", back).cancel()
		self.assertEqual(self.offered(), (0, 0))
		self.assertEqual(self.outstanding(sale), 0)
		self.assertEqual(self.owed(), 0)

	def test_a_transaction_of_before_is_undone_as_it_was_written(self):
		"""Written before 25.12.2026, it named no invoice: undone, it must not touch the sale."""
		sale = self.sell(100)
		self.take_back(sale, 50)
		(credit,) = self.transactions()
		for ledger, field in (
			("GL Entry", "against_voucher"),
			("Payment Ledger Entry", "against_voucher_no"),
		):
			frappe.db.set_value(
				ledger,
				{"voucher_no": credit.name, field: sale},
				{f"{field.removesuffix('_no')}_type": "Wallet Transaction", field: credit.name}
				if ledger == "Payment Ledger Entry"
				else {"against_voucher_type": None, "against_voucher": None},
			)
		frappe.db.set_value("Sales Invoice", sale, "outstanding_amount", -50)

		frappe.get_doc("Wallet Transaction", credit.name).cancel()

		self.assertEqual(self.outstanding(sale), -50)
		self.assertEqual(self.offered(), (0, 50))
		left = frappe.get_all("Payment Ledger Entry", {"voucher_no": credit.name, "delinked": 0})
		self.assertEqual(left, [])

	def test_asked_twice_the_return_is_credited_once(self):
		sale = self.sell(100)
		back = self.take_back(sale, 50)

		again = credit_return_to_wallet(back)

		self.assertEqual([row.name for row in self.transactions()], [again.name])
		self.assertEqual(self.offered(), (50, 0))

	def test_the_office_cannot_give_a_return_its_money_again(self):
		"""A return refunded in cash, or already credited: nothing of it is left to put in the wallet."""
		sale = self.sell(100)
		self.take_back(sale, 30)
		refunded = self.take_back(sale, 50, on_account=False)
		wallet = frappe.db.get_value("Wallet", {"customer": LINA})
		by_hand = {
			"doctype": "Wallet Transaction",
			"transaction_type": "Credit",
			"wallet": wallet,
			"company": self.fx.company,
			"amount": 50,
			"source_type": "Refund",
			"source_account": self.debtors,
			"reference_doctype": "Sales Invoice",
			"reference_name": refunded,
		}

		with self.assertRaisesRegex(frappe.ValidationError, "Insufficient credit|Crédit"):
			frappe.get_doc(by_hand).insert(ignore_permissions=True)

		self.assertEqual(self.offered(), (30, 0))
