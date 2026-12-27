# Copyright (c) 2024, BrainWise and contributors
# For license information, please see license.txt

import frappe

# //// Neoffice — make_reverse_gl_entries added: a cancel reverses what the ledger holds (see make_gl_entries below)
from erpnext.accounts.general_ledger import make_gl_entries, make_reverse_gl_entries
from erpnext.controllers.accounts_controller import AccountsController
from frappe import _
from frappe.utils import cint, flt, today  # //// Neoffice — cint added

# //// Neoffice — get_or_create_wallet is imported where it is called, so that this doctype module
# //// does not carry it as an attribute of its own (upstream's `from pos_next.api.wallet import get_or_create_wallet` stood here).
from pos_next import converted_points  # //// Neoffice — neoffice-maintenance#374
from pos_next.db_errors import reraise_if_lock_error
from pos_next.utils import cancel_or_undo  # //// Neoffice — #951


class WalletTransaction(AccountsController):
	def validate(self):
		self.validate_wallet()
		self.validate_amount()
		self.set_customer_from_wallet()
		self.validate_credit_of_return()  # //// Neoffice — see open_credit_of_return

	# //// Neoffice — added, see open_credit_of_return: at most what the return left open goes to the wallet, out of the account it is open on
	def validate_credit_of_return(self):
		"""A return gives its money once: refuse more than what it left open"""
		if not self.credits_a_return():
			return

		credit = open_credit_of_return(self.reference_name, self.customer, besides=self.name)
		if flt(self.amount, self.precision("amount")) > flt(credit.amount, self.precision("amount")):
			frappe.throw(
				_("Insufficient credit available from {0}. Available: {1}, Requested: {2}").format(
					self.reference_name,
					frappe.format_value(credit.amount, {"fieldtype": "Currency"}),
					frappe.format_value(self.amount, {"fieldtype": "Currency"}),
				)
			)
		self.source_account = credit.account

	# //// Neoffice — added, see open_credit_of_return
	def credits_a_return(self):
		"""Whether this puts the money of a return in the wallet"""
		return bool(
			self.transaction_type == "Credit"
			and self.source_type == "Refund"
			and self.reference_doctype == "Sales Invoice"
			and self.reference_name
			and cint(frappe.db.get_value("Sales Invoice", self.reference_name, "is_return"))
		)

	def validate_wallet(self):
		"""Validate wallet exists and is active"""
		if not self.wallet:
			frappe.throw(_("Wallet is required"))

		wallet_status = frappe.db.get_value("Wallet", self.wallet, "status")
		if wallet_status != "Active":
			frappe.throw(_("Wallet {0} is not active").format(self.wallet))

	def validate_amount(self):
		"""Validate amount is positive"""
		if flt(self.amount) <= 0:
			frappe.throw(_("Amount must be greater than zero"))

		# For debit transactions, check if sufficient balance
		# //// Neoffice — but not when a return takes back the value of points already spent (see reverse_wallet_transactions_for_return)
		if self.transaction_type == "Debit" and not self.flags.takes_back_a_spent_credit:
			from pos_next.pos_next.doctype.wallet.wallet import get_customer_wallet_balance

			balance = get_customer_wallet_balance(self.customer, self.company)
			if flt(self.amount) > flt(balance):
				frappe.throw(
					_("Insufficient wallet balance. Available: {0}, Requested: {1}").format(
						frappe.format_value(balance, {"fieldtype": "Currency"}),
						frappe.format_value(self.amount, {"fieldtype": "Currency"}),
					)
				)

	def set_customer_from_wallet(self):
		"""Fetch customer from wallet"""
		if self.wallet and not self.customer:
			self.customer = frappe.db.get_value("Wallet", self.wallet, "customer")

	def on_submit(self):
		"""Create GL entries on submit"""
		self.make_gl_entries()
		self.update_wallet_balance()
		# //// Neoffice — the points it is the value of are spent, see converted_points
		if self.credits_points_of_a_sale():
			converted_points.take(self.reference_name)

	def on_cancel(self):
		"""Reverse GL entries on cancel"""
		self.ignore_linked_doctypes = ("GL Entry", "Payment Ledger Entry")
		self.make_gl_entries(cancel=True)
		self.update_wallet_balance()
		# //// Neoffice — see on_submit
		if self.credits_points_of_a_sale() and not converted_points.are_in_a_wallet(self.reference_name):
			converted_points.give_back(self.reference_name)

	# //// Neoffice — added, see converted_points
	def credits_points_of_a_sale(self):
		"""Whether this puts in the wallet the value of the points a sale earned"""
		return bool(
			self.transaction_type == "Loyalty Credit"
			and self.reference_doctype == "Sales Invoice"
			and self.reference_name
		)

	def update_wallet_balance(self):
		"""Update the wallet's current balance"""
		wallet_doc = frappe.get_doc("Wallet", self.wallet)
		wallet_doc.update_balance()

	def make_gl_entries(self, cancel=False):
		"""Create GL entries for wallet transaction"""
		# //// Neoffice — undone from the rows the ledger holds. Upstream built them again: a transaction written before 25.12.2026 names no invoice in the ledger,
		# //// the same one built today does, and its cancel would have opened a credit on a sale it had never closed.
		if cancel:
			make_reverse_gl_entries(voucher_type=self.doctype, voucher_no=self.name)
			return

		gl_entries = self.build_gl_entries()

		if gl_entries:
			make_gl_entries(
				gl_entries,
				update_outstanding="Yes",  # //// Neoffice — `cancel=cancel` stood above: a cancel has returned already
				merge_entries=frappe.db.get_single_value("Accounts Settings", "merge_similar_account_heads"),
			)

	def build_gl_entries(self):
		"""Build GL entry list based on transaction type"""
		gl_entries = []

		wallet_account = frappe.db.get_value("Wallet", self.wallet, "account")
		if not wallet_account:
			frappe.throw(_("Wallet {0} does not have an account configured").format(self.wallet))

		# Get source account based on source type
		source_account = self.get_source_account()

		if not source_account:
			frappe.throw(_("Source account is required for wallet transaction"))

		cost_center = self.cost_center or frappe.get_cached_value("Company", self.company, "cost_center")

		amount = flt(self.amount, self.precision("amount"))

		if self.transaction_type in ["Credit", "Loyalty Credit"]:
			# Credit to wallet (increase balance)
			# Debit source account, Credit wallet account (with party)
			source_gl = {
				"account": source_account,
				"debit": amount,
				"debit_in_account_currency": amount,
				"cost_center": cost_center,
				"remarks": self.remarks or _("Wallet Credit: {0}").format(self.name),
			}
			# Receivable/Payable accounts require party information
			if not hasattr(self, "_source_account_type"):
				self._source_account_type = frappe.get_cached_value("Account", source_account, "account_type")
			if self._source_account_type in ("Receivable", "Payable") and self.customer:
				source_gl["party_type"] = "Customer"
				source_gl["party"] = self.customer
			# //// Neoffice — the money comes out of the credit the return opened, and closes it (see open_credit_of_return). Upstream names no invoice: the credit stayed open
			if self.credits_a_return():
				source_gl["against_voucher_type"] = "Sales Invoice"
				source_gl["against_voucher"] = open_credit_of_return(
					self.reference_name, self.customer
				).invoice
			gl_entries.append(self.get_gl_dict(source_gl))
			gl_entries.append(
				self.get_gl_dict(
					{
						"account": wallet_account,
						"party_type": "Customer",
						"party": self.customer,
						"credit": amount,
						"credit_in_account_currency": amount,
						"cost_center": cost_center,
						"remarks": self.remarks or _("Wallet Credit: {0}").format(self.name),
					}
				)
			)

		elif self.transaction_type == "Debit":
			# Debit from wallet (decrease balance)
			# Debit wallet account (with party), Credit source account
			gl_entries.append(
				self.get_gl_dict(
					{
						"account": wallet_account,
						"party_type": "Customer",
						"party": self.customer,
						"debit": amount,
						"debit_in_account_currency": amount,
						"cost_center": cost_center,
						"remarks": self.remarks or _("Wallet Debit: {0}").format(self.name),
					}
				)
			)
			debit_source_gl = {
				"account": source_account,
				"credit": amount,
				"credit_in_account_currency": amount,
				"cost_center": cost_center,
				"remarks": self.remarks or _("Wallet Debit: {0}").format(self.name),
			}
			# Receivable/Payable accounts require party information
			if not hasattr(self, "_source_account_type"):
				self._source_account_type = frappe.get_cached_value("Account", source_account, "account_type")
			if self._source_account_type in ("Receivable", "Payable") and self.customer:
				debit_source_gl["party_type"] = "Customer"
				debit_source_gl["party"] = self.customer
			gl_entries.append(self.get_gl_dict(debit_source_gl))

		return gl_entries

	def get_source_account(self):
		"""Get source account based on source type"""
		if self.source_account:
			return self.source_account

		if self.source_type == "Mode of Payment" and self.source_account:
			return self.source_account

		if self.source_type == "Loyalty Program":
			# Get loyalty expense account from loyalty program or company
			loyalty_account = frappe.db.get_value(
				"Loyalty Program", {"company": self.company}, "expense_account"
			)
			if loyalty_account:
				return loyalty_account

			# Fallback to company's default expense account
			return frappe.get_cached_value("Company", self.company, "default_expense_account")

		if self.source_type == "Refund":
			# Use company's default receivable account
			return frappe.get_cached_value("Company", self.company, "default_receivable_account")

		if self.source_type == "Manual Adjustment":
			# Use company's adjustment account or default expense
			return frappe.get_cached_value("Company", self.company, "default_expense_account")

		return None


