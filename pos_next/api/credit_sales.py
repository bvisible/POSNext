# Copyright (c) 2025, BrainWise and contributors
# For license information, please see license.txt

"""
Credit Sales API
Handles credit sale operations including:
- Getting available customer credit
- Credit redemption and allocation
- Journal Entry creation for GL posting
"""

import frappe
from frappe import _
from frappe.utils import cint, flt, get_datetime, nowdate, today

from pos_next.utils import cancel_or_undo  # //// Neoffice — #951

# Invoices whose negative outstanding counts as customer credit. Linked returns
# with update_outstanding_for_self = 0 are excluded: their credit is on the original invoice.
CUSTOMER_CREDIT_OR_FILTERS = {
	"is_return": 0,
	"return_against": ["is", "not set"],
	"update_outstanding_for_self": 1,
}


# //// Neoffice — added (no upstream equivalent): the advances of a customer that the SITE lets the till spend as her credit (NeoSalon, voie 4, 19.11.2026). A customer who
# //// asked to keep, as a credit, what she paid online beyond her sale has it on her account as an unallocated payment; the till never offered an advance (its balance counts
# //// invoices only) and offers credit only where a setting is on. The site names the Payment Entries it offers (`pos_next_customer_credit_offered(customer, company,
# //// pos_profile)`); the till reads what is left of each, and refuses any that is not hers, not of this company or no longer unallocated. Nothing else changes: a customer the
# //// site names nothing for sees her till as before.
CREDIT_OFFERED_HOOK = "pos_next_customer_credit_offered"
MOST_OFFERED = 20


def _credit_offered(customer, company, pos_profile=None) -> list:
	"""The advances (Payment Entries) the site offers for this customer in this company, as the rows `get_available_credit` gives for an advance; [] when none."""
	if not customer or not company:
		return []
	names = []
	for path in frappe.get_hooks(CREDIT_OFFERED_HOOK) or []:
		try:
			answer = frappe.get_attr(path)(customer, company, pos_profile)
		except Exception:
			frappe.log_error("The customer credit hook failed", f"{path}\n{frappe.get_traceback()}")
			continue
		if isinstance(answer, list | tuple):
			names += [name for name in answer if isinstance(name, str) and name and name not in names]
	return _advances_named(names[:MOST_OFFERED], customer, company) if names else []


def _advances_named(names, customer, company) -> list:
	return frappe.get_all(
		"Payment Entry",
		filters={
			"name": ["in", names],
			"party": customer,
			"company": company,
			"docstatus": 1,
			"payment_type": "Receive",
			"unallocated_amount": [">", 0],
		},
		fields=["name", "unallocated_amount", "posting_date", "paid_amount", "mode_of_payment", "modified"],
		order_by="posting_date desc",
	)


def _advance_source(row) -> dict:
	"""An unallocated advance as a credit source of the till."""
	return {
		"type": "Advance",
		"credit_origin": row.name,
		"total_credit": flt(row.unallocated_amount),
		"available_credit": flt(row.unallocated_amount),
		"source_type": "Payment Entry",
		"posting_date": row.posting_date,
		"reference_amount": row.paid_amount,
		"mode_of_payment": row.mode_of_payment,
		"credit_to_redeem": 0,  # User will set this
		"modified": row.modified,  # For optimistic locking
	}


