# //// Neoffice — added file (no upstream equivalent). What a closing takes out of each drawer of a till, in the drawer's own currency
# //// (asked on 2026-12-21, design validated on 2026-12-23). The francs were booked by the closing itself (5783eb27); the drawers are
# //// pos_next.currency_drawers, the writer of the entries pos_next.cash_movement.
"""The money taken out of the drawers of a till when it closes.

A closing says how much leaves the drawer in the company's money (`cash_withdrawal_amount`) and, on the line of a drawer kept in
another currency, how much leaves that one (`withdrawn_in_currency`). Both go to the account of the withdrawal template of the till:

    Takings on their way (debit)  150.00            /   Till (credit)          150.00
    Takings on their way (debit)   65.10            /   Drawer in euros (credit)  70.00 € for 65.10

Nobody chooses the rate of the euros: they leave for what the books say they are worth, which is what the sales wrote. Notes the books do
not know (a float nobody booked, notes counted too many) leave at the rate of the session.

A session closed alone makes its entry; the sessions closed together make a single one, with a line for each person and each drawer. It
hangs on the first of these closings (`posa_cash_movement_closing`) and each line says its own: a closing cancelled takes its lines
back, the entry being made again for the others. That entry is never cancelled apart from a closing: nothing would make it again.
"""

import frappe
from frappe import _
from frappe.utils import flt

from pos_next import cash_movement, tips_payout
from pos_next.currency_conversion import drawer_account, name_of
from pos_next.currency_drawers import CENTS, taken_out

# Between the closing a line belongs to and the name of its person, in the remark of the line
SAID = " — "
ENTRY = "Journal Entry"


def template_of(pos_profile):
	return (
		frappe.db.get_value(
			"POS Settings", {"pos_profile": pos_profile, "enabled": 1}, "closing_withdrawal_template"
		)
		or ""
	)


def offer(pos_profile, company):
	"""The withdrawal a closing of this till offers: its template, and why the till cannot book it when it cannot (a template it cannot
	book is not offered)."""
	template = template_of(pos_profile)
	problem = cash_movement.withdrawal_problem(template, pos_profile, company) if template else None
	return ("" if problem else template), problem


def require_an_offer(pos_profile, company):
	template, problem = offer(pos_profile, company)
	if not template:
		frappe.throw(
			_("No cash withdrawal at this closing: {0}").format(problem or _("Closing Withdrawal Template")),
			title=_("Cash Withdrawal"),
		)


def _takes_out(closing):
	return flt(closing.cash_withdrawal_amount) > 0 or any(map(taken_out, closing.payment_reconciliation))


# ------------------------------------------------------------------------------------------------ the closing
def prepare_closing(closing):
	"""Before a closing is submitted: no drawer gives more than was counted in it, and one kept in another currency gives nothing where the
	till has no way to book it."""
	mode, counted = tips_payout.cash_counted(closing)
	_require_counted(mode, flt(closing.cash_withdrawal_amount, CENTS), counted)
	asked = [row for row in closing.payment_reconciliation if taken_out(row)]
	for row in asked:
		_require_counted(row.mode_of_payment, taken_out(row), flt(row.closing_in_currency, CENTS))
	if asked:
		require_an_offer(closing.pos_profile, closing.company)


def _require_counted(mode, amount, counted):
	"""Refuse what a drawer cannot give: more than was counted in it, or less than nothing."""
	if not amount or 0 < amount <= counted:
		return
	frappe.throw(
		"{}: {}".format(
			mode,
			_("The amount taken out cannot be less than zero.")
			if amount < 0
			else _("Withdrawal amount cannot exceed the counted cash amount."),
		),
		title=_("Cash Withdrawal"),
	)


def at_the_closing(closing):
	"""Once a closing is submitted and its notes are converted: its entry. The sessions closed together (`open_shifts.close_open_shifts`)
	make a single one, once they are all closed."""
	if not closing.flags.closed_together:
		book([closing])


def book(closings, posting_date=None):
	"""The entry of what these closings of a till took out of their drawers, and its name; None when they took nothing."""
	closings = [closing for closing in closings if _takes_out(closing)]
	if not closings:
		return None
	first = closings[0]
	template = template_of(first.pos_profile)
	if not template:
		return None
	problem = cash_movement.withdrawal_problem(template, first.pos_profile, first.company)
	if problem:
		frappe.throw(problem, title=_("Cash Withdrawal"))
	lines = _lines_of(closings)
	return cash_movement.book(
		cash_movement.template_definition(template),
		cash_movement.till_cash_account(first.pos_profile, first.company),
		first.company,
		sum(line.amount for line in lines),
		posting_date=posting_date or first.posting_date,
		cost_center=frappe.db.get_value("POS Profile", first.pos_profile, "cost_center")
		or frappe.get_cached_value("Company", first.company, "cost_center"),
		reference=first.name,
		closing=first.name,
		lines=lines,
	)


