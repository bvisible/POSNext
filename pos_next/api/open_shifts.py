# //// Neoffice — added file (no upstream equivalent). The main till (14.12.2026): a till manager sees every open shift
# //// of a till at once, person by person (what each sold, the tips, the amounts expected per payment mode), and closes
# //// them all in one go, each shift closing under its own cashier's name, the way the cashier's own closing dialog
# //// would close it. Upstream knows only a cashier closing their own shift.
import json

import frappe
from frappe import _
from frappe.utils import cint, escape_html, flt, format_datetime, now_datetime

from pos_next.api import eod_report
from pos_next.api.eod_report import _figure, _on_a4, _the_shift_so_far


def _require_till_manager():
	"""The whole till's money is a till manager's: a cashier sees and closes their own shift only."""
	from pos_next.api.cash_entry import is_till_manager, require_system_user

	require_system_user()
	if not is_till_manager():
		frappe.throw(
			_("Only a till manager may see and close all the sessions of a till."), frappe.PermissionError
		)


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
	_require_till_manager()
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
		"average_ticket": flt(figures.average_ticket),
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
			}
			for row in doc.get("payment_reconciliation") or []
		],
	}


def _recap_line(row):
	"""One shift, as the figures of _the_shift_in_figures, in the shape the recap table takes."""
	return {
		"name": row["full_name"] or row["user"],
		"tickets": row["tickets"],
		"grand_total": row["grand_total"],
		"tips_total": row["tips_total"],
		"average_ticket": row["average_ticket"],
		"payments": row["payments"],
		"closed": False,
	}


@frappe.whitelist()
def get_shift_recap_table(opening_shift: str):
	"""The recap table of ONE open shift (20.12.2026): the same row, with the same columns, as the main till's table, for a closing of
	a single session. The access is the shift's own (a cashier reads theirs, a till manager any), and a till that hides the expected
	amounts gives it to a till manager only, as the X ticket does (_the_shift_so_far refuses anyone else)."""
	return recap_table([_recap_line(_the_shift_in_figures(opening_shift))], is_x=True)


@frappe.whitelist()
def get_open_shifts_recap(pos_profile: str):
	"""Every open shift of a till, person by person, with the totals of the whole till (a till manager's view)."""
	_require_till_manager()
	rows = [_the_shift_in_figures(name) for name in _open_shift_names(pos_profile)]
	by_mode = {}
	for row in rows:
		for payment in row["payments"]:
			by_mode[payment["mode_of_payment"]] = (
				by_mode.get(payment["mode_of_payment"], 0) + payment["expected_amount"]
			)
	tickets = sum(row["invoices"] for row in rows)
	tips = sum(row["tips_total"] for row in rows)
	grand_total = sum(row["grand_total"] for row in rows)
	return {
		"pos_profile": pos_profile,
		"shifts": rows,
		# The same table the A4 recap prints: a row per person, a column per mode of payment, the total of the till
		"table": recap_table([_recap_line(row) for row in rows], is_x=True),
		"totals": {
			"sessions": len(rows),
			"invoices": tickets,
			"grand_total": grand_total,
			"tips_total": tips,
			# The average ticket leaves the tips out, as each person's own does.
			"average_ticket": (grand_total - tips) / tickets if tickets else 0,
			"expected_by_mode": by_mode,
		},
	}


def _counted_by_shift(counted):
	counted = json.loads(counted) if isinstance(counted, str) else counted
	return counted if isinstance(counted, dict) else {}


def _closing_payload(opening_shift, counted_modes):
	"""What the cashier's own closing dialog would send for this shift, each mode counted as given."""
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import closing_figures_of_opening

	stored = frappe.get_doc("POS Opening Shift", opening_shift)
	payload = closing_figures_of_opening(json.loads(json.dumps(stored.as_dict(), default=str)))
	payload["doctype"] = "POS Closing Shift"
	for row in payload["payment_reconciliation"]:
		row["closing_amount"] = flt(counted_modes.get(row["mode_of_payment"]))
	# Nothing is taken out of the drawer by this closing: what is counted stays in it, a cash movement takes it out after.
	cash = next(
		(
			row
			for row in payload["payment_reconciliation"]
			if frappe.db.get_value("Mode of Payment", row["mode_of_payment"], "type") == "Cash"
		),
		None,
	)
	payload["cash_withdrawal_amount"] = 0
	payload["cash_remaining_balance"] = flt(cash["closing_amount"]) if cash else 0
	return payload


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


