# //// Neoffice — added file (no upstream equivalent). Hands the tips out: at the closing of a session, and later for the ones that stayed
# //// to hand out (asked on 22.12.2026). Upstream has no tip concept.
"""The tips paid to the people they are for, with the cash of a till's drawer.

A tip is no takings: it waits on the tip account (2211) until somebody hands it out. The one paid in cash is in the drawer, the one paid by
card or Twint reached the bank; both are handed out in cash. A closing counts the whole drawer first, tips included, then takes them out:

    Tip account (debit)  /  the till's cash (credit)

What is paid is marked on each tip (`Distributed`, the day, whom to, the closing and the entry) and taken off what stays in the drawer.
A tip not paid keeps waiting. A closing that is cancelled gives its tips back to hand out: its entry is cancelled with it.

A tip that waits is handed out later by a `Tip Payout` (pos_next.api.tips): each person their own, or the sum shared between the people of
the house, kitchen included. Its money comes from a till session that is open (its closing counts it), from another account (the safe, the
bank), or was already given and only needs to be written down.

`cash` and `other` are the two ways a tip came in: in the drawer, or to the bank.
"""

import frappe
from frappe import _
from frappe.utils import cint, flt

from pos_next import cash_movement

CASH = "cash"
OTHER = "other"
# The order they are paid in when the drawer cannot pay both: the cash tips are in it already
WAYS = (CASH, OTHER)

COLLECTED = "Collected"
DISTRIBUTED = "Distributed"

FIELDS = ["name", "amount", "payment_method", "server", "sales_person", "employee", "common_pot"]

# How a later payout is shared (`Tip Payout.share`)
EACH_THEIR_OWN = "Each their own"
SHARED = "Shared between everybody"
# Where the money of a later payout comes from (`Tip Payout.money_from`)
FROM_TILL = "Till"
FROM_ACCOUNT = "Other account"
GIVEN = "Already given"

# What a tip says once it was handed out, emptied when it is given back
HANDED_FIELDS = ("distributed_to", "distribution_date", "paid_closing", "payout", "payout_entry")


def waiting(invoice_names, lock=False):
	"""The tips of these sales nobody was paid yet, each with the way it came in. `lock` holds them until the end of the transaction,
	so that a tip is never paid by two people at the same moment."""
	names = sorted({name for name in invoice_names if name})
	if not names or not frappe.db.table_exists("Restaurant Tip"):
		return []
	tips = frappe.db.get_values(
		"Restaurant Tip",
		{"sales_invoice": ["in", names], "status": COLLECTED},
		FIELDS,
		as_dict=True,
		for_update=lock,
		order_by="creation asc, name asc",
	)
	return with_way(tips)


def with_way(tips):
	"""These tips, each with the way it came in: in the drawer, or to the bank."""
	from pos_next.closing_figures import _cash_modes

	cash_modes = _cash_modes({tip.payment_method for tip in tips})
	for tip in tips:
		tip.way = CASH if (tip.payment_method or "") in cash_modes else OTHER
	return tips


def _amounts(tips):
	return {way: flt(sum(flt(tip.amount) for tip in tips if tip.way == way), 2) for way in WAYS}


def tip_account(pos_profile):
	"""The account the tips of a till wait on: its restaurant's, or its own for a shop till."""
	from pos_next.api.invoices import _tip_settings_of

	return _tip_settings_of(frappe._dict(pos_profile=pos_profile)).get("tip_account")


def _definition(account, cash_account, company):
	"""What the one writer of the drawer's movements books: out of the till's cash, off the tip account, with no VAT."""
	return frappe._dict(
		name=None,
		title=_("Tips handed out"),
		company=company,
		voucher_type="Journal Entry",
		totalization=cash_account,
		counterparty=account,
		counterparty_count=1,
		credit_or_debit=cash_movement.CREDIT,
		disable_calculation=1,
	)


def problem(pos_profile, company):
	"""Why this till cannot pay the tips from its drawer, in words; None when it can."""
	account = tip_account(pos_profile)
	if not account:
		return _("This till has no account for its tips.")
	cash_account = cash_movement.till_cash_account(pos_profile, company, required=False)
	if not cash_account:
		return _("The till's cash mode of payment has no account for {0}.").format(company)
	return cash_movement.definition_problem(
		_definition(account, cash_account, company), cash_account, company
	)


def offer(invoice_names, pos_profile, company):
	"""What a closing proposes to hand out: the tips of its sales that still wait, by the way they came in."""
	amounts = _amounts(waiting(invoice_names))
	return {**amounts, "problem": problem(pos_profile, company) if any(amounts.values()) else None}