def _till_takes_customer_credit(pos_profile) -> bool:
	"""Whether the till spends customer credit (a credit sale or the credit of a customer is allowed on its POS Settings); True when no till is named, as before."""
	if not pos_profile:
		return True
	settings = frappe.db.get_value(
		"POS Settings",
		{"pos_profile": pos_profile},
		["allow_credit_sale", "allow_customer_credit_payment"],
		as_dict=True,
	)
	return bool(settings and (cint(settings.allow_credit_sale) or cint(settings.allow_customer_credit_payment)))


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_customer_balance(customer: str | None, company: str | None = None):
	"""
	Get customer balance from Sales Invoices.

	Calculates the net balance from:
	- Any invoice: Only positive outstanding_amount (what customer owes)
	- Invoices, standalone returns and self-updating returns: Only negative outstanding_amount
	  (credit added to customer balance)

	Credit comes from returns where "Add to Customer Credit" was selected, held on the return
	or, for linked returns, on the original invoice:
	- Cash refund given: outstanding_amount = 0 → NOT counted as credit
	- Added to customer credit: outstanding_amount < 0 → counted as credit

	Note: Linked returns with update_outstanding_for_self = 0 are NOT counted; their
	credit is on the original invoice.

	Args:
		customer: Customer ID
		company: Company (optional filter)

	Returns:
		dict: {
			'total_outstanding': float (positive = customer owes),
			'total_credit': float (positive = customer has credit from returns),
			'net_balance': float (positive = customer owes, negative = customer has credit)
		}
	"""
	# //// Neoffice — a customer's outstanding balance, for the till (PaymentDialog): only the till's
	# //// users may call it (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	if not customer:
		frappe.throw(_("Customer is required"))

	# //// Neoffice — the balance of the companies the caller is bound to, if he is (maintenance#2838): a company he names
	# //// outside them is refused, and with none named the invoices of the others are left out.
	from pos_next.api.cash_entry import bound_companies, require_bound_company

	require_bound_company(company)
	bound = None if company else bound_companies()

	try:
		filters = {"customer": customer, "docstatus": 1, **({"company": company} if company else {})}
		# //// Neoffice — see above (maintenance#2838)
		if bound:
			filters["company"] = ["in", bound]

		# //// Neoffice — summed here: upstream asks "sum(outstanding_amount) as total" as a field, which Frappe 16 refuses. The refusal was caught below and every
		# //// customer owed nothing and had no credit. Frappe 15 refuses 16's form of it.
		def outstanding(sign, **more):
			amounts = frappe.get_all(
				"Sales Invoice",
				filters={**filters, "outstanding_amount": [sign, 0]},
				pluck="outstanding_amount",
				limit_page_length=0,
				**more,
			)
			return flt(sum(flt(amount) for amount in amounts), 9)

		# Positive outstanding (what customer owes)
		total_outstanding = outstanding(">")  # //// Neoffice — see outstanding() above
		# Negative outstanding (customer credit)
		total_credit = abs(outstanding("<", or_filters=CUSTOMER_CREDIT_OR_FILTERS))  # //// Neoffice — the same

		# //// Neoffice — what the site offers the till of her advances counts as her credit (see CREDIT_OFFERED_HOOK above); only for a company named
		offered_credit = sum(flt(row.unallocated_amount) for row in _credit_offered(customer, company))
		total_credit += offered_credit

		# Net balance: positive = owes, negative = has credit
		net_balance = total_outstanding - total_credit

		return {
			"total_outstanding": total_outstanding,
			"total_credit": total_credit,
			"net_balance": net_balance,
			# //// Neoffice — the part of that credit the site offers the till of her advances: the payment window shows the credit block for it even where the till's setting is off
			"offered_credit": offered_credit,
		}

	except Exception as e:
		frappe.log_error(
			title="Customer Balance Error",
			message=f"Customer: {customer}, Company: {company}, Error: {e!s}\n{frappe.get_traceback()}",
		)
		return {"total_outstanding": 0.0, "total_credit": 0.0, "net_balance": 0.0}