@frappe.whitelist()
def close_open_shifts(pos_profile: str, counted):
	"""Close every open shift of a till, each as its own cashier's closing, from the amounts counted for each person.

	`counted` is {opening shift: {payment mode: amount counted}}. Nothing is closed until every person who holds money has been
	counted. A shift that cannot be closed is left open and said, the others are closed anyway."""
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import submit_closing_shift

	_require_till_manager()
	names = _open_shift_names(pos_profile)
	counted = _counted_by_shift(counted)
	missing = _missing_counts([_the_shift_in_figures(name) for name in names], counted)
	if missing:
		frappe.throw(
			_("Count every payment mode of every session before closing: {0}").format("; ".join(missing)),
			title=_("Amounts missing"),
		)

	closed, failed = [], []
	for name in names:
		who = frappe.db.get_value("POS Opening Shift", name, "user")
		savepoint = "close_open_shift"
		frappe.db.savepoint(savepoint)
		try:
			closing = submit_closing_shift(
				json.dumps(_closing_payload(name, counted.get(name) or {}), default=str)
			)
		except Exception as error:
			frappe.db.rollback(save_point=savepoint)
			frappe.log_error(f"Closing all sessions: {name} not closed"[:140], frappe.get_traceback())
			failed.append(
				{"opening_shift": name, "user": who, "full_name": _full_name(who), "error": str(error)}
			)
			continue
		doc = frappe.get_doc("POS Closing Shift", closing)
		closed.append(
			{
				"opening_shift": name,
				"closing_shift": closing,
				"user": who,
				"full_name": _full_name(who),
				"grand_total": flt(doc.grand_total),
				"difference": sum(flt(row.difference) for row in doc.payment_reconciliation),
			}
		)
	return {"closed": closed, "failed": failed}


# //// Neoffice — the recap of the whole till (14.12.2026): one sheet, person by person with the totals of the till. While the sessions
# //// are open it is the X recap (what each holds so far, nothing counted, nothing closed); after the closing of all of them it is the
# //// recap of those closings (what each counted and the difference). It is laid out like the end-of-day report: the receipt printer
# //// takes the same title / sections / foot, and an A4 sheet is drawn from the same lines.
def _recap_docs(pos_profile, closing_shifts):
	"""The documents the recap reads: the closings named (all of this till's, submitted), else the open shifts of the till as X reports."""
	names = (
		json.loads(closing_shifts) if isinstance(closing_shifts, str) and closing_shifts else closing_shifts
	)
	if not names:
		return [_the_shift_so_far(name) for name in _open_shift_names(pos_profile)], True
	docs = [frappe.get_doc("POS Closing Shift", name) for name in names]
	if any(doc.docstatus != 1 or doc.pos_profile != pos_profile for doc in docs):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	return docs, False


def _shown(payment):
	return any(flt(payment.get(field)) for field in ("opening_amount", "expected_amount", "closing_amount"))