# //// Neoffice — not whitelisted (upstream whitelists it): no web client calls this helper; server
# //// code calls it in-process, which needs no whitelisting.
def create_wallet_credit(
	wallet,
	amount,
	source_type="Manual Adjustment",
	remarks=None,
	reference_doctype=None,
	reference_name=None,
	submit=True,
):
	"""
	Create a wallet credit transaction.

	Args:
		wallet: Wallet name
		amount: Amount to credit
		source_type: Source of credit (Manual Adjustment, Loyalty Program, Refund)
		remarks: Transaction remarks
		reference_doctype: Reference document type
		reference_name: Reference document name
		submit: Whether to submit the transaction

	Returns:
		Wallet Transaction document
	"""
	# //// Neoffice — ours: called by our own doors and by the invoice's hooks, which ask the rights; none of it answers the web by itself
	wallet_doc = frappe.get_doc("Wallet", wallet)
	# //// Neoffice — ours: called by our own doors and by the invoice's hooks, which ask the rights; none of it answers the web by itself

	# Get source account based on source type
	source_account = None
	if source_type == "Loyalty Program":
		loyalty_program = frappe.db.get_value("Loyalty Program", {"company": wallet_doc.company}, "name")
		if loyalty_program:
			source_account = frappe.db.get_value("Loyalty Program", loyalty_program, "expense_account")

	if not source_account:
		source_account = frappe.get_cached_value("Company", wallet_doc.company, "default_expense_account")

	transaction = frappe.get_doc(
		{
			"doctype": "Wallet Transaction",
			"transaction_type": "Loyalty Credit" if source_type == "Loyalty Program" else "Credit",
			"wallet": wallet,
			"company": wallet_doc.company,
			"posting_date": today(),
			"amount": amount,
			"source_type": source_type,
			"source_account": source_account,
			"remarks": remarks,
			"reference_doctype": reference_doctype,
			"reference_name": reference_name,
		}
	)

	# //// Neoffice — ours: called by our own doors and by the invoice's hooks, which ask the rights; none of it answers the web by itself
	transaction.insert(ignore_permissions=True)

	if submit:
		transaction.submit()

	return transaction


