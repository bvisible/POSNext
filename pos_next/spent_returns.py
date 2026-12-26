# //// Neoffice — added file (no upstream equivalent).
"""A return whose money is spent is not cancelled (26.12.2026, asked by the product owner).

A return « on account » leaves its money with the customer: in her wallet, or as a credit open in the ledger. Cancelled once she had spent
it, it left her owing that money and nothing said so: a wallet below zero, which the till shows as 0.00, or a debt on a sale she had paid.
The cancel is refused, with the amount and what it paid. Upstream looks at neither.

A credit counts as spent when the till spent it (credit_sales). The entry the office makes with ERPNext's payment reconciliation is left to
ERPNext, which cancels it with the return: the invoice it paid is due again, and says so.

The money may be spent at the very moment the return is cancelled. The second of the two waits for the first and reads what it wrote, which
takes a locking read: a plain one shows the ledger as it was when the request began. The till already locks a credit it spends; a wallet it
did not, so a sale paid from a wallet is read again once written.
Remove if upstream refuses it.
"""

import frappe
from frappe import _
from frappe.utils import cint, flt

from pos_next.api.credit_sales import CREDIT_REDEEM_REMARK_PREFIXES
from pos_next.api.utilities import is_wallet_payment_mode
from pos_next.integrations.registry import is_external_loyalty_mode
from pos_next.pos_next.doctype.wallet_transaction.wallet_transaction import written_by_return


def refuse_out_of_the_wallet(doc, method=None):
	"""Hook: before_cancel on Wallet Transaction, and on Sales Invoice: a return pays the wallet back by a transaction, or itself when its sale was paid from it"""
	if doc.doctype == "Sales Invoice":
		return_invoice, currency = doc.name, doc.company_currency
		put_in = _through_the_wallet(doc, -1) if cint(doc.is_return) else {}
		# « Cancel All » on the sale it comes from takes the return before its transaction: Frappe would only say that the two are linked
		for account, amount in _written_in_the_wallet(_transactions_of(doc), doc.customer).items():
			put_in[account] = flt(put_in.get(account, 0) + amount, 2)
	else:
		return_invoice = doc.reference_name
		currency = frappe.get_cached_value("Company", doc.company, "default_currency")
		put_in = _written_in_the_wallet([doc.name], doc.customer) if doc.credits_a_return() else {}

	for account, given in put_in.items():
		# The money of a wallet is one: what else is in it may cover what was spent
		rows = _wallet_rows(account, doc.customer)
		spent = flt(given - max(_left(rows), 0), 2)
		if spent <= 0:
			continue
		paid, covered = [], 0
		for row in rows:
			if covered >= spent:
				break
			if flt(row.debit) > 0:
				paid.append(row.voucher_no)
				covered = flt(covered + row.debit, 2)
		_refuse(return_invoice, given, spent, currency, paid)


def _transactions_of(invoice):
	"""What put the money of this return in the wallet: gone when the desk cancels the return itself, which takes them first"""
	if not cint(invoice.is_return):
		return []
	return frappe.get_all(
		"Wallet Transaction",
		{
			"reference_doctype": "Sales Invoice",
			"reference_name": invoice.name,
			"transaction_type": "Credit",
			"source_type": "Refund",
			"docstatus": 1,
		},
		pluck="name",
	)


def _written_in_the_wallet(transactions, customer):
	"""By account. Nothing for a transaction broken half way, which the return cancels and writes again (credit_return_to_wallet)"""
	if not transactions:
		return {}
	rows = frappe.get_all(
		"GL Entry",
		{
			"voucher_type": "Wallet Transaction",
			"voucher_no": ["in", transactions],
			"party_type": "Customer",
			"party": customer,
			"is_cancelled": 0,
			"credit": [">", 0],
		},
		["account", "credit"],
	)
	written = {}
	for row in rows:
		written[row.account] = flt(written.get(row.account, 0) + row.credit, 2)
	return written