def recap_table(lines, is_x):
	"""The recap of a till as a table: a row per person, a column per mode of payment, a total row.

	`lines` are dicts (name, tickets, grand_total, tips_total, average_ticket, payments, closed); each payment is a dict
	(mode_of_payment, opening_amount, expected_amount, closing_amount, difference). A mode's column is what came in by that mode
	(its expected amount less the float it opened with, tips included); « Expected drawer » is the cash the drawer should hold, the
	float included. « Sales » and « Average ticket » leave the tips out. A closed recap says each person's difference instead of
	leaving it to the closing documents.
	"""
	modes = []
	for line in lines:
		for payment in line["payments"]:
			mode = payment["mode_of_payment"]
			if mode not in modes and (
				flt(payment.get("expected_amount")) - flt(payment.get("opening_amount"))
				or flt(payment.get("opening_amount"))
			):
				modes.append(mode)
	cash_modes = {mode for mode in modes if frappe.db.get_value("Mode of Payment", mode, "type") == "Cash"}

	def figures(line):
		received = {mode: 0.0 for mode in modes}
		drawer = difference = opening = 0.0
		for payment in line["payments"]:
			mode = payment["mode_of_payment"]
			if mode in received:
				received[mode] += flt(payment.get("expected_amount")) - flt(payment.get("opening_amount"))
			if mode in cash_modes:
				drawer += flt(payment.get("expected_amount"))
				opening += flt(payment.get("opening_amount"))
			difference += flt(payment.get("difference"))
		sales = flt(line["grand_total"]) - flt(line["tips_total"])
		return {
			"tickets": cint(line["tickets"]),
			"sales": sales,
			"average": flt(line["average_ticket"]),
			"received": received,
			"tips": flt(line["tips_total"]),
			"opening": opening,
			"drawer": drawer,
			"difference": difference,
		}

	per_person = [(line, figures(line)) for line in lines]
	columns = [
		{"label": _("Person")},
		{"label": _("Tickets"), "numeric": True},
		{"label": _("Sales"), "numeric": True},
		{"label": _("Average ticket"), "numeric": True},
		*({"label": mode, "numeric": True} for mode in modes),
		{"label": _("Tips"), "numeric": True},
		# The float each drawer was opened with (20.12.2026): what it must keep, and what the day adds to it
		{"label": _("Opening float"), "numeric": True, "key": "opening_float"},
		{"label": _("Expected drawer"), "numeric": True},
		*([] if is_x else [{"label": _("Difference"), "numeric": True}]),
		{"label": _("Status")},
	]

	def cells(name, f, status):
		return [
			name,
			str(f["tickets"]),
			_figure(f["sales"]),
			_figure(f["average"]),
			*(_figure(f["received"][mode]) for mode in modes),
			_figure(f["tips"]),
			_figure(f["opening"]),
			_figure(f["drawer"]),
			*([] if is_x else [_figure(f["difference"])]),
			status,
		]

	rows = [
		cells(line["name"], f, _("Session closed") if line.get("closed") else _("Session open"))
		for line, f in per_person
	]
	tickets = sum(f["tickets"] for _line, f in per_person)
	sales = sum(f["sales"] for _line, f in per_person)
	total = {
		"tickets": tickets,
		"sales": sales,
		"average": flt(sales / tickets, 2) if tickets else 0.0,
		"received": {mode: sum(f["received"][mode] for _line, f in per_person) for mode in modes},
		"tips": sum(f["tips"] for _line, f in per_person),
		"opening": sum(f["opening"] for _line, f in per_person),
		"drawer": sum(f["drawer"] for _line, f in per_person),
		"difference": sum(f["difference"] for _line, f in per_person),
	}
	return {
		"columns": columns,
		"rows": rows,
		"total": cells(_("Total"), total, ""),
		"note": _(
			"Sales and Average ticket leave the tips out. The columns of the modes of payment are what came in by each mode, "
			"tips included. Opening float is what each drawer was opened with. Expected drawer is the cash the drawer should hold, "
			"the opening float included."
		),
	}


