# Copyright (c) 2024, BrainWise and contributors
# For license information, please see license.txt

"""
Wallet API for POS Next
Handles wallet payments, validation, and loyalty points conversion
"""

import frappe
from frappe import _
from frappe.utils import cint, flt

from pos_next import (  # //// Neoffice — neoffice-maintenance#374, then 25.12.2026
	converted_points,
	wallet_accounts,
)
from pos_next.api.security import ensure_desk_user
from pos_next.db_errors import reraise_if_lock_error
from pos_next.integrations.registry import (
	get_external_loyalty_balance,
	is_external_loyalty_mode,
)


def validate_wallet_payment(doc, method=None):
	"""
	Validate wallet payment on Sales Invoice.
	Called during validate hook.
	"""
	if not doc.is_pos:
		return

	# Get wallet payment amount from payments
	wallet_amount = get_wallet_amount_from_payments(doc.payments)

	if wallet_amount <= 0:
		return

	# Get customer wallet balance
	wallet_balance = get_customer_wallet_balance(
		doc.customer, doc.company, exclude_invoice=doc.name, pos_profile=doc.pos_profile
	)

	if wallet_amount > wallet_balance:
		frappe.throw(
			_("Insufficient wallet balance. Available: {0}, Requested: {1}").format(
				frappe.format_value(wallet_balance, {"fieldtype": "Currency"}),
				frappe.format_value(wallet_amount, {"fieldtype": "Currency"}),
			),
			title=_("Wallet Balance Error"),
		)


# //// Neoffice — added helper (no upstream equivalent), used by the guard in
# //// process_loyalty_to_wallet below.
def _till_accepts_wallet(pos_profile):
	"""True when the POS Profile lists an enabled mode of payment flagged is_wallet_payment."""
	if not pos_profile or not frappe.get_meta("Mode of Payment").has_field("is_wallet_payment"):
		return False
	modes = frappe.get_all("POS Payment Method", filters={"parent": pos_profile}, pluck="mode_of_payment")
	if not modes:
		return False
	return bool(
		frappe.db.exists("Mode of Payment", {"name": ["in", modes], "is_wallet_payment": 1, "enabled": 1})
	)


# //// Neoffice — added, see process_loyalty_to_wallet
_CONVERSION_SAVEPOINT = "pos_next_points_to_wallet"