# //// Neoffice — not whitelisted (upstream whitelists it): no web client calls this helper; server
# //// code calls it in-process, which needs no whitelisting.
def credit_loyalty_points_to_wallet(customer, company, loyalty_points, conversion_factor=None):
	"""
	Convert loyalty points to wallet credit.

	Args:
		customer: Customer ID
		company: Company
		loyalty_points: Number of loyalty points to convert
		conversion_factor: Points to currency conversion (optional, fetched from program if not provided)

	Returns:
		Wallet Transaction document or None
	"""
	# //// Neoffice — ours: called by our own doors and by the invoice's hooks, which ask the rights; none of it answers the web by itself
	if flt(loyalty_points) <= 0:
		return None

	# Get conversion factor from loyalty program if not provided
	if not conversion_factor:
		loyalty_program = frappe.db.get_value("Customer", customer, "loyalty_program")
		if loyalty_program:
			conversion_factor = frappe.db.get_value("Loyalty Program", loyalty_program, "conversion_factor")

	if not conversion_factor:
		conversion_factor = 1.0  # Default: 1 point = 1 currency

	# Calculate wallet credit amount
	credit_amount = flt(loyalty_points) * flt(conversion_factor)

	if credit_amount <= 0:
		return None

	# Get or create customer wallet
	from pos_next.api.wallet import get_or_create_wallet  # //// Neoffice — see the imports above

	wallet = get_or_create_wallet(customer, company, force_create=True)

	# Create wallet credit transaction
	transaction = create_wallet_credit(
		wallet=wallet["name"],
		amount=credit_amount,
		source_type="Loyalty Program",
		remarks=_("Loyalty points conversion: {0} points = {1}").format(
			loyalty_points, frappe.format_value(credit_amount, {"fieldtype": "Currency"})
		),
		submit=True,
	)

	return transaction