def check_credit_sale_enabled(pos_profile):
	"""
	Check if credit sale is enabled for the POS Profile.

	Args:
		pos_profile: POS Profile name

	Returns:
		bool: True if credit sale is enabled
	"""
	if not pos_profile:
		return False

	# Get POS Settings for the profile
	pos_settings = frappe.db.get_value(
		"POS Settings", {"pos_profile": pos_profile}, "allow_credit_sale", as_dict=False
	)

	return bool(pos_settings)


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_available_credit(customer: str | None, company: str | None, pos_profile=None):
	"""
	Get list of available credit sources for a customer.
	Includes:
	1. Outstanding invoices with negative outstanding (overpaid/returns)
	2. Unallocated advance payment entries

	Returns fresh data with modified timestamp for optimistic locking.
	The frontend should re-fetch before redemption to ensure data is current.

	Args:
		customer: Customer ID
		company: Company
		pos_profile: POS Profile (optional, for checking if feature is enabled)

	Returns:
		list: Available credit sources with amounts and modified timestamps
	"""
	# //// Neoffice — a customer's credit notes and advances, for the till (PaymentDialog): only the
	# //// till's users may call it (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user(pos_profile)
	if not customer:
		frappe.throw(_("Customer is required"))

	if not company:
		frappe.throw(_("Company is required"))
	# //// Neoffice — a company the caller is bound to, if he is (maintenance#2838)
	from pos_next.api.cash_entry import require_bound_company

	require_bound_company(company)

	# //// Neoffice — a till that takes no customer credit spends only what the site offers it of her advances (see CREDIT_OFFERED_HOOK above); the others are as before
	if not _till_takes_customer_credit(pos_profile):
		return [_advance_source(row) for row in _credit_offered(customer, company, pos_profile)]

	total_credit = []

	# Get invoices with negative outstanding (customer credit)
	outstanding_invoices = frappe.get_all(
		"Sales Invoice",
		filters={
			"outstanding_amount": ["<", 0],
			"docstatus": 1,
			"customer": customer,
			"company": company,
		},
		or_filters=CUSTOMER_CREDIT_OR_FILTERS,
		fields=["name", "outstanding_amount", "is_return", "posting_date", "grand_total", "modified"],
		order_by="posting_date desc",
	)

	for row in outstanding_invoices:
		# Outstanding is negative, so make it positive for display
		available_credit = -flt(row.outstanding_amount)

		if available_credit > 0:
			total_credit.append(
				{
					"type": "Invoice",
					"credit_origin": row.name,
					"total_credit": available_credit,
					"available_credit": available_credit,
					"source_type": "Sales Return" if row.is_return else "Sales Invoice",
					"posting_date": row.posting_date,
					"reference_amount": row.grand_total,
					"credit_to_redeem": 0,  # User will set this
					"modified": row.modified,  # For optimistic locking
				}
			)

	# Get unallocated advance payments
	advances = frappe.get_all(
		"Payment Entry",
		filters={
			"unallocated_amount": [">", 0],
			"party": customer,
			"company": company,
			"docstatus": 1,
			"payment_type": "Receive",
		},
		fields=["name", "unallocated_amount", "posting_date", "paid_amount", "mode_of_payment", "modified"],
		order_by="posting_date desc",
	)

	# //// Neoffice — the row of an advance is built by _advance_source, shared with what the site offers (see CREDIT_OFFERED_HOOK above)
	for row in advances:
		total_credit.append(_advance_source(row))

	return total_credit


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def redeem_customer_credit(invoice_name: str | None, customer_credit_dict):
	"""
	Redeem customer credit by creating Journal Entries.
	This allocates credit from previous invoices/advances to the new invoice.

	Uses row-level locking (SELECT FOR UPDATE) to prevent race conditions
	when multiple users try to redeem the same credit simultaneously.

	Args:
		invoice_name: Sales Invoice name
		customer_credit_dict: List of credit redemption entries

	Returns:
		list: Created journal entry names
	"""
	import json

	if isinstance(customer_credit_dict, str):
		customer_credit_dict = json.loads(customer_credit_dict)

	if not invoice_name:
		frappe.throw(_("Invoice name is required"))

	if not customer_credit_dict:
		return []

	# Get invoice document
	invoice_doc = frappe.get_doc("Sales Invoice", invoice_name)

	# //// Neoffice — only an account that may work at the invoice's till (cash_entry.require_till_access).
	from pos_next.api.cash_entry import require_till_access

	require_till_access(invoice_doc.pos_profile)

	if invoice_doc.docstatus != 1:
		frappe.throw(_("Invoice must be submitted to redeem credit"))

	created_journal_entries = []

	# Process each credit source with locking to prevent race conditions
	for credit_row in customer_credit_dict:
		credit_to_redeem = flt(credit_row.get("credit_to_redeem", 0))

		if credit_to_redeem <= 0:
			continue

		credit_type = credit_row.get("type")
		credit_origin = credit_row.get("credit_origin")

		if credit_type == "Invoice":
			# Validate and lock the credit source before creating JE
			_validate_and_lock_invoice_credit(
				credit_origin,
				credit_to_redeem,
				invoice_doc.customer,
				invoice_doc.company,
			)

			# Create JE to allocate credit from original invoice to new invoice
			je_name = _create_credit_allocation_journal_entry(invoice_doc, credit_origin, credit_to_redeem)
			created_journal_entries.append(je_name)

		elif credit_type == "Advance":
			# Validate and lock the advance payment before allocation
			_validate_and_lock_advance_credit(
				credit_origin,
				credit_to_redeem,
				invoice_doc.customer,
				invoice_doc.company,
			)

			# Create Payment Entry to allocate advance payment
			pe_name = _create_payment_entry_from_advance(invoice_doc, credit_origin, credit_to_redeem)
			created_journal_entries.append(pe_name)

	return created_journal_entries


