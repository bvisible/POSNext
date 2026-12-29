# //// Neoffice — added file (no upstream equivalent). The main till (14.12.2026): a till manager sees every open shift
# //// of a till at once, person by person (what each sold, the tips, the amounts expected per payment mode), and closes
# //// them all in one go, each shift closing under its own cashier's name, the way the cashier's own closing dialog
# //// would close it. Upstream knows only a cashier closing their own shift.
import json
import re
from collections import Counter
from contextlib import contextmanager

import frappe
from frappe import _
from frappe.utils import cint, flt, format_datetime, formatdate, get_datetime, get_fullname, now_datetime

from pos_next import cash_gap, cash_withdrawal, currency_conversion, currency_drawers, reopening, tips_payout
from pos_next.api import closing_sheet, eod_report
from pos_next.api.eod_report import (
	_figure,
	_rates_so_far,
	_the_shift_so_far,
	has_another_currency,
	is_all_counted,
	is_counted,
	rows_of_a_payment,
	rows_of_the_cash_taken_out,
)
from pos_next.cash_movement import CashMovementsChanged
from pos_next.closing_figures import tips_paid
from pos_next.currency_payments import that_is_in
from pos_next.db_errors import ER_CHECKREAD, ER_LOCK_DEADLOCK, errno_of
from pos_next.pos_next.report.neopos_register.cash_report import money


def _require_till_manager(pos_profile):
	"""The whole till's money is a till manager's: a cashier sees and closes their own shift only. A manager of THIS till: he was
	asked nothing of it until 26.12.2026, and read the names and the figures of another company's."""
	from pos_next.api.cash_entry import is_till_manager, require_system_user, require_till_access

	require_system_user()
	if not is_till_manager():
		frappe.throw(
			_("Only a till manager may see and close all the sessions of a till."), frappe.PermissionError
		)
	require_till_access(pos_profile)


def _open_shift_names(pos_profile):
	"""The shifts of this till that are open now, the oldest first."""
	if not isinstance(pos_profile, str) or not frappe.db.exists("POS Profile", pos_profile):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	return frappe.get_all(
		"POS Opening Shift",
		filters=_open_shift_filters(pos_profile),
		order_by="period_start_date asc, creation asc",
		pluck="name",
	)


def _open_shift_filters(pos_profile):
	"""What makes a shift open now: submitted, not closed, no closing document."""
	return {
		"pos_profile": pos_profile,
		"docstatus": 1,
		"status": "Open",
		"pos_closing_shift": ["is", "not set"],
	}


@frappe.whitelist()
def get_open_shifts_roster(pos_profile: str):
	"""Who has a session open on this till, and which: no figures (18.12.2026).

	The closing dialog names them at its top, so that a till manager sees before counting that closing only their own
	session leaves the others open. The figures of each session are `get_open_shifts_recap`, read once they are wanted.
	"""
	_require_till_manager(pos_profile)
	rows = frappe.get_all(
		"POS Opening Shift",
		filters=_open_shift_filters(pos_profile),
		fields=["name", "user"],
		order_by="period_start_date asc, creation asc",
	)
	return [{"opening_shift": row.name, "user": row.user, "full_name": _full_name(row.user)} for row in rows]


def _full_name(user):
	return frappe.db.get_value("User", user, "full_name") or user


def _the_shift_in_figures(opening_shift):
	"""One open shift as the main till's list shows it: its cashier, what was sold, the tips and what each mode should hold."""
	from pos_next.closing_figures import get_closing_figures

	doc = _the_shift_so_far(opening_shift)
	figures = get_closing_figures(doc)
	return {
		"opening_shift": opening_shift,
		"user": doc.user,
		"full_name": _full_name(doc.user),
		"started": str(doc.period_start_date),
		"invoices": len(doc.get("pos_transactions") or []),
		# The sales the average ticket is taken on (returns left out)
		"tickets": cint(figures.tickets),
		"grand_total": flt(doc.grand_total),
		"net_total": flt(doc.net_total),
		"tips_total": flt(figures.tips_total),
		"tips_in_cash": flt(figures.tips_in_cash),
		"average_ticket": flt(figures.average_ticket),
		# The tips nobody was paid yet, by the way they came in: the closing proposes to hand them out (22.12.2026)
		"tips_to_pay": tips_payout.offer(
			[row.sales_invoice for row in doc.get("pos_transactions") or []], doc.pos_profile, doc.company
		),
		# A bill printed and not paid yet is submitted by the closing; a draft never printed stays where it is.
		"waiting_bills": cint(doc.flags.get("waiting_bills")),
		"open_drafts": frappe.db.count(
			"Sales Invoice", {"posa_pos_opening_shift": opening_shift, "docstatus": 0, "posa_is_printed": 0}
		),
		"payments": [
			{
				"mode_of_payment": row.mode_of_payment,
				"opening_amount": flt(row.opening_amount),
				"expected_amount": flt(row.expected_amount),
				**currency_drawers.said_in_currency(row),
				# The tips the expected amount holds (22.12.2026)
				"tips_amount": flt(figures.tips_by_mode.get(row.mode_of_payment)),
			}
			for row in doc.get("payment_reconciliation") or []
		],
		"company_currency": _home(doc.company),
		# What was collected in taxes, one line per account and rate, as the closing of this session lists it
		"taxes": [
			{"account_head": row.account_head, "rate": flt(row.rate), "amount": flt(row.amount)}
			for row in doc.get("taxes") or []
		],
	}


def _home(company):
	return (company and frappe.get_cached_value("Company", company, "default_currency")) or ""


def _taxes_of(rows):
	"""The taxes of every session added up the way one closing adds its own: one line per account and rate."""
	by_line = {}
	for row in rows:
		for tax in row["taxes"]:
			key = (tax["account_head"], tax["rate"])
			by_line[key] = by_line.get(key, 0) + tax["amount"]
	return [
		{"account_head": account, "rate": rate, "amount": flt(amount, 2)}
		for (account, rate), amount in by_line.items()
	]


def _company_of(pos_profile, names):
	return (names and frappe.db.get_value("POS Opening Shift", names[0], "company")) or frappe.db.get_value(
		"POS Profile", pos_profile, "company"
	)


def _recap_line(row):
	"""One shift, as the figures of _the_shift_in_figures, in the shape the recap table takes."""
	return {
		"name": row["full_name"] or row["user"],
		"tickets": row["tickets"],
		"grand_total": row["grand_total"],
		"tips_total": row["tips_total"],
		"tips_in_cash": row["tips_in_cash"],
		"average_ticket": row["average_ticket"],
		"payments": row["payments"],
		"closed": False,
	}


@frappe.whitelist()
def get_shift_recap_table(opening_shift: str):
	"""The recap table of ONE open shift (20.12.2026): the same row, with the same columns, as the main till's table, for a closing of
	a single session. The access is the shift's own (a cashier reads theirs, a till manager any), and a till that hides the expected
	amounts gives it to a till manager only, as the X ticket does (_the_shift_so_far refuses anyone else)."""
	figures = _the_shift_in_figures(opening_shift)
	return recap_table([_recap_line(figures)], is_x=True, home=figures["company_currency"])


@frappe.whitelist()
def get_open_shifts_recap(pos_profile: str):
	"""Every open shift of a till, person by person, with the totals of the whole till (a till manager's view)."""
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import (
		_get_cash_mode_of_payment,
		name_the_taxes,
	)

	_require_till_manager(pos_profile)
	names = _open_shift_names(pos_profile)
	rows = [_the_shift_in_figures(name) for name in names]
	by_mode = {}
	for row in rows:
		for payment in row["payments"]:
			by_mode[payment["mode_of_payment"]] = (
				by_mode.get(payment["mode_of_payment"], 0) + payment["expected_amount"]
			)
	tickets = sum(row["invoices"] for row in rows)
	tips = sum(row["tips_total"] for row in rows)
	grand_total = sum(row["grand_total"] for row in rows)
	company = _company_of(pos_profile, names)
	template, problem = cash_withdrawal.offer(pos_profile, company)
	return {
		"pos_profile": pos_profile,
		"company_currency": _home(company),
		"shifts": rows,
		# The tax summary of the whole till, and the cash withdrawal the closing of one session offers (20.12.2026)
		"taxes": name_the_taxes(_taxes_of(rows)),
		"cash_mode_of_payment": _get_cash_mode_of_payment(pos_profile),
		# The drawers in another currency the till gives change from (24.12.2026): they hold coins, and keep a float
		"change_in_currency": currency_drawers.modes_that_give_change(pos_profile),
		"closing_withdrawal_template": template,
		"closing_withdrawal_problem": problem,
		# How this till counts its cash, and where a gap is booked (23.12.2026, pos_next.cash_gap)
		"cash_count_way": cash_gap.way_of(pos_profile),
		"gap_booking": cash_gap.offer(pos_profile, company),
		# The same table the A4 recap prints: a row per person, a column per mode of payment, the total of the till
		"table": recap_table([_recap_line(row) for row in rows], is_x=True, home=_home(company)),
		"totals": {
			"sessions": len(rows),
			"invoices": tickets,
			"grand_total": grand_total,
			"tips_total": tips,
			"tips_in_cash": sum(row["tips_in_cash"] for row in rows),
			# The average ticket leaves the tips out, as each person's own does.
			"average_ticket": (grand_total - tips) / tickets if tickets else 0,
			"expected_by_mode": by_mode,
		},
	}