# //// Neoffice — added (no upstream equivalent), 25.12.2026. A return « on account » opens a credit in the ledger: on the sale it comes from, or on itself. Upstream put the same
# //// amount in the wallet by an entry that named neither, so the credit stayed open: a till that takes both the wallet and customer credit offered the money twice, and with 50.00
# //// given back a customer bought for 100.00. The entry now names the invoice that holds the credit and closes it. Still so upstream (develop, 25.12.2026): to give up when their
# //// Wallet Transaction carries an against_voucher.
def open_credit_of_return(return_invoice, customer, besides=None):
	"""
	Where a return put the customer's money, and what of it may still go to the wallet.

	Args:
		return_invoice: Return Sales Invoice name (is_return=1)
		customer: The customer of the wallet
		besides: Wallet Transaction left out of what already went to the wallet

	Returns:
		dict: the invoice that holds the credit, its receivable account, and the amount in the company's currency (0 when nothing is left)
	"""
	nothing = frappe._dict(invoice=None, account=None, amount=0.0)
	rows = written_by_return(
		return_invoice, customer
	)  # //// Neoffice — read apart, for pos_next/spent_returns.py too
	if not rows:
		return nothing
	holder = rows[0]
	# A wallet holds the company's currency: a credit open in another one stays where it is
	if holder.account_currency != frappe.get_cached_value("Company", holder.company, "default_currency"):
		return nothing

	in_wallet = frappe.get_all(
		"Wallet Transaction",
		filters={
			"reference_doctype": "Sales Invoice",
			"reference_name": return_invoice,
			"transaction_type": "Credit",
			"source_type": "Refund",
			"docstatus": 1,
			"name": ["!=", besides or ""],
		},
		pluck="amount",
	)
	given = -sum(flt(row.amount) for row in rows) - sum(flt(amount) for amount in in_wallet)
	# And no more than what is open there: the rest was owed on the sale, or is spent. Locked, as when a till spends it (credit_sales)
	outstanding = frappe.db.get_value(
		"Sales Invoice", holder.against_voucher_no, "outstanding_amount", for_update=True
	)
	return frappe._dict(
		invoice=holder.against_voucher_no,
		account=holder.account,  # //// Neoffice — the account the return wrote on
		amount=max(flt(min(given, -flt(outstanding)), 9), 0.0),
	)