def _validate_credit_source_ownership(source_name, source_customer, source_company, customer, company):
	"""Ensure a credit source belongs to the same customer and company as the target invoice."""
	if source_customer != customer:
		frappe.throw(_("Credit source {0} does not belong to customer {1}").format(source_name, customer))

	if source_company != company:
		frappe.throw(_("Credit source {0} does not belong to company {1}").format(source_name, company))


def _validate_and_lock_invoice_credit(invoice_name, amount_to_redeem, customer, company):
	"""
	Validate and lock invoice credit using SELECT FOR UPDATE.
	This prevents race conditions when multiple users try to use the same credit.

	Args:
		invoice_name: Source invoice name with credit
		amount_to_redeem: Amount being redeemed
		customer: Target invoice customer
		company: Target invoice company

	Raises:
		frappe.ValidationError: If insufficient credit available
	"""
	from frappe.query_builder import DocType

	SalesInvoice = DocType("Sales Invoice")

	# Use SELECT FOR UPDATE to lock the row
	# This blocks other transactions from reading/modifying until we commit
	query = (
		frappe.qb.from_(SalesInvoice)
		.select(
			SalesInvoice.name,
			SalesInvoice.outstanding_amount,
			SalesInvoice.customer,
			SalesInvoice.company,
		)
		.where((SalesInvoice.name == invoice_name) & (SalesInvoice.docstatus == 1))
		.for_update()
	)

	result = query.run(as_dict=True)

	if not result:
		frappe.throw(_("Credit source invoice {0} not found or not submitted").format(invoice_name))

	_validate_credit_source_ownership(
		invoice_name,
		result[0].customer,
		result[0].company,
		customer,
		company,
	)

	current_outstanding = flt(result[0].outstanding_amount)
	available_credit = -current_outstanding  # Credit is negative outstanding

	if available_credit < amount_to_redeem:
		currency = frappe.get_cached_value("Company", company, "default_currency")
		frappe.throw(
			_("Insufficient credit available from {0}. Available: {1}, Requested: {2}").format(
				invoice_name,
				frappe.format_value(available_credit, {"fieldtype": "Currency"}, currency=currency),
				frappe.format_value(amount_to_redeem, {"fieldtype": "Currency"}, currency=currency),
			)
		)