def _counted_by_shift(counted):
	counted = json.loads(counted) if isinstance(counted, str) and counted else counted
	return counted if isinstance(counted, dict) else {}


def _closing_payload(
	opening_shift, counted_modes, withdrawal=None, batch="", tips_out=(), pieces=None, gap=None
):
	"""What the cashier's own closing dialog would send for this shift, each mode counted as given, and what is taken out of its drawers,
	by mode of payment (what the manager withdrew from the whole till falls on the sessions, see `_withdrawal_shares`)."""
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import (
		_get_cash_mode_of_payment,
		closing_figures_of_opening,
	)

	stored = frappe.get_doc("POS Opening Shift", opening_shift)
	payload = closing_figures_of_opening(json.loads(json.dumps(stored.as_dict(), default=str)))
	payload["doctype"] = "POS Closing Shift"
	withdrawal = withdrawal or {}
	for row in payload["payment_reconciliation"]:
		counted = flt(counted_modes.get(row["mode_of_payment"]))
		# A drawer in another currency was counted in it: the closing says what that is worth (currency_drawers.reconcile)
		row.update(
			{
				"closing_in_currency": counted,
				"closing_amount": 0,
				"withdrawn_in_currency": flt(withdrawal.get(row["mode_of_payment"])),
			}
			if row.get("currency")
			else {"closing_amount": counted}
		)
		# How many of each note and coin make that amount, for a drawer counted piece by piece (23.12.2026)
		row["pieces"] = json.dumps((pieces or {}).get(row["mode_of_payment"]) or {})
	rows = payload["payment_reconciliation"]
	cash_mode = _get_cash_mode_of_payment(payload["pos_profile"])
	cash = next((row for row in rows if cash_mode and row["mode_of_payment"] == cash_mode), None) or next(
		(
			row
			for row in rows
			if frappe.db.get_value("Mode of Payment", row["mode_of_payment"], "type") == "Cash"
		),
		None,
	)
	# What is withdrawn leaves the drawer and is booked by the closing; what stays in it is offered as the next opening's float.
	taken = flt(withdrawal.get(cash_mode))
	payload["cash_withdrawal_amount"] = taken
	payload["cash_remaining_balance"] = max(0, flt(cash["closing_amount"]) - taken) if cash else 0
	# Which tips this session hands out: the closing reads them, books them and takes them off what stays (pos_next.tips_payout)
	payload["tips_out"] = list(tips_out)
	# The closings of one « close every session » carry the same batch: from any of them the recap of the whole till is found again
	payload["closing_batch"] = batch
	# Where the gap of this person's cash comes from, as the manager said it (pos_next.cash_gap)
	payload["gap_reason"] = (gap or {}).get("reason")
	payload["gap_note"] = (gap or {}).get("note")
	return payload


def _tips_shares(pos_profile, figures, counted, tips_out):
	"""Which tips each session hands out, and how much: those asked (`cash`, `other`) that the cash it counted pays whole. A drawer that
	does not hold them keeps them to hand out later, and the others are paid (22.12.2026)."""
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import _get_cash_mode_of_payment

	asked = json.loads(tips_out) if isinstance(tips_out, str) and tips_out else tips_out
	if not isinstance(asked, list) or not asked:
		return {}
	cash_mode = _get_cash_mode_of_payment(pos_profile)
	shares = {}
	for shift in figures:
		to_pay = shift["tips_to_pay"]
		if to_pay["problem"]:
			frappe.throw(to_pay["problem"], title=_("Tips handed out"))
		cash = flt((counted.get(shift["opening_shift"]) or {}).get(cash_mode))
		ways = tips_payout.ways_covered(to_pay, cash, asked)
		if ways:
			shares[shift["opening_shift"]] = {
				"ways": ways,
				"amount": flt(sum(to_pay[way] for way in ways), 2),
			}
	return shares


def _withdrawal_shares(pos_profile, names, counted, asked, tips=None):
	"""What each session takes out of its drawers, by mode of payment, so that together they take out what is `asked` of each drawer of
	the till ({mode of payment: amount in the drawer's currency}): the oldest session first, and never more than it counted.

	Refused, before anything is closed, when the till cannot book a withdrawal or when it is larger than what was counted, less the
	`tips` each session hands out first of its cash (_tips_shares)."""
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import _get_cash_mode_of_payment

	asked = {mode: flt(amount, 2) for mode, amount in asked.items() if flt(amount, 2)}
	shares = {name: {} for name in names}
	if not asked:
		return shares
	cash_mode = _get_cash_mode_of_payment(pos_profile)
	if min(asked.values()) < 0:
		frappe.throw(_("The amount taken out cannot be less than zero."), title=_("Cash Withdrawal"))
	if not set(asked) <= {cash_mode, *currency_drawers.accepted(pos_profile)}:
		frappe.throw(_("Cash Withdrawal"))
	cash_withdrawal.require_an_offer(pos_profile, _company_of(pos_profile, names))
	for mode, amount in asked.items():
		held = {
			name: flt(
				flt((counted.get(name) or {}).get(mode))
				- (flt((tips or {}).get(name, {}).get("amount")) if mode == cash_mode else 0),
				2,
			)
			for name in names
		}
		if amount > flt(sum(held.values()), 2):
			frappe.throw(
				_("Withdrawal amount cannot exceed the counted cash amount."), title=_("Cash Withdrawal")
			)
		for name in names:
			shares[name][mode] = flt(min(amount, held[name]), 2)
			amount = flt(amount - shares[name][mode], 2)
	return shares


@contextmanager
def _closed_together():
	"""A session closed with the others books neither its notes nor what is taken out: one entry each says it for all of them
	(pos_next.currency_conversion, pos_next.cash_withdrawal)."""
	frappe.flags.sessions_closed_together = True
	try:
		yield
	finally:
		frappe.flags.sessions_closed_together = False


def _missing_counts(shifts, counted):
	"""Who has not been counted yet, as « person: payment mode » lines: every mode that holds or should hold money needs its amount."""
	missing = []
	for shift in shifts:
		given = counted.get(shift["opening_shift"]) or {}
		for payment in shift["payments"]:
			holds_money = payment["expected_amount"] or payment["opening_amount"]
			if holds_money and given.get(payment["mode_of_payment"]) in (None, ""):
				missing.append(f"{shift['full_name']}: {payment['mode_of_payment']}")
	return missing


def _moved_since(shown, figures):
	"""{opening shift: why it is not closed}, for the sessions whose drawers no longer should hold what the window showed (26.12.2026).

	The closing reads the amounts again by itself. An expense of 10.00 sent from another device while the drawers were being counted closed
	a drawer counted right with 10.00 too much, and nobody was told. A session the window never showed was opened since."""
	if not shown:
		return {}
	shown, moved = _counted_by_shift(shown), {}
	for shift in figures:
		before = shown.get(shift["opening_shift"])
		if not isinstance(before, dict):
			moved[shift["opening_shift"]] = _("This session was opened while the others were being counted.")
			continue
		now = {row["mode_of_payment"]: row for row in shift["payments"]}
		changes = []
		for mode in dict.fromkeys([*now, *before]):
			row = now.get(mode) or {}
			was, holds = flt(before.get(mode), 2), currency_drawers.in_its_money(row, "expected_amount")
			if was != holds:
				changes.append(f"{mode} {money(was)} → {money(holds)} {row.get('symbol') or ''}".strip())
		if changes:
			moved[shift["opening_shift"]] = _(
				"Money moved in this session while it was being counted: {0}."
			).format(", ".join(changes))
	return moved


