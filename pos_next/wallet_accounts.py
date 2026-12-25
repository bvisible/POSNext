# //// Neoffice — added file (no upstream equivalent).
"""A wallet is paid out of the account it is kept on (25.12.2026).

The balance of a wallet is what the ledger says of its customer on the account of the wallet; what is paid with it is taken out of the
account of the mode of payment. On two accounts the balance never goes down and the same money pays for ever: 50.00 spent, 50.00 still
offered. Upstream compares the two nowhere. They are compared where they are set (the mode of payment, the till), and when a sale is paid,
for what was set before.

A till that names no account keeps the wallets of its customers on the one of the mode of payment; a wallet made before that mode, on the
debtors' account when nothing was set, goes there with its first money.
Remove if upstream takes the payment out of the account of the wallet.
"""

import frappe
from frappe import _
from frappe.utils import cint, flt


def modes_of(company, till=None):
	"""The wallet modes of payment of a company, or of one of its tills: {name: the account it takes the money from}, the oldest first"""
	if not frappe.get_meta("Mode of Payment").has_field("is_wallet_payment"):
		return {}
	wanted = {"is_wallet_payment": 1, "enabled": 1}
	if till:
		taken = frappe.get_all(
			"POS Payment Method", {"parent": till, "parenttype": "POS Profile"}, pluck="mode_of_payment"
		)
		wanted["name"] = ["in", taken or [""]]
	modes = frappe.get_all("Mode of Payment", wanted, pluck="name", order_by="creation asc")
	accounts = {
		row.parent: row.default_account
		for row in frappe.get_all(
			"Mode of Payment Account",
			{"parent": ["in", modes or [""]], "company": company, "default_account": ["is", "set"]},
			["parent", "default_account"],
		)
	}
	return {mode: accounts[mode] for mode in modes if mode in accounts}


def _named_by_the_till(till):
	"""The account a till keeps its wallets on, if it names one"""
	settings = frappe.db.get_value(
		"POS Settings", {"pos_profile": till}, ["enable_loyalty_program", "wallet_account"], as_dict=True
	)
	return settings and cint(settings.enable_loyalty_program) and settings.wallet_account


def _refuse_the_till_and_the_mode(till, kept_on, mode, account):
	till, kept_on, mode, account = (frappe.bold(name) for name in (till, kept_on, mode, account))
	frappe.throw(
		_(
			"The till {0} keeps the wallets of its customers on {1}, and {2} would take the money from {3}: what is paid would never leave the wallet. Set {2} on {1}, or first empty the field « Wallet account » of that till, and its wallets will follow {2}."
		).format(till, kept_on, mode, account),
		title=_("Wallet account"),
	)


def check_mode_of_payment(doc, method=None):
	"""Hook: validate on Mode of Payment"""
	if not cint(doc.get("is_wallet_payment")) or not cint(doc.enabled):
		return
	tills = frappe.get_all(
		"POS Payment Method", {"mode_of_payment": doc.name, "parenttype": "POS Profile"}, pluck="parent"
	)
	for row in doc.accounts:
		if not row.default_account:
			continue
		for till in frappe.get_all(
			"POS Profile",
			{"name": ["in", tills or [""]], "company": row.company, "disabled": 0},
			pluck="name",
		):
			kept_on = _named_by_the_till(till)
			if kept_on and kept_on != row.default_account:
				_refuse_the_till_and_the_mode(till, kept_on, doc.name, row.default_account)

		others = {mode: account for mode, account in modes_of(row.company).items() if mode != doc.name}
		used = _account_of_a_used_wallet(row.company, {row.default_account, *others.values()})
		if used:
			frappe.throw(
				_(
					"Wallets of {0} already hold money on {1}, and {2} would take it from {3}: what is paid would never leave the wallet. Set {2} on {1}."
				).format(
					frappe.bold(row.company),
					frappe.bold(used),
					frappe.bold(doc.name),
					frappe.bold(row.default_account),
				),
				title=_("Wallet account"),
			)


