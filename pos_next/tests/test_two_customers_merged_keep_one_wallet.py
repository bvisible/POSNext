# //// Neoffice — added file (no upstream equivalent).
"""Two customers merged into one keep one wallet, with the money of both (pos_next.wallet_merge).

Nearly every customer is given a wallet at birth and a wallet belongs to one customer (`Wallet.customer` is unique), so merging two customers
who had one each ended in « Duplicate entry ». Every merge here is the real one (`frappe.rename_doc`), played by who merges customers: a sales
manager, who may not write a wallet. The money is put there by who may: the head accountant.
"""

from unittest.mock import patch

import frappe
from frappe.model.rename_doc import rename_doc, update_document_title
from frappe.query_builder.functions import Sum
from frappe.tests.roles import as_role, without_right
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt, nowdate

from pos_next.api import wallet as wallet_api
from pos_next.pos_next.doctype.wallet.wallet import create_customer_wallet
from pos_next.pos_next.doctype.wallet_transaction.wallet_transaction import create_wallet_credit
from pos_next.tests.test_till_writes_need_the_till import _company

GOING = "_PNXT Merge Going"
KEPT = "_PNXT Merge Kept"


def held(customer, account):
	"""What the ledger holds for the customer on the account: what their wallet is worth."""
	gle = frappe.qb.DocType("GL Entry")
	rows = (
		frappe.qb.from_(gle)
		.select(Sum(gle.credit), Sum(gle.debit))
		.where((gle.party_type == "Customer") & (gle.party == customer))
		.where((gle.account == account) & (gle.is_cancelled == 0))
		.run()
	)
	return flt(rows[0][0]) - flt(rows[0][1])


def wallets():
	return frappe.get_all(
		"Wallet",
		filters={"name": ["like", "_PNXT Merge %"]},
		fields=["name", "customer", "account", "status", "current_balance", "available_balance"],
		order_by="name",
	)


def merge(going=GOING, kept=KEPT):
	with as_role("sales_manager"):
		return frappe.rename_doc("Customer", going, kept, merge=True)


