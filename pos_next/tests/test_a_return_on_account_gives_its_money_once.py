# //// Neoffice — added file (no upstream equivalent).
"""A return « on account » gives its money once: in the wallet where the till spends wallets, else as customer credit (25.12.2026).

The return left its credit open on the sale, and the same amount went to the wallet by an entry that named neither: a till that takes
both offered the money twice, and a customer who gave 50 back bought for 100. The cashier sells, takes back and spends through the till's
own server path; the head accountant undoes, which is refused once the money is spent (26.12.2026, pos_next/spent_returns.py). Everything is
rolled back.
"""

import json
from unittest.mock import patch

import frappe
from frappe.desk.form import linked_with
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
		self.take_the_wallet_off_the_till()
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

	# Undone at the desk: « Cancel All » cancels what points to the return, then the return itself

	def cancel_at_the_desk(self, invoice):
		with as_role("head_accountant"):
			links = linked_with.get_submitted_linked_docs("Sales Invoice", invoice)["docs"]
			# What the form of a Sales Invoice leaves out of « Cancel All » (sales_invoice.js)
			linked_with.cancel_all_linked_docs(json.dumps(links), ["Journal Entry", "Payment Entry"])
			invoice = frappe.get_doc("Sales Invoice", invoice)
			if invoice.docstatus == 1:
				invoice.cancel()

	def refused_at_the_desk(self, invoice, *said):
		"""The cancel is refused, says each of these words, and leaves everything as it was."""
		before = self.offered(), self.owed(), self.transactions()
		frappe.db.savepoint("refused_at_the_desk")
		with self.assertRaises(frappe.ValidationError) as refusal:
			self.cancel_at_the_desk(invoice)
		frappe.db.rollback(save_point="refused_at_the_desk")
		for word in said:
			self.assertIn(word, str(refusal.exception))
		self.assertEqual((self.offered(), self.owed(), self.transactions()), before)
		self.assertEqual(frappe.db.get_value("Sales Invoice", invoice, "docstatus"), 1)

	def take_the_wallet_off_the_till(self):
		till = frappe.get_doc("POS Profile", self.fx.profile)
		till.set("payments", [row for row in till.payments if row.mode_of_payment != WALLET_MODE])
		till.save(ignore_permissions=True)

	def pay_with_the_wallet(self, amount):
		return self.sell(amount, payments=[{"mode_of_payment": WALLET_MODE, "amount": amount}])

	def test_spent_from_the_wallet_the_return_is_not_undone(self):
		back = self.take_back(self.sell(100), 50)
		bought = self.pay_with_the_wallet(30)

		self.refused_at_the_desk(back, back, "50.00", "30.00", bought)

		frappe.get_doc("Sales Invoice", bought).cancel()
		self.cancel_at_the_desk(back)
		self.assertEqual(self.offered(), (0, 0))
		self.assertEqual(self.owed(), 0)

	def test_the_transaction_alone_is_not_undone_either(self):
		"""The credit of the return would open again, beside a wallet below zero: spent, and offered again."""
		self.take_back(self.sell(100), 50)
		bought = self.pay_with_the_wallet(30)
		(credit,) = self.transactions()

		frappe.db.savepoint("refused")
		with as_role("head_accountant"), self.assertRaisesRegex(frappe.ValidationError, bought):
			frappe.get_doc("Wallet Transaction", credit.name).cancel()
		frappe.db.rollback(save_point="refused")

		self.assertEqual(self.offered(), (20, 0))

	def test_undone_from_the_sale_it_comes_from_the_refusal_says_the_amount_too(self):
		"""« Cancel All » on that sale takes the return first, its transaction after: Frappe only said that the two are linked."""
		sale = self.sell(100)
		back = self.take_back(sale, 50)
		bought = self.pay_with_the_wallet(30)

		self.refused_at_the_desk(sale, back, "50.00", "30.00", bought)

		frappe.get_doc("Sales Invoice", bought).cancel()
		self.cancel_at_the_desk(back)
		self.cancel_at_the_desk(sale)
		self.assertEqual(self.offered(), (0, 0))
		self.assertEqual(self.owed(), 0)

	def test_a_return_paid_back_into_the_wallet_is_not_undone_either(self):
		"""A sale paid from the wallet and brought back: the return itself refills the wallet, by no transaction."""
		self.take_back(self.sell(100), 50)
		sale = self.pay_with_the_wallet(50)
		back = self.take_back(
			sale, 50, on_account=False, payments=[{"mode_of_payment": WALLET_MODE, "amount": -50}]
		)
		self.assertEqual(self.offered(), (50, 0))
		bought = self.pay_with_the_wallet(40)

		self.refused_at_the_desk(back, back, "50.00", "40.00", bought)

		frappe.get_doc("Sales Invoice", bought).cancel()
		self.cancel_at_the_desk(back)
		self.assertEqual(self.offered(), (0, 0))
		self.assertEqual(self.owed(), 0)

	def test_a_sale_made_while_the_return_is_undone_is_refused(self):
		"""The till read 50 in the wallet, then waited for the desk, which was cancelling the return: the sale is not paid with nothing."""
		back = self.take_back(self.sell(100), 50)
		self.cancel_at_the_desk(back)

		frappe.db.savepoint("refused")
		with patch.object(wallet_api, "get_customer_wallet_balance", return_value=50.0):
			with self.assertRaisesRegex(frappe.ValidationError, "Insufficient wallet balance"):
				self.pay_with_the_wallet(50)
		frappe.db.rollback(save_point="refused")

		self.assertEqual(self.owed(), 0)

	def test_the_cancel_reads_what_another_till_has_just_written(self):
		"""Plain reads show the ledger as it was when the request began. The race itself takes two connections: played by hand on 26.12.2026."""
		spent_from = {
			"`tabGL Entry` where party_type": lambda sale: self.pay_with_the_wallet(30),
			"`tabJournal Entry Account`": lambda sale: self.pay_with_credit(30, sale),
		}
		for table, spend in spent_from.items():
			sale = self.sell(100)
			back = self.take_back(sale, 50)
			spend(sale)
			seen = []
			real_sql = frappe.db.sql

			def sql(query, *args, **kwargs):
				seen.append(" ".join(str(query).split()))
				return real_sql(query, *args, **kwargs)

			with patch.object(frappe.db, "sql", sql):
				self.refused_at_the_desk(back)
			self.assertTrue(
				[one for one in seen if table in one and one.endswith("lock in share mode")], table
			)
			self.take_the_wallet_off_the_till()

	def test_what_else_is_in_the_wallet_lets_the_return_be_undone(self):
		sale = self.sell(100)
		first, second = self.take_back(sale, 50), self.take_back(sale, 20)
		self.pay_with_the_wallet(20)

		self.cancel_at_the_desk(second)
		self.assertEqual(self.offered(), (30, 0))

		self.refused_at_the_desk(first, "20.00")

	def test_spent_as_credit_the_return_is_not_undone(self):
		"""At a till without a wallet: the credit is open on the sale, and paid another one."""
		self.take_the_wallet_off_the_till()
		sale = self.sell(100)
		back = self.take_back(sale, 50)
		bought = self.pay_with_credit(30, sale)

		self.refused_at_the_desk(back, back, "50.00", "30.00", bought)

		frappe.get_doc("Sales Invoice", bought).cancel()
		self.cancel_at_the_desk(back)
		self.assertEqual(self.offered(), (0, 0))
		self.assertEqual(self.owed(), 0)

	def test_spent_as_credit_a_return_without_its_sale_is_not_undone(self):
		"""The credit is open on the return itself: ERPNext took it out of the entry that spent it, and nothing said she owed it."""
		self.take_the_wallet_off_the_till()
		back = self.take_back(self.sell(100), 50, return_against=None)
		bought = self.pay_with_credit(50, back)

		self.refused_at_the_desk(back, "50.00", bought)

	def test_the_credit_of_another_return_lets_this_one_be_undone(self):
		self.take_the_wallet_off_the_till()
		sale = self.sell(100)
		first, second = self.take_back(sale, 50), self.take_back(sale, 30)
		self.pay_with_credit(30, sale)

		self.cancel_at_the_desk(second)
		self.assertEqual(self.offered(), (0, 20))

		self.refused_at_the_desk(first, "30.00")

	def test_what_was_owed_on_the_sale_is_not_taken_for_spent(self):
		"""70 paid of 100, 50 taken back: 20 are hers. Undone unspent, she owes her 30 again; spent, the 20 are named and not the 50."""
		self.take_the_wallet_off_the_till()
		sale = self.sell(100, payments=[{"mode_of_payment": self.fx.mode, "amount": 70}])
		back = self.take_back(sale, 50)
		self.cancel_at_the_desk(back)
		self.assertEqual(self.outstanding(sale), 30)

		again = self.take_back(sale, 50)
		self.pay_with_credit(20, sale)
		self.refused_at_the_desk(again, "20.00")

	def test_a_return_refunded_in_cash_is_undone(self):
		"""Its money is not in her credit: what she spent is another return's."""
		self.take_the_wallet_off_the_till()
		sale = self.sell(100)
		self.take_back(sale, 30)
		refunded = self.take_back(sale, 20, on_account=False)
		self.pay_with_credit(30, sale)

		self.cancel_at_the_desk(refunded)

		self.assertEqual(self.offered(), (0, 0))
		self.assertEqual(self.owed(), 0)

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