def _validate_and_lock_advance_credit(payment_entry_name, amount_to_redeem, customer, company):
	"""
	Validate and lock advance payment using SELECT FOR UPDATE.
	This prevents race conditions when multiple users try to use the same advance.

	Args:
		payment_entry_name: Payment Entry name with unallocated amount
		amount_to_redeem: Amount being allocated
		customer: Target invoice customer
		company: Target invoice company

	Raises:
		frappe.ValidationError: If insufficient unallocated amount
	"""
	from frappe.query_builder import DocType

	PaymentEntry = DocType("Payment Entry")

	# Use SELECT FOR UPDATE to lock the row
	query = (
		frappe.qb.from_(PaymentEntry)
		.select(
			PaymentEntry.name,
			PaymentEntry.unallocated_amount,
			PaymentEntry.party,
			PaymentEntry.company,
			PaymentEntry.party_type,
			PaymentEntry.payment_type,
		)
		.where((PaymentEntry.name == payment_entry_name) & (PaymentEntry.docstatus == 1))
		.for_update()
	)

	result = query.run(as_dict=True)

	if not result:
		frappe.throw(_("Payment Entry {0} not found or not submitted").format(payment_entry_name))

	if result[0].party_type != "Customer" or result[0].payment_type != "Receive":
		frappe.throw(_("Payment Entry {0} is not a valid customer advance").format(payment_entry_name))

	_validate_credit_source_ownership(
		payment_entry_name,
		result[0].party,
		result[0].company,
		customer,
		company,
	)

	available_amount = flt(result[0].unallocated_amount)

	if available_amount < amount_to_redeem:
		currency = frappe.get_cached_value("Company", company, "default_currency")
		frappe.throw(
			_("Insufficient unallocated amount in {0}. Available: {1}, Requested: {2}").format(
				payment_entry_name,
				frappe.format_value(available_amount, {"fieldtype": "Currency"}, currency=currency),
				frappe.format_value(amount_to_redeem, {"fieldtype": "Currency"}, currency=currency),
			)
		)


def _create_credit_allocation_journal_entry(invoice_doc, original_invoice_name, amount):
	"""
	Create Journal Entry to allocate credit from one invoice to another.

	GL Entries Created:
	- Debit: Original Invoice Receivable Account (reduces its outstanding)
	- Credit: New Invoice Receivable Account (reduces its outstanding)

	Args:
		invoice_doc: New Sales Invoice document
		original_invoice_name: Original invoice with credit
		amount: Amount to allocate

	Returns:
		str: Journal Entry name
	"""
	# Get original invoice
	original_invoice = frappe.get_doc("Sales Invoice", original_invoice_name)

	_validate_credit_source_ownership(
		original_invoice.name,
		original_invoice.customer,
		original_invoice.company,
		invoice_doc.customer,
		invoice_doc.company,
	)

	# Get cost center
	cost_center = invoice_doc.get("cost_center") or frappe.get_cached_value(
		"Company", invoice_doc.company, "cost_center"
	)

	# Create Journal Entry
	jv_doc = frappe.get_doc(
		{
			"doctype": "Journal Entry",
			"voucher_type": "Journal Entry",
			"posting_date": today(),
			"company": invoice_doc.company,
			"user_remark": get_credit_redeem_remark(invoice_doc.name),
		}
	)

	# Debit Entry - Original Invoice (reduces outstanding)
	debit_row = jv_doc.append("accounts", {})
	debit_row.update(
		{
			"account": original_invoice.debit_to,
			"party_type": "Customer",
			"party": invoice_doc.customer,
			"reference_type": "Sales Invoice",
			"reference_name": original_invoice.name,
			"debit_in_account_currency": amount,
			"credit_in_account_currency": 0,
			"cost_center": cost_center,
		}
	)

	# Credit Entry - New Invoice (reduces outstanding)
	credit_row = jv_doc.append("accounts", {})
	credit_row.update(
		{
			"account": invoice_doc.debit_to,
			"party_type": "Customer",
			"party": invoice_doc.customer,
			"reference_type": "Sales Invoice",
			"reference_name": invoice_doc.name,
			"debit_in_account_currency": 0,
			"credit_in_account_currency": amount,
			"cost_center": cost_center,
		}
	)

	jv_doc.flags.ignore_permissions = True
	jv_doc.save()
	jv_doc.submit()

	frappe.msgprint(_("Journal Entry {0} created for credit redemption").format(jv_doc.name), alert=True)

	return jv_doc.name


