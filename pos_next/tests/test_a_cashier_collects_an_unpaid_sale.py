# //// Neoffice — added file (no upstream equivalent).
"""A cashier collects an unpaid sale at the till without reading the company's bank accounts (neoffice-maintenance#3459).

ERPNext's `get_payment_entry` writes the company's default bank account on every entry of a customer, then asked the person
to read that Bank Account: « No permission for Bank Account », and the sale stayed unpaid for anyone but an accountant.
With a company that has a default bank account and a submitted sale that is still owed:

- the cashier adds the payment: the sale is paid, the money is on the account of the means of payment, and the entry
  carries no bank account of the company;
- the accountant, who reads Bank Account, still gets it on the entry she builds.
"""

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import add_days, flt, getdate, nowdate

from pos_next.api import partial_payments
from pos_next.tests.test_till_writes_need_the_till import (
	CASHIER_ROLE,
	OTHER_TILL,
	TILL,
	_cash_mode,
	_customer,
	_item,
	_till_fixture,
	_user,
)

PRICE_LIST = "_PNXT unpaid sale test"


class TestACashierCollectsAnUnpaidSale(FrappeTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self.addCleanup(frappe.set_user, "Administrator")
		# the two accounts the till fixture names
		_user(TILL, [CASHIER_ROLE, "Sales User"], "System User")
		_user(OTHER_TILL, ["Blogger"], "System User")
		self.fx = _till_fixture()
		self.company = self.fx.company
		# A site just installed rounds its currency to the cent: played there before the tests that set a 5-centime coin, 38.42 is no
		# rounded total (CI, 25.12.2026). Set before the first sale, which keeps the coin it reads for the ones after it.
		self.addCleanup(self.forget_the_coin)
		frappe.db.set_value("Currency", self.fx.currency, "smallest_currency_fraction_value", 0.05)
		self.forget_the_coin()
		self.mode = _cash_mode(self.company)
		self.bank_account = self.a_default_bank_account()
		self.invoice = self.an_unpaid_sale(38)

	def tearDown(self):
		frappe.db.rollback()
		super().tearDown()

	def forget_the_coin(self):
		frappe.db.value_cache.pop(("Currency", self.fx.currency, "smallest_currency_fraction_value"), None)

	def a_default_bank_account(self):
		existing = frappe.db.get_value(
			"Bank Account", {"company": self.company, "is_company_account": 1, "is_default": 1}
		)
		if existing:
			return existing
		if not frappe.db.exists("Bank", "_PNXT Bank"):
			frappe.get_doc({"doctype": "Bank", "bank_name": "_PNXT Bank"}).insert(ignore_permissions=True)
		root = frappe.db.get_value(
			"Account",
			{"company": self.company, "root_type": "Asset", "is_group": 1, "parent_account": ("is", "set")},
		)
		ledger = frappe.get_doc(
			{
				"doctype": "Account",
				"account_name": "_PNXT till bank",
				"company": self.company,
				"parent_account": root,
				"account_type": "Bank",
				"account_currency": self.fx.currency,
			}
		).insert(ignore_permissions=True)
		return (
			frappe.get_doc(
				{
					"doctype": "Bank Account",
					"account_name": "_PNXT company account",
					"bank": "_PNXT Bank",
					"company": self.company,
					"account": ledger.name,
					"is_company_account": 1,
					"is_default": 1,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def an_unpaid_sale(self, amount):
		if not frappe.db.exists("Price List", PRICE_LIST):
			frappe.get_doc(
				{
					"doctype": "Price List",
					"price_list_name": PRICE_LIST,
					"currency": self.fx.currency,
					"selling": 1,
					"enabled": 1,
				}
			).insert(ignore_permissions=True)
		invoice = frappe.get_doc(
			{
				"doctype": "Sales Invoice",
				"company": self.company,
				"customer": _customer(),
				"currency": self.fx.currency,
				"selling_price_list": PRICE_LIST,
				"posting_date": nowdate(),
				"due_date": nowdate(),
				"items": [
					{"item_code": _item(self.company), "qty": 1, "rate": amount, "price_list_rate": amount}
				],
			}
		)
		with as_role("accountant"):
			invoice.insert()
			invoice.submit()
		invoice.reload()
		return invoice

	def test_the_cashier_collects_it_and_reads_no_bank_account(self):
		owed = flt(self.invoice.outstanding_amount)

		with as_role("cashier"):
			self.assertFalse(
				frappe.has_permission("Bank Account", "read"), "the decor: no bank account for her"
			)
			result = partial_payments.add_payment_to_partial_invoice(
				self.invoice.name, [{"mode_of_payment": self.mode, "amount": owed}]
			)

		self.assertEqual(
			flt(frappe.db.get_value("Sales Invoice", self.invoice.name, "outstanding_amount")), 0
		)
		(name,) = result["payment_entries_created"]
		entry = frappe.get_doc("Payment Entry", name)
		self.assertEqual(entry.docstatus, 1)
		self.assertEqual(
			entry.paid_to,
			frappe.db.get_value(
				"Mode of Payment Account", {"parent": self.mode, "company": self.company}, "default_account"
			),
		)
		self.assertFalse(entry.bank_account)
		self.assertFalse(entry.bank_account_no)

	def test_a_running_discount_is_not_taken_off_what_the_cashier_took(self):
		owed = flt(self.invoice.outstanding_amount)
		frappe.db.set_value(
			"Payment Schedule",
			{"parent": self.invoice.name},
			{"discount_type": "Percentage", "discount": 2, "discount_date": add_days(nowdate(), 10)},
		)

		with as_role("cashier"):
			result = partial_payments.add_payment_to_partial_invoice(
				self.invoice.name, [{"mode_of_payment": self.mode, "amount": owed}]
			)

		entry = frappe.get_doc("Payment Entry", result["payment_entries_created"][0])
		self.assertEqual((flt(entry.paid_amount), entry.deductions), (owed, []))
		self.assertEqual(getdate(entry.reference_date), getdate())
		self.assertEqual(
			flt(frappe.db.get_value("Sales Invoice", self.invoice.name, "outstanding_amount")), 0
		)

	def test_a_sale_never_paid_shows_nothing_paid_when_its_total_is_rounded(self):
		invoice = self.an_unpaid_sale(38.42)
		self.assertNotEqual(
			flt(invoice.rounded_total), flt(invoice.grand_total), "the decor: a rounded total"
		)

		with as_role("cashier"):
			history = partial_payments.get_payment_history(invoice.name)

		self.assertEqual(flt(history["total_paid"], 2), 0)

	def test_whoever_reads_bank_accounts_still_gets_the_companys_on_the_entry(self):
		from erpnext.accounts.doctype.payment_entry.payment_entry import get_payment_entry

		with as_role("accountant"):
			entry = get_payment_entry("Sales Invoice", self.invoice.name)

		self.assertEqual(entry.bank_account, self.bank_account)