# //// Neoffice — added, see open_credit_of_return; read by pos_next/spent_returns.py too
def written_by_return(return_invoice, customer):
	"""What a return itself wrote about the customer on its receivable account: less than its total when some of it was given back at once"""
	return frappe.get_all(
		"Payment Ledger Entry",
		filters={
			"voucher_type": "Sales Invoice",
			"voucher_no": return_invoice,
			"account": frappe.db.get_value("Sales Invoice", return_invoice, "debit_to"),
			"party_type": "Customer",
			"party": customer,
			"delinked": 0,
		},
		fields=[
			"against_voucher_no",
			"account",
			"account_currency",
			"company",
			"amount",
			"amount_in_account_currency",
		],
	)


# //// Neoffice — added, see open_credit_of_return: put in a wallet its till does not take, the money of a return could be spent nowhere. It stays the credit it is.
def till_spends_wallets(pos_profile):
	"""Whether the payment window of this till offers the wallet: a wallet mode of payment, and the loyalty of the till on"""
	from pos_next.api.wallet import _till_accepts_wallet, get_pos_settings, is_external_loyalty_mode

	return bool(
		_till_accepts_wallet(pos_profile)
		and cint((get_pos_settings(pos_profile) or {}).get("enable_loyalty_program"))
		and not is_external_loyalty_mode(pos_profile)
	)