def ways_covered(to_pay, cash, ways):
	"""Those of the `ways` asked that this much cash pays whole, the cash tips first: a person is handed their tips, not a part of them."""
	covered, left = [], flt(cash, 2)
	for way in WAYS:
		amount = flt(to_pay.get(way), 2)
		if way in ways and amount and amount <= left:
			covered.append(way)
			left = flt(left - amount, 2)
	return covered


def cash_counted(closing):
	"""The till's cash mode of payment, and what this closing counted in it."""
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import _get_cash_mode_of_payment

	mode = _get_cash_mode_of_payment(closing.pos_profile)
	return mode, flt(
		sum(flt(row.closing_amount) for row in closing.payment_reconciliation if row.mode_of_payment == mode),
		2,
	)


def prepare_closing(closing):
	"""Before a closing is submitted: which tips it hands out, and what stays in the drawer once they are out.

	The till only says which ways it hands out (`closing.flags.tips_out`); the tips and the amounts are read here."""
	asked = closing.flags.get("tips_out") or []
	closing.tips_paid_cash = closing.tips_paid_other = 0
	closing.flags.tips_to_pay = tips = [
		tip
		for tip in (
			waiting([row.sales_invoice for row in closing.pos_transactions], lock=True) if asked else []
		)
		if tip.way in asked
	]
	if not tips:
		return
	reason = problem(closing.pos_profile, closing.company)
	if reason:
		frappe.throw(reason, title=_("Tips handed out"))
	amounts = _amounts(tips)
	left = flt(cash_counted(closing)[1] - flt(closing.cash_withdrawal_amount) - sum(amounts.values()), 2)
	if left < 0:
		frappe.throw(
			_("The cash counted does not cover the tips and the withdrawal together."),
			title=_("Tips handed out"),
		)
	closing.tips_paid_cash = amounts[CASH]
	closing.tips_paid_other = amounts[OTHER]
	closing.cash_remaining_balance = left


def pay_at_closing(closing):
	"""Once a closing is submitted: the entry of the tips it hands out, and the mark on each of them."""
	tips = closing.flags.get("tips_to_pay")
	if not tips:
		return
	cash_account = cash_movement.till_cash_account(closing.pos_profile, closing.company)
	entry = cash_movement.book(
		_definition(tip_account(closing.pos_profile), cash_account, closing.company),
		cash_account,
		closing.company,
		sum(flt(tip.amount) for tip in tips),
		posting_date=closing.posting_date,
		cost_center=frappe.db.get_value("POS Profile", closing.pos_profile, "cost_center")
		or frappe.get_cached_value("Company", closing.company, "cost_center"),
		reference=closing.name,
		note=_people_of(tips),
		closing=closing.name,
	)
	for tip in tips:
		_mark(tip, closing.posting_date, employee_of(tip), entry.name, paid_closing=closing.name)


def give_back(closing):
	"""A closing cancelled: its tips wait again. Its entry is cancelled with the closing's others (`_cancel_withdrawal_journal_entry`)."""
	if not (flt(closing.get("tips_paid_cash")) or flt(closing.get("tips_paid_other"))):
		return
	_wait_again({"paid_closing": closing.name})


def _mark(tip, day, employee, entry, **paid_by):
	"""A tip is handed out: the day, whom to, the entry that paid it (none when the money was given before) and what paid it."""
	frappe.db.set_value(
		"Restaurant Tip",
		tip.name,
		{
			"status": DISTRIBUTED,
			"distributed_to": employee,
			"distribution_date": day,
			"payout_entry": entry,
			**paid_by,
		},
	)


def _wait_again(paid_by):
	"""The tips one closing or one payout had handed out wait again."""
	for name in frappe.get_all("Restaurant Tip", filters=paid_by, pluck="name"):
		frappe.db.set_value("Restaurant Tip", name, {"status": COLLECTED, **dict.fromkeys(HANDED_FIELDS)})


# ------------------------------------------------------------------------------------------------ the payout made after the closing
def share_out(total, parts):
	"""A sum shared between people who have so many parts each, in amounts that can be given in coins (5 centimes) and add up to the sum:
	872.00 between six is 145.35 four times and 145.30 twice. What a coin cannot pay (a cent or two) goes to the first."""
	cents = cint(flt(total, 2) * 100 + 0.5)
	parts = [max(0.0, flt(part)) for part in parts]
	whole = sum(parts)
	if not whole:
		return [0.0 for _part in parts]
	coins, rest = divmod(cents, 5)
	exact = [coins * part / whole for part in parts]
	given = [int(share + 1e-9) for share in exact]
	by_need = sorted(range(len(parts)), key=lambda index: (given[index] - exact[index], index))
	for index in by_need[: coins - sum(given)]:
		given[index] += 1
	amounts = [coin * 5 for coin in given]
	first = next(index for index, part in enumerate(parts) if part)
	amounts[first] += rest
	return [flt(amount / 100, 2) for amount in amounts]


