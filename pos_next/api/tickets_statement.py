# //// Neoffice — added file (no upstream equivalent). The statement of the tickets of a closing (20.12.2026): the list the manager has in front of
# //// them on the screen (its filters, its order), on an A4 sheet with a box per ticket, ticked or empty. A till that is not wired to its card
# //// terminal gets a mode of payment wrong now and then (cash typed for card); the manager finds it by holding this sheet against the terminal's
# //// own slip and marking what matches, before the closing.
"""The statement of the tickets of some sessions of a till, as a PDF.

The screen chooses what is listed (search, day, cashier, payment mode) and the order; the server only draws it. It never trusts the names it is
sent: it reads the sessions again with the access of ``get_shift_tickets`` (a cashier's own session, a till manager's any session of the till,
the blind count refused to a cashier) and prints the tickets of that list whose names it was given, in the order it was given them.
"""

import json

import frappe
from frappe import _
from frappe.utils import escape_html, flt, format_datetime, now_datetime

from pos_next.api import eod_report
from pos_next.api.shift_tickets import get_shift_tickets

# A4 portrait with a margin on every side, in mm: Chrome reads the paper as a width and a height
STATEMENT_PDF_OPTIONS = {
	"page-width": "210mm",
	"page-height": "297mm",
	"margin-top": "12mm",
	"margin-bottom": "12mm",
	"margin-left": "12mm",
	"margin-right": "12mm",
}

# What a screen filter may say, in words: a handful of short lines
MAX_FILTERS = 8
MAX_FILTER_LENGTH = 200


def _text_list(value, limit) -> list[str]:
	"""A list of texts from a list or its JSON text; anything else is refused. At most ``limit`` items."""
	if value in (None, ""):
		return []
	if isinstance(value, str):
		value = json.loads(value)
	if not isinstance(value, list | tuple) or not all(isinstance(item, str) for item in value):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	return list(value)[:limit]


def _box(ticked: bool) -> str:
	"""The box of a ticket: a square, with a tick in it when the ticket was ticked on the screen."""
	mark = (
		'<path d="M2.2 5.3l2.1 2.1 3.6-4.4" fill="none" stroke="#141414" stroke-width="1.5"/>'
		if ticked
		else ""
	)
	return (
		'<svg class="box" viewBox="0 0 10 10" width="4.4mm" height="4.4mm" role="img">'
		'<rect x=".6" y=".6" width="8.8" height="8.8" rx=".6" fill="none" stroke="#141414" stroke-width="1"/>'
		f"{mark}</svg>"
	)


def _day(iso: str) -> str:
	"""« 2026-12-20 » as « 20.12.2026 », as the screen writes it."""
	parts = str(iso or "").split("-")
	return f"{parts[2]}.{parts[1]}.{parts[0]}" if len(parts) == 3 else ""


def _payments(ticket) -> str:
	"""What the ticket was paid with: « Card 45.50 », one line per payment (a pass of a card each), online said so."""
	lines = []
	for payment in ticket["payments"]:
		text = f"{escape_html(payment['mode_of_payment'])} {eod_report._figure(payment['amount'])}"
		if payment.get("online"):
			text += f" <span class=\"online\">{escape_html(_('Paid online'))}</span>"
		lines.append(f"<div>{text}</div>")
	return "".join(lines)


def _totals(tickets, ticked_names):
	"""What each mode took in the tickets listed, in the ones ticked and in the ones left: the figures to hold against the terminal's slip."""
	listed: dict[str, float] = {}
	ticked: dict[str, float] = {}
	total = ticked_total = tips = 0.0
	for ticket in tickets:
		on = ticket["name"] in ticked_names
		total += flt(ticket["total"])
		tips += flt(ticket["tips"])
		if on:
			ticked_total += flt(ticket["total"])
		for payment in ticket["payments"]:
			mode = payment["mode_of_payment"]
			listed[mode] = flt(listed.get(mode, 0) + flt(payment["amount"]), 2)
			if on:
				ticked[mode] = flt(ticked.get(mode, 0) + flt(payment["amount"]), 2)
	return listed, ticked, flt(total, 2), flt(ticked_total, 2), flt(tips, 2)