def credit_return_to_wallet(return_invoice, amount=None):
	"""
	Create a Credit wallet transaction when "Add to Customer Credit Balance"
	is enabled on a return invoice.

	The return amount is credited to the customer's wallet instead of a cash refund.
	Works for both full and partial returns — the amount is the credit the return
	left open for the customer, or less when one is explicitly passed.

	Args:
		return_invoice: Return Sales Invoice name (is_return=1)
		amount: Explicit credit amount (optional), never more than what is open.

	Returns:
		Wallet Transaction document or None
	"""
	return_data = frappe.db.get_value(
		"Sales Invoice",
		return_invoice,
		# //// Neoffice — the till is read (see till_spends_wallets), and no longer the total of the return (see open_credit_of_return)
		["customer", "company", "is_return", "return_against", "pos_profile"],
		as_dict=True,
	)

	if not return_data or not return_data.is_return:
		frappe.log_error(
			title="Wallet Credit on Return Error", message=f"Invoice {return_invoice} is not a return invoice"
		)
		return None

	customer = return_data.customer
	company = return_data.company

	# //// Neoffice — see till_spends_wallets. The amount, read here upstream from the total of the return, is read below from what the return left open
	if not till_spends_wallets(return_data.pos_profile):
		return None

	# Get or create customer wallet
	from pos_next.api.wallet import (  # //// Neoffice — see the imports above
		get_or_create_wallet,
		get_pos_settings,
	)

	# //// Neoffice — with the settings of the till that takes back: without them upstream reads those of the company's oldest till, and the wallet could be born on
	# //// another account than the one this till spends from. Its money would never go down.
	wallet = get_or_create_wallet(
		customer, company, get_pos_settings(return_data.pos_profile), force_create=True
	)

	if not wallet:
		frappe.log_error(
			title="Wallet Credit on Return Error",
			message=f"Could not get or create wallet for customer {customer}, company {company}",
		)
		return None

	# //// Neoffice — upstream read the company's default receivable account here: the money leaves the account its credit is open on (see open_credit_of_return)
	# Idempotency guard: if submit_invoice is retried for the same return invoice,
	# reuse the existing wallet credit transaction instead of creating duplicates.
	existing_transaction_name = frappe.db.get_value(
		"Wallet Transaction",
		{
			"reference_doctype": "Sales Invoice",
			"reference_name": return_invoice,
			"transaction_type": "Credit",
			"source_type": "Refund",
			"docstatus": ["!=", 2],
		},
		"name",
	)
	if existing_transaction_name:
		existing_transaction = frappe.get_doc("Wallet Transaction", existing_transaction_name)
		if existing_transaction.docstatus == 0:
			# Recover stuck draft created by a crashed prior attempt.
			existing_transaction.flags.ignore_permissions = True
			existing_transaction.submit()
			return existing_transaction

		if existing_transaction.docstatus == 1:
			# Check if GL entries exist — a previous attempt may have set docstatus=1
			# but failed during make_gl_entries(), leaving a broken transaction.
			has_gl = frappe.db.exists("GL Entry", {"voucher_no": existing_transaction.name})
			if has_gl:
				return existing_transaction
			# No GL entries → broken submission. Cancel and recreate below.
			# NOTE: We intentionally do NOT call frappe.db.commit() here so
			# the cancellation stays within the caller's transaction boundary
			# and can be rolled back if the subsequent re-creation fails.
			try:
				existing_transaction.flags.ignore_permissions = True
				# //// Neoffice — #951. A cancel Frappe refuses has already written docstatus 2 and run
				# //// on_cancel (the reversal entries, the wallet balance) by the time it raises; the caller
				# //// gets None and the return goes on, so that half cancellation was committed with it.
				cancel_or_undo(existing_transaction)
			except Exception as exc:
				reraise_if_lock_error(exc)
				frappe.log_error(
					title="Wallet Transaction Recovery Error",
					message=f"Could not cancel broken WT {existing_transaction.name}: {frappe.get_traceback()}",
				)
				return None

	# //// Neoffice — what the return left open and not its total, out of the account it is open on and not the company's default one (see open_credit_of_return): the total counts
	# //// what she had not paid yet, and misses the centimes of the rounding
	credit = open_credit_of_return(return_invoice, customer)
	credit_amount = min(flt(amount) or credit.amount, credit.amount)
	if credit_amount <= 0:
		return None

	transaction = frappe.get_doc(
		{
			"doctype": "Wallet Transaction",
			"transaction_type": "Credit",
			"wallet": wallet["name"],
			"company": company,
			"posting_date": today(),
			"amount": credit_amount,
			"source_type": "Refund",
			"source_account": credit.account,  # //// Neoffice — see open_credit_of_return
			"reference_doctype": "Sales Invoice",
			"reference_name": return_invoice,
			"remarks": _("Return credit to wallet for {0} against {1}: {2}").format(
				return_invoice,
				return_data.return_against or "",
				frappe.format_value(credit_amount, {"fieldtype": "Currency"}),
			),
		}
	)
	transaction.flags.ignore_permissions = True
	transaction.insert(ignore_permissions=True)
	transaction.submit()

	frappe.msgprint(
		_("Credited {0} to customer wallet for return {1}").format(
			frappe.format_value(credit_amount, {"fieldtype": "Currency"}), return_invoice
		),
		alert=True,
		indicator="green",
	)
	return transaction


