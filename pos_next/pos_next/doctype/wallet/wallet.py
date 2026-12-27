# Copyright (c) 2024, BrainWise and contributors
# For license information, please see license.txt

# //// Neoffice — hashlib for Wallet.autoname below: a long customer name is cut and made unique by a short hash (neoffice-maintenance#1072).
import hashlib

import frappe
from erpnext.accounts.utils import get_balance_on
from frappe import _
from frappe.model.document import Document
from frappe.model.naming import append_number_if_name_exists  # //// Neoffice — for Wallet.autoname below
from frappe.utils import flt

# //// Neoffice — the longest name a document can have (the `name` column holds 140 characters), for Wallet.autoname below (neoffice-maintenance#1072).
MAX_NAME_LENGTH = 140


# //// Neoffice — added (no upstream equivalent), the name Wallet.autoname gives: see there
def _wallet_name(owner):
	name = f"{owner}-WALLET"
	if len(name) > MAX_NAME_LENGTH:
		digest = hashlib.sha256(owner.encode()).hexdigest()[:10]
		name = f"{owner[: MAX_NAME_LENGTH - len(digest) - len('--WALLET')]}-{digest}-WALLET"
	return name


class Wallet(Document):
	# //// Neoffice — the name of a wallet is "<customer>-WALLET" (wallet.json: format:{customer}-WALLET), and a customer's name is up to 140
	# //// characters, so a long one gave a wallet name over the 140 of the `name` column and the insert failed (neoffice-maintenance#1072). A name
	# //// that fits is exactly what the format gives (this method sets it before the format is read); a longer one is cut and kept unique by
	# //// a hash of the customer's name. Nothing looks a wallet up by this name (they are found by customer and company). Remove if upstream
	# //// names its wallets in a way that always fits.
	# //// A customer has one wallet per company (see on_doctype_update below): the first keeps this name, the one of another company also says
	# //// its company, « <customer>-<abbreviation>-WALLET » (25.12.2026).
	def autoname(self):
		self.name = _wallet_name(self.customer)
		if frappe.db.exists("Wallet", self.name):
			abbr = frappe.get_cached_value("Company", self.company, "abbr")
			self.name = append_number_if_name_exists("Wallet", _wallet_name(f"{self.customer}-{abbr}"))

	def validate(self):
		self.validate_account_type()
		self.validate_duplicate_wallet()

	def validate_account_type(self):
		"""Wallet account must be a Receivable account"""
		if self.account:
			account_type = frappe.get_value("Account", self.account, "account_type")
			if account_type != "Receivable":
				frappe.throw(_("Wallet Account must be a Receivable type account"))

	def validate_duplicate_wallet(self):
		"""Check for duplicate wallet for same customer and company"""
		if not self.is_new():
			return
		existing = frappe.db.exists(
			"Wallet", {"customer": self.customer, "company": self.company, "name": ("!=", self.name)}
		)
		if existing:
			frappe.throw(
				_("A wallet already exists for customer {0} in company {1}").format(
					self.customer, self.company
				)
			)

	def get_balance(self):
		"""Get current wallet balance from GL entries.

		For receivable accounts:
		- Negative balance = customer has credit (we owe them) = positive wallet balance
		- Positive balance = customer owes us = negative wallet balance (shouldn't happen)
		"""
		if not self.account or not self.customer:
			return 0.0

		balance = get_balance_on(account=self.account, party_type="Customer", party=self.customer)
		# Negate because negative receivable balance = positive wallet credit
		return -flt(balance)

	def get_available_balance(self):
		"""Get available balance (current balance minus pending wallet payments)"""
		current = self.get_balance()
		# //// Neoffice — what waits in this company only, see get_pending_wallet_payments
		pending = get_pending_wallet_payments(self.customer, company=self.company)
		available = flt(current) - flt(pending)
		return available if available > 0 else 0.0

	def update_balance(self):
		"""Update the current_balance and available_balance fields"""
		self.current_balance = self.get_balance()
		self.available_balance = self.get_available_balance()
		self.db_set("current_balance", self.current_balance, update_modified=False)
		self.db_set("available_balance", self.available_balance, update_modified=False)


# //// Neoffice — added (no upstream equivalent). One wallet per customer AND per company, held by the database (25.12.2026). Upstream looks a
# //// wallet up by customer and company, and checks its duplicates so, but its wallet.json made `customer` alone unique: a customer who had
# //// a wallet in one company never got one in another. There the points were not turned into balance, a return « on account » was not
# //// credited, the till showed 0 and an error was logged at each cart and each sale. The money of a wallet is what the ledger holds on an
# //// account, and an account is of one company, as the loyalty points are. wallet.json loses its `unique` for this one. Remove if upstream does it.
def on_doctype_update():
	frappe.db.add_unique("Wallet", ["customer", "company"], "one_wallet_per_customer_and_company")


# //// Neoffice — not whitelisted (upstream whitelists it): no web client calls this helper; server
# //// code calls it in-process, which needs no whitelisting.
def get_customer_wallet(customer, company=None):
	"""Get wallet for a customer"""
	filters = {"customer": customer}
	if company:
		filters["company"] = company

	wallet = frappe.db.get_value(
		"Wallet", filters, ["name", "customer", "company", "account", "status"], as_dict=True
	)

	return wallet