@frappe.whitelist()
def close_open_shifts(
	pos_profile: str,
	counted,
	withdrawal=0,
	tips_out=None,
	withdrawal_in_currency=None,
	pieces=None,
	gaps=None,
	shown=None,
):
	"""Close every open shift of a till, each as its own cashier's closing, from the amounts counted for each person.

	`counted` is {opening shift: {payment mode: amount counted}}, each drawer in its own currency. Nothing is closed until every person
	who holds money has been counted. A shift that cannot be closed is left open and said, the others are closed anyway.

	`withdrawal` is the cash taken out of the till's drawers when it is closed (20.12.2026), one amount for the whole till as the
	manager counts it: each session has its share of it (`_withdrawal_shares`) and keeps the rest as the float of its next opening.
	`withdrawal_in_currency` is the same for the drawers kept in another currency, {payment mode: amount} (23.12.2026). All of it is
	one entry, with a line for each person and each drawer (pos_next.cash_withdrawal); refused, nothing is closed.

	`tips_out` are the tips handed out before the Z (22.12.2026): `cash` for the ones the drawers hold, `other` for the ones paid by card
	or Twint. Each session pays its own from its own drawer (`_tips_shares`).

	`pieces` is how many of each note and coin were counted (23.12.2026), {opening shift: {payment mode: {value in cents: count}}}, for the
	drawers counted piece by piece, and `gaps` where the gap of a person's cash comes from, {opening shift: {reason, note}}: each closing
	keeps its own, and books its gap (pos_next.cash_gap).

	`shown` is what each drawer should hold as the window said it (26.12.2026), {opening shift: {payment mode: amount in the drawer's
	currency}}: a session whose money moved since is one that cannot be closed (`_moved_since`), whatever was not counted in it. Its line
	says `figures_moved`: the window reads its amounts again. A window that sends nothing is compared with nothing."""
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import (
		_get_cash_mode_of_payment,
		submit_closing_shift,
	)

	_require_till_manager(pos_profile)
	names = _open_shift_names(pos_profile)
	counted = _counted_by_shift(counted)
	figures = [_the_shift_in_figures(name) for name in names]
	moved = _moved_since(shown, figures)
	missing = _missing_counts([shift for shift in figures if shift["opening_shift"] not in moved], counted)
	if missing:
		frappe.throw(
			_("Count every payment mode of every session before closing: {0}").format("; ".join(missing)),
			title=_("Amounts missing"),
		)
	tips = _tips_shares(pos_profile, figures, counted, tips_out)
	cash_mode = _get_cash_mode_of_payment(pos_profile)
	asked = {cash_mode: withdrawal, **_counted_by_shift(withdrawal_in_currency)}
	shares = _withdrawal_shares(pos_profile, names, counted, asked, tips)

	pieces, gaps = _counted_by_shift(pieces), _counted_by_shift(gaps)

	batch = frappe.generate_hash(length=12)
	closed, failed, closings = [], [], []

	def left_open(name, who, reason, figures_moved=False):
		failed.append(
			{
				"opening_shift": name,
				"user": who,
				"full_name": _full_name(who),
				"error": reason,
				"figures_moved": figures_moved,
			}
		)

	for name in names:
		who = frappe.db.get_value("POS Opening Shift", name, "user")
		if name in moved:
			left_open(name, who, moved[name], figures_moved=True)
			continue
		savepoint = "close_open_shift"
		frappe.db.savepoint(savepoint)
		try:
			payload = _closing_payload(
				name,
				counted.get(name) or {},
				shares[name],
				batch,
				tips.get(name, {}).get("ways", ()),
				pieces=pieces.get(name),
				gap=gaps.get(name),
			)
			with _closed_together():
				closing = submit_closing_shift(json.dumps(payload, default=str))
		except Exception as error:
			# A session changed since this request began (1020), or a deadlock: MariaDB undid the whole request, the sessions closed before too.
			if {errno_of(error), errno_of(error.__context__)} & {ER_CHECKREAD, ER_LOCK_DEADLOCK}:
				raise
			frappe.db.rollback(save_point=savepoint)
			if isinstance(error, CashMovementsChanged):
				# Committed after `figures` were read. Its own words ask to open a window again that is still open
				left_open(
					name, who, _("Money moved in this session while it was being closed."), figures_moved=True
				)
				continue
			frappe.log_error(f"Closing all sessions: {name} not closed"[:140], frappe.get_traceback())
			left_open(name, who, str(error))
			continue
		doc = frappe.get_doc("POS Closing Shift", closing)
		closings.append(doc)
		closed.append(
			{
				"opening_shift": name,
				"closing_shift": closing,
				"user": who,
				"full_name": _full_name(who),
				"grand_total": flt(doc.grand_total),
				"difference": sum(flt(row.difference) for row in doc.payment_reconciliation),
				# What the screen says: one difference per currency, never their sum
				"differences": currency_drawers.differences(doc.payment_reconciliation, _home(doc.company)),
				"cash_withdrawn": flt(shares[name].get(cash_mode)),
				"tips_paid": tips_paid(doc),
			}
		)
	if closed:
		# One entry for the notes of all of them, one for what was taken out
		currency_conversion.convert(doc)
		cash_withdrawal.book(closings)
	# What really left the drawers: the share of a session that could not be closed is still in its drawer
	cash_withdrawn = flt(sum(row["cash_withdrawn"] for row in closed), 2)
	return {
		"closed": closed,
		"failed": failed,
		"cash_withdrawn": cash_withdrawn,
		"drawers": _drawers_after(closings, cash_mode),
		"tips_paid": flt(sum(row["tips_paid"] for row in closed), 2),
	}


def _drawers_after(closings, cash_mode):
	"""What left each drawer of the till with these closings and what stays in it, in its currency, the company's money first."""
	drawers = {
		cash_mode: {
			"symbol": "",
			"withdrawn": sum(flt(doc.cash_withdrawal_amount) for doc in closings),
			"left": sum(flt(doc.cash_remaining_balance) for doc in closings),
		}
	}
	for doc in closings:
		for row in doc.payment_reconciliation:
			if not row.currency:
				continue
			drawer = drawers.setdefault(
				row.mode_of_payment,
				{"symbol": currency_drawers.symbol_of(row.currency), "withdrawn": 0.0, "left": 0.0},
			)
			drawer["withdrawn"] += currency_drawers.taken_out(row)
			drawer["left"] += currency_drawers.left_in(row)
	return [
		{
			"mode_of_payment": mode,
			**drawer,
			"withdrawn": flt(drawer["withdrawn"], 2),
			"left": flt(drawer["left"], 2),
		}
		for mode, drawer in drawers.items()
	]


# //// Neoffice — the recap of the whole till (14.12.2026): one sheet, person by person with the totals of the till. While the sessions
# //// are open it is the X recap (what each holds so far, nothing counted, nothing closed); after the closing of all of them it is the
# //// recap of those closings (what each counted and the difference). It is laid out like the end-of-day report: the receipt printer
# //// takes the same title / sections / foot, and an A4 sheet is drawn from the same lines.
def _recap_docs(pos_profile, closing_shifts, counted=None):
	"""The documents the recap reads: the closings named (all of this till's, submitted), else the open shifts of the till as X reports.

	`counted` is what the closing window holds so far, `{opening shift: {mode of payment: amount}}`: the X says it as provisional."""
	names = (
		json.loads(closing_shifts) if isinstance(closing_shifts, str) and closing_shifts else closing_shifts
	)
	if not names:
		counted = _counted_by_shift(counted)
		return [_the_shift_so_far(name, counted.get(name)) for name in _open_shift_names(pos_profile)], True
	docs = [frappe.get_doc("POS Closing Shift", name) for name in names]
	if any(doc.docstatus != 1 or doc.pos_profile != pos_profile for doc in docs):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	return docs, False


def _shown(payment):
	return any(flt(payment.get(field)) for field in ("opening_amount", "expected_amount", "closing_amount"))


def _by_currency(amounts, symbols):
	"""One amount per currency, one under the other, the company's first: two drawers in two currencies are never added."""
	return "\n".join(
		f"{money(amount)} {symbols.get(currency, '')}".strip() for currency, amount in amounts.items()
	)


def _add(amounts, currency, amount):
	amounts[currency] = amounts.get(currency, 0.0) + flt(amount)