def build_recap_report(docs, is_x, pos_profile):
	"""The recap of several shifts (X reports or closings) as the title, the sections and the foot the receipt printer lays out."""
	from pos_next.closing_figures import get_closing_figures

	people, by_mode, tips_for = [], {}, {}
	grand_total = tips_total = tickets = invoices = 0
	for doc in docs:
		figures = get_closing_figures(doc)
		people.append((doc, figures))
		grand_total += flt(doc.grand_total)
		tips_total += flt(figures.tips_total)
		tickets += cint(figures.tickets)
		invoices += len(doc.get("pos_transactions") or [])
		for payment in doc.get("payment_reconciliation") or []:
			total = by_mode.setdefault(payment.mode_of_payment, {"expected": 0, "counted": 0})
			total["expected"] += flt(payment.expected_amount)
			total["counted"] += flt(payment.closing_amount)
		for person in figures.tips_by_person:
			label = person["person"] or _("Tips")
			tips_for[label] = tips_for.get(label, 0) + flt(person["amount"])

	address_name = frappe.db.get_value("POS Profile", pos_profile, "company_address")
	address = (
		frappe.db.get_value("Address", address_name, ["address_line1", "pincode", "city"], as_dict=True)
		if address_name
		else None
	)
	header = [(docs[0].company if docs else None) or "Neopos"]
	if address:
		header.append(f"{address.address_line1 or ''}, {address.pincode or ''} {address.city or ''}")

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
			rows.append({"label": _("Expected"), "value": _figure(payment.expected_amount)})
			if not is_x:
				difference = flt(payment.difference)
				tag = f" {_('SHORT')}" if difference < 0 else f" {_('OVER')}" if difference > 0 else ""
				rows += [
					{"label": _("Counted"), "value": _figure(payment.closing_amount)},
					{"label": _("Difference"), "value": _figure(difference) + tag},
				]
		sections.append({"title": _full_name(doc.user), "rows": rows})

	payment_rows = []
	for mode, total in by_mode.items():
		if not (total["expected"] or total["counted"]):
			continue
		difference = total["counted"] - total["expected"]
		payment_rows.append({"text": mode, "bold": True})
		payment_rows.append({"label": _("Expected"), "value": _figure(total["expected"])})
		if not is_x:
			payment_rows += [
				{"label": _("Counted"), "value": _figure(total["counted"])},
				{"label": _("Difference"), "value": _figure(difference)},
			]
	sections.append({"title": _("Payments"), "rows": payment_rows or [{"text": _("No payment rows")}]})

	if tips_for:
		tip_rows = [{"label": person, "value": _figure(amount)} for person, amount in tips_for.items()]
		tip_rows.append({"label": _("Tips"), "value": _figure(sum(tips_for.values())), "bold": True})
		sections.append({"title": _("Tips to hand out"), "rows": tip_rows})

	expected = sum(total["expected"] for total in by_mode.values())
	counted = sum(total["counted"] for total in by_mode.values())
	if is_x:
		final = [{"label": _("Total Expected"), "value": _figure(expected), "bold": True}]
	else:
		final = [
			{"label": _("Total Expected"), "value": _figure(expected)},
			{"label": _("Total Counted"), "value": _figure(counted)},
			{"label": _("Short / Over"), "value": _figure(counted - expected), "bold": True},
		]
	sections.append({"title": _("Final Summary"), "rows": final})

	return {
		"title": _("X RECAP OF ALL SESSIONS (NOT CLOSED)") if is_x else _("RECAP OF ALL SESSIONS"),
		"lines": header,
		"table": recap_table(
			[
				{
					"name": _full_name(doc.user),
					"tickets": figures.tickets,
					"grand_total": doc.grand_total,
					"tips_total": figures.tips_total,
					"average_ticket": figures.average_ticket,
					"payments": [
						{
							"mode_of_payment": row.mode_of_payment,
							"opening_amount": row.opening_amount,
							"expected_amount": row.expected_amount,
							"closing_amount": row.closing_amount,
							"difference": row.difference,
						}
						for row in doc.get("payment_reconciliation") or []
					],
					"closed": not is_x,
				}
				for doc, figures in people
			],
			is_x,
		),
		"sections": sections,
		"footer": [
			*([_("The sessions are still open: nothing was closed.")] if is_x else []),
			f"{_('Printed at')} {format_datetime(now_datetime())}",
			f"{_('Printed by')} {frappe.session.user}",
			"Neopos",
		],
	}


def _table_html(table):
	"""The recap table on an A4 sheet: heads, a row per person, a bold total row, the note under it."""

	def cell(tag, column, value, extra=""):
		side = ' class="n"' if column.get("numeric") else ""
		return f"<{tag}{side}{extra}>{escape_html(value)}</{tag}>"

	columns = table["columns"]
	head = "".join(cell("th", column, column["label"]) for column in columns)
	body = "".join(
		"<tr>"
		+ "".join(cell("td", column, value) for column, value in zip(columns, row, strict=True))
		+ "</tr>"
		for row in table["rows"]
	)
	total = (
		'<tr class="total">'
		+ "".join(cell("td", column, value) for column, value in zip(columns, table["total"], strict=True))
		+ "</tr>"
	)
	return (
		f'<table class="recap-table"><thead><tr>{head}</tr></thead><tbody>{body}{total}</tbody></table>'
		f'<p class="note">{escape_html(table["note"])}</p>'
	)


