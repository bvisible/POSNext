# //// Neoffice — added file (no upstream equivalent). Two customers merged into one keep one wallet (25.12.2026).
"""Nearly every customer is given a wallet at birth, and a customer has one wallet at most in a company (the database holds it: `on_doctype_update` of
wallet.py). Frappe's merge writes the customer who stays on every link to the one who goes, so two customers with a wallet each in the same
company ended in « Duplicate entry » and could never be merged. A wallet of a company where the one who stays has none just follows its customer.

The money is not in the wallet. It is worth what the ledger holds for its customer on its account, and Frappe's merge gives the ledger rows of
the one who goes to the one who stays. On the same account the two amounts therefore add up by themselves, and nothing is ever booked here.
What is left is to keep one wallet per company:

- `set_wallet_aside` (before_rename) refuses if it must, and takes the wallet of the one who goes out of Frappe's way;
- `join_wallets` (after_rename) hands its transactions over to the one that stays, deletes it and reads the balance again.

Nothing is deleted before the merge is really made: the desk leaves a merge to a job, but first runs before_rename and rolls back to a savepoint
what it wrote.
"""

import frappe
from frappe import _
from frappe.model.rename_doc import rename_doc
from frappe.query_builder.functions import Sum
from frappe.utils import flt

from pos_next.pos_next.doctype.wallet.wallet import get_pending_wallet_payments

NOTHING = 0.005


def set_wallet_aside(doc, method=None, old=None, new=None, merge=False):
	"""`before_rename` of Customer."""
	if not merge or old == new:
		return
	stay = {wallet.company: wallet for wallet in _wallets_of(new)}
	pairs = [(going, stay[going.company]) for going in _wallets_of(old) if going.company in stay]
	for going, kept in pairs:
		_refuse_two_accounts(going, kept)
	for going, kept in pairs:
		_keep_on_hold(going, kept)
		frappe.db.set_value("Wallet", going.name, "customer", None, update_modified=False)
	# Frappe hands `_local` over to the document `after_rename` receives
	doc._local = frappe._dict(
		getattr(doc, "_local", None) or {},
		wallets_set_aside=[(going.name, kept.name) for going, kept in pairs],
	)


def join_wallets(doc, method=None, old=None, new=None, merge=False):
	"""`after_rename` of Customer: the ledger names the customer who stays by now."""
	if not merge:
		return
	for going, kept in (getattr(doc, "_local", None) or {}).get("wallets_set_aside") or []:
		# Whoever merges two customers has no right on their wallets, nor needs one
		rename_doc(
			"Wallet",
			going,
			kept,
			merge=True,
			ignore_permissions=True,
			show_alert=False,
			rebuild_search=False,
		)

	# `Wallet.update_balance` asks for a right on the account and on the customer, and reads 0 when no fiscal year is open
	for wallet in _wallets_of(new):
		held = _held(new, wallet.account, lock=False)
		waiting = get_pending_wallet_payments(new, company=wallet.company)
		frappe.db.set_value(
			"Wallet",
			wallet.name,
			{"current_balance": held, "available_balance": max(held - waiting, 0)},
			update_modified=False,
		)


def _wallets_of(customer):
	return frappe.db.get_values(
		"Wallet",
		{"customer": customer},
		["name", "customer", "company", "account", "status"],
		as_dict=True,
		for_update=True,
		order_by="name",
	)


def _refuse_two_accounts(going, kept):
	"""The wallet that stays never changes account: the till takes what is paid from one account, and money read on another one would be spent
	for ever. So a wallet on another account only goes if it was never used and brings nothing to the one that stays, neither its own money
	nor an invoice or a deposit of its customer."""
	if going.account == kept.account:
		return
	if (
		frappe.db.exists("Wallet Transaction", {"wallet": going.name, "docstatus": 1})
		or _held(going.customer, going.account) > NOTHING
		or abs(_held(going.customer, kept.account)) > NOTHING
	):
		frappe.throw(
			_(
				"The wallet of {0} is on the account {1} and the wallet of {2} on the account {3}. Merged now, an amount could be lost or counted twice. An accountant first brings both wallets to the account the till uses for them, and moves only the money of the wallets, not a deposit nor an invoice. Then merge again."
			).format(going.customer, going.account, kept.customer, kept.account),
			title=_("Two wallets on two accounts"),
		)


def _keep_on_hold(going, kept):
	"""An amount put on hold is never released by a merge: joined by one that is not, both are on hold, and it is said."""
	same_status = (going.status == "Active") == (kept.status == "Active")
	if same_status or _held(going.customer, going.account) <= NOTHING:
		return
	frappe.db.set_value("Wallet", kept.name, "status", "Inactive")
	frappe.msgprint(
		_(
			"One of the two wallets was on hold: the wallet of {0}, with the money of both, is inactive."
		).format(kept.customer)
	)


def _held(customer, account, lock=True) -> float:
	"""What the ledger holds for the customer on the account. What decides of a merge is read with a lock, so that a merge that waited for
	another one sees what it moved; what is only shown is not, for a sale being paid would wait for it."""
	gle = frappe.qb.DocType("GL Entry")
	rows = (
		frappe.qb.from_(gle)
		.select(Sum(gle.credit_in_account_currency), Sum(gle.debit_in_account_currency))
		.where((gle.party_type == "Customer") & (gle.party == customer))
		.where((gle.account == account) & (gle.is_cancelled == 0))
	)
	credit, debit = (rows.for_update() if lock else rows).run()[0]
	return flt(credit) - flt(debit)