class TestTwoCustomersMergedKeepOneWallet(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		# Nothing of a test stays: the transaction is rolled back whole, never to a savepoint
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(frappe.set_user, "Administrator")
		self.company = _company()
		self.account = self.make_account("_PNXT Wallet")
		self.expense = frappe.get_cached_value("Company", self.company, "default_expense_account")

	def make_account(self, label):
		beside = {"company": self.company, "account_type": "Receivable", "is_group": 0}
		return (
			frappe.get_doc(
				{
					"doctype": "Account",
					"account_name": label,
					"company": self.company,
					"parent_account": frappe.db.get_value("Account", beside, "parent_account"),
					"account_type": "Receivable",
					"account_currency": frappe.get_cached_value("Company", self.company, "default_currency"),
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def make_customer(self, name, account=None, money=0, wallet=True):
		"""A customer with a wallet, and money in it."""
		# The wallet the site's own till would give at birth is left out: this one is on the account the test says
		with patch.object(wallet_api, "is_external_loyalty_mode", return_value=True):
			frappe.get_doc(
				{
					"doctype": "Customer",
					"customer_name": name,
					"customer_type": "Individual",
					"customer_group": frappe.db.get_value("Customer Group", {"is_group": 0}, "name"),
					"territory": frappe.db.get_value("Territory", {"is_group": 0}, "name"),
				}
			).insert(ignore_permissions=True, set_name=name)
		if not wallet:
			return
		made = create_customer_wallet(name, self.company, account or self.account)
		if money:
			with as_role("head_accountant"):
				self.last_credit = create_wallet_credit(made.name, money)
			self.assertEqual(held(name, made.account), money)
		return made.name

	def book(self, *rows):
		"""An accountant's journal entry: (account, customer or None, debit, credit)."""
		with as_role("head_accountant"):
			frappe.get_doc(
				{
					"doctype": "Journal Entry",
					"company": self.company,
					"posting_date": nowdate(),
					"accounts": [
						{
							"account": account,
							"party_type": "Customer" if customer else None,
							"party": customer,
							"debit_in_account_currency": debit,
							"credit_in_account_currency": credit,
							"cost_center": frappe.get_cached_value("Company", self.company, "cost_center"),
						}
						for account, customer, debit, credit in rows
					],
				}
			).insert().submit()

	def assert_refused(self):
		before = wallets()
		with self.assertRaises(frappe.ValidationError) as refusal:
			merge()
		self.assertNotIsInstance(refusal.exception, frappe.DuplicateEntryError)
		for said in {GOING, KEPT, *(row.account for row in before)}:
			self.assertIn(said, str(refusal.exception))
		self.assertEqual(wallets(), before)

	def test_two_wallets_never_used_leave_one(self):
		self.make_customer(GOING)
		kept = self.make_customer(KEPT)

		self.assertEqual(merge(), KEPT)

		self.assertFalse(frappe.db.exists("Customer", GOING))
		self.assertEqual([(row.name, row.customer) for row in wallets()], [(kept, KEPT)])

	def test_the_money_of_both_adds_up_and_nothing_is_booked(self):
		self.make_customer(GOING, money=20)
		kept = self.make_customer(KEPT, money=30)
		booked = frappe.db.count("GL Entry", {"account": self.account})

		with patch("pos_next.wallet_merge.get_pending_wallet_payments", return_value=15):
			merge()

		(wallet,) = wallets()
		self.assertEqual(wallet.name, kept)
		self.assertEqual(held(KEPT, self.account), 50)
		# 15 of them are on a sale of the till that is not finished
		self.assertEqual((wallet.current_balance, wallet.available_balance), (50, 35))
		self.assertEqual(wallet_api.get_customer_wallet_balance(KEPT, self.company), 50)
		self.assertEqual(frappe.db.count("GL Entry", {"account": self.account}), booked)
		# Both histories are the one wallet's, in the name of the one customer
		transactions = frappe.get_all(
			"Wallet Transaction", filters={"wallet": kept}, fields=["customer", "amount"], order_by="amount"
		)
		self.assertEqual([(row.customer, row.amount) for row in transactions], [(KEPT, 20), (KEPT, 30)])

	def test_a_transaction_cancelled_after_the_merge_leaves_the_one_wallet(self):
		self.make_customer(GOING, money=20)
		credit = self.last_credit.name
		self.make_customer(KEPT, money=30)
		merge()

		with as_role("head_accountant"):
			frappe.get_doc("Wallet Transaction", credit).cancel()

		self.assertEqual((held(KEPT, self.account), wallets()[0].current_balance), (30, 30))

	def test_a_wallet_never_used_on_another_account_goes_and_the_money_stays_where_it_is(self):
		self.make_customer(GOING, account=self.make_account("_PNXT Wallet Before"))
		kept = self.make_customer(KEPT, money=30)

		merge()

		(wallet,) = wallets()
		self.assertEqual((wallet.name, wallet.account, wallet.current_balance), (kept, self.account, 30))

	def test_money_on_two_accounts_waits_until_it_is_on_one(self):
		before = self.make_account("_PNXT Wallet Before")
		going = self.make_customer(GOING, account=before, money=20)
		self.make_customer(KEPT, money=30)
		self.assert_refused()

		# What the refusal asks for
		self.book((before, GOING, 20, 0), (self.account, GOING, 0, 20))
		with as_role("head_accountant"):
			wallet = frappe.get_doc("Wallet", going)
			wallet.account = self.account
			wallet.save()
		merge()

		(wallet,) = wallets()
		self.assertEqual((wallet.account, wallet.current_balance), (self.account, 50))
		self.assertEqual((held(KEPT, before), held(KEPT, self.account)), (0, 50))

	def test_a_wallet_emptied_on_another_account_is_refused_for_a_transaction_may_still_be_cancelled(self):
		before = self.make_account("_PNXT Wallet Before")
		self.make_customer(GOING, account=before, money=20)
		self.book((before, GOING, 20, 0), (self.expense, None, 0, 20))
		self.make_customer(KEPT, money=30)
		self.assert_refused()

	def test_a_deposit_on_the_account_of_the_wallet_that_stays_never_becomes_its_money(self):
		self.make_customer(GOING, account=self.make_account("_PNXT Wallet Before"))
		self.make_customer(KEPT, money=30)
		self.book((self.expense, None, 500, 0), (self.account, GOING, 0, 500))
		self.assert_refused()

	def test_a_deposit_on_the_account_of_the_wallet_that_goes_is_not_lost_unsaid(self):
		before = self.make_account("_PNXT Wallet Before")
		self.make_customer(GOING, account=before)
		self.make_customer(KEPT, money=30)
		self.book((self.expense, None, 500, 0), (before, GOING, 0, 500))
		self.assert_refused()

	def assert_on_hold_after_the_merge(self, wallet):
		frappe.db.set_value("Wallet", wallet, "status", "Inactive")

		merge()

		(left,) = wallets()
		self.assertEqual((left.status, left.current_balance), ("Inactive", 20))
		self.assertEqual(wallet_api.get_customer_wallet_balance(KEPT, self.company), 0)
		self.assertIn("on hold", str(frappe.message_log))

	def test_money_on_hold_stays_on_hold(self):
		going = self.make_customer(GOING, money=20)
		self.make_customer(KEPT)
		self.assert_on_hold_after_the_merge(going)

	def test_a_wallet_on_hold_is_not_released_by_the_money_that_joins_it(self):
		self.make_customer(GOING, money=20)
		self.assert_on_hold_after_the_merge(self.make_customer(KEPT))

	def test_an_empty_wallet_on_hold_blocks_nothing(self):
		frappe.db.set_value("Wallet", self.make_customer(GOING), "status", "Inactive")
		self.make_customer(KEPT, money=30)

		merge()

		self.assertEqual([(row.status, row.current_balance) for row in wallets()], [("Active", 30)])

	def test_a_merge_made_for_someone_with_no_right_on_customers(self):
		"""Helpdesk merges the two customers behind two customers of its own, for an agent who may not read them."""
		self.make_customer(GOING, money=20)
		self.make_customer(KEPT, money=30)

		with as_role("sales_manager"), without_right("Customer", "read"), without_right("Account", "read"):
			self.assertFalse(frappe.has_permission("Customer", "read", KEPT))
			rename_doc("Customer", GOING, KEPT, merge=True, ignore_permissions=True)

		self.assertEqual([row.current_balance for row in wallets()], [50])

	def test_the_only_wallet_of_the_two_follows_with_its_money(self):
		going = self.make_customer(GOING, money=20)
		self.make_customer(KEPT, wallet=False)

		merge()

		(wallet,) = wallets()
		self.assertEqual((wallet.name, wallet.customer, wallet.current_balance), (going, KEPT, 20))

	def test_a_merge_left_to_the_queue_touches_no_wallet_before_its_turn(self):
		"""The desk asks the hooks first, rolls back what they wrote and leaves the merge to a job."""
		self.make_customer(GOING, money=20)
		self.make_customer(KEPT, money=30)
		before = wallets()

		with (
			as_role("sales_manager"),
			patch("frappe.model.rename_doc.is_scheduler_inactive", return_value=False),
			patch("frappe.model.document.Document.queue_action") as job,
		):
			update_document_title(doctype="Customer", docname=GOING, name=KEPT, merge=True, enqueue=True)

		self.assertEqual(job.call_args.args, ("rename",))
		self.assertEqual(wallets(), before)

		merge()

		self.assertEqual([row.current_balance for row in wallets()], [50])

	def test_a_customer_renamed_keeps_their_wallet(self):
		going = self.make_customer(GOING, money=20)

		with as_role("sales_manager"):
			frappe.rename_doc("Customer", GOING, KEPT)

		(wallet,) = wallets()
		self.assertEqual((wallet.name, wallet.customer, wallet.current_balance), (going, KEPT, 20))
