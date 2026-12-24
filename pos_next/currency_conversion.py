# //// Neoffice — added file (no upstream equivalent). The notes of another currency a till took are converted when its session closes
# //// (asked on 2026-12-21). The payments are pos_next.currency_payments, the drawers pos_next.currency_drawers, the accounts
# //// pos_next.till_settings.currencies.
"""The notes a till took in another currency, moved into the account that is kept in that currency.

A sale stays in the company's money, and so does what it books: a payment of 20 € at 0.93 puts 18.60 on the TRANSIT account of the till.
When the session closes, one entry empties that account into the DRAWER, an account in euros:

    Drawer in euros (debit)  30.00 € for 28.10   /   Transit account (credit)  28.10

Nobody chooses a rate here. The amounts are those of the sales; the rate of the entry is the one they give, so that no difference is left
to book. What the cashier counted has no part in it: a drawer that is short is said by the closing, as for the company's own money.

The entry is made of the payments themselves, not of the closing: each one keeps the entry that converted it (`drawer_entry`), and what
has none waits for the next closing of the till. That is how a sale made offline and sent after its session closed is converted, and an
entry that was refused (a closed period, an account disabled) made later: closing the till never depends on it.

A session closed alone makes its entry; the sessions closed together make a single one, with a line for each. A closing cancelled takes
its notes back: the entry is cancelled, and made again for the other sessions it held.
"""

import frappe
from frappe import _
from frappe.utils import cint, flt

from pos_next.currency_payments import AMOUNT, CURRENCY, ENTRY
from pos_next.till_settings.currencies import RECORD

PAYMENT = "Sales Invoice Payment"
CENTS = 2


def at_the_closing(closing):
	"""Once a closing is submitted: its notes, and those that waited, become one entry. The sessions closed together
	(`open_shifts.close_open_shifts`) make theirs once they are all closed."""
	if not closing.flags.closed_together:
		convert(closing)


def convert(closing, posting_date=None):
	"""The entry of every note the closed sessions of this till took and nobody converted yet, said to be made by this closing.

	Refused, it waits: the cashier can do nothing about an account or a closed period, and the money is where the sales booked it."""
	if not frappe.get_meta(PAYMENT).has_field(ENTRY):
		# The code is updated and the site is not migrated yet
		return None
	said = len(frappe.local.message_log)
	frappe.db.savepoint("convert_the_notes")
	try:
		payments = _waiting(closing.pos_profile)
		return _book(closing, payments, posting_date or closing.posting_date) if payments else None
	except Exception:
		frappe.db.rollback(save_point="convert_the_notes")
		del frappe.local.message_log[said:]
		frappe.log_error(
			f"Till {closing.pos_profile}: notes not converted"[:140],
			f"The next closing of the till makes the entry again.\n{frappe.get_traceback()}",
		)
		return None


def take_back(closing):
	"""A closing cancelled: its notes wait again, and the other sessions of the same entry are converted again without them."""
	if not frappe.get_meta(PAYMENT).has_field(ENTRY):
		return
	entries = frappe.db.sql(
		f"""select distinct payment.{ENTRY}
		from `tab{PAYMENT}` payment join `tabSales Invoice` sale on sale.name = payment.parent
		where payment.{CURRENCY} > '' and payment.{ENTRY} > '' and sale.posa_pos_opening_shift = %s""",
		closing.pos_opening_shift,
		pluck=True,
	)
	for name in entries:
		frappe.db.set_value(
			PAYMENT, {CURRENCY: ["is", "set"], ENTRY: name}, ENTRY, None, update_modified=False
		)
		entry = frappe.get_doc("Journal Entry", name)
		entry.flags.ignore_permissions = True
		entry.flags.with_its_closing = True
		entry.cancel()
		others = _waiting(closing.pos_profile)
		if others:
			convert(frappe.get_doc("POS Closing Shift", others[-1].closing), entry.posting_date)


def refuse_apart_from_its_closing(entry, method=None):
	"""An entry that converts the notes of a closing is cancelled with it, never alone: the payments would say they are converted."""
	if entry.flags.with_its_closing or not cint(entry.multi_currency) or not entry.cheque_no:
		return
	if not frappe.db.exists("POS Closing Shift", entry.cheque_no) or not frappe.get_meta(PAYMENT).has_field(
		ENTRY
	):
		return
	if frappe.db.exists(PAYMENT, {CURRENCY: ["is", "set"], ENTRY: entry.name}):
		frappe.throw(
			_("This entry converts the notes of the closing {0}: cancel that closing instead.").format(
				entry.cheque_no
			)
		)