def _through_the_wallet(invoice, sign):
	"""By account, what a sale of the till took from the wallet (1) or a return gave back to it (-1)"""
	moved = {}
	if not cint(invoice.is_pos) or is_external_loyalty_mode(invoice.pos_profile):
		return moved
	for row in invoice.payments:
		amount = sign * flt(row.base_amount or row.amount)
		if amount > 0 and is_wallet_payment_mode(row.mode_of_payment):
			moved[row.account] = moved.get(row.account, 0) + amount
	return moved


def refuse_what_left_the_wallet_meanwhile(doc, method=None):
	"""Hook: on_submit on Sales Invoice, the last one. The balance was checked before the sale waited for whoever took the same money out"""
	if cint(doc.is_return):
		return
	for account, amount in _through_the_wallet(doc, 1).items():
		left = flt(_left(_wallet_rows(account, doc.customer)), 2)
		if left < 0:
			frappe.throw(
				_("Insufficient wallet balance. Available: {0}, Requested: {1}").format(
					frappe.format_value(max(left + amount, 0), {"fieldtype": "Currency"}),
					frappe.format_value(amount, {"fieldtype": "Currency"}),
				),
				title=_("Wallet Balance Error"),
			)


def refuse_out_of_the_credit(doc, method=None):
	"""Hook: before_cancel on Sales Invoice. The credit of a return is open on the sale it comes from, or on itself"""
	if not doc.is_return:
		return
	written = written_by_return(doc.name, doc.customer)
	if not written:
		return
	holder = written[0].against_voucher_no
	given = -sum(flt(row.amount_in_account_currency) for row in written)

	# The row a till locks to spend this credit: from here on, what is read is what it left
	open_there = frappe.db.get_value("Sales Invoice", holder, "outstanding_amount", for_update=True)
	rows = frappe.db.sql(
		"""
		select account.debit_in_account_currency as amount, entry.user_remark as remark
		from `tabJournal Entry Account` account
		inner join `tabJournal Entry` entry on entry.name = account.parent
		where account.reference_type = 'Sales Invoice' and account.reference_name = %s
			and account.docstatus = 1 and account.debit_in_account_currency > 0
		lock in share mode
		""",
		holder,
		as_dict=True,
	)
	paid = {}
	for row in rows:
		sale = _paid_at_the_till(row.remark or "")
		if sale:
			paid[sale] = paid.get(sale, 0) + flt(row.amount)
	# What would be owed there without the return: some of it may be the credit of another return, or what she had not paid
	owed = flt(open_there) + given
	spent = flt(min(sum(paid.values()), owed, given), doc.precision("outstanding_amount"))
	if spent > 0:
		_refuse(doc.name, given, spent, written[0].account_currency, sorted(paid))


def _wallet_rows(account, customer):
	"""Her rows on the account of the wallet, the latest first: waits for a sale or a cancel being written, and lets none in until this one is"""
	return frappe.db.sql(
		"""
		select voucher_no, debit, credit
		from `tabGL Entry`
		where party_type = 'Customer' and party = %s and account = %s and is_cancelled = 0
		order by creation desc
		lock in share mode
		""",
		(customer, account),
		as_dict=True,
	)


def _left(rows):
	return sum(flt(row.credit) - flt(row.debit) for row in rows)


def _paid_at_the_till(remark):
	"""The sale an entry of the till paid with a credit, None for an entry of the office"""
	for prefix in CREDIT_REDEEM_REMARK_PREFIXES:
		if remark.startswith(prefix):
			return remark.removeprefix(prefix).strip()
	return None


def _refuse(return_invoice, given, spent, currency, paid):
	given, spent = (
		frappe.bold(frappe.format_value(amount, {"fieldtype": "Currency"}, currency=currency))
		for amount in (given, spent)
	)
	frappe.throw(
		_(
			"The return {0} gave back {1}, and {2} of it is already spent, by {3}. Once it is cancelled, the customer would owe that amount, and nothing would say so. First cancel what was paid with it, or enter a new sale of what was brought back."
		).format(frappe.bold(return_invoice), given, spent, frappe.bold(", ".join(paid))),
		title=_("Return already spent"),
	)