def process_loyalty_to_wallet(doc, method=None):
	"""
	Convert earned loyalty points to wallet balance after invoice submission.
	Called during on_submit hook.
	"""
	if is_external_loyalty_mode(doc.pos_profile):
		return

	if not doc.is_pos or doc.is_return:
		return

	# Check if loyalty to wallet is enabled
	pos_settings = get_pos_settings(doc.pos_profile)
	if not pos_settings:
		return

	if not cint(pos_settings.get("enable_loyalty_program")) or not cint(
		pos_settings.get("loyalty_to_wallet")
	):
		return

	# Check if customer has loyalty program
	loyalty_program = frappe.db.get_value("Customer", doc.customer, "loyalty_program")
	if not loyalty_program:
		return

	# //// Neoffice — never credit a wallet the till cannot spend. Upstream converts the points of
	# //// every POS sale as soon as loyalty is on (loyalty_to_wallet defaults to 1) and does not take
	# //// them off the ERPNext balance. With no wallet mode of payment on the profile, the value then
	# //// exists twice: points the cashier still redeems, plus a balance nobody can use, booked to the
	# //// loyalty expense account and as a credit on the customer's receivable. A live till ran that
	# //// way for three weeks, one credit per sale (#374). With a wallet mode of payment the
	# //// conversion runs, and takes the points it is the value of (pos_next/converted_points.py).
	if not _till_accepts_wallet(doc.pos_profile):
		return

	# Check if the invoice amount meets the applicable tier's min_spent threshold.
	# Single Tier Program: the one rule's min_spent must be met.
	# Multiple Tier Program: the invoice must reach at least the lowest tier's min_spent.
	lp_doc = frappe.get_doc("Loyalty Program", loyalty_program)
	tiers = sorted(
		[d.as_dict() for d in lp_doc.collection_rules],
		key=lambda r: flt(r.get("min_spent")),
	)
	invoice_amount = abs(flt(doc.grand_total))
	matched_tier = None
	for t in tiers:
		if flt(invoice_amount) >= flt(t.get("min_spent")):
			matched_tier = t
	if not matched_tier:
		# Invoice amount below the minimum spend threshold of all tiers — no loyalty credit
		return

	# Get the loyalty points earned from this invoice
	loyalty_entry = frappe.db.get_value(
		"Loyalty Point Entry",
		{"invoice_type": "Sales Invoice", "invoice": doc.name, "loyalty_points": [">", 0]},
		["loyalty_points", "name"],
		as_dict=True,
	)

	if not loyalty_entry or loyalty_entry.loyalty_points <= 0:
		return

	# Get conversion rate from Loyalty Program (standard ERPNext field)
	conversion_rate = flt(frappe.db.get_value("Loyalty Program", loyalty_program, "conversion_factor")) or 1.0

	# Calculate wallet credit amount
	credit_amount = flt(loyalty_entry.loyalty_points) * conversion_rate

	if credit_amount <= 0:
		return

	# //// Neoffice — guard before turning loyalty points into wallet balance: the wallet account
	# //// is posted to as a customer balance, so an account of another type made the conversion
	# //// fail INSIDE on_submit and took the whole sale down with it. Logged and skipped instead —
	# //// a loyalty booking never blocks an invoice (f8b6c1e2, 2026-01-13).
	# //// Merge upstream/develop: latest upstream features (brands filter, over… — 7604810 + f8b6c1e (+1 more)
	# Check if wallet account is properly configured before proceeding
	wallet_account = pos_settings.get("wallet_account")
	if wallet_account:
		account_type = frappe.db.get_value("Account", wallet_account, "account_type")
		if account_type != "Receivable":
			frappe.log_error(
				"Wallet Account Configuration Error",
				f"Wallet account {wallet_account} is not a Receivable type. Skipping loyalty to wallet conversion.",
			)
			return

	# //// Neoffice — all of it or nothing: a credit that failed half-way was kept with the sale, submitted and without its ledger entries, and now holds the points too
	frappe.db.savepoint(_CONVERSION_SAVEPOINT)
	try:
		# Get or create customer wallet
		wallet = get_or_create_wallet(doc.customer, doc.company, pos_settings)

		if not wallet:
			return

		# Create wallet transaction
		from pos_next.pos_next.doctype.wallet_transaction.wallet_transaction import create_wallet_credit

		create_wallet_credit(
			wallet=wallet.name,
			amount=credit_amount,
			source_type="Loyalty Program",
			remarks=_("Loyalty points conversion from {0}: {1} points = {2}").format(
				doc.name,
				loyalty_entry.loyalty_points,
				frappe.format_value(credit_amount, {"fieldtype": "Currency"}),
			),
			reference_doctype="Sales Invoice",
			reference_name=doc.name,
			submit=True,
		)

		frappe.msgprint(
			_("Loyalty points converted to wallet: {0} points = {1}").format(
				loyalty_entry.loyalty_points, frappe.format_value(credit_amount, {"fieldtype": "Currency"})
			),
			alert=True,
			indicator="green",
		)

	except Exception as e:
		reraise_if_lock_error(e)
		frappe.db.rollback(save_point=_CONVERSION_SAVEPOINT)  # //// Neoffice — see above
		frappe.log_error(
			title="Loyalty to Wallet Conversion Error",
			message=f"Invoice: {doc.name}, Error: {e!s}\n{frappe.get_traceback()}",
		)


# //// Neoffice — added (no upstream equivalent). Upstream takes the value of the points back in submit_invoice only: a sale of the till taken back at the desk left it in the
# //// wallet, while ERPNext took the points back. The till keeps its own call, which lets a return through when the wallet refuses and says so to the cashier.
def take_back_points_of_a_desk_return(doc, method=None):
	"""Take the value of the points out of the wallet when their sale is returned at the desk. Called during on_submit hook."""
	if not doc.is_return or not doc.return_against or doc.flags.pos_next_return_at_the_till:
		return
	if converted_points.are_in_a_wallet(doc.return_against):
		from pos_next.pos_next.doctype.wallet_transaction.wallet_transaction import (
			reverse_wallet_transactions_for_return,
		)

		reverse_wallet_transactions_for_return(doc.return_against, doc.name)