# A card in the languages the till speaks: the name a shop gives its mode of payment is its own, and stays whole everywhere but in a head
CARDS = ("credit card", "carte de crédit", "carte de credit", "kreditkarte", "carta di credito")


def _short_modes(modes):
	"""The modes of payment as the head of a column says them, on one line (22.12.2026): « CC » for the credit card, « Wallee » for
	« Terminal Wallee ». Two modes that would then read the same keep their whole names."""

	def short(mode):
		if mode.strip().lower() in CARDS:
			return _("CC", context="Credit card, in short")
		return re.sub(r"^terminal\s+|\s+terminal$", "", mode.strip(), flags=re.IGNORECASE) or mode

	said = {mode: short(mode) for mode in modes}
	taken = [*said.values()]
	return {mode: label if taken.count(label) == 1 else mode for mode, label in said.items()}


def recap_table(lines, is_x, home=""):
	"""The recap of a till as a table: a row per person, a column per mode of payment, a total row.

	`lines` are dicts (name, tickets, grand_total, tips_total, tips_in_cash, average_ticket, payments, closed); each payment is a dict
	(mode_of_payment, opening_amount, expected_amount, closing_amount, difference). A mode's column is what came in by that mode
	(its expected amount less the float it opened with, tips included); « Drawer total » is the cash the drawer should hold, the
	float included. « Sales » and « Average » leave the tips out. A head is one or two words, so that the heads hold on one line
	(22.12.2026); `hint` is what it stands for. A closed recap says each person's difference instead of
	leaving it to the closing documents. The tips are said three times: whole (`tips`), and, once there are some, the part the drawer
	holds and the part that reached the bank (22.12.2026). The screen shows the two parts, the A4 sheet the whole: it has the parts
	person by person in a block of their own.

	A drawer kept in another currency (its payment carries `currency`, `symbol` and the amounts in it, currency_drawers.said_in_currency)
	is said in it: its column says what came in, and under it what that is worth in `home`, the company's currency; the float, the
	expected drawer and the difference have one line per currency.
	"""
	modes, symbols, currency_of = [], {}, {}
	for line in lines:
		for payment in line["payments"]:
			mode = payment["mode_of_payment"]
			if payment.get("currency"):
				currency_of[mode] = payment["currency"]
				symbols[payment["currency"]] = payment.get("symbol") or payment["currency"]
			if mode not in modes and (
				flt(payment.get("expected_amount")) - flt(payment.get("opening_amount"))
				or flt(payment.get("opening_amount"))
				# A second drawer is said even empty: the person counts it
				or payment.get("currency")
			):
				modes.append(mode)
	cash_modes = {mode for mode in modes if frappe.db.get_value("Mode of Payment", mode, "type") == "Cash"}

	def figures(line):
		received = {mode: 0.0 for mode in modes}
		handed = {mode: 0.0 for mode in modes if mode in currency_of}
		drawer, difference, opening = {"": 0.0}, {"": 0.0}, {"": 0.0}
		for payment in line["payments"]:
			mode = payment["mode_of_payment"]
			currency = payment.get("currency") or ""
			said = (
				("opening_in_currency", "expected_in_currency", "difference_in_currency")
				if currency
				else ("opening_amount", "expected_amount", "difference")
			)
			float_in, expected, missing = (flt(payment.get(field)) for field in said)
			if mode in received:
				received[mode] += flt(payment.get("expected_amount")) - flt(payment.get("opening_amount"))
			if mode in handed:
				handed[mode] += expected - float_in
			if mode in cash_modes:
				_add(drawer, currency, expected)
				_add(opening, currency, float_in)
			_add(difference, currency, missing)
		sales = flt(line["grand_total"]) - flt(line["tips_total"])
		return {
			"tickets": cint(line["tickets"]),
			"sales": sales,
			"average": flt(line["average_ticket"]),
			"received": received,
			"handed": handed,
			"tips": flt(line["tips_total"]),
			"tips_cash": flt(line.get("tips_in_cash")),
			"opening": opening,
			"drawer": drawer,
			"difference": difference,
		}

	per_person = [(line, figures(line)) for line in lines]
	split_tips = any(f["tips"] for _line, f in per_person)
	columns = [
		{"label": _("Person")},
		{"label": _("Tickets"), "numeric": True},
		{"label": _("Sales"), "numeric": True},
		{"label": _("Average", context="Closing"), "numeric": True, "hint": _("Average ticket")},
		*(
			{
				"label": label,
				"numeric": True,
				"hint": mode,
				**({"key": "in_currency"} if mode in currency_of else {}),
			}
			for mode, label in _short_modes(modes).items()
		),
		{"label": _("Tips", context="Closing"), "numeric": True, "key": "tips"},
		*(
			[
				{"label": _("Tips in cash"), "numeric": True, "key": "tips_cash"},
				{"label": _("Tips card/Twint"), "numeric": True, "key": "tips_other"},
			]
			if split_tips
			else []
		),
		# The float each drawer was opened with (20.12.2026): what it must keep, and what the day adds to it
		{"label": _("Opening float"), "numeric": True, "key": "opening_float"},
		{
			"label": _("Drawer total"),
			"numeric": True,
			"hint": _("Expected in the drawer, opening float included"),
		},
		*([] if is_x else [{"label": _("Difference"), "numeric": True}]),
		# The A4 sheet leaves it out (every row says the same), the screen keeps it
		{"label": _("Status"), "key": "status"},
	]

	def came_in(f, mode):
		if mode not in currency_of:
			return money(f["received"][mode])
		said = f"{money(f['handed'][mode])} {symbols[currency_of[mode]]}"
		# What it is worth is said when something came in: « 0.00 » under « 0.00 € » says nothing
		return f"{said}\n{money(f['received'][mode])} {home}".strip() if flt(f["received"][mode], 2) else said

	def cells(name, f, status):
		return [
			name,
			str(f["tickets"]),
			money(f["sales"]),
			money(f["average"]),
			*(came_in(f, mode) for mode in modes),
			money(f["tips"]),
			*([money(f["tips_cash"]), money(f["tips"] - f["tips_cash"])] if split_tips else []),
			_by_currency(f["opening"], symbols),
			_by_currency(f["drawer"], symbols),
			*([] if is_x else [_by_currency(f["difference"], symbols)]),
			status,
		]

	rows = [
		cells(line["name"], f, _("Session closed") if line.get("closed") else _("Session open"))
		for line, f in per_person
	]
	tickets = sum(f["tickets"] for _line, f in per_person)
	sales = sum(f["sales"] for _line, f in per_person)

	def added(field):
		amounts = {"": 0.0}
		for _line, f in per_person:
			for currency, amount in f[field].items():
				_add(amounts, currency, amount)
		return amounts

	total = {
		"tickets": tickets,
		"sales": sales,
		"average": flt(sales / tickets, 2) if tickets else 0.0,
		"received": {mode: sum(f["received"][mode] for _line, f in per_person) for mode in modes},
		"handed": {
			mode: sum(f["handed"][mode] for _line, f in per_person) for mode in modes if mode in currency_of
		},
		"tips": sum(f["tips"] for _line, f in per_person),
		"tips_cash": sum(f["tips_cash"] for _line, f in per_person),
		"opening": added("opening"),
		"drawer": added("drawer"),
		"difference": added("difference"),
	}
	return {
		"columns": columns,
		"rows": rows,
		"total": cells(_("Total"), total, ""),
		"note": _(
			"Sales and Average leave the tips out. The columns of the modes of payment are what came in by each mode, "
			"tips included. Opening float is what each drawer was opened with. Drawer total is the cash the drawer should hold, "
			"the opening float included."
		),
	}