# //// Neoffice — not whitelisted (upstream whitelists it): no web client calls this helper; server
# //// code calls it in-process, which needs no whitelisting.
def reverse_wallet_transactions_for_return(original_invoice, return_invoice):
	"""
	Reverse wallet transactions linked to the original invoice when a return is made.

	For full returns: Cancel the linked Wallet Transaction(s)
	For partial returns: Create a proportional Debit transaction to reverse the credit

	Args:
		original_invoice: Original Sales Invoice name
		return_invoice: Return Sales Invoice name (is_return=1)
	"""
	# Get the return invoice to calculate return ratio
	# //// Neoffice — ours: called by our own doors and by the invoice's hooks, which ask the rights; none of it answers the web by itself
	return_doc = frappe.get_doc("Sales Invoice", return_invoice)
	# //// Neoffice — ours: called by our own doors and by the invoice's hooks, which ask the rights; none of it answers the web by itself
	original_doc = frappe.get_doc("Sales Invoice", original_invoice)

	if not return_doc.is_return or return_doc.return_against != original_invoice:
		return

	existing = frappe.db.exists(
		"Wallet Transaction",
		{
			"reference_doctype": "Sales Invoice",
			"reference_name": return_invoice,
			"transaction_type": "Debit",
			"source_type": "Refund",
			"docstatus": ["!=", 2],
		},
	)
	if existing:
		return
	# Find all submitted Wallet Transactions linked to the original invoice
	wallet_transactions = frappe.get_all(
		"Wallet Transaction",
		filters={
			"reference_doctype": "Sales Invoice",
			"reference_name": original_invoice,
			"docstatus": 1,
			"transaction_type": ["in", ["Credit", "Loyalty Credit"]],
		},
		fields=[
			"name",
			"wallet",
			"amount",
			"transaction_type",
			"source_type",
			"source_account",
			"company",
			"customer",
		],
	)

	if not wallet_transactions:
		return

	# return grand_total is negative, original is positive
	original_total = abs(flt(original_doc.grand_total))
	returned_amount = abs(flt(return_doc.grand_total))

	if original_total <= 0:
		return

	# Check if this is a full return
	# Keep full precision for ratio; only round the final reverse_amount
	return_ratio = returned_amount / original_total
	is_full_return = return_ratio >= 0.999  # Allow small rounding tolerance

	# Get loyalty program details for tier-aware reversal of Loyalty Credit.
	# Supports both "Single Tier Program" (one rule) and "Multiple Tier Program" (many rules).
	# Original credit: points = int(eligible_amount / collection_factor), wallet = points * conversion_factor
	loyalty_program = frappe.db.get_value("Customer", original_doc.customer, "loyalty_program")

	tiers = []
	conversion_factor = 1.0
	if loyalty_program:
		lp_doc = frappe.get_doc("Loyalty Program", loyalty_program)
		conversion_factor = flt(lp_doc.conversion_factor) or 1.0
		tiers = sorted(
			[d.as_dict() for d in lp_doc.collection_rules],
			key=lambda r: flt(r.get("min_spent")),
		)

	# //// Neoffice — the other returns of the sale count too, and the points that paid it earned nothing (see _value_left). Upstream takes each return alone off the whole
	# //// sale: `invoiced_amount_after_return = original_total - returned_amount`.
	returned_before = sum(
		abs(flt(total))
		for total in frappe.get_all(
			"Sales Invoice",
			{
				"return_against": original_invoice,
				"is_return": 1,
				"docstatus": 1,
				"name": ["!=", return_invoice],
			},
			pluck="grand_total",
		)
	)
	earned_on = max(original_total - cint(original_doc.loyalty_amount), 0.0)

	def _find_tier(amount):
		"""Return the highest tier whose min_spent <= amount, or None."""
		matched = None
		for t in tiers:
			if flt(amount) >= flt(t.get("min_spent")):
				matched = t
		return matched

	# //// Neoffice — added in place of upstream's calculation for one return. A sale of 60 paid by 10 in points and 50 in cash earns 50 points: a return of 10 left
	# //// 60 - 10 = 50 of them, so nothing left the wallet, at any return, and she kept the value of points of a sale wholly given back (25.12.2026).
	def _value_left(returned):
		"""What the wallet holds of the points of the sale once that much of it is given back."""
		left = max(original_total - returned, 0.0)
		tier = _find_tier(left)
		if not tier:
			return 0.0  # below the lowest tier's min_spent
		factor = flt(tier.get("collection_factor")) or 1.0
		return int(flt(earned_on * left / original_total / factor, 6)) * conversion_factor

	not_cancelled = []  # //// Neoffice — #951
	for wt in wallet_transactions:
		# ── Decide: cancel entirely  OR  create a partial Debit ──
		should_cancel = False
		reverse_amount = 0

		if is_full_return:
			should_cancel = True

		elif wt.transaction_type == "Loyalty Credit" and tiers:
			# Tier-aware reversal for Loyalty Credit
			# //// Neoffice — see _value_left. The credit itself is cancelled only when no other return took a part of it.
			held = _value_left(returned_before) if returned_before else flt(wt.amount)
			reverse_amount = flt(held - _value_left(returned_before + returned_amount), 2)
			if not returned_before and reverse_amount >= flt(wt.amount):
				should_cancel = True
				reverse_amount = 0  # //// Neoffice — see _value_left

		else:
			# Regular Credit (or Loyalty Credit without tiers) → proportional reversal
			reverse_amount = flt(wt.amount * return_ratio, 2)

		# ── Execute the reversal ──
		if should_cancel:
			try:
				wt_doc = frappe.get_doc("Wallet Transaction", wt.name)
				wt_doc.flags.ignore_permissions = True
				# //// Neoffice — #951. Same as above, and here the loop carries on with the next
				# //// transaction: a refused cancel is put back as it was instead of kept half done.
				cancel_or_undo(wt_doc)
				frappe.msgprint(
					_("Cancelled Wallet Transaction {0} due to return").format(wt.name),
					alert=True,
					indicator="blue",
				)
			except Exception as e:
				reraise_if_lock_error(e)
				not_cancelled.append(wt.name)  # //// Neoffice — #951
				frappe.log_error(
					title="Wallet Transaction Cancel on Return Error",
					message=f"WT: {wt.name}, Return: {return_invoice}, Error: {e!s}\n{frappe.get_traceback()}",
				)

		elif reverse_amount > 0:
			try:
				reverse_wt = frappe.get_doc(
					{
						"doctype": "Wallet Transaction",
						"transaction_type": "Debit",
						"wallet": wt.wallet,
						"company": wt.company,
						"posting_date": today(),
						"amount": reverse_amount,
						"source_type": "Refund",
						"source_account": wt.source_account,
						"reference_doctype": "Sales Invoice",
						"reference_name": return_invoice,
						"remarks": _(
							"Wallet reversal for return {0} against {1}: returned {2}, reversed {3}"
						).format(
							return_invoice,
							original_invoice,
							frappe.format_value(returned_amount, {"fieldtype": "Currency"}),
							frappe.format_value(reverse_amount, {"fieldtype": "Currency"}),
						),
					}
				)
				reverse_wt.flags.ignore_permissions = True
				# //// Neoffice — a full return cancels the credit whatever is left of it: what the customer spent too much comes off their next credit. Upstream
				# //// refuses a partial one for want of balance, logs an error and leaves them the value of what they brought back.
				reverse_wt.flags.takes_back_a_spent_credit = True
				reverse_wt.insert()
				reverse_wt.submit()

				frappe.msgprint(
					_("Created wallet debit of {0} for partial return {1}").format(
						frappe.format_value(reverse_amount, {"fieldtype": "Currency"}), return_invoice
					),
					alert=True,
					indicator="blue",
				)
			except Exception as e:
				reraise_if_lock_error(e)
				frappe.log_error(
					title="Wallet Transaction Reverse on Partial Return Error",
					message=(
						f"WT: {wt.name}, Return: {return_invoice}, "
						f"Original: {original_invoice}, Reverse Amount: {reverse_amount}, "
						f"Error: {e!s}\n{frappe.get_traceback()}"
					),
				)

	# //// Neoffice — #951. A transaction that could not be cancelled is now left exactly as it was, still
	# //// submitted, so the customer keeps the credit of a sale that was returned. The caller
	# //// (submit_invoice) is built for that: it catches the error, shows "wallet reversal failed, contact
	# //// the administrator" and, because the reversal did not succeed, does NOT credit the return to the
	# //// wallet on top ("to avoid double-crediting"). This loop swallowed each failure, so the caller never
	# //// saw one; with the transaction left submitted, that would credit the return on top of a credit
	# //// that had not been reversed.
	if not_cancelled:
		raise frappe.ValidationError(
			f"Wallet Transactions of {original_invoice} not cancelled for return {return_invoice}: "
			f"{', '.join(not_cancelled)}"
		)