def get_wallet_amount_from_payments(payments):
	"""
	Calculate total wallet payment amount from invoice payments.
	"""
	wallet_amount = 0.0
	if not payments:
		return wallet_amount

	wallet_modes = _get_wallet_payment_modes()
	for payment in payments:
		mode_of_payment = (
			payment.get("mode_of_payment") if isinstance(payment, dict) else payment.mode_of_payment
		)
		if not mode_of_payment:
			continue

		if wallet_modes.get(mode_of_payment):
			amount = payment.get("amount") if isinstance(payment, dict) else payment.amount
			wallet_amount += flt(amount)

	return wallet_amount


def get_wallet_amount_for_sales_invoice(invoice_name, payments=None):
	"""Return wallet/LP payment total for a submitted Sales Invoice."""
	if payments is None:
		payments = frappe.get_all(
			"Sales Invoice Payment",
			filters={"parent": invoice_name},
			fields=["mode_of_payment", "amount"],
		)
	return get_wallet_amount_from_payments(payments)


WALLET_PAYMENT_MODES_CACHE_KEY = "pos_next_wallet_payment_modes"
WALLET_PAYMENT_MODES_CACHE_TTL = 300  # safety net; cleared on Mode of Payment change


def _get_wallet_payment_modes():
	"""Return a cached map of wallet-enabled Mode of Payment names."""
	modes = frappe.cache().get_value(WALLET_PAYMENT_MODES_CACHE_KEY)
	if modes is None:
		modes = {
			row.name: 1
			for row in frappe.get_all("Mode of Payment", filters={"is_wallet_payment": 1}, fields=["name"])
		}
		frappe.cache().set_value(
			WALLET_PAYMENT_MODES_CACHE_KEY, modes, expires_in_sec=WALLET_PAYMENT_MODES_CACHE_TTL
		)
	return modes


def clear_wallet_payment_modes_cache(doc=None, method=None):
	"""Invalidate wallet Mode of Payment cache when MoP docs change."""
	frappe.cache().delete_value(WALLET_PAYMENT_MODES_CACHE_KEY)


# //// Neoffice — not whitelisted (upstream whitelists it): no web client calls this helper; server
# //// code calls it in-process, which needs no whitelisting.
def get_customer_wallet_balance(customer, company=None, exclude_invoice=None, pos_profile=None):
	"""
	Get customer's available wallet balance.

	For receivable accounts:
	- Negative GL balance = customer has credit (we owe them) = positive wallet balance
	- Positive GL balance = customer owes us = no wallet balance

	When masar_miraaya is active, returns Magento LP balance (balance_iqd).

	Args:
		customer: Customer ID
		company: Company (optional)
		exclude_invoice: Invoice name to exclude from pending calculations
		pos_profile: POS Profile (optional, used for Magento loyalty mode)

	Returns:
		float: Available wallet balance
	"""
	# //// Neoffice — ours: the wallet of ours answers for its rights at its doors (cash_entry), and is off by default
	if is_external_loyalty_mode(pos_profile):
		try:
			balance = get_external_loyalty_balance(customer)
			return flt(balance.get("balance_iqd")) if balance else 0.0
		except Exception as exc:
			reraise_if_lock_error(exc)
			frappe.log_error(frappe.get_traceback(), "Magento LP Balance Error")
			return 0.0

	try:
		from erpnext.accounts.utils import get_balance_on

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

	except Exception as exc:
		reraise_if_lock_error(exc)
		frappe.log_error(frappe.get_traceback(), "Wallet Balance Error")
		return 0.0


# //// Neoffice — `company` added: a customer has a wallet in each company, and what waits at the till of one is not taken off the other's.
def get_pending_wallet_payments(customer, exclude_invoice=None, company=None):
	"""
	Get total wallet payments from unconsolidated/pending POS invoices.
	"""
	filters = {"customer": customer, "docstatus": ["in", [0, 1]], "outstanding_amount": [">", 0], "is_pos": 1}
	# //// Neoffice — see above
	if company:
		filters["company"] = company

	invoices = frappe.get_all("Sales Invoice", filters=filters, fields=["name"])

	pending_amount = 0.0

	for invoice in invoices:
		if exclude_invoice and invoice.name == exclude_invoice:
			continue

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
def get_customer_wallet(customer, company=None):
	"""Get wallet details for a customer."""
	filters = {"customer": customer}
	if company:
		filters["company"] = company

	wallet = frappe.db.get_value(
		"Wallet",
		filters,
		["name", "customer", "company", "account", "status", "current_balance"],
		as_dict=True,
	)

	if wallet:
		# Update balance
		wallet["balance"] = get_customer_wallet_balance(customer, company)

	return wallet