def build_recap_report(docs, is_x, pos_profile):
	"""The recap of several shifts (X reports or closings) as the title, the sections and the foot the receipt printer lays out."""
	from pos_next.closing_figures import get_closing_figures

	people, by_mode, tips_for = [], {}, {}
	grand_total = tips_total = tips_in_cash = tickets = invoices = 0
	for doc in docs:
		figures = get_closing_figures(doc)
		people.append((doc, figures))
		grand_total += flt(doc.grand_total)
		tips_total += flt(figures.tips_total)
		tips_in_cash += flt(figures.tips_in_cash)
		tickets += cint(figures.tickets)
		invoices += len(doc.get("pos_transactions") or [])
		for payment in doc.get("payment_reconciliation") or []:
			total = by_mode.setdefault(
				payment.mode_of_payment,
				{
					"expected": 0,
					"counted": 0,
					"whole": True,
					"currency": payment.get("currency"),
					"expected_in_currency": 0,
					"counted_in_currency": 0,
				},
			)
			total["expected"] += flt(payment.expected_amount)
			total["counted"] += flt(payment.closing_amount)
			total["expected_in_currency"] += flt(payment.get("expected_in_currency"))
			total["counted_in_currency"] += flt(payment.get("closing_in_currency"))
			# On an X a mode is added up once everyone's is counted: a sum of a part of the drawers would read as money missing
			if _shown(payment) and not is_counted(doc, payment):
				total["whole"] = False
		for person in figures.tips_by_person:
			label = person["person"] or _("Tips", context="Closing")
			tips = tips_for.setdefault(label, {"person": label, "cash": 0, "other": 0, "paid": 0})
			tips["paid"] += flt(person.get("paid"))
			tips["cash"] += flt(person["in_cash"])
			tips["other"] += flt(person["amount"]) - flt(person["in_cash"])

	address_name = frappe.db.get_value("POS Profile", pos_profile, "company_address")
	address = (
		frappe.db.get_value("Address", address_name, ["address_line1", "pincode", "city"], as_dict=True)
		if address_name
		else None
	)
	header = [(docs[0].company if docs else None) or "Neopos"]
	if address:
		header.append(f"{address.address_line1 or ''}, {address.pincode or ''} {address.city or ''}")

	company = docs[0].company if docs else None
	currency = (company and frappe.db.get_value("Company", company, "default_currency")) or ""
	withdrawn = flt(sum(flt(doc.get("cash_withdrawal_amount")) for doc in docs), 2)
	left_in_drawer = flt(sum(flt(doc.get("cash_remaining_balance")) for doc in docs), 2)
	# The tips handed out before the Z (22.12.2026): in all, and by the closings themselves, out of the drawers they counted
	handed_out = flt(sum(figures.tips_handed_out for _doc, figures in people), 2)
	paid_at_the_closing = 0 if is_x else flt(sum(tips_paid(doc) for doc in docs), 2)
	taxes = _taxes_of(
		[
			{
				"taxes": [
					{"account_head": row.account_head, "rate": flt(row.rate), "amount": flt(row.amount)}
					for row in doc.get("taxes") or []
				]
			}
			for doc in docs
		]
	)

	totals = [
		{"label": _("Profile"), "value": pos_profile},
		{"label": _("Sessions on this till"), "value": str(len(docs))},
		{"label": _("Invoice Count"), "value": str(invoices)},
		{"label": _("Grand Total"), "value": _figure(grand_total), "bold": True},
	]
	if tips_total:
		totals.append({"label": _("of which tips"), "value": _figure(tips_total)})
	if tickets:
		totals.append(
			{
				"label": _("Average ticket (without tips)"),
				"value": _figure((grand_total - tips_total) / tickets),
			}
		)
	sections = [{"title": _("Sales Totals"), "rows": totals, "in_table": True}]

	counted_label = _("Counted (provisional)") if is_x else _("Counted")
	for doc, figures in people:
		rows = [{"label": _("Session opened at"), "value": format_datetime(doc.period_start_date)}]
		if not is_x:
			rows.append({"label": _("Closing Shift"), "value": doc.name})
		rows += [
			{"label": _("Invoice Count"), "value": str(len(doc.get("pos_transactions") or []))},
			{"label": _("Grand Total"), "value": _figure(doc.grand_total), "bold": True},
		]
		if figures.tips_total:
			rows.append({"label": _("of which tips"), "value": _figure(figures.tips_total)})
		if figures.tickets:
			rows.append(
				{"label": _("Average ticket (without tips)"), "value": _figure(figures.average_ticket)}
			)
		for payment in filter(_shown, doc.get("payment_reconciliation") or []):
			rows.append({"text": payment.mode_of_payment, "bold": True})
			# A drawer kept in another currency is said in it, then what it is worth (24.12.2026)
			rows += rows_of_a_payment(payment, currency, counted_label if is_counted(doc, payment) else None)
			if is_counted(doc, payment):
				# What was counted, piece by piece (23.12.2026)
				in_pieces = cash_gap.said_in_pieces(payment.get("pieces"))
				if in_pieces:
					rows.append({"text": in_pieces})
		# Where the cash that misses went, and the closing this one replaces (23.12.2026)
		rows += [{"text": line} for line in cash_gap.get_closing_remarks(doc)]
		sections.append({"title": _full_name(doc.user), "rows": rows})

	payment_rows = []
	for mode, total in by_mode.items():
		if not (total["expected"] or total["counted"]):
			continue
		payment_rows.append({"text": mode, "bold": True})
		together = {
			"currency": total["currency"],
			"expected_amount": total["expected"],
			"closing_amount": total["counted"],
			"difference": total["counted"] - total["expected"],
			"expected_in_currency": total["expected_in_currency"],
			"closing_in_currency": total["counted_in_currency"],
			"difference_in_currency": total["counted_in_currency"] - total["expected_in_currency"],
		}
		payment_rows += rows_of_a_payment(
			together, currency, counted_label if total["whole"] else None, tag=False
		)
		if total["currency"]:
			payment_rows += _rates_so_far(docs, total["currency"], currency)
	sections.append({"title": _("Payments"), "rows": payment_rows or [{"text": _("No payment rows")}]})

	if tips_for:
		# Where the money is, under each name and under the total (22.12.2026): the drawer, or the bank
		tip_rows = []
		whole = {
			"person": _("Tips", context="Closing"),
			"cash": sum(tips["cash"] for tips in tips_for.values()),
			"other": sum(tips["other"] for tips in tips_for.values()),
			"paid": handed_out,
		}
		for tips in (*tips_for.values(), whole):
			tip_rows.append(
				{"label": tips["person"], "value": _figure(tips["cash"] + tips["other"]), "bold": True}
			)
			tip_rows += [
				{"label": label, "value": _figure(amount)}
				for label, amount in ((_("in cash"), tips["cash"]), (_("by card/Twint"), tips["other"]))
				if round(amount, 2)
			]
			if handed_out:
				left = flt(tips["cash"] + tips["other"] - tips["paid"], 2)
				tip_rows += [
					{"label": label, "value": _figure(amount)}
					for label, amount in ((_("Handed out"), tips["paid"]), (_("Left to hand out"), left))
					if amount
				]
		title = closing_sheet.tips_title(whole)
		sections.append({"title": title, "kind": "tips", "rows": tip_rows})

	# What the closing of one session lists too (20.12.2026): the taxes collected and the cash taken out of the drawers
	# A tax that collected nothing says nothing; a line that carries no rate is named by its account alone
	collected = [tax for tax in taxes if tax["amount"]]
	if collected:
		sections.append(
			{
				"title": _("Taxes"),
				"kind": "taxes",
				"rows": [
					{
						"label": f"{tax['account_head']} ({flt(tax['rate']):g} %)"
						if tax["rate"]
						else tax["account_head"],
						"value": _figure(tax["amount"]),
					}
					for tax in collected
				],
			}
		)
	# Said for a drawer kept in another currency even when nothing left it: what the day brought and at which rate is there (24.12.2026)
	if (withdrawn or paid_at_the_closing or has_another_currency(docs)) and not is_x:
		sections.append(
			{
				"title": _("Cash Withdrawal"),
				"kind": "withdrawal",
				"rows": rows_of_the_cash_taken_out(docs),
			}
		)

	expected = sum(total["expected"] for total in by_mode.values())
	counted = sum(total["counted"] for total in by_mode.values())
	if is_x and not (docs and is_all_counted(*docs)):
		final = [{"label": _("Total Expected"), "value": _figure(expected), "bold": True}]
	else:
		final = [
			{"label": _("Total Expected"), "value": _figure(expected)},
			{"label": counted_label if is_x else _("Total Counted"), "value": _figure(counted)},
			{"label": _("Short / Over"), "value": _figure(counted - expected), "bold": True},
		]
	sections.append({"title": _("Final Summary"), "rows": final})

	sheet = _sheet_of(
		people,
		by_mode,
		is_x,
		currency,
		header,
		pos_profile,
		{
			"tickets": tickets,
			"sessions": len(docs),
			"sales": flt(grand_total - tips_total, 2),
			"tips": tips_total,
			"tips_in_cash": tips_in_cash,
			"tips_for": list(tips_for.values()),
			"tips_paid": handed_out,
			"withdrawn": withdrawn,
			"left": left_in_drawer,
		},
	)
	return {
		"title": _("X RECAP OF ALL SESSIONS (NOT CLOSED)") if is_x else _("RECAP OF ALL SESSIONS"),
		"lines": header,
		"sheet": sheet,
		"table": recap_table(
			[
				{
					"name": _full_name(doc.user),
					"tickets": figures.tickets,
					"grand_total": doc.grand_total,
					"tips_total": figures.tips_total,
					"tips_in_cash": figures.tips_in_cash,
					"average_ticket": figures.average_ticket,
					"payments": [
						{
							"mode_of_payment": row.mode_of_payment,
							"opening_amount": row.opening_amount,
							"expected_amount": row.expected_amount,
							"closing_amount": row.closing_amount,
							"difference": row.difference,
							**currency_drawers.said_in_currency(row),
						}
						for row in doc.get("payment_reconciliation") or []
					],
					"closed": not is_x,
				}
				for doc, figures in people
			],
			is_x,
			home=currency,
		),
		"sections": sections,
		"footer": [
			*([_("The sessions are still open: nothing was closed.")] if is_x else []),
			f"{_('Printed at')} {format_datetime(now_datetime())}",
			f"{_('Printed by')} {_full_name(frappe.session.user)}",
			"Neopos",
		],
	}