def render_report_html(report):
	"""A report (title, lines, sections, foot) on an A4 sheet: the same lines as on the roll, in a plain printable layout."""
	parts = [
		"<style>@page { size: A4; margin: 14mm } "
		".recap { font-family: Karla, Arial, sans-serif; color: #141414; font-size: 11pt; max-width: 180mm; margin: 0 auto } "
		".recap h1 { font-size: 18pt; margin: 0 0 4px; text-align: center } "
		".recap .lines { text-align: center; color: #555; margin-bottom: 14px } "
		".recap h2 { font-size: 12pt; margin: 14px 0 4px; padding-bottom: 2px; border-bottom: 1px solid #141414 } "
		".recap table { width: 100%; border-collapse: collapse } "
		".recap td { padding: 2px 0 } .recap td.v { text-align: right; white-space: nowrap } "
		".recap .b { font-weight: bold } .recap .foot { margin-top: 18px; color: #555; font-size: 9pt; text-align: center } "
		".recap section { break-inside: avoid } "
		".recap-table { font-size: 9pt } "
		".recap-table th { text-align: left; font-size: 8pt; letter-spacing: .04em; text-transform: uppercase; color: #555; "
		"padding: 4px 6px; border-bottom: 1px solid #ccc } "
		".recap-table td { padding: 6px; border-bottom: 1px solid #eee } .recap-table .n { text-align: right; white-space: nowrap } "
		".recap-table tr.total td { border-top: 2px solid #141414; border-bottom: 0; font-weight: bold } "
		".recap .note { color: #555; font-size: 9pt; margin: 8px 0 0 } .recap h2.detail { break-before: page }</style>",
		'<div class="recap">',
		f"<h1>{escape_html(report['title'])}</h1>",
		f'<div class="lines">{"<br>".join(escape_html(line) for line in report["lines"])}</div>',
	]
	table = report.get("table")
	if table:
		parts.append(_table_html(table))
		parts.append(f'<h2 class="detail">{escape_html(_("Detail by person"))}</h2>')
	for section in report["sections"]:
		if table and section.get("in_table"):
			continue
		parts.append(f"<section><h2>{escape_html(section['title'])}</h2><table>")
		for row in section["rows"]:
			bold = ' class="b"' if row.get("bold") else ""
			if "text" in row:
				parts.append(f'<tr><td colspan="2"{bold}>{escape_html(row["text"])}</td></tr>')
			else:
				parts.append(
					f'<tr{bold}><td>{escape_html(row["label"])}</td><td class="v">{escape_html(row["value"])}</td></tr>'
				)
		parts.append("</table></section>")
	parts.append(
		f'<div class="foot">{"<br>".join(escape_html(line) for line in report["footer"])}</div></div>'
	)
	return "".join(parts)


@frappe.whitelist()
def get_recap_report(pos_profile: str, closing_shifts=None):
	"""The recap of the till as the report the roll and the sheet are laid out from (a till manager's)."""
	_require_till_manager()
	docs, is_x = _recap_docs(pos_profile, closing_shifts)
	return build_recap_report(docs, is_x, pos_profile)


@frappe.whitelist()
def get_recap_html(pos_profile: str, closing_shifts=None):
	"""The recap of the till on an A4 sheet."""
	report = get_recap_report(pos_profile, closing_shifts)
	with _on_a4():
		return {"html": render_report_html(report)}


@frappe.whitelist()
def get_recap_pdf(pos_profile: str, closing_shifts=None):
	"""The recap of the till as a PDF to save (the A4 sheet), a till manager's."""
	_require_till_manager()
	eod_report.pdf_download(
		f"recap-{frappe.scrub(pos_profile)}.pdf", get_recap_html(pos_profile, closing_shifts)["html"]
	)


@frappe.whitelist()
def send_recap_email(pos_profile: str, recipients: str, closing_shifts=None, message: str | None = None):
	"""E-mail the recap of the till (the A4 sheet as a PDF), a till manager's."""
	_require_till_manager()
	html = get_recap_html(pos_profile, closing_shifts)["html"]
	return eod_report.mail_the_pdf(
		recipients,
		_("Recap of all sessions - {0}").format(pos_profile),
		message or _("Please find the recap attached."),
		f"recap-{frappe.scrub(pos_profile)}.pdf",
		html,
		"POS Profile",
		pos_profile,
	)


@frappe.whitelist()
def print_recap_on_till_printer(pos_profile: str, closing_shifts=None):
	"""Queue the recap of the till on its CloudPRNT receipt printer."""
	report = get_recap_report(pos_profile, closing_shifts)
	try:
		from cloudprnt.report_ticket import print_report
	except ImportError:
		frappe.throw(_("The till has no receipt printer to print the report on"), frappe.ValidationError)
	names = (
		json.loads(closing_shifts) if isinstance(closing_shifts, str) and closing_shifts else closing_shifts
	)
	return print_report(
		# A table of many columns does not fit a roll: it gets the same facts person by person
		{key: value for key, value in report.items() if key != "table"},
		pos_profile,
		reference_doctype="POS Closing Shift" if names else "POS Profile",
		reference_name=names[0] if names else pos_profile,
	)