def create_wallet_on_customer_insert(doc, method=None):
	"""Hook: after_insert on Customer. Creates a wallet for the default company
	only when auto_create_wallet is enabled in POS Settings."""
	company = frappe.get_cached_value("Global Defaults", "Global Defaults", "default_company")
	if not company:
		return

	# Only auto-create wallets when a POS profile with auto_create_wallet exists.
	# order_by is required: a company can have several active profiles (e.g. one
	# Magento/external-loyalty profile alongside a normal internal-wallet one), and
	# an unordered get_value would pick an arbitrary one, making this decision
	# nondeterministic. Oldest profile is treated as the canonical one.
	pos_profile = frappe.db.get_value(
		"POS Profile", {"company": company, "disabled": 0}, "name", order_by="creation asc"
	)
	if not pos_profile:
		return

	if is_external_loyalty_mode(pos_profile):
		return

	pos_settings = get_pos_settings(pos_profile)
	if not pos_settings or not cint(pos_settings.get("auto_create_wallet")):
		return

	try:
		# //// Neoffice — ours: the wallet of ours answers for its rights at its doors (cash_entry), and is off by default
		get_or_create_wallet(doc.name, company, pos_settings=pos_settings)
	except Exception as exc:
		reraise_if_lock_error(exc)
		# //// Neoffice — the title first, short and fixed (140 characters at most), the customer's name and the traceback in the message:
		# //// the name of a customer is up to 140 characters, and as a title it made the Error Log refuse the row (CharacterLengthExceededError),
		# //// a second exception that escaped this hook and failed the creation of the customer itself (neoffice-maintenance#1072).
		frappe.log_error("Wallet auto-create failed", f"{doc.name}\n{frappe.get_traceback()}")


# //// Neoffice — a wallet is auto-created for every customer and its reqd + unique link back to
# //// the customer makes Frappe's link-integrity check refuse the deletion, so a customer
# //// created by mistake could never be removed. Delete the wallet from Customer.on_trash
# //// (which runs before that check) only when it was never used; a wallet with real activity
# //// still blocks, with upstream's message (c42d1cfc, 2026-06-29 "feat(wallet): allow customer
# //// deletion when wallet is unused").
def delete_unused_wallet_on_customer_trash(doc, method=None):
	"""Hook: on_trash on Customer.

	A wallet is auto-created for every customer, and its reqd+unique link to the
	customer blocks deletion via Frappe's link-integrity check. This runs before
	that check (on_trash fires first in delete_doc) and removes the wallet only
	when it has never been used (no transactions and a zero balance), so an unused
	customer can be deleted. A wallet with real activity is left in place, which
	preserves the link-integrity block and the existing error message.
	"""
	wallets = frappe.get_all("Wallet", filters={"customer": doc.name}, pluck="name")
	for wallet_name in wallets:
		if _wallet_has_activity(wallet_name):
			continue
		frappe.delete_doc("Wallet", wallet_name, ignore_permissions=True, force=True)


# //// Neoffice — added (no upstream equivalent): delete_unused_wallet_on_customer_trash's test.
def _wallet_has_activity(wallet_name):
	"""A wallet is considered used if it has any transaction or a non-zero balance."""
	if frappe.db.exists("Wallet Transaction", {"wallet": wallet_name}):
		return True
	wallet = frappe.get_doc("Wallet", wallet_name)
	return abs(flt(wallet.get_balance())) > 0.005