def pay(payout):
	"""Once a payout is submitted: its entries, one per tip account, and the mark on each of its tips."""
	by_account = {}
	for tip in payout.flags.tips:
		by_account.setdefault(tip.tip_account if payout.money_from != GIVEN else None, []).append(tip)
	employees = {person.person_name: person.employee for person in payout.people}
	for account, tips in by_account.items():
		entry = _entry_of(payout, account, sum(flt(tip.amount) for tip in tips)) if account else None
		if entry and not payout.journal_entry:
			payout.db_set("journal_entry", entry)
		for tip in tips:
			# Shared between everybody, a tip is nobody's in particular: the payout says who received what
			employee = employees.get(tip.who) if payout.share != SHARED else None
			_mark(tip, payout.posting_date, employee, entry, payout=payout.name)


def _entry_of(payout, account, amount):
	"""The entry of the tips that waited on one account: off it, out of the drawer or out of the account named."""
	said = ", ".join(f"{person.person_name} {flt(person.amount):.2f}" for person in payout.people)
	if payout.money_from == FROM_TILL:
		shift = frappe.db.get_value("POS Opening Shift", payout.opening_shift, ["pos_profile"], as_dict=True)
		return cash_movement.book(
			_definition(account, payout.account, payout.company),
			payout.account,
			payout.company,
			amount,
			posting_date=payout.posting_date,
			cost_center=frappe.db.get_value("POS Profile", shift.pos_profile, "cost_center")
			or frappe.get_cached_value("Company", payout.company, "cost_center"),
			reference=payout.name,
			note=said,
			shift=payout.opening_shift,
		).name
	cost_center = frappe.get_cached_value("Company", payout.company, "cost_center")
	entry = frappe.get_doc(
		{
			"doctype": "Journal Entry",
			"voucher_type": "Journal Entry",
			"company": payout.company,
			"posting_date": payout.posting_date,
			"cheque_no": payout.name,
			"cheque_date": payout.posting_date,
			"user_remark": f"{_('Tips handed out')} — {said}",
			"accounts": [
				{"account": account, "debit_in_account_currency": amount, "cost_center": cost_center},
				{"account": payout.account, "credit_in_account_currency": amount, "cost_center": cost_center},
			],
		}
	)
	# The right that counts is the one to hand the tips out, asked by pos_next.api.tips
	entry.flags.ignore_permissions = True
	entry.insert()
	entry.submit()
	return entry.name


def refuse_a_closed_session(payout):
	"""A payout taken out of a session's drawer is in the count of its closing: once that session is closed, it stays."""
	if payout.money_from != FROM_TILL:
		return
	closing = frappe.db.get_value("POS Opening Shift", payout.opening_shift, "pos_closing_shift")
	if closing:
		frappe.throw(
			_("The till counted this payout in the closing {0}: it can no longer be cancelled.").format(
				closing
			),
			title=_("Tips handed out"),
		)


def take_back(payout):
	"""A payout cancelled: its entries are cancelled with it, and its tips wait again."""
	entries = frappe.get_all(
		"Restaurant Tip", filters={"payout": payout.name, "payout_entry": ["is", "set"]}, pluck="payout_entry"
	)
	_wait_again({"payout": payout.name})
	for name in sorted(set(entries)):
		entry = frappe.get_doc("Journal Entry", name)
		if entry.docstatus == 1:
			entry.flags.ignore_permissions = True
			entry.flags.ignore_links = True
			entry.cancel()


def employee_of(tip):
	"""The employee a tip is handed to; none for the common pot, nor for a user who is no employee."""
	if cint(tip.common_pot):
		return None
	return tip.employee or (tip.server and frappe.db.get_value("Employee", {"user_id": tip.server})) or None


def _people_of(tips):
	"""Who was paid and how much, for the remark of the entry."""
	from pos_next.closing_figures import _who

	paid = {}
	for tip in tips:
		who = _who(tip)
		paid[who] = flt(paid.get(who, 0) + flt(tip.amount), 2)
	return ", ".join(f"{who} {amount:.2f}".strip() for who, amount in paid.items())