def _days_of(docs):
	"""The day, or the first and the last day, the sessions were worked."""
	days = sorted({str(doc.period_start_date)[:10] for doc in docs if doc.period_start_date})
	if not days:
		return ""
	return formatdate(days[0]) if len(days) == 1 else f"{formatdate(days[0])} \u2013 {formatdate(days[-1])}"


def _moment(value):
	"""A day and an hour to the minute, as the people of a till say them."""
	return f"{formatdate(value)} {get_datetime(value):%H:%M}" if value else ""


def _is_cash(mode):
	return frappe.db.get_value("Mode of Payment", mode, "type") == "Cash"


def _cash_spent(doc):
	"""The expenses of the session paid from the cash of the drawer."""
	if not doc.get("pos_expenses"):
		return 0.0
	from pos_next.api.expenses import get_pos_expenses

	return sum(
		flt(expense.amount)
		for expense in get_pos_expenses(doc.pos_opening_shift)
		if _is_cash(expense.mode_of_payment)
	)


def _tips_taken_out_of(docs):
	"""The tips handed out from the « Tips » tab with the cash of these sessions' drawers."""
	sessions = [doc.get("pos_opening_shift") for doc in docs if doc.get("pos_opening_shift")]
	if not sessions:
		return 0.0
	payouts = frappe.get_all(
		"Tip Payout",
		filters={"opening_shift": ["in", sessions], "docstatus": 1, "money_from": tips_payout.FROM_TILL},
		pluck="total",
	)
	return flt(sum(flt(total) for total in payouts), 2)


def _drawer_of(docs, is_x, tips=0):
	"""The cash of the till step by step (22.12.2026), from the float it opened with to what is left in it.

	The expected amount of the cash is a total of its own: the float, the sales, what was put in and taken out during the session. It
	is taken apart here so that the reader finds the float in it and can redo the sum. What is left is what was counted less what was
	taken out at the closing. On an X the count is said once every drawer has its own, as provisional. `tips` are the ones paid in
	cash: they are in what was received, and in the drawer (22.12.2026). A drawer kept in another currency is told apart, in it
	(_drawers_in_currency): francs and euros are never added."""
	opening = expected = counted = put_in = taken_out = 0.0
	all_counted = bool(docs)
	pieces = Counter()
	for doc in docs:
		for payment in doc.get("payment_reconciliation") or []:
			if _is_cash(payment.mode_of_payment) and not payment.get("currency"):
				pieces.update(cash_gap.read_pieces(payment.get("pieces")))
				opening += flt(payment.opening_amount)
				expected += flt(payment.expected_amount)
				counted += flt(payment.closing_amount)
				all_counted = all_counted and (is_counted(doc, payment) or not _shown(payment))
		for movement in doc.get("cash_movements") or []:
			if movement.direction == "In":
				put_in += flt(movement.amount)
			else:
				taken_out += flt(movement.amount)
		taken_out += _cash_spent(doc)
	steps = [
		{"label": _("Float at the opening"), "amount": opening},
		{
			"sign": "+",
			"label": _("Received in cash"),
			"amount": expected - opening - put_in + taken_out,
			"note": f"{_('of which tips')} {money(tips)}" if round(tips, 2) else "",
		},
	]
	if round(put_in, 2):
		steps.append({"sign": "+", "label": _("Cash put in during the session"), "amount": put_in})
	if round(taken_out, 2):
		# The tips the manager gave out of this drawer meanwhile are part of it: said, or nobody finds them again (22.12.2026)
		given = _tips_taken_out_of(docs)
		steps.append(
			{
				"sign": "\u2212",
				"label": _("Cash taken out during the session"),
				"amount": taken_out,
				"note": f"{_('of which tips')} {money(given)}" if round(given, 2) else "",
			}
		)
	steps.append({"sign": "=", "label": _("Expected in the drawer"), "amount": expected, "kind": "sum"})
	difference = {"label": _("Difference"), "amount": flt(counted - expected, 2), "kind": "difference"}
	# The notes and coins that make the count, when every drawer was counted piece by piece, and what was said of a gap (23.12.2026)
	in_pieces = cash_gap.said_in_pieces(pieces) if cash_gap.worth_of(pieces) == flt(counted, 2) else ""
	why = " \u00b7 ".join(filter(None, (cash_gap.said_of_the_gap(doc) for doc in docs)))
	if is_x:
		if not all_counted or not (counted or expected):
			return steps
		return [*steps, {"label": _("Counted (provisional)"), "amount": counted}, difference]
	withdrawn = sum(flt(doc.get("cash_withdrawal_amount")) for doc in docs)
	handed_out = sum(tips_paid(doc) for doc in docs)
	return [
		*steps,
		{"label": _("Counted in the drawer"), "amount": counted, "note": in_pieces},
		{**difference, "note": why},
		# The tips leave the drawer before the Z (22.12.2026): what is taken out for the shop comes after
		*(
			[
				{"sign": "\u2212", "label": _("Tips handed out"), "amount": handed_out},
				{"sign": "=", "label": _("After the tips"), "amount": counted - handed_out, "kind": "sum"},
			]
			if round(handed_out, 2)
			else []
		),
		{"sign": "\u2212", "label": _("Taken out of the drawer"), "amount": withdrawn},
		{
			"sign": "=",
			"label": _("Left in the drawer"),
			"amount": counted - handed_out - withdrawn,
			"kind": "end",
		},
	]


def _drawers_in_currency(docs, is_x, home):
	"""The drawers kept in another currency (asked on 2026-12-21), each step by step in that currency, as the one of the company's money.
	What came in says what the books took it for (`home` is the company's currency) and at which rate (24.12.2026)."""
	drawers = {}

	def of_what_came_in(currency, rows):
		worth = currency_drawers.came_in(rows)[1]
		said = f"{that_is_in(home) if is_x else _('Booked for')} {money(worth)} {home}"
		return " \u00b7 ".join([said, *currency_drawers.rates_on_paper(docs, currency, home)])

	for doc in docs:
		for payment in doc.get("payment_reconciliation") or []:
			if not payment.get("currency"):
				continue
			said = drawers.setdefault(
				payment.currency,
				{
					"opening": 0.0,
					"expected": 0.0,
					"counted": 0.0,
					"taken_out": 0.0,
					"whole": True,
					"pieces": Counter(),
					"rows": [],
				},
			)
			said["rows"].append(payment)
			said["opening"] += flt(payment.get("opening_in_currency"))
			said["expected"] += flt(payment.get("expected_in_currency"))
			said["counted"] += flt(payment.get("closing_in_currency"))
			said["pieces"].update(cash_gap.read_pieces(payment.get("pieces")))
			said["taken_out"] += currency_drawers.taken_out(payment)
			said["whole"] = said["whole"] and (is_counted(doc, payment) or not _shown(payment))
	return [
		{
			"currency": currency,
			"symbol": currency_drawers.symbol_of(currency),
			"steps": [
				{"label": _("Float at the opening"), "amount": said["opening"]},
				{
					"sign": "+",
					"label": _("Received in cash"),
					"amount": flt(said["expected"] - said["opening"], 2),
					"note": of_what_came_in(currency, said["rows"]),
				},
				{
					"sign": "=",
					"label": _("Expected in the drawer"),
					"amount": said["expected"],
					"kind": "sum",
				},
				*(
					[
						{
							"label": _("Counted (provisional)") if is_x else _("Counted in the drawer"),
							"amount": said["counted"],
							# The notes that make the count (23.12.2026)
							"note": cash_gap.said_in_pieces(said["pieces"])
							if cash_gap.worth_of(said["pieces"]) == flt(said["counted"], 2)
							else "",
						},
						{
							"label": _("Difference"),
							"amount": flt(said["counted"] - said["expected"], 2),
							"kind": "difference",
						},
					]
					if said["whole"]
					else []
				),
				# Taken out at the closing and what stays, as for the company's money (23.12.2026)
				*(
					[
						{
							"sign": "\u2212",
							"label": _("Taken out of the drawer"),
							"amount": said["taken_out"],
						},
						{
							"sign": "=",
							"label": _("Left in the drawer"),
							"amount": flt(said["counted"] - said["taken_out"], 2),
							"kind": "end",
						},
					]
					if not is_x
					else []
				),
			],
		}
		for currency, said in drawers.items()
	]