# //// Neoffice — not whitelisted (upstream whitelists it): no web client calls this helper; server
# //// code calls it in-process, which needs no whitelisting.
def get_or_create_wallet(customer, company, pos_settings=None, force_create=False):
	"""Get existing wallet or create a new one."""

	# Check if wallet exists
	# //// Neoffice — the fields are named once: a wallet made below is answered with the same ones
	fields = ["name", "customer", "company", "account", "status"]
	wallet = frappe.db.get_value("Wallet", {"customer": customer, "company": company}, fields, as_dict=True)

	if wallet:
		return wallet

	# Check if auto-create is enabled
	if not pos_settings:
		# Same nondeterminism concern as create_wallet_on_customer_insert — order deterministically.
		pos_profile = frappe.db.get_value(
			"POS Profile", {"company": company, "disabled": 0}, "name", order_by="creation asc"
		)
		if pos_profile:
			pos_settings = get_pos_settings(pos_profile)

	if not force_create and (not pos_settings or not cint(pos_settings.get("auto_create_wallet"))):
		return None

	# Get wallet account
	wallet_account = None
	if pos_settings:
		wallet_account = pos_settings.get("wallet_account")

	# //// Neoffice — then the account the wallet mode of payment takes the money from: on another one, the balance never goes down (pos_next/wallet_accounts.py)
	if not wallet_account:
		wallet_account = next(iter(wallet_accounts.modes_of(company).values()), None)

	if not wallet_account:
		# Try to find a receivable account with 'wallet' in name
		wallet_account = frappe.db.get_value(
			"Account",
			{"company": company, "account_type": "Receivable", "is_group": 0, "name": ["like", "%wallet%"]},
			"name",
		)

	if not wallet_account:
		# Use default receivable account
		wallet_account = frappe.get_cached_value("Company", company, "default_receivable_account")

	if not wallet_account:
		# //// Neoffice — title first, then the message (neoffice-maintenance#1072): the arguments were swapped, so the customer's name ended up in the title.
		frappe.log_error(
			"Wallet Creation Error", f"Cannot create wallet for {customer}: No wallet account configured"
		)
		return None

	# Create new wallet
	try:
		wallet_doc = frappe.get_doc(
			{
				"doctype": "Wallet",
				"customer": customer,
				"company": company,
				"account": wallet_account,
				"status": "Active",
			}
		)
		wallet_doc.insert(ignore_permissions=True)

		# //// Neoffice — the same answer as for a wallet that was there. Upstream returns the document, which has no wallet["name"]: the return
		# //// that made the wallet of a customer was not credited to it (« 'Wallet' object is not subscriptable », 25.12.2026).
		return frappe._dict({field: wallet_doc.get(field) for field in fields})

	except Exception as e:
		# //// Neoffice — a deadlock or a lock timeout goes to whoever handles the sale, as everywhere on its path (pos_next/db_errors.py)
		reraise_if_lock_error(e)
		# //// Neoffice — the cart and the payment window ask at the same moment for a wallet that does not exist yet: the second one takes the
		# //// one the first just made, read with a lock to see it, and neither logs an error nor tells the cashier it « already exists ».
		if isinstance(e, frappe.DuplicateEntryError | frappe.UniqueValidationError):
			wallet = frappe.db.get_value(
				"Wallet", {"customer": customer, "company": company}, fields, as_dict=True, for_update=True
			)
			if wallet:
				frappe.clear_last_message()
				return wallet
		# //// Neoffice — title first, then the message (neoffice-maintenance#1072): the long text was the title and raised CharacterLengthExceededError from inside this handler.
		frappe.log_error(
			"Wallet Creation Error",
			f"Failed to create wallet for {customer}: {e!s}\n{frappe.get_traceback()}",
		)
		return None