def _lines_of(closings):
	"""What each person took out of each drawer, person by person: the amount in the company's money and, for a drawer in another
	currency, its account and the notes that left it."""
	lines, by_account = [], {}
	for closing in closings:
		who = f"{closing.name}{SAID}{name_of(closing.user)}"
		if flt(closing.cash_withdrawal_amount) > 0:
			lines.append(frappe._dict(amount=flt(closing.cash_withdrawal_amount), said=who))
		for row in closing.payment_reconciliation:
			if not taken_out(row):
				continue
			line = frappe._dict(
				drawer=drawer_account(closing.pos_profile, row.currency),
				notes=taken_out(row),
				rate=flt(row.exchange_rate),
				said=f"{who}: {taken_out(row):.2f} {row.currency}",
			)
			lines.append(line)
			by_account.setdefault(line.drawer, []).append(line)
	for account, of_the_drawer in by_account.items():
		_put_the_worth_on(account, of_the_drawer)
	if len(lines) == 1:
		# One person, one drawer: the entry says it all by itself
		lines[0].said = None
	return lines


def _put_the_worth_on(account, lines):
	"""What the notes that leave a drawer are worth, shared between the people who took them out: together they leave for what the books
	hold them at, to the centime."""
	notes = flt(sum(line.notes for line in lines), CENTS)
	left, worth = notes, _worth(account, notes, lines[-1].rate)
	for line in lines:
		line.amount = flt(worth * line.notes / left, CENTS)
		worth, left = flt(worth - line.amount, CENTS), flt(left - line.notes, CENTS)


def _worth(account, notes, rate):
	"""What these notes are worth on the books of their drawer; those the books do not know, at the rate of the session."""
	held, held_worth = (
		flt(amount, CENTS)
		for amount in frappe.db.sql(
			"""select sum(debit_in_account_currency - credit_in_account_currency), sum(debit - credit)
			from `tabGL Entry` where account = %s and is_cancelled = 0""",
			account,
		)[0]
	)
	if held <= 0 or held_worth <= 0:
		return flt(notes * rate, CENTS)
	if notes <= held:
		return flt(held_worth * notes / held, CENTS)
	return flt(held_worth + (notes - held) * rate, CENTS)


# ------------------------------------------------------------------------------------------------ a closing cancelled
def take_back(closing, cancelled):
	"""A closing cancelled: its lines of the common entry are taken back, and the entry is made again for the other closings it held.

	`cancelled` are the entries that hang on this closing and went with it; its lines may be in the one that hangs on another."""
	entries = [name for name in cancelled if frappe.db.get_value(ENTRY, name, "posa_cash_entry_template")]
	if not entries and closing.get("closing_batch") and _takes_out(closing):
		together = frappe.get_all(
			"POS Closing Shift",
			filters={"closing_batch": closing.closing_batch, "docstatus": 1, "name": ["!=", closing.name]},
			pluck="name",
		)
		entries = [
			name
			for name in frappe.get_all(
				ENTRY,
				filters={"docstatus": 1, "posa_cash_movement_closing": ["in", together or [""]]},
				pluck="name",
			)
			if closing.name in _closings_of(name)
		]
		for name in entries:
			entry = frappe.get_doc(ENTRY, name)
			entry.flags.ignore_permissions = True
			entry.flags.with_its_closing = True
			entry.cancel()
	for name in entries:
		others = [
			frappe.get_doc("POS Closing Shift", other)
			for other in _closings_of(name)
			if other != closing.name and frappe.db.get_value("POS Closing Shift", other, "docstatus") == 1
		]
		book(others, frappe.db.get_value(ENTRY, name, "posting_date"))


def refuse_apart_from_its_closings(entry, method=None):
	"""The entry of several closings is cancelled by one of them, never alone: that closing makes it again for the others. « Cancel all », on
	the form of a closing, cancelled it first, and the money of the others was gone from the books (24.12.2026)."""
	if entry.flags.with_its_closing or not entry.get("posa_cash_entry_template"):
		return
	closings = frappe.get_all(
		"POS Closing Shift",
		filters={"name": ["in", _closings_of(entry.name) or [""]], "docstatus": 1},
		pluck="name",
		order_by="name asc",
	)
	if len(closings) > 1:
		frappe.throw(
			_(
				"This entry takes the money of several closings out: {0}. Cancel one of these closings instead."
			).format(", ".join(closings)),
			title=_("Cash Withdrawal"),
		)


def _closings_of(entry):
	"""The closings whose money an entry took out, as its lines say them, in their order."""
	remarks = frappe.get_all(
		"Journal Entry Account",
		filters={"parent": entry, "parenttype": ENTRY},
		pluck="user_remark",
		order_by="idx asc",
	)
	return list(dict.fromkeys(remark.split(SAID)[0] for remark in remarks if remark and SAID in remark))