def _tickets_of(docs):
	"""The operations the closings counted: their sales, and what else moved the money of the till.

	They are the register's own entries narrowed to each closing, as the cash report lists them; the right on the closing is asked
	again by it."""
	from pos_next.pos_next.report.neopos_register import neopos_register

	sales, other = [], []
	for doc in docs:
		filters = frappe._dict(pos_closing_shift=doc.name)
		neopos_register.apply_closing(filters)
		for entry in neopos_register.get_entries(filters, None):
			is_sale = entry.get("transaction_type") == _("POS Sale")
			about = (
				""
				if is_sale
				else " \u00b7 ".join(filter(None, (entry.get("transaction_type"), entry.get("customer"))))
			)
			(sales if is_sale else other).append(
				{
					"name": entry.get("sales_invoice") or "",
					"about": _("Return") if entry.get("is_return") else about,
					"day": str(entry.get("posting_date") or ""),
					"date": formatdate(entry.get("posting_date")),
					"person": get_fullname(entry.get("owner")) or "",
					"mode": entry.get("mode_of_payment") or "",
					"amount": flt(entry.get("grand_total")),
				}
			)
	return {"sales": sorted(sales, key=lambda sale: (sale["day"], sale["name"])), "other": other}


def _line_in_currency(currency, expected, counted):
	"""What a line of the payments says of a drawer kept in another currency, beside its worth; {} for the company's money."""
	if not currency:
		return {}
	return {
		"symbol": currency_drawers.symbol_of(currency),
		"in_currency": {
			"expected": flt(expected, 2),
			"counted": None if counted is None else flt(counted, 2),
			"difference": None if counted is None else flt(flt(counted) - flt(expected), 2),
		},
	}


def _sheet_of(people, by_mode, is_x, currency, header, pos_profile, figures):
	"""What the A4 sheet draws besides the table of people: the tiles, the drawer, the payments of each person and of the till.

	`people` are the (document, closing figures) of the sessions, `by_mode` the expected and counted amounts per mode of payment.
	It is made once with the report so that the sheet and the roll never say two different things. The tiles are always the same ones,
	at zero when there is nothing to say (22.12.2026): two closings are compared by laying their sheets side by side."""

	def mode_line(doc, payment):
		said = is_counted(doc, payment)
		return {
			"mode": payment.mode_of_payment,
			"expected": flt(payment.expected_amount),
			# None is an amount not counted yet, which is not a drawer with nothing in it
			"counted": flt(payment.closing_amount) if said else None,
			"difference": flt(payment.difference) if said else None,
			**_line_in_currency(
				payment.get("currency"),
				payment.get("expected_in_currency"),
				payment.get("closing_in_currency") if said else None,
			),
		}

	def with_currency(value):
		return f"{money(value)} {currency}".strip()

	from pos_next.paid_online import get_paid_online

	docs = [doc for doc, _closing_figures in people]
	drawer = _drawer_of(docs, is_x, figures["tips_in_cash"])
	others = _drawers_in_currency(docs, is_x, currency)
	at_home = [total for total in by_mode.values() if not total.get("currency")]
	expected = sum(total["expected"] for total in at_home)
	counted = sum(total["counted"] for total in at_home)
	tickets, sessions = figures["tickets"], figures["sessions"]
	tiles = [
		{
			"label": _("Sales"),
			"value": with_currency(figures["sales"]),
			"note": f"{_('Average ticket')} {money(figures['sales'] / tickets if tickets else 0)}",
		},
		{
			"label": _("Tickets"),
			"value": str(tickets),
			"note": _("1 till session") if sessions == 1 else _("{0} till sessions").format(sessions),
		},
		{
			"label": _("Tips", context="Closing"),
			"value": with_currency(figures["tips"]),
			"note": f"{_('Handed out')} {money(figures['tips_paid'])}"
			if figures["tips_paid"]
			else f"{_('in cash')} {money(figures['tips_in_cash'])}"
			if figures["tips"]
			else "",
		},
	]
	if is_x:
		tiles.append(
			{
				"label": _("Expected in the drawer"),
				"value": with_currency(next(step["amount"] for step in drawer if step.get("kind") == "sum")),
				"note": _("Opening float included"),
			}
		)
	else:
		difference = flt(counted - expected, 2)
		# A gap in a drawer of another currency is said beside, in it
		apart = [
			f"{money(step['amount'])} {other['symbol']}"
			for other in others
			for step in other["steps"]
			if step.get("kind") == "difference" and step["amount"]
		]
		# What left the drawers in another currency, and what stays in them, under the company's money (23.12.2026)
		taken, left = (
			[f"{money(other['steps'][step]['amount'])} {other['symbol']}" for other in others]
			for step in (-2, -1)
		)
		stays = [money(drawer[-1]["amount"]), *left]
		tiles += [
			{
				"label": _("Cash Withdrawal"),
				"value": "\n".join([with_currency(figures["withdrawn"]), *taken]),
				"note": f"{_('Left in the drawer')}{chr(10) if left else ' '}{' \u00b7 '.join(stays)}",
			},
			{
				"label": _("Cash difference"),
				"value": with_currency(difference),
				"note": " \u00b7 ".join([*apart, _("To check")]) if difference or apart else _("Balanced"),
				"negative": bool(difference or apart),
			},
		]
	# How far the count is, on an X printed while it is made (22.12.2026)
	to_count = [
		is_counted(doc, payment)
		for doc in docs
		for payment in filter(_shown, doc.get("payment_reconciliation") or [])
	]
	provisional = is_x and any(to_count)
	closed_on = "" if is_x else max((str(doc.period_end_date or "") for doc in docs), default="")
	return {
		"title": _("Till so far (X): nothing is closed") if is_x else _("Till closing (Z)"),
		"subtitle": " \u00b7 ".join(
			part
			for part in (
				*header[1:],
				f"{_('Profile')}: {pos_profile}",
				_days_of(docs),
				_("Closing made on {0}").format(_moment(closed_on)) if closed_on else "",
				_("Provisional count: {0} of {1}").format(sum(to_count), len(to_count))
				if provisional
				else "",
			)
			if part
		),
		"tiles": tiles,
		"drawer": drawer,
		"drawers_in_currency": others,
		"tips": figures["tips_for"],
		"people": [
			{
				"name": _full_name(doc.user),
				"closing": None if is_x else doc.name,
				"opened": _moment(doc.period_start_date),
				# The reopened closing this one replaces, under the name of the person (23.12.2026)
				"replaces": reopening.what_it_replaces(doc),
				"modes": [
					mode_line(doc, payment)
					for payment in filter(_shown, doc.get("payment_reconciliation") or [])
				],
			}
			for doc in docs
		],
		"payments": [
			{
				"mode": mode,
				"expected": total["expected"],
				"counted": total["counted"] if total["whole"] else None,
				"difference": total["counted"] - total["expected"] if total["whole"] else None,
				**_line_in_currency(
					total.get("currency"),
					total["expected_in_currency"],
					total["counted_in_currency"] if total["whole"] else None,
				),
			}
			for mode, total in by_mode.items()
			if total["expected"] or total["counted"]
		],
		# Sold by the till and paid by the guest online: without it the sales and the payments of the sheet would not agree
		"paid_online": sum(flt(online["amount"]) for online in map(get_paid_online, docs) if online),
		"closed": not is_x,
		# Whether the sheet has the columns of the count, and whether that count is provisional
		"counts": not is_x or provisional,
		"provisional": provisional,
		"day": (closed_on or str(now_datetime()))[:10],
	}


