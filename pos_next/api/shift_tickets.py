# //// Neoffice — added file (no upstream equivalent). The tickets of a till's sessions, listed so that a person can search them
# //// (14.12.2026): time, number, amount, mode of payment, cashier. The X ticket and the closing say what each mode should hold; when a mode is
# //// wrong by an amount (a card terminal that is not wired to the till, a mode chosen by mistake), this is the list in which the ticket is found.
"""The tickets of one or several sessions of a till, as a list to search and to filter.

A cashier lists their own open session; a till manager lists every session of the till, open or closed, and filters by person. The list
adds up to what a drawer should hold, so a till that hides the expected amounts (the blind count) gives it to a till manager only, as it
gives the X ticket. The call reads and changes nothing. The searching and the filtering are the dialog's: a session holds a few hundred
tickets at most, and the list is cut at ``TICKET_LIMIT`` with ``truncated`` set when a till sold more.
"""

import json

import frappe
from frappe import _
from frappe.utils import cint, flt, get_time

from pos_next import total_in_currency
from pos_next.currency_drawers import accepted
from pos_next.currency_payments import carried
from pos_next.paid_online import guest_settled_references, is_paid_online

# More than a busy till sells in a session: the dialog filters what it is given, so the list is cut rather than paged.
TICKET_LIMIT = 2000


def _names_asked(opening_shifts) -> list[str]:
	"""The sessions asked for: nothing, one name, or a list of names (a list, or its JSON text)."""
	if opening_shifts in (None, "", []):
		return []
	if isinstance(opening_shifts, str):
		text = opening_shifts.strip()
		opening_shifts = json.loads(text) if text.startswith("[") else [text]
	if not isinstance(opening_shifts, list | tuple) or not all(
		isinstance(name, str) for name in opening_shifts
	):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	return list(dict.fromkeys(opening_shifts))


def _sessions(pos_profile, opening_shifts) -> list[dict]:
	"""The sessions to list, each checked the way the closing checks it: a cashier's own session, a till manager's any session of the till."""
	from pos_next.api.cash_entry import is_till_manager, require_system_user, require_till_access
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import require_shift_access

	require_system_user()
	if not isinstance(pos_profile, str) or not frappe.db.exists("POS Profile", pos_profile):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	require_till_access(pos_profile)

	blind = frappe.db.get_value(
		"POS Settings", {"pos_profile": pos_profile, "enabled": 1}, "hide_expected_amount"
	)
	if cint(blind) and not is_till_manager():
		frappe.throw(
			_("This till hides the expected amounts: ask a till manager for the list of tickets."),
			frappe.PermissionError,
		)

	names = _names_asked(opening_shifts)
	if not names:
		# Nothing named: the session the caller works in at this till
		names = frappe.get_all(
			"POS Opening Shift",
			filters={
				"pos_profile": pos_profile,
				"user": frappe.session.user,
				"docstatus": 1,
				"status": "Open",
				"pos_closing_shift": ["is", "not set"],
			},
			order_by="period_start_date desc, creation desc",
			pluck="name",
			limit_page_length=1,
		)

	sessions = []
	for name in names:
		opening = require_shift_access(name)
		if opening.pos_profile != pos_profile:
			frappe.throw(_("Not permitted"), frappe.PermissionError)
		sessions.append(
			{
				"opening_shift": name,
				"user": opening.user,
				"full_name": frappe.db.get_value("User", opening.user, "full_name") or opening.user,
				"open": opening.status == "Open" and not opening.pos_closing_shift,
			}
		)
	return sessions


def _tips_of(invoice_names) -> dict[str, float]:
	"""The tips each sale holds, the cancelled ones left out: the records the closing reads (closing_figures)."""
	from pos_next.closing_figures import _tip_records

	tips: dict[str, float] = {}
	for tip in _tip_records(invoice_names):
		tips[tip.sales_invoice] = flt(tips.get(tip.sales_invoice, 0) + flt(tip.amount), 2)
	return tips


def _hhmm(value) -> str:
	"""A posting time as « 14:32 »: the database gives a time of day, or a text with or without fractions.

	Its text is ``8:05:00`` for a morning time (no zero before the hour), so the text is not cut but read as a time.
	"""
	if not value:
		return ""
	try:
		return get_time(value).strftime("%H:%M")
	except (ValueError, TypeError, OverflowError):
		return str(value)[:5]