def render_statement_html(listing, names, ticked_names, filters) -> str:
	"""The statement on an A4 sheet: its head, a row per ticket in the order of ``names``, and what each mode took (listed, ticked, left).

	``listing`` is the answer of ``get_shift_tickets``; a name it does not hold is not printed.
	"""
	by_name = {ticket["name"]: ticket for ticket in listing["tickets"]}
	tickets = [by_name[name] for name in dict.fromkeys(names) if name in by_name]
	ticked_names = {name for name in ticked_names if name in by_name}
	several_cashiers = len({ticket["user"] for ticket in tickets}) > 1

	def cell(value, css=""):
		return f'<td class="{css}">{value}</td>' if css else f"<td>{value}</td>"

	head = (
		f'<th class="c">{escape_html(_("Ticked"))}</th>'
		f"<th>{escape_html(_('Date'))}</th>"
		f"<th>{escape_html(_('Number'))}</th>"
		+ (f"<th>{escape_html(_('Cashier'))}</th>" if several_cashiers else "")
		+ f"<th>{escape_html(_('Customer'))}</th>"
		f"<th>{escape_html(_('Payment'))}</th>"
		f'<th class="n">{escape_html(_("Total"))}</th>'
	)
	body = []
	for ticket in tickets:
		number = escape_html(ticket["name"])
		if ticket["is_return"]:
			number += f' <span class="return">{escape_html(_("Return"))}</span>'
		customer = escape_html(ticket["customer"] or "")
		if ticket["table"]:
			customer += (
				f' <span class="muted">· {escape_html(_("Table"))} {escape_html(ticket["table"])}</span>'
			)
		body.append(
			"<tr>"
			+ cell(_box(ticket["name"] in ticked_names), "c")
			+ cell(
				f"{_day(ticket['date'])}<br><span class=\"muted\">{escape_html(ticket['time'])}</span>",
				"nowrap",
			)
			+ cell(number, "nowrap")
			+ (cell(escape_html(ticket["cashier"])) if several_cashiers else "")
			+ cell(customer)
			+ cell(_payments(ticket))
			+ cell(eod_report._figure(ticket["total"]), "n nowrap")
			+ "</tr>"
		)

	listed, ticked, total, ticked_total, tips = _totals(tickets, ticked_names)
	modes = sorted(listed, key=lambda mode: (-abs(listed[mode]), mode))
	totals_rows = "".join(
		"<tr>"
		f"<td>{escape_html(mode)}</td>"
		f'<td class="n">{eod_report._figure(listed[mode])}</td>'
		f'<td class="n">{eod_report._figure(ticked.get(mode, 0))}</td>'
		f'<td class="n">{eod_report._figure(listed[mode] - ticked.get(mode, 0))}</td>'
		"</tr>"
		for mode in modes
	)
	totals_rows += (
		'<tr class="sum">'
		f"<td>{escape_html(_('Total'))}</td>"
		f'<td class="n">{eod_report._figure(total)}</td>'
		f'<td class="n">{eod_report._figure(ticked_total)}</td>'
		f'<td class="n">{eod_report._figure(total - ticked_total)}</td>'
		"</tr>"
	)
	days = sorted({ticket["date"] for ticket in tickets if ticket["date"]})
	period = (
		""
		if not days
		else _day(days[0])
		if days[0] == days[-1]
		else f"{_day(days[0])} \u2013 {_day(days[-1])}"
	)
	narrowed = " · ".join(escape_html(text[:MAX_FILTER_LENGTH]) for text in filters) or escape_html(
		_("Every ticket of the list")
	)
	tips_line = (
		f'<p class="muted">{escape_html(_("of which tips"))} {eod_report._figure(tips)}</p>' if tips else ""
	)

	return (
		"<style>"
		".st { font-family: Karla, Arial, sans-serif; color: #141414; font-size: 9pt } "
		".st h1 { font-size: 17pt; margin: 0 0 3px } "
		".st .lines { color: #555; margin: 0 0 1px } "
		".st table { width: 100%; border-collapse: collapse } "
		".st thead { display: table-header-group } "
		".st tr { break-inside: avoid } "
		".st th { text-align: left; font-size: 7.5pt; letter-spacing: .04em; text-transform: uppercase; color: #555; "
		"padding: 3px 4px; border-bottom: 1.5px solid #141414 } "
		".st td { padding: 4px; border-bottom: .5px solid #bdbdbd; vertical-align: top } "
		".st .c { text-align: center; width: 9mm } .st .n { text-align: right } .st .nowrap { white-space: nowrap } "
		".st .muted { color: #666 } .st .return { color: #b3261e; font-size: 7.5pt } .st .online { color: #1d4ed8; font-size: 7.5pt } "
		".st .box { vertical-align: middle } "
		".st .totals { margin-top: 14px; width: 105mm; break-inside: avoid } "
		".st .totals h2 { font-size: 10pt; margin: 0 0 4px } "
		".st .totals td, .st .totals th { padding: 3px 4px } "
		".st .sum td { font-weight: bold; border-top: 1.5px solid #141414 } "
		"</style>"
		'<div class="st">'
		f"<h1>{escape_html(_('Statement of the tickets'))}</h1>"
		f'<p class="lines"><b>{escape_html(listing["pos_profile"])}</b>'
		+ (f" · {escape_html(period)}" if period else "")
		+ f" · {escape_html(_('{0} tickets').format(len(tickets)))}</p>"
		f'<p class="lines">{narrowed}</p>'
		f'<p class="lines muted">{escape_html(_("Printed at"))} {escape_html(format_datetime(now_datetime()))}'
		f" · {escape_html(frappe.db.get_value('User', frappe.session.user, 'full_name') or frappe.session.user)}</p>"
		f'<table style="margin-top: 8px"><thead><tr>{head}</tr></thead><tbody>{"".join(body)}</tbody></table>'
		'<div class="totals">'
		f"<h2>{escape_html(_('Ticked {0} of {1}').format(len(ticked_names), len(tickets)))}</h2>"
		f"<table><thead><tr><th>{escape_html(_('Payment'))}</th>"
		f'<th class="n">{escape_html(_("Listed"))}</th><th class="n">{escape_html(_("Ticked"))}</th>'
		f'<th class="n">{escape_html(_("Left to tick"))}</th></tr></thead><tbody>{totals_rows}</tbody></table>'
		f"{tips_line}"
		"</div></div>"
	)


@frappe.whitelist(methods=["POST"])
def get_statement_pdf(pos_profile: str, opening_shifts=None, tickets=None, checked=None, filters=None):
	"""Answer with the PDF of the statement of the tickets named, in the order named.

	``tickets`` are the numbers of the tickets in front of the person, ``checked`` the ones they ticked, ``filters`` what narrows the list, in
	words. The sessions are read again with the access of the ticket list: what is not in them is not printed.
	"""
	listing = get_shift_tickets(pos_profile, opening_shifts)
	names = _text_list(tickets, len(listing["tickets"]))
	ticked = set(_text_list(checked, len(listing["tickets"])))
	words = _text_list(filters, MAX_FILTERS)
	known = {ticket["name"] for ticket in listing["tickets"]}
	if not [name for name in names if name in known]:
		frappe.throw(_("No ticket to print."))
	eod_report.pdf_download(
		f"tickets-{frappe.scrub(pos_profile)}.pdf",
		render_statement_html(listing, names, ticked, words),
		STATEMENT_PDF_OPTIONS,
	)