def _create_payment_entry_from_advance(invoice_doc, payment_entry_name, amount):
	"""
	Allocate existing advance Payment Entry to invoice.
	Updates the Payment Entry to add reference to the invoice.

	Args:
		invoice_doc: Sales Invoice document
		payment_entry_name: Payment Entry with unallocated amount
		amount: Amount to allocate

	Returns:
		str: Payment Entry name
	"""
	# Get payment entry
	payment_entry = frappe.get_doc("Payment Entry", payment_entry_name)

	if payment_entry.party_type != "Customer" or payment_entry.payment_type != "Receive":
		frappe.throw(_("Payment Entry {0} is not a valid customer advance").format(payment_entry_name))

	_validate_credit_source_ownership(
		payment_entry.name,
		payment_entry.party,
		payment_entry.company,
		invoice_doc.customer,
		invoice_doc.company,
	)

	# Check if already allocated
	if payment_entry.unallocated_amount < amount:
		frappe.throw(_("Payment Entry {0} has insufficient unallocated amount").format(payment_entry_name))

	# //// Neoffice — the advance is set against the SUBMITTED invoice by ERPNext's own reconciliation (the one the sale's down payment and the Payment Reconciliation tool use).
	# //// Upstream added a reference row to the submitted Payment Entry and saved it: that never reposted the ledger, so the advance was consumed on the payment while the invoice
	# //// still owed the money (the tester saw « Partly Paid » with the credit spent, voie 4, 19.11.2026, neoffice-maintenance#3138).
	invoice = frappe.get_doc("Sales Invoice", invoice_doc.name)
	invoice.append(
		"advances",
		{
			# //// Neoffice — the advance row, as the sale's down payment writes it (theme booking/deposit.py): the payment, what is left on it, what is spent
			"reference_type": "Payment Entry",
			"reference_name": payment_entry.name,
			"advance_amount": flt(payment_entry.unallocated_amount),
			"allocated_amount": amount,
			# //// Neoffice — a payment in the company's currency
			"ref_exchange_rate": 1,
		},
	)
	# //// Neoffice — links the payment to the invoice in the ledger and lowers what the invoice owes
	invoice.update_against_document_in_jv()

	frappe.msgprint(_("Payment Entry {0} allocated to invoice").format(payment_entry.name), alert=True)

	return payment_entry.name


def get_credit_redeem_remark(invoice_name):
	"""Get remark for credit redemption journal entry."""
	# //// Neoffice — the fork is sold as Neopos, so the remark carries that name. It is not
	# //// cosmetic: cancel_credit_journal_entries() below looks the Journal Entries up BY this
	# //// exact user_remark, which makes the string the key of the credit-redemption ledger
	# //// (771950bd, 2026-04-02 "rebrand: rename POS Next to Neopos").
	# //// rebrand: rename POS Next to Neopos — 771950b
	return f"Neopos credit redemption for invoice {invoice_name}"