# //// Neoffice — the layout is closing_sheet.py's (22.12.2026); both names stay here for whoever reads them from this file.
RECAP_PDF_OPTIONS = closing_sheet.PDF_OPTIONS
render_report_html = closing_sheet.render


def _named(closing_shifts):
	return (
		json.loads(closing_shifts) if isinstance(closing_shifts, str) and closing_shifts else closing_shifts
	) or []


def _with_the_tickets(report, docs):
	"""The report with the list of its tickets: a page of the sheet, a section of the roll."""
	tickets = _tickets_of(docs)
	report["sheet"]["tickets"] = tickets
	for title, entries in ((_("Tickets"), tickets["sales"]), (_("Other movements"), tickets["other"])):
		if entries:
			report["sections"].append(
				{
					"title": f"{title} ({len(entries)})",
					"kind": "tickets",
					"rows": [
						{
							"label": " \u00b7 ".join(filter(None, (entry["name"], entry["mode"]))),
							"value": _figure(entry["amount"]),
						}
						for entry in entries
					],
				}
			)
	return report


def _recap(pos_profile, closing_shifts=None, with_tickets=0, counted=None):
	"""The report of the closings named, or of the sessions still open; the caller has read the access."""
	docs, is_x = _recap_docs(pos_profile, _named(closing_shifts), counted)
	report = build_recap_report(docs, is_x, pos_profile)
	# The sessions still open have no closing to list the tickets of
	return _with_the_tickets(report, docs) if cint(with_tickets) and not is_x else report


def _file_of(pos_profile, report):
	"""The name of the file: what it is, the till, and the day it was made, so that a month of Z sheets sorts itself."""
	kind = "Z" if report["sheet"]["closed"] else "X"
	return f"{kind}-{frappe.scrub(pos_profile)}-{report['sheet']['day']}.pdf"


@frappe.whitelist()
def get_recap_report(
	pos_profile: str,
	closing_shifts=None,
	with_tickets: int | str = 0,
	counted: str | dict | None = None,
):
	"""The recap of the till as the report the roll and the sheet are laid out from (a till manager's).

	`counted`: the amounts typed so far in the closing window, for the sessions still open (see _recap_docs)."""
	_require_till_manager(pos_profile)
	return _recap(pos_profile, closing_shifts, with_tickets, counted)


@frappe.whitelist()
def get_recap_html(
	pos_profile: str,
	closing_shifts=None,
	with_tickets: int | str = 0,
	counted: str | dict | None = None,
):
	"""The recap of the till on an A4 sheet."""
	return {
		"html": closing_sheet.render(get_recap_report(pos_profile, closing_shifts, with_tickets, counted))
	}


@frappe.whitelist()
def get_recap_pdf(
	pos_profile: str,
	closing_shifts=None,
	with_tickets: int | str = 0,
	counted: str | dict | None = None,
):
	"""The recap of the till as a PDF to save (the A4 sheet), a till manager's."""
	_download(pos_profile, get_recap_report(pos_profile, closing_shifts, with_tickets, counted))


def _download(pos_profile, report):
	eod_report.pdf_download(_file_of(pos_profile, report), closing_sheet.render(report), RECAP_PDF_OPTIONS)


def _mail(pos_profile, report, recipients, message, reference_doctype, reference_name):
	closed = report["sheet"]["closed"]
	return eod_report.mail_the_pdf(
		recipients,
		(_("Till closing (Z) - {0}") if closed else _("Recap of all sessions - {0}")).format(pos_profile),
		message or (_("Please find the Z attached.") if closed else _("Please find the recap attached.")),
		_file_of(pos_profile, report),
		closing_sheet.render(report),
		reference_doctype,
		reference_name,
		RECAP_PDF_OPTIONS,
	)


def _print_on_the_roll(pos_profile, report, reference_doctype, reference_name):
	try:
		from cloudprnt.report_ticket import print_report
	except ImportError:
		frappe.throw(_("The till has no receipt printer to print the report on"), frappe.ValidationError)
	return print_report(
		# A table of many columns does not fit a roll: it gets the same facts person by person
		{key: value for key, value in report.items() if key not in ("table", "sheet")},
		pos_profile,
		reference_doctype=reference_doctype,
		reference_name=reference_name,
	)


@frappe.whitelist()
def send_recap_email(
	pos_profile: str,
	recipients: str,
	closing_shifts=None,
	message: str | None = None,
	with_tickets: int | str = 0,
	counted: str | dict | None = None,
):
	"""E-mail the recap of the till (the A4 sheet as a PDF), a till manager's."""
	report = get_recap_report(pos_profile, closing_shifts, with_tickets, counted)
	return _mail(pos_profile, report, recipients, message, "POS Profile", pos_profile)


@frappe.whitelist()
def print_recap_on_till_printer(
	pos_profile: str,
	closing_shifts=None,
	with_tickets: int | str = 0,
	counted: str | dict | None = None,
):
	"""Queue the recap of the till on its CloudPRNT receipt printer."""
	report = get_recap_report(pos_profile, closing_shifts, with_tickets, counted)
	names = _named(closing_shifts)
	return _print_on_the_roll(
		pos_profile,
		report,
		"POS Closing Shift" if names else "POS Profile",
		names[0] if names else pos_profile,
	)


# //// Neoffice — the Z of a closing (22.12.2026): the same sheet for every closing, one session or several. Until then it was offered on the
# //// closings made in a « close every session » only: a session closed by itself had other papers and never this one.
def _reads(closing_shift):
	"""Whoever reads a closing in the desk prints it: a till manager, or the right on the document (a cashier has it on their own)."""
	from pos_next.api.cash_entry import is_till_manager

	return is_till_manager() or bool(frappe.has_permission("POS Closing Shift", "read", doc=closing_shift))


def closings_of_the_z(closing_shift):
	"""The till of a closing and the closings its Z covers: those made together with it, else that one alone.

	Only the closings the reader may read: a cashier who closed with the others gets the Z of their own session."""
	if not _reads(closing_shift):
		eod_report._require_closing_shift_access(closing_shift)
	row = frappe.db.get_value(
		"POS Closing Shift", closing_shift, ["pos_profile", "closing_batch", "docstatus"], as_dict=True
	)
	if not row or row.docstatus != 1:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	names = []
	if row.closing_batch:
		names = frappe.get_all(
			"POS Closing Shift",
			filters={"closing_batch": row.closing_batch, "pos_profile": row.pos_profile, "docstatus": 1},
			order_by="creation asc",
			pluck="name",
		)
	return row.pos_profile, [name for name in names if _reads(name)] or [closing_shift]


def z_file_of(closings, pos_profile, with_tickets=0):
	"""The Z of some closings as a file: {fname, fcontent}, what a mail and an attachment take. The caller has read the access."""
	report = _recap(pos_profile, closings, with_tickets)
	return {
		"fname": _file_of(pos_profile, report),
		"fcontent": eod_report.pdf_of(closing_sheet.render(report), RECAP_PDF_OPTIONS),
	}


@frappe.whitelist()
def get_closing_recap_pdf(closing_shift: str, with_tickets: int | str = 0):
	"""The Z of a closing as a PDF, with the list of its tickets when it is asked for."""
	pos_profile, names = closings_of_the_z(closing_shift)
	_download(pos_profile, _recap(pos_profile, names, with_tickets))


def roll_of_the_z(closing_shift, with_tickets=0):
	"""The till of a closing and its Z as the receipt printer lays it out.

	One session keeps the end-of-day ticket, which also says its movements and its cashier; several get the recap of the till."""
	pos_profile, names = closings_of_the_z(closing_shift)
	if len(names) > 1:
		report = _recap(pos_profile, names, with_tickets)
	else:
		doc = frappe.get_doc("POS Closing Shift", closing_shift)
		report = {**eod_report.build_ticket_report(doc), "sheet": {}}
		if cint(with_tickets):
			_with_the_tickets(report, [doc])
	return pos_profile, {key: value for key, value in report.items() if key not in ("table", "sheet")}