def _account_of_a_used_wallet(company, besides):
	wallet, used = frappe.qb.DocType("Wallet"), frappe.qb.DocType("Wallet Transaction")
	found = (
		frappe.qb.from_(wallet)
		.join(used)
		.on((used.wallet == wallet.name) & (used.docstatus == 1))
		.select(wallet.account)
		.where((wallet.company == company) & wallet.account.notin(list(besides)))
		.limit(1)
	).run()
	return found[0][0] if found else None


def check_profile(doc, method=None):
	"""Hook: validate on POS Profile. Only for a wallet mode added here: a till set wrong before keeps its other settings open. A new till has no settings yet."""
	before = doc.get_doc_before_save()
	if not before:
		return
	had = {row.mode_of_payment for row in before.payments}
	added = {row.mode_of_payment for row in doc.payments} - had
	kept_on = added and _named_by_the_till(doc.name)
	if not kept_on:
		return
	for mode, account in modes_of(doc.company).items():
		if mode in added and account != kept_on:
			_refuse_the_till_and_the_mode(doc.name, kept_on, mode, account)


def check_till(doc, method=None):
	"""Hook: validate on POS Settings. Only when the account is touched, see check_profile; the settings made with a till are often a copy, and are not held."""
	if doc.is_new() or not cint(doc.enable_loyalty_program) or not doc.wallet_account:
		return
	if not doc.has_value_changed("wallet_account") and not doc.has_value_changed("enable_loyalty_program"):
		return
	company = frappe.db.get_value("POS Profile", doc.pos_profile, "company")
	for mode, account in modes_of(company, till=doc.pos_profile).items():
		if account != doc.wallet_account:
			frappe.throw(
				_(
					"The mode of payment {0} takes the money of the wallets from {1}: wallets kept on {2} would never go down. Choose {1} here, or leave the field empty."
				).format(frappe.bold(mode), frappe.bold(account), frappe.bold(doc.wallet_account)),
				title=_("Wallet account"),
			)


def bring_an_unused_wallet(doc, method=None):
	"""Hook: before_submit on Wallet Transaction. The first money of a wallet goes to the account a wallet mode of payment takes it from"""
	if doc.transaction_type == "Debit" or frappe.db.exists(
		"Wallet Transaction", {"wallet": doc.wallet, "docstatus": 1}
	):
		return
	wallet = frappe.db.get_value("Wallet", doc.wallet, ["company", "account"], as_dict=True)
	accounts = list(modes_of(wallet.company).values())
	if accounts and wallet.account not in accounts:
		frappe.db.set_value("Wallet", doc.wallet, "account", accounts[0])


def check_payment(invoice):
	"""Refuse to pay a sale with a wallet out of another account than its own"""
	from pos_next.api.utilities import is_wallet_payment_mode
	from pos_next.integrations.registry import is_external_loyalty_mode

	# A return gives back to the account the sale was paid from
	if cint(invoice.is_return):
		return
	paid = [
		row for row in invoice.payments if flt(row.amount) and is_wallet_payment_mode(row.mode_of_payment)
	]
	if not paid or is_external_loyalty_mode(invoice.pos_profile):
		return
	kept_on = frappe.db.get_value(
		"Wallet", {"customer": invoice.customer, "company": invoice.company, "status": "Active"}, "account"
	)
	for row in paid:
		if kept_on and row.account != kept_on:
			frappe.throw(
				_(
					"{0} takes the money from {1}, and the wallet of {2} is kept on {3}: the balance would never go down. Choose another payment for this sale; at the office, the mode of payment and the wallets must be set on one account."
				).format(
					frappe.bold(row.mode_of_payment),
					frappe.bold(row.account),
					frappe.bold(invoice.customer),
					frappe.bold(kept_on),
				),
				title=_("Wallet account"),
			)