def get_pos_settings(pos_profile):
	"""Get POS Settings for a profile."""
	if not pos_profile:
		return None

	return frappe.db.get_value(
		"POS Settings",
		{"pos_profile": pos_profile},
		[
			"enable_loyalty_program",
			"default_loyalty_program",
			"wallet_account",
			"auto_create_wallet",
			"loyalty_to_wallet",
		],
		as_dict=True,
	)


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_wallet_payment_methods(pos_profile: str | None):
	"""Get payment methods that are wallet-enabled for a POS profile."""
	# //// Neoffice — a till's wallet payment methods: one of the till's endpoints (nothing in the app
	# //// calls it), so only the till's users may call it (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user(pos_profile)
	payment_methods = frappe.get_all(
		"POS Payment Method", filters={"parent": pos_profile}, fields=["mode_of_payment", "default"]
	)

	wallet_methods = []
	for method in payment_methods:
		is_wallet = frappe.db.get_value("Mode of Payment", method.mode_of_payment, "is_wallet_payment")
		if is_wallet:
			wallet_methods.append(
				{
					"mode_of_payment": method.mode_of_payment,
					"default": method.default,
					"is_wallet_payment": True,
				}
			)

	return wallet_methods


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_wallet_info(customer: str | None, company: str | None, pos_profile=None):
	"""
	Get comprehensive wallet information for a customer.
	Used by POS frontend.
	"""
	# //// Neoffice — a customer's wallet and loyalty balance, for the till (PaymentDialog, InvoiceCart):
	# //// only the till's users may call it (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user(pos_profile)
	# //// Neoffice — a company the caller is bound to, if he is (maintenance#2838)
	from pos_next.api.cash_entry import require_bound_company

	require_bound_company(company)
	result = {
		"wallet_enabled": False,
		"wallet_exists": False,
		"wallet_balance": 0.0,
		"wallet_account": None,
		"wallet_name": None,
		"auto_create": False,
		"loyalty_program": None,
		# //// Neoffice — the payment dialog shows the customer's loyalty balance next to their
		# //// name, so get_wallet_info returns the points and the loyalty-to-wallet flag in the
		# //// same call rather than making the till ask twice (c057c534, 2026-03-19).
		# //// display loyalty points in payment dialog next to customer name — c057c53
		"loyalty_to_wallet": False,
		"loyalty_points": 0,
		"balance_points": 0.0,
		"balance_iqd": 0.0,
		"magento_loyalty": False,
	}

	# Check if loyalty program is enabled in POS Settings
	if pos_profile:
		pos_settings = get_pos_settings(pos_profile)
		if pos_settings:
			result["wallet_enabled"] = cint(pos_settings.get("enable_loyalty_program"))
			result["wallet_account"] = pos_settings.get("wallet_account")
			result["auto_create"] = cint(pos_settings.get("auto_create_wallet"))
			result["loyalty_program"] = pos_settings.get("default_loyalty_program")
			result["loyalty_to_wallet"] = cint(pos_settings.get("loyalty_to_wallet"))

	if not result["wallet_enabled"]:
		return result

	# //// Neoffice — the payment dialog shows the customer's loyalty balance next to their name so
	# //// the cashier can offer to redeem it without leaving the till; upstream returned no points
	# //// at all here. Summed from unexpired Loyalty Point Entries (c057c534, 2026-03-19;
	# //// the redemption itself landed in 104959e6 the same day).
	# Get customer's active loyalty points
	if customer and result.get("loyalty_program"):
		loyalty_points = frappe.db.sql(
			"""
			SELECT COALESCE(SUM(loyalty_points), 0) as total_points
			FROM `tabLoyalty Point Entry`
			WHERE customer = %s
			AND expiry_date >= CURDATE()
		""",
			(customer,),
			as_dict=True,
		)
		result["loyalty_points"] = int(loyalty_points[0].total_points) if loyalty_points else 0
	if is_external_loyalty_mode(pos_profile):
		result["magento_loyalty"] = True
		result["wallet_exists"] = True
		try:
			balance = get_external_loyalty_balance(customer)
			result["wallet_balance"] = flt(balance.get("balance_iqd"))
			result["balance_iqd"] = result["wallet_balance"]
			result["balance_points"] = flt(balance.get("balance_points"))
		except Exception as exc:
			frappe.log_error(
				title="External Loyalty Balance Error",
				message=f"Customer: {customer}, Error: {exc!s}\n{frappe.get_traceback()}",
			)
		return result

	# Get wallet details (support both pos_next and wallete status values)
	wallet = frappe.db.get_value(
		"Wallet",
		{"customer": customer, "company": company, "status": ["in", ["Active", "active"]]},
		["name", "account"],
		as_dict=True,
	)

	if wallet:
		result["wallet_exists"] = True
		result["wallet_name"] = wallet.name
		result["wallet_balance"] = get_customer_wallet_balance(customer, company, pos_profile=pos_profile)
	elif result["auto_create"]:
		# Auto-create wallet for customer if enabled
		try:
			# //// Neoffice — ours: the wallet of ours answers for its rights at its doors (cash_entry), and is off by default
			new_wallet = get_or_create_wallet(customer, company, pos_settings)
			if new_wallet:
				result["wallet_exists"] = True
				result["wallet_name"] = (
					new_wallet.name if hasattr(new_wallet, "name") else new_wallet.get("name")
				)
				result["wallet_balance"] = 0.0  # New wallet starts with 0 balance
		except Exception as e:
			frappe.log_error(
				title="Auto-create Wallet Error",
				message=f"Customer: {customer}, Company: {company}, Error: {e!s}",
			)

	result["balance_iqd"] = flt(result.get("wallet_balance"))
	return result