def _waiting(pos_profile):
	"""The payments in another currency of the closed sessions of a till that no entry converted yet, the oldest session first. They are
	held until the end of the transaction, so that two closings never convert the same one."""
	names = frappe.db.sql(
		f"""select payment.name
		from `tab{PAYMENT}` payment
		join `tabSales Invoice` sale on sale.name = payment.parent and payment.parenttype = 'Sales Invoice'
		join `tabPOS Opening Shift` session on session.name = sale.posa_pos_opening_shift
		where payment.{CURRENCY} > '' and ifnull(payment.{ENTRY}, '') = ''
			and sale.docstatus = 1 and sale.pos_profile = %s and session.pos_closing_shift > ''""",
		pos_profile,
		pluck=True,
	)
	if not names:
		return []
	return frappe.db.sql(
		f"""select payment.name, payment.account, payment.base_amount, payment.{CURRENCY} as currency, payment.{AMOUNT} as notes,
			session.pos_closing_shift as closing, session.user
		from `tab{PAYMENT}` payment
		join `tabSales Invoice` sale on sale.name = payment.parent
		join `tabPOS Opening Shift` session on session.name = sale.posa_pos_opening_shift
		where payment.name in %s and ifnull(payment.{ENTRY}, '') = ''
		order by session.period_start_date asc, session.name asc, payment.creation asc
		for update""",
		(names,),
		as_dict=True,
	)


def _book(closing, payments, posting_date):
	"""One entry for these payments, two lines for each session and currency, and its name on each payment. What its refunds gave back has
	two lines of its own: added to what the sales brought, 20 taken at 0.93 and 20 given back at 0.95 are no notes worth -0.40, at no rate."""
	lines = {}
	for payment in payments:
		line = lines.setdefault(
			(payment.closing, payment.currency, payment.account, flt(payment.notes) < 0),
			frappe._dict(user=payment.user, notes=0, worth=0),
		)
		line.notes += flt(payment.notes)
		line.worth += flt(payment.base_amount)
	cost_center = frappe.db.get_value("POS Profile", closing.pos_profile, "cost_center") or (
		frappe.get_cached_value("Company", closing.company, "cost_center")
	)
	entry = frappe.get_doc(
		{
			"doctype": "Journal Entry",
			"voucher_type": "Journal Entry",
			"multi_currency": 1,
			"company": closing.company,
			"posting_date": posting_date,
			"cheque_no": closing.name,
			"cheque_date": posting_date,
			"user_remark": _("Notes in another currency taken at {0}, moved to their drawer").format(
				closing.pos_profile
			),
		}
	)
	for (of_closing, currency, transit_account, given_back), line in lines.items():
		notes, worth = flt(line.notes, CENTS), flt(line.worth, CENTS)
		into, out_of = ("credit", "debit") if given_back else ("debit", "credit")
		said = {
			"cost_center": cost_center,
			"user_remark": f"{of_closing} — {name_of(line.user)}: {notes:.2f} {currency} = {worth:.2f}",
		}
		entry.append(
			"accounts",
			{
				"account": drawer_account(closing.pos_profile, currency),
				f"{into}_in_account_currency": abs(notes),
				"exchange_rate": worth / notes,
				**said,
			},
		)
		entry.append(
			"accounts", {"account": transit_account, f"{out_of}_in_account_currency": abs(worth), **said}
		)
	# A currency worth exactly one of the company's: ERPNext takes a rate of 1 for « none given » and reads the one of the day
	entry.flags.ignore_exchange_rate = True
	entry.flags.ignore_permissions = True
	entry.insert()
	entry.submit()
	for payment in payments:
		frappe.db.set_value(PAYMENT, payment.name, ENTRY, entry.name, update_modified=False)
	return entry.name


def drawer_account(pos_profile, currency):
	account = frappe.db.get_value(RECORD, {"pos_profile": pos_profile, "currency": currency}, "cash_account")
	if not account:
		frappe.throw(_("{0} has no account for its drawer in {1}.").format(pos_profile, currency))
	return account


def name_of(user):
	return frappe.db.get_value("User", user, "full_name") or user