# //// Neoffice — added. The rebrand above renamed the remark on the WRITE side only, and no
# //// patch rewrote the rows already in the ledger. Every Journal Entry posted before
# //// 2026-04-02 therefore still carries the "POS Next" wording, so a lookup on the current
# //// label alone finds nothing on an installation older than the rebrand: cancelling such an
# //// invoice left its redemption entries submitted, silently, and the original invoice kept
# //// a reduced outstanding. Lookups must accept every label the fork has ever written; only
# //// the first entry is ever written. A structural lookup (Journal Entry Account referencing
# //// the invoice) is deliberately NOT used instead: it would also match manual accounting
# //// entries this code did not create, and cancel_credit_journal_entries() cancels what it
# //// finds. The remark is what says "we wrote this one".
CREDIT_REDEEM_REMARK_PREFIXES = (
	"Neopos credit redemption for invoice",
	"POS Next credit redemption for invoice",  # pre-771950bd rows, never migrated
)


# //// Neoffice — added; see CREDIT_REDEEM_REMARK_PREFIXES above.
def get_credit_redeem_remarks(invoice_name):
	"""Every user_remark the fork has ever written for a credit redemption of this invoice.

	Returns:
		list: remarks to match a Journal Entry against, current wording first.
	"""
	return [f"{prefix} {invoice_name}" for prefix in CREDIT_REDEEM_REMARK_PREFIXES]


# //// Neoffice — `str`: a name is a text (maintenance#2296).
@frappe.whitelist()
def cancel_credit_journal_entries(invoice_name: str | None):
	"""Cancel the credit redemption entries of an invoice, for whoever may cancel it."""
	# //// Neoffice — cancelling these Journal Entries needs the right to cancel the invoice itself; the
	# //// cancel hook calls the internal function below directly, whoever cancels (an accountant on the
	# //// desk included).
	frappe.has_permission("Sales Invoice", "cancel", doc=invoice_name, throw=True)
	# //// Neoffice — and the right on the entries it cancels: a cashier cancels invoices and holds no right
	# //// on Journal Entry, and turned a settled sale into an open receivable through this door, on an
	# //// invoice of a closed shift too (maintenance#2296).
	frappe.has_permission("Journal Entry", "cancel", throw=True)
	return _cancel_credit_journal_entries(invoice_name)


# //// Neoffice — the former body of cancel_credit_journal_entries, unguarded, for the cancel hook.
def _cancel_credit_journal_entries(invoice_name):
	"""
	Cancel journal entries created for credit redemption when invoice is cancelled.

	Args:
		invoice_name: Sales Invoice name
	"""
	# //// Neoffice — was `"user_remark": get_credit_redeem_remark(invoice_name)`, i.e. the
	# //// current label only, so redemption entries written before the 2026-04-02 rebrand were
	# //// never found and never cancelled. See CREDIT_REDEEM_REMARK_PREFIXES above.
	remarks = get_credit_redeem_remarks(invoice_name)

	# Find linked journal entries
	linked_journal_entries = frappe.get_all(
		"Journal Entry",
		filters={
			"docstatus": 1,
			# //// Neoffice — was a single remark string; see CREDIT_REDEEM_REMARK_PREFIXES above.
			"user_remark": ["in", remarks],
		},
		pluck="name",
	)

	cancelled_count = 0
	not_cancelled = []  # //// Neoffice — #951
	for journal_entry_name in linked_journal_entries:
		try:
			je_doc = frappe.get_doc("Journal Entry", journal_entry_name)

			# Verify it references this invoice
			has_reference = any(
				d.reference_type == "Sales Invoice" and d.reference_name == invoice_name
				for d in je_doc.accounts
			)

			if not has_reference:
				continue

			je_doc.flags.ignore_permissions = True
			# //// Neoffice — #951. A cancel Frappe refuses (LinkExistsError) has already written docstatus 2
			# //// and run on_cancel by the time it raises; this loop carries on and the cancel of the invoice
			# //// commits, so the entry stayed half cancelled. It is put back as it was, then logged below.
			cancel_or_undo(je_doc)
			cancelled_count += 1
		except Exception:
			not_cancelled.append(journal_entry_name)  # //// Neoffice — #951
			# //// Neoffice — the two arguments were the wrong way round: frappe.log_error takes
			# //// (title, message) and truncates the title at 140 characters, so the sentence
			# //// carrying the Journal Entry name and the error was the part being cut, while
			# //// the message held the constant label. Swapped; the traceback goes in the body.
			frappe.log_error(
				"Credit Sale JE Cancellation",
				f"Failed to cancel Journal Entry {journal_entry_name} "
				f"for invoice {invoice_name}\n{frappe.get_traceback()}",
			)

	if cancelled_count > 0:
		frappe.msgprint(
			_("Cancelled {0} credit redemption journal entries").format(cancelled_count), alert=True
		)

	# //// Neoffice — #951. An entry that could not be cancelled is now left exactly as it was, still
	# //// submitted, so the customer's credit stays redeemed for an invoice that is being cancelled. The
	# //// cancel hook (sales_invoice_hooks.before_cancel) is built for this: it catches the error, logs it
	# //// and shows "Some credit journal entries may not have been cancelled, check manually" without
	# //// blocking the cancel. It never saw a failure, because this loop swallowed each one.
	if not_cancelled:
		raise frappe.ValidationError(
			f"Credit redemption Journal Entries of {invoice_name} not cancelled: {', '.join(not_cancelled)}"
		)

	return cancelled_count