# //// Neoffice — no upstream equivalent: points are redeemed from the POS payment dialog, so the
# //// till needs what ERPNext's loyalty engine knows — points available, conversion factor and the
# //// resulting maximum redeemable amount — before the cashier can offer it (104959e6,
# //// 2026-03-19).
# //// native loyalty points redemption in POS payment dialog — 104959e
@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_loyalty_details(customer: str | None, company):
	"""
	Get loyalty points details for a customer using ERPNext native loyalty system.
	Returns points available, conversion factor, and max redeemable amount.
	"""
	# //// Neoffice — its caller is the till (PaymentDialog), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	# //// Neoffice — a company the caller is bound to, if he is (maintenance#2838)
	from pos_next.api.cash_entry import require_bound_company

	require_bound_company(company)
	result = {
		"has_loyalty": False,
		"loyalty_program": None,
		"loyalty_points": 0,
		"conversion_factor": 0,
		"max_redeemable_amount": 0,
		"loyalty_redemption_account": None,
		"loyalty_redemption_cost_center": None,
	}

	if not customer or not company:
		return result

	# Get customer's loyalty program
	loyalty_program = frappe.db.get_value("Customer", customer, "loyalty_program")
	if not loyalty_program:
		return result

	try:
		from erpnext.accounts.doctype.loyalty_program.loyalty_program import (
			get_loyalty_program_details_with_points,
		)

		lp_details = get_loyalty_program_details_with_points(
			customer=customer,
			loyalty_program=loyalty_program,
			company=company,
			silent=True,
		)

		if not lp_details or not lp_details.get("loyalty_points"):
			return result

		points = lp_details.get("loyalty_points", 0)
		conversion_factor = flt(lp_details.get("conversion_factor", 0))

		result["has_loyalty"] = True
		result["loyalty_program"] = loyalty_program
		result["loyalty_points"] = int(points)
		result["conversion_factor"] = conversion_factor
		result["max_redeemable_amount"] = flt(points * conversion_factor, 2)

		# Get redemption account and cost center from Loyalty Program
		lp_doc = frappe.get_cached_doc("Loyalty Program", loyalty_program)
		result["loyalty_redemption_account"] = lp_doc.get("expense_account")
		result["loyalty_redemption_cost_center"] = lp_doc.get("cost_center")

	except Exception as e:
		frappe.log_error("Loyalty Details Error", f"Customer: {customer}, Error: {str(e)}")

	return result


@frappe.whitelist()
def create_manual_wallet_credit(customer, company, amount, remarks=None):
	"""
	Create a manual wallet credit (for admin use).

	Args:
		customer: Customer ID
		company: Company
		amount: Amount to credit
		remarks: Optional remarks

	Returns:
		Wallet Transaction document name
	"""
	ensure_desk_user()
	frappe.has_permission("Customer", "read", customer, throw=True)
	frappe.has_permission("Wallet Transaction", "create", throw=True)
	frappe.has_permission("Wallet Transaction", "submit", throw=True)
	# //// Neoffice — a company the caller is bound to, if he is (maintenance#2838)
	from pos_next.api.cash_entry import require_bound_company

	require_bound_company(company)

	if flt(amount) <= 0:
		frappe.throw(_("Amount must be greater than zero"))

	# Manual credits should be able to create wallets even when POS auto-create is disabled.
	# //// Neoffice — ours: the wallet of ours answers for its rights at its doors (cash_entry), and is off by default
	wallet = get_or_create_wallet(customer, company, force_create=True)

	if not wallet:
		frappe.throw(_("Could not create wallet for customer {0}").format(customer))

	from pos_next.pos_next.doctype.wallet_transaction.wallet_transaction import create_wallet_credit

	transaction = create_wallet_credit(
		wallet=wallet.name if hasattr(wallet, "name") else wallet["name"],
		amount=amount,
		source_type="Manual Adjustment",
		remarks=remarks or _("Manual wallet credit"),
		submit=True,
	)

	return transaction.name