# //// Neoffice — not whitelisted (upstream whitelists it): no web client calls this helper; server
# //// code calls it in-process, which needs no whitelisting.
def get_customer_wallet_balance(customer, company=None, exclude_invoice=None):
	"""
	Get customer's available wallet balance.

	For receivable accounts:
	- Negative GL balance = customer has credit (we owe them) = positive wallet balance
	- Positive GL balance = customer owes us = no wallet balance

	Args:
		customer: Customer ID
		company: Company (optional)
		exclude_invoice: Invoice name to exclude from pending calculations

	Returns:
		float: Available wallet balance
	"""
	# //// Neoffice — ours: called by our own doors (api/wallet.py), which ask the rights; none of it answers the web by itself
	try:
		filters = {"customer": customer, "status": "Active"}
		if company:
			filters["company"] = company

		# //// Neoffice — `company` read too, for what waits at its tills below
		wallet = frappe.db.get_value("Wallet", filters, ["name", "account", "company"], as_dict=True)

		if not wallet:
			return 0.0

		# Get balance from GL entries
		gl_balance = get_balance_on(account=wallet.account, party_type="Customer", party=customer)

		# Negate because negative receivable balance = positive wallet credit
		wallet_balance = -flt(gl_balance)

		# Subtract pending wallet payments from open POS invoices
		# //// Neoffice — of the wallet's company only, see get_pending_wallet_payments
		pending_wallet_amount = get_pending_wallet_payments(customer, exclude_invoice, wallet.company)

		available_balance = flt(wallet_balance) - flt(pending_wallet_amount)

		return available_balance if available_balance > 0 else 0.0

	except Exception:
		frappe.log_error(frappe.get_traceback(), "Wallet Balance Error")
		return 0.0


# //// Neoffice — `company` added: a customer has a wallet in each company, and what waits at the till of one is not taken off the other's.
def get_pending_wallet_payments(customer, exclude_invoice=None, company=None):
	"""
	Get total wallet payments from unconsolidated/pending POS invoices.
	This prevents double-spending of wallet balance.
	"""
	# Get open Sales Invoices (draft or unconsolidated POS invoices)
	filters = {
		"customer": customer,
		"docstatus": ["in", [0, 1]],  # Draft or Submitted
		"outstanding_amount": [">", 0],
		"is_pos": 1,
	}
	# //// Neoffice — see above
	if company:
		filters["company"] = company

	invoices = frappe.get_all("Sales Invoice", filters=filters, fields=["name"])

	pending_amount = 0.0

	for invoice in invoices:
		if exclude_invoice and invoice.name == exclude_invoice:
			continue

		# Get wallet payments from this invoice
		payments = frappe.get_all(
			"Sales Invoice Payment", filters={"parent": invoice.name}, fields=["mode_of_payment", "amount"]
		)

		for payment in payments:
			is_wallet = frappe.db.get_value("Mode of Payment", payment.mode_of_payment, "is_wallet_payment")
			if is_wallet:
				pending_amount += flt(payment.amount)

	return pending_amount


# //// Neoffice — not whitelisted (upstream whitelists it): no web client calls this helper; server
# //// code calls it in-process, which needs no whitelisting.
def create_customer_wallet(customer, company, account=None):
	"""
	Create a wallet for a customer.

	Args:
		customer: Customer ID
		company: Company
		account: Wallet account (optional, will use default if not provided)

	Returns:
		Wallet document
	"""
	# Check if wallet already exists
	# //// Neoffice — ours: called by our own doors (api/wallet.py), which ask the rights; none of it answers the web by itself
	existing = frappe.db.exists("Wallet", {"customer": customer, "company": company})
	if existing:
		return frappe.get_doc("Wallet", existing)

	# Get default wallet account if not provided
	if not account:
		account = get_default_wallet_account(company)

	if not account:
		frappe.throw(_("Please configure a default wallet account for company {0}").format(company))

	wallet = frappe.get_doc(
		{
			"doctype": "Wallet",
			"customer": customer,
			"company": company,
			"account": account,
			"status": "Active",
		}
	)
	# //// Neoffice — ours: called by our own doors (api/wallet.py), which ask the rights; none of it answers the web by itself
	wallet.insert(ignore_permissions=True)

	return wallet


def get_default_wallet_account(company):
	"""Get default wallet account for a company"""
	# Try to get from POS Settings
	# //// Neoffice — POS Settings has no company column (one row per POS Profile): upstream's lookup
	# //// by company raised "Unknown column 'company'" on every site, so creating a customer's wallet
	# //// always failed. The account is read from the settings of one of the company's tills.
	profiles = frappe.get_all("POS Profile", filters={"company": company}, pluck="name")
	wallet_account = profiles and frappe.db.get_value(
		"POS Settings", {"pos_profile": ["in", profiles], "wallet_account": ["is", "set"]}, "wallet_account"
	)

	if wallet_account:
		return wallet_account

	# Fallback: Find a receivable account with 'wallet' in the name
	wallet_account = frappe.db.get_value(
		"Account",
		{"company": company, "account_type": "Receivable", "is_group": 0, "name": ["like", "%wallet%"]},
		"name",
	)

	return wallet_account


# //// Neoffice — not whitelisted (upstream whitelists it): no web client calls this helper; server
# //// code calls it in-process, which needs no whitelisting.
def get_or_create_wallet(customer, company):
	"""Get existing wallet or create a new one"""
	wallet = get_customer_wallet(customer, company)

	if not wallet:
		wallet_doc = create_customer_wallet(customer, company)
		wallet = {
			"name": wallet_doc.name,
			"customer": wallet_doc.customer,
			"company": wallet_doc.company,
			"account": wallet_doc.account,
			"status": wallet_doc.status,
		}

	return wallet