@frappe.whitelist()
def get_credit_sale_summary(pos_profile):
	"""
	Get summary of credit sales for a POS Profile.

	Args:
		pos_profile: POS Profile name

	Returns:
		dict: Summary statistics
	"""
	# //// Neoffice — a till's credit sales figures: one of the till's endpoints (nothing in the app calls
	# //// it), so only the till's users may call it (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user(pos_profile)
	if not pos_profile:
		frappe.throw(_("POS Profile is required"))

	# Get credit sales (outstanding > 0)
	summary = frappe.db.sql(
		"""
		SELECT
			COUNT(*) as count,
			SUM(outstanding_amount) as total_outstanding,
			SUM(grand_total) as total_amount,
			SUM(paid_amount) as total_paid
		FROM
			`tabSales Invoice`
		WHERE
			pos_profile = %(pos_profile)s
			AND docstatus = 1
			AND is_pos = 1
			AND outstanding_amount > 0
			AND is_return = 0
	""",
		{"pos_profile": pos_profile},
		as_dict=True,
	)

	return summary[0] if summary else {"count": 0, "total_outstanding": 0, "total_amount": 0, "total_paid": 0}


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_credit_invoices(pos_profile: str | None, limit=100):
	"""
	Get list of credit sale invoices (with outstanding amount).

	Args:
		pos_profile: POS Profile name
		limit: Maximum number of invoices to return

	Returns:
		list: Credit sale invoices
	"""
	if not pos_profile:
		frappe.throw(_("POS Profile is required"))

	# Check if user has access to this POS Profile
	has_access = frappe.db.exists("POS Profile User", {"parent": pos_profile, "user": frappe.session.user})

	if not has_access and not frappe.has_permission("Sales Invoice", "read"):
		frappe.throw(_("You don't have access to this POS Profile"))
	# //// Neoffice — the till of a company the caller is bound to, if he is (maintenance#2838)
	from pos_next.api.cash_entry import require_bound_company

	require_bound_company(frappe.db.get_value("POS Profile", pos_profile, "company"))

	# Query for credit invoices
	invoices = frappe.db.sql(
		"""
		SELECT
			name,
			customer,
			customer_name,
			posting_date,
			posting_time,
			grand_total,
			paid_amount,
			outstanding_amount,
			status,
			docstatus
		FROM
			`tabSales Invoice`
		WHERE
			pos_profile = %(pos_profile)s
			AND docstatus = 1
			AND is_pos = 1
			AND outstanding_amount > 0
			AND is_return = 0
		ORDER BY
			posting_date DESC,
			posting_time DESC
		LIMIT %(limit)s
	""",
		{"pos_profile": pos_profile, "limit": limit},
		as_dict=True,
	)

	return invoices