@frappe.whitelist()
def get_shift_tickets(pos_profile: str, opening_shifts=None):
	"""The submitted sales of some sessions of a till, newest first, each with its payments, tips and cashier.

	``opening_shifts`` names the sessions (a list or its JSON text); with none named it is the caller's own open session at this till.
	A payment row is the money that stayed in the drawer or on the terminal: the change given back is taken off the cash row, as the
	closing takes it off, and a guest's payment made online is marked ``online`` (the closing does not count it).
	"""
	from pos_next.api.cash_entry import is_till_manager
	from pos_next.api.ticket_correction import ordinary_modes, refusals_for_the_list
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import _get_cash_mode_of_payment

	sessions = _sessions(pos_profile, opening_shifts)
	# Whoever reaches these sessions corrects their tickets: a cashier their own (the sessions above are theirs only), a till manager any.
	# A till that hides the expected amounts has already refused the list to a cashier.
	can_correct = True
	result = {
		"pos_profile": pos_profile,
		"sessions": sessions,
		"tickets": [],
		"truncated": False,
		"modes": [],
		"cashiers": [],
		"can_correct": can_correct,
		"correct_modes": ordinary_modes(pos_profile) if can_correct else [],
	}
	if not sessions:
		return result
	by_shift = {session["opening_shift"]: session for session in sessions}

	fields = [
		"name",
		"posa_pos_opening_shift",
		"posting_date",
		"posting_time",
		"customer",
		"customer_name",
		"grand_total",
		"change_amount",
		"is_return",
		"return_against",
	]
	if frappe.db.has_column("Sales Invoice", "restaurant_table"):
		fields.append("restaurant_table")
	invoices = frappe.get_all(
		"Sales Invoice",
		filters={"docstatus": 1, "posa_pos_opening_shift": ["in", list(by_shift)]},
		fields=fields,
		# name last: sales of the same minute keep one order
		order_by="posting_date desc, posting_time desc, name desc",
		limit_page_length=TICKET_LIMIT + 1,
	)
	result["truncated"] = len(invoices) > TICKET_LIMIT
	invoices = invoices[:TICKET_LIMIT]
	if not invoices:
		return result

	names = [invoice.name for invoice in invoices]
	payments_of: dict[str, list] = {}
	for row in frappe.get_all(
		"Sales Invoice Payment",
		filters={"parenttype": "Sales Invoice", "parent": ["in", names]},
		fields=[
			"parent",
			"mode_of_payment",
			"amount",
			"reference_no",
			*total_in_currency.fields_of_the_notes(),
		],
		order_by="parent, idx",
		limit_page_length=0,
	):
		payments_of.setdefault(row.parent, []).append(row)
	online = guest_settled_references(names)
	tips = _tips_of(names)
	cash_mode = _get_cash_mode_of_payment(pos_profile)
	# //// Neoffice — see the change below
	other_currencies = accepted(pos_profile)

	for invoice in invoices:
		session = by_shift[invoice.posa_pos_opening_shift]
		rows = payments_of.get(invoice.name, [])
		payments = [
			{
				"mode_of_payment": row.mode_of_payment,
				"amount": flt(row.amount),
				"online": bool(is_paid_online(row, online.get(invoice.name))),
				# //// Neoffice — the notes of another currency it was made with (asked on 2026-12-25)
				**carried(row),
			}
			for row in rows
		]
		# The change given back never stayed in the drawer: off the cash row, once, as the closing does
		change = flt(invoice.change_amount)
		if change:
			cash = next((payment for payment in payments if payment["mode_of_payment"] == cash_mode), None)
			if cash:
				cash["amount"] = flt(cash["amount"] - change, 2)
			# //// Neoffice — paid with the notes of another currency only: the change left the cash all the same (asked on 2026-12-21)
			elif any(row.mode_of_payment in other_currencies for row in rows):
				payments.append({"mode_of_payment": cash_mode, "amount": -change, "online": False})
		result["tickets"].append(
			{
				"name": invoice.name,
				"opening_shift": session["opening_shift"],
				"user": session["user"],
				"cashier": session["full_name"],
				"date": str(invoice.posting_date),
				"time": _hhmm(invoice.posting_time),
				"customer": invoice.customer_name or invoice.customer,
				"table": invoice.get("restaurant_table") or "",
				"total": flt(invoice.grand_total),
				"tips": flt(tips.get(invoice.name, 0)),
				"is_return": cint(invoice.is_return),
				"return_against": invoice.return_against or "",
				"payments": payments,
			}
		)

	# //// Neoffice — each ticket says its total in the other currency the till takes (asked on 2026-12-25)
	total_in_currency.say(result["tickets"], pos_profile)
	by_mode: dict[str, float] = {}
	for ticket in result["tickets"]:
		for payment in ticket["payments"]:
			by_mode[payment["mode_of_payment"]] = by_mode.get(payment["mode_of_payment"], 0) + abs(
				payment["amount"]
			)
	# The modes that took the most money first: the one to look into is usually among the first
	result["modes"] = [mode for mode, _total in sorted(by_mode.items(), key=lambda item: (-item[1], item[0]))]
	# What a till manager is offered next to each ticket: the correction, or the reason it is not possible (the rule is the correction's own)
	refused = {}
	if can_correct:
		open_shifts = [session["opening_shift"] for session in sessions if session["open"]]
		refused = refusals_for_the_list(
			pos_profile, [ticket["name"] for ticket in result["tickets"]], open_shifts
		)
	for ticket in result["tickets"]:
		ticket["correctable"] = bool(can_correct and ticket["name"] not in refused)
		ticket["why_not"] = refused.get(ticket["name"], "")
	sellers = {ticket["user"] for ticket in result["tickets"]}
	# One entry per person, whatever the number of their sessions
	result["cashiers"] = list(
		{
			session["user"]: {"user": session["user"], "full_name": session["full_name"]}
			for session in sessions
			if session["user"] in sellers
		}.values()
	)
	return result
