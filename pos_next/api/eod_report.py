# //// Neoffice — added file (no upstream equivalent). Upstream can only print the end-of-day
# //// report. Here the report is also kept as a PDF attached to the POS Closing Shift, and can
# //// be sent by e-mail, so it can be found and forwarded without a printer
# //// (neoffice-maintenance#1235).
import json
from contextlib import contextmanager

import frappe
from frappe import _
from frappe.utils import cint, flt, format_datetime, get_fullname, now_datetime, validate_email_address
from frappe.utils.pdf import get_pdf
from frappe.utils.synchronization import filelock

from pos_next import cash_gap, currency_drawers
from pos_next.closing_figures import tips_paid
from pos_next.currency_payments import that_is_in

EOD_PRINT_FORMAT = "POS Next EOD Report"


# //// Neoffice — the report's layout (80 mm roll or A4 sheet) is read by its print format from the request's `paper`. The till's
# //// browser print and PDF link send `paper=a4`; a PDF or an e-mail made on the server has no request to read it from, so it
# //// is set around the call. Only the QZ Tray print of a roll leaves it out, and that one keeps the 80 mm layout.
@contextmanager
def _on_a4():
	"""Render the end-of-day report on an A4 sheet (see the print format) for what runs inside the block."""
	previous = frappe.form_dict.get("paper")
	frappe.form_dict["paper"] = "a4"
	try:
		yield
	finally:
		if previous is None:
			frappe.form_dict.pop("paper", None)
		else:
			frappe.form_dict["paper"] = previous


def _file_name(closing_shift):
	return f"{closing_shift}-end-of-day-report.pdf"


def _require_closing_shift_access(closing_shift):
	"""Same gate as the till's money endpoints: a desk account that may work at this till.

	//// Neoffice — and the rule of the shift itself (pos_closing_shift.require_shift_access): a till manager reads the report
	//// of any closing, a cashier the one of their own closing. Until 13.12.2026 any cashier who may use the till read, printed
	//// and e-mailed the closing of a colleague, and a cashier assigned to no till passed too (« as every cashier does »).
	"""
	from pos_next.api.cash_entry import is_till_manager, require_system_user, require_till_access

	require_system_user()
	closing = frappe.db.get_value("POS Closing Shift", closing_shift, ["pos_profile", "user"], as_dict=True)
	if not closing:
		frappe.throw(_("Closing shift not found"), frappe.DoesNotExistError)
	if not is_till_manager() and closing.user != frappe.session.user:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	require_till_access(closing.pos_profile)


def _parse_recipients(recipients):
	if isinstance(recipients, str):
		recipients = [
			r.strip() for r in recipients.replace(";", ",").replace("\n", ",").split(",") if r.strip()
		]
	return [validate_email_address(r, throw=True) for r in recipients or []]


# //// Neoffice — the report that is mailed and the one kept on the closing are the Z sheet (22.12.2026), the paper every closing prints
# //// (open_shifts, closing_sheet): the A4 layout of the 80 mm ticket, which they were until then, was a second look for the same figures.
def _send(closing_shift, recipients, message=None, closings=None, with_tickets=0):
	"""Send the Z through Frappe's Communication, so it shows on the shift's timeline. `closings`: those it covers, this one by default."""
	from pos_next.api.open_shifts import z_file_of

	pos_profile = frappe.db.get_value("POS Closing Shift", closing_shift, "pos_profile")
	z_file = z_file_of(closings or [closing_shift], pos_profile, with_tickets)
	company = frappe.db.get_value("POS Closing Shift", closing_shift, "company") or ""
	# //// Neoffice — Frappe's make() asks the caller the « email » right on the document, whatever flags.ignore_permissions says, and
	# //// the cashier role does not hold it: a cashier's own report could not be mailed (403, « the e-mail was not sent »). Its internal
	# //// _make() (the same call, add_signature off as make() sets it) ignores permissions: the callers gate access themselves
	# //// (_require_closing_shift_access), and the report is read through the same gate. (13.12.2026)
	from frappe.core.doctype.communication.email import _make

	previous = frappe.flags.ignore_permissions
	frappe.flags.ignore_permissions = True
	try:
		_make(
			doctype="POS Closing Shift",
			name=closing_shift,
			subject=_("End-of-day report {0} - {1}").format(closing_shift, company),
			content=message or _("Please find the end-of-day report attached."),
			recipients=",".join(recipients),
			send_email=True,
			attachments=[z_file],
			add_signature=False,
		)
	finally:
		frappe.flags.ignore_permissions = previous


def _configured_recipients(pos_profile):
	"""(recipients, automatic) from the POS Settings of the profile."""
	row = frappe.db.get_value(
		"POS Settings",
		{"pos_profile": pos_profile},
		["eod_email_recipients", "eod_email_auto"],
		as_dict=True,
	)
	if not row:
		return [], False
	try:
		recipients = _parse_recipients(row.eod_email_recipients or "")
	except Exception:
		recipients = []
	return recipients, bool(row.eod_email_auto)


def after_close(closing_shift):
	"""Background job: attach the PDF, then send it when the profile asks for it.

	A failure never reaches the cashier: the shift is already closed, and the report can
	still be printed or sent by hand.
	"""
	# A background job starts in English whoever closed: the kept Z of a French till was an English paper (24.12.2026).
	frappe.set_user_lang(frappe.session.user)
	attach_pdf(closing_shift)
	try:
		pos_profile = frappe.db.get_value("POS Closing Shift", closing_shift, "pos_profile")
		recipients, automatic = _configured_recipients(pos_profile)
		if automatic and recipients:
			_send(closing_shift, recipients)
	except Exception:
		frappe.log_error(
			f"EOD e-mail not sent for {closing_shift}"[:140],
			frappe.get_traceback(),
		)


def attach_pdf(closing_shift):
	"""Make the Z of the session and attach it, privately, to its POS Closing Shift.

	Idempotent: it can be re-run by hand.
	"""
	try:
		if frappe.db.exists(
			"File",
			{
				"attached_to_doctype": "POS Closing Shift",
				"attached_to_name": closing_shift,
				"file_name": _file_name(closing_shift),
			},
		):
			return
		from pos_next.api.open_shifts import z_file_of

		pos_profile = frappe.db.get_value("POS Closing Shift", closing_shift, "pos_profile")
		# //// Neoffice — one at a time: closing every session at once asked the shared Chrome for five sheets together, and the last one had
		# waited longer than it may (22.12.2026).
		with filelock("closing_z_pdf", timeout=120):
			pdf = z_file_of([closing_shift], pos_profile)["fcontent"]
		frappe.get_doc(
			{
				"doctype": "File",
				"file_name": _file_name(closing_shift),
				"attached_to_doctype": "POS Closing Shift",
				"attached_to_name": closing_shift,
				"is_private": 1,
				"content": pdf,
			}
		).insert(ignore_permissions=True)
	except Exception:
		frappe.log_error(
			f"EOD PDF not attached to {closing_shift}"[:140],
			frappe.get_traceback(),
		)


def enqueue_after_close(doc, method=None):
	"""doc_events hook: do the PDF and the e-mail in the background so closing stays fast."""
	frappe.enqueue(
		"pos_next.api.eod_report.after_close",
		closing_shift=doc.name,
		queue="short",
		enqueue_after_commit=True,
	)


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
# //// Neoffice — also for the X ticket of an open shift and for the recap of a till (20.12.2026): the profile of the paper decides, the access is the paper's.
def get_eod_email_defaults(
	closing_shift: str | None = None, opening_shift: str | None = None, pos_profile: str | None = None
):
	"""Recipients pre-filled in the e-mail form: the profile's configured list, else the
	signed-in user's own address."""
	configured = []
	if closing_shift:
		# //// Neoffice — who prints the Z of a closing may be proposed its addresses (22.12.2026).
		from pos_next.api.open_shifts import closings_of_the_z

		closings_of_the_z(closing_shift)
		pos_profile = frappe.db.get_value("POS Closing Shift", closing_shift, "pos_profile")
	elif opening_shift:
		from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import require_shift_access

		pos_profile = require_shift_access(opening_shift).pos_profile
	elif pos_profile:
		from pos_next.api.open_shifts import _require_till_manager

		_require_till_manager(pos_profile)
	if pos_profile:
		configured, _automatic = _configured_recipients(pos_profile)
	own = frappe.db.get_value("User", frappe.session.user, "email") or ""
	return {"recipients": ", ".join(configured) or own}


@frappe.whitelist()
# //// Neoffice — the mail carries the Z of the closing, of the whole till when it was closed together, with its tickets on request (22.12.2026).
def send_eod_email(closing_shift, recipients, message=None, with_tickets: int | str = 0):
	"""E-mail the Z (PDF) of a closing shift."""
	if not closing_shift or not recipients:
		frappe.throw(_("Closing shift and recipients are required"))
	from pos_next.api.open_shifts import closings_of_the_z

	_pos_profile, closings = closings_of_the_z(closing_shift)
	recipients = _parse_recipients(recipients)
	if not recipients:
		frappe.throw(_("Closing shift and recipients are required"))
	_send(closing_shift, recipients, message, closings, with_tickets)
	return {"success": True, "recipients": recipients}


# //// Neoffice — the end-of-day report on the till's own receipt printer, the Star CloudPRNT one (cloudprnt app). Upstream prints
# //// it through QZ Tray or the browser only, which a tablet has neither of. The report is laid out here, in the words of the
# //// print format (same msgids, so the same translations), and the cloudprnt app lays it out for the paper and queues it.
@frappe.whitelist()
# //// Neoffice — the Z of the closing on the roll: of the whole till when it was closed together, with its tickets on request (22.12.2026).
def print_on_till_printer(closing_shift: str, with_tickets: int | str = 0):
	"""Queue the Z of a closing shift on the CloudPRNT receipt printer of the till it was worked at."""
	from pos_next.api.open_shifts import roll_of_the_z

	pos_profile, report = roll_of_the_z(closing_shift, with_tickets)
	try:
		from cloudprnt.report_ticket import print_report
	except ImportError:
		frappe.throw(_("The till has no receipt printer to print the report on"), frappe.ValidationError)
	return print_report(
		report,
		pos_profile,
		reference_doctype="POS Closing Shift",
		reference_name=closing_shift,
	)


# //// Neoffice — added (no upstream equivalent). The X ticket (14.12.2026): the shift so far, printed before the closing that
# //// the Z ticket (the closing's own report) is. It is read from the figures of an OPEN shift the way the closing dialog reads
# //// them, and writes nothing: no closing is made, the shift stays open, and the printed drafts are left as they are.
# //// A till that hides the expected amounts (the blind count) shows them to a till manager only.
# //// Neoffice — the amounts already typed in the closing window are said on the X, as provisional (asked on 22.12.2026): what is missing is
# //// looked for before the closing, while it can still be put right. Nothing is saved, and an X printed before any count is what it was.
def _put_the_count_on(doc, counted):
	"""Put on an X report the amounts counted so far, `{mode of payment: amount}` as the closing window holds them.

	An empty amount is not counted yet. A zero on a mode that expects nothing is the window's own, nobody typed it."""
	counted = json.loads(counted) if isinstance(counted, str) and counted else counted
	doc.flags.counted_so_far = []
	if not isinstance(counted, dict):
		return
	for payment in doc.get("payment_reconciliation") or []:
		amount = counted.get(payment.mode_of_payment)
		if amount in (None, ""):
			continue
		if not (flt(amount) or flt(payment.expected_amount) or flt(payment.opening_amount)):
			continue
		if payment.get("currency"):
			# Counted in the currency of its drawer, as the closing window asks it
			currency_drawers.put_the_count_on(payment, amount)
		else:
			payment.closing_amount = flt(amount)
			payment.difference = flt(flt(amount) - flt(payment.expected_amount), 2)
		doc.flags.counted_so_far.append(payment.mode_of_payment)


def is_counted(doc, payment) -> bool:
	"""Whether a report says a count for this payment: always on a closing, on an X once its amount was typed."""
	flags = doc.get("flags") or {}
	return not flags.get("is_x_report") or payment.get("mode_of_payment") in (
		flags.get("counted_so_far") or ()
	)


def is_all_counted(*docs) -> bool:
	"""Whether the counts of the reports may be added up: on an X, once every payment that expects money has its amount.

	A session that expects nothing has nothing to count, and does not hold the total back."""
	if not all((doc.get("flags") or {}).get("is_x_report") for doc in docs):
		return True
	return any((doc.get("flags") or {}).get("counted_so_far") for doc in docs) and all(
		is_counted(doc, payment)
		for doc in docs
		for payment in doc.get("payment_reconciliation") or []
		if flt(payment.get("expected_amount")) or flt(payment.get("opening_amount"))
	)


def _the_shift_so_far(opening_shift, counted=None):
	"""The closing of an open shift as it would be made now, not saved, flagged as an X report; `counted` see _put_the_count_on."""
	from pos_next.api.cash_entry import is_till_manager
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import (
		closing_figures_of_opening,
		require_shift_access,
	)

	opening = require_shift_access(opening_shift)
	if opening.docstatus != 1 or opening.status != "Open" or opening.pos_closing_shift:
		frappe.throw(_("Selected POS Opening Shift should be open."), title=_("Invalid Opening Entry"))
	blind = frappe.db.get_value(
		"POS Settings", {"pos_profile": opening.pos_profile, "enabled": 1}, "hide_expected_amount"
	)
	if cint(blind) and not is_till_manager():
		frappe.throw(
			_("This till hides the expected amounts: ask a till manager for the X ticket."),
			frappe.PermissionError,
		)
	stored = frappe.get_doc("POS Opening Shift", opening_shift)
	figures = closing_figures_of_opening(
		json.loads(json.dumps(stored.as_dict(), default=str)), submit_printed=False
	)
	doc = frappe.get_doc({**figures, "doctype": "POS Closing Shift"})
	doc.flags.is_x_report = True
	_put_the_count_on(doc, counted)
	# A bill printed and not yet paid is no sale yet: the closing would submit it, the X ticket leaves it where it is and says so.
	doc.flags.waiting_bills = frappe.db.count(
		"Sales Invoice", {"posa_pos_opening_shift": opening_shift, "docstatus": 0, "posa_is_printed": 1}
	)
	return doc


@frappe.whitelist()
def print_x_on_till_printer(opening_shift: str, counted: str | dict | None = None):
	"""Queue the X ticket of an open shift on the CloudPRNT receipt printer of its till."""
	doc = _the_shift_so_far(opening_shift, counted)
	try:
		from cloudprnt.report_ticket import print_report
	except ImportError:
		frappe.throw(_("The till has no receipt printer to print the report on"), frappe.ValidationError)
	return print_report(
		build_ticket_report(doc),
		doc.pos_profile,
		reference_doctype="POS Opening Shift",
		reference_name=opening_shift,
	)


@frappe.whitelist()
def get_x_report_html(opening_shift: str, counted: str | dict | None = None):
	"""The X ticket of an open shift laid out on an A4 sheet by the print format of the end-of-day report."""
	doc = _the_shift_so_far(opening_shift, counted)
	print_format = frappe.get_doc("Print Format", EOD_PRINT_FORMAT)
	with _on_a4():
		return {"html": frappe.render_template(print_format.html, {"doc": doc, "no_letterhead": 1})}


# //// Neoffice — the X ticket and the recap of the whole till as a file and a mail (20.12.2026): a till worked from a computer has no
# //// receipt printer, and the boss wants the figures by mail. The PDF is the A4 sheet; one helper serves both papers, so that the
# //// two do not drift apart. The caller has already read its access (the paper's own gate) before it gets here.
# //// Neoffice — a sheet that needs its own margins or its own paper (the statement of the tickets, the recap of a till) goes through
# //// Chrome, the engine of the print formats of the theme: it takes the margins in mm and the paper as a width and a height, and it never
# //// cuts the top of a page nor the right of a table the way wkhtmltopdf does with a body that has no margin (20.12.2026).
def chrome_pdf(html, options):
	"""The PDF of an html page made by Chrome, with the page options given (margins in mm, `page-width`, `page-height`)."""
	from frappe.utils.pdf import get_chrome_pdf

	return get_chrome_pdf(None, html, dict(options), None, pdf_generator="chrome")


def pdf_of(html, chrome_options=None):
	"""The PDF of a sheet: wkhtmltopdf's for the A4 sheet that pads itself, Chrome's when the sheet asks for options."""
	return chrome_pdf(html, chrome_options) if chrome_options else get_pdf(html)


def pdf_download(file_name, html, chrome_options=None):
	"""Answer the request with the PDF of an A4 sheet, as a file to save."""
	frappe.local.response.filename = file_name
	frappe.local.response.filecontent = pdf_of(html, chrome_options)
	frappe.local.response.type = "pdf"


# //// Neoffice — a sheet that asks for Chrome's options is mailed as Chrome made it (20.12.2026), as it is downloaded.
def mail_the_pdf(
	recipients, subject, message, file_name, html, reference_doctype, reference_name, chrome_options=None
):
	"""Mail the PDF of an A4 sheet to the addresses (already checked), filed under the document it is about."""
	recipients = _parse_recipients(recipients)
	if not recipients:
		frappe.throw(_("Recipients are required"))
	frappe.sendmail(
		recipients=recipients,
		subject=subject,
		message=message or _("Please find the report attached."),
		attachments=[{"fname": file_name, "fcontent": pdf_of(html, chrome_options)}],
		reference_doctype=reference_doctype,
		reference_name=reference_name,
	)
	return {"success": True, "recipients": recipients}


@frappe.whitelist()
def get_x_report_pdf(opening_shift: str, counted: str | dict | None = None):
	"""The X ticket of an open shift as a PDF to save (the A4 sheet)."""
	pdf_download(f"X-{opening_shift}.pdf", get_x_report_html(opening_shift, counted)["html"])


@frappe.whitelist()
def send_x_report_email(
	opening_shift: str,
	recipients: str,
	message: str | None = None,
	counted: str | dict | None = None,
):
	"""E-mail the X ticket of an open shift (the A4 sheet as a PDF); it closes nothing."""
	html = get_x_report_html(opening_shift, counted)["html"]
	return mail_the_pdf(
		recipients,
		_("X ticket {0}").format(opening_shift),
		message or _("Please find the X ticket attached."),
		f"X-{opening_shift}.pdf",
		html,
		"POS Opening Shift",
		opening_shift,
	)


def _figure(value):
	# A sum that balances to a hair under nothing is « 0.00 », not « -0.00 » (24.12.2026)
	return f"{flt(value, 2):.2f}"


# //// Neoffice — a drawer kept in another currency is said in it on the roll, by its code, then what it is worth (asked on 24.12.2026): the
# //// manager counts 65 euros and read 60.45, their worth, with no word of it. The totals of the paper stay in the company's money.
def _home_of(doc):
	return frappe.get_cached_value("Company", doc.get("company"), "default_currency") or ""


def rows_of_a_payment(payment, home, counted_label=None, opening=False, tag=True):
	"""The lines of one mode of payment under its name: what it opened with (`opening`), what was expected and, once it is counted
	(`counted_label` is how the count is called), the count and what is missing (`tag`: said in a word too)."""
	currency = payment.get("currency")

	def said(field):
		amount = _figure(currency_drawers.in_its_money(payment, field))
		return f"{amount} {currency}" if currency else amount

	rows = [{"label": _("Opening"), "value": said("opening_amount")}] if opening else []
	rows.append({"label": _("Expected"), "value": said("expected_amount")})
	if counted_label:
		missing = currency_drawers.in_its_money(payment, "difference")
		word = "" if not tag else f" {_('SHORT')}" if missing < 0 else f" {_('OVER')}" if missing > 0 else ""
		rows += [
			{"label": counted_label, "value": said("closing_amount")},
			{"label": _("Difference"), "value": said("difference") + word},
		]
	if currency:
		worth = payment.get("closing_amount" if counted_label else "expected_amount")
		rows.append({"label": that_is_in(home), "value": f"{_figure(worth)} {home}"})
	return rows


def lines_in_its_money(doc, payment, counted_label=None):
	"""The lines of a drawer kept in another currency, for the print format; none for the company's money, which it lays out itself."""
	if not payment.get("currency"):
		return []
	home = _home_of(doc)
	rows = rows_of_a_payment(payment, home, counted_label, opening=True)
	return rows + _rates_so_far([doc], payment.get("currency"), home)


def _rates_so_far(docs, currency, home):
	"""The rates under a drawer of a session still open; a closing says them with what came in (rows_of_the_cash_taken_out)."""
	if not any(doc.flags.get("is_x_report") for doc in docs):
		return []
	return [{"text": line} for line in currency_drawers.rates_on_paper(docs, currency, home)]


def has_another_currency(docs) -> bool:
	return any(row.get("currency") for doc in docs for row in doc.get("payment_reconciliation") or [])


# //// Neoffice — what left the drawer at the closing, on the roll as on the sheet (22.12.2026): the count, less the tips handed out, less the
# //// withdrawal. The roll of one session said nothing of it before; the roll of the whole till said the withdrawal and what was left.
def rows_of_the_cash_taken_out(docs):
	"""The lines of the roll that take the cash counted down to what stays in the drawer, over these closings."""
	withdrawn = sum(flt(doc.get("cash_withdrawal_amount")) for doc in docs)
	left = sum(flt(doc.get("cash_remaining_balance")) for doc in docs)
	handed_out = sum(tips_paid(doc) for doc in docs)
	sign = -1 if handed_out else 1
	tips = [
		{"label": _("Counted in the drawer"), "value": _figure(left + withdrawn + handed_out)},
		{"label": _("Tips handed out"), "value": _figure(-handed_out)},
		{"label": _("After the tips"), "value": _figure(left + withdrawn), "bold": True},
	]
	# A drawer kept in another currency is said apart, in it, by its code: the font of a receipt printer may have no sign for it (23.12.2026)
	others = {}
	for doc in docs:
		for row in doc.get("payment_reconciliation") or []:
			if row.get("currency"):
				others.setdefault((row.mode_of_payment, row.currency), []).append(row)

	def of_the_drawer(mode, currency, rows):
		"""What left it, what stays, then what the day brought, what the books took that for and at which rate (24.12.2026)."""
		home = _home_of(docs[0])
		taken = sum(map(currency_drawers.taken_out, rows))
		stays = sum(map(currency_drawers.left_in, rows))
		notes, worth = currency_drawers.came_in(rows)
		return [
			{"text": mode, "bold": True},
			{"label": _("Cash Withdrawal"), "value": f"{_figure(taken)} {currency}", "bold": True},
			{"label": _("Remaining Cash Balance"), "value": f"{_figure(stays)} {currency}"},
			{"label": _("Taken during the day"), "value": f"{_figure(notes)} {currency}"},
			{"label": _("Booked for"), "value": f"{_figure(worth)} {home}"},
			*({"text": line} for line in currency_drawers.rates_on_paper(docs, currency, home)),
		]

	return [
		*(tips if handed_out else []),
		{"label": _("Cash Withdrawal"), "value": _figure(sign * withdrawn or 0), "bold": True},
		{"label": _("Remaining Cash Balance"), "value": _figure(left)},
		*(line for (mode, currency), rows in others.items() for line in of_the_drawer(mode, currency, rows)),
	]


# //// Neoffice — a card, a TWINT payment or a terminal has no float: nothing is put in it at the opening and nothing is carried over
# //// from one shift to the next, so « Opening 0.00 » on its block tells the reader nothing. Only the cash mode keeps the line
# //// (the drawer is counted from its float), and any mode that was given an opening amount anyway.
def has_a_float(payment) -> bool:
	"""Whether the opening line of a payment block of the closing says something: it holds an amount, or the mode is cash."""
	if flt(payment.get("opening_amount")):
		return True
	return frappe.db.get_value("Mode of Payment", payment.get("mode_of_payment"), "type") == "Cash"


def build_ticket_report(doc):
	"""The end-of-day report of a POS Closing Shift as the title, the sections and the foot the receipt printer lays out
	(cloudprnt.report_ticket). It says what the print format "POS Next EOD Report" says, section for section.

	//// Neoffice — an X report (the shift so far, see _the_shift_so_far) has no closing yet: no closing name, no closing time,
	//// and it says that nothing was closed. An amount typed in the closing window before the closing is said as provisional, with its
	//// difference (22.12.2026); the others keep their expected amount alone, and the totals wait for the last one.

	//// Neoffice — the report is the recap: it lists no item sold, on the roll as on the A4 sheet (the print format) and the PDF. A busy
	//// till sells a hundred different items and their list made the ticket metres long (20.12.2026)."""
	from pos_next.closing_figures import get_closing_figures
	from pos_next.offered import get_offered_line
	from pos_next.paid_online import get_paid_online

	is_x = bool(doc.flags.get("is_x_report"))
	figures = get_closing_figures(doc)
	taxes = doc.get("taxes") or []
	payments = doc.get("payment_reconciliation") or []
	movements = doc.get("cash_movements") or []
	tax_total = sum(flt(tax.amount) for tax in taxes)
	total_expected = sum(flt(payment.expected_amount) for payment in payments)
	total_counted = sum(flt(payment.closing_amount) for payment in payments)

	address_name = frappe.db.get_value("POS Profile", doc.pos_profile, "company_address")
	address = (
		frappe.db.get_value("Address", address_name, ["address_line1", "pincode", "city"], as_dict=True)
		if address_name
		else None
	)
	header = [doc.company or "Neopos"]
	if address:
		header.append(f"{address.address_line1 or ''}, {address.pincode or ''} {address.city or ''}")

	session_rows = [
		{"label": _("Profile"), "value": doc.pos_profile},
		# //// Neoffice — the name of the person, as on her receipts: the paper said the address of her account (seen on a printed X and Z, 29.12.2026)
		{"label": _("Cashier"), "value": get_fullname(doc.user)},
		{"label": _("Opened"), "value": format_datetime(doc.period_start_date)},
	]
	if is_x:
		session_rows.append({"label": _("Opening Shift"), "value": doc.pos_opening_shift})
	else:
		session_rows += [
			{"label": _("Closed"), "value": format_datetime(doc.period_end_date)},
			{"label": _("Closing Shift"), "value": doc.name},
		]
	sections = [{"title": _("Session"), "rows": session_rows}]

	totals = [
		{"label": _("Invoice Count"), "value": str(len(doc.get("pos_transactions") or []))},
		{"label": _("Total Qty"), "value": _figure(doc.total_quantity)},
		{"label": _("Net"), "value": _figure(doc.net_total)},
		{"label": _("Tax"), "value": _figure(tax_total)},
		{"label": _("Grand Total"), "value": _figure(doc.grand_total), "bold": True},
	]
	# //// Neoffice — the tips sit in the grand total (a line of the tip item): say how much, and the average ticket without them.
	if figures.tips_total:
		totals.append({"label": _("of which tips"), "value": _figure(figures.tips_total)})
	if figures.tickets:
		totals.append({"label": _("Average ticket (without tips)"), "value": _figure(figures.average_ticket)})
	offered_line = get_offered_line(doc)
	if offered_line:
		totals.append({"text": offered_line})
	if is_x and doc.flags.get("waiting_bills"):
		totals.append(
			{"text": _("Bills printed, not paid yet (not counted): {0}").format(doc.flags.waiting_bills)}
		)
	sections.append({"title": _("Sales Totals"), "rows": totals})

	tax_rows = [
		{
			"label": f"{tax.account_head} ({_figure(tax.rate)}%)" if tax.rate else tax.account_head,
			"value": _figure(tax.amount),
		}
		for tax in taxes
	]
	sections.append({"title": _("Taxes"), "rows": tax_rows or [{"text": _("No tax rows")}]})

	counted_label = _("Counted (provisional)") if is_x else _("Counted")
	payment_rows = []
	for payment in payments:
		# //// Neoffice — a drawer kept in another currency has its amounts in it, and says what they are worth (24.12.2026)
		currency = payment.get("currency")
		home = _home_of(doc) if currency else ""
		payment_rows.append({"text": payment.mode_of_payment, "bold": True})
		# //// Neoffice — an opening amount is a drawer's float: said for cash, and for any mode that was given one (13.12.2026).
		payment_rows += rows_of_a_payment(
			payment, home, counted_label if is_counted(doc, payment) else None, opening=has_a_float(payment)
		)
		if is_counted(doc, payment):
			# //// Neoffice — the notes and coins that make the count (23.12.2026)
			in_pieces = cash_gap.said_in_pieces(payment.get("pieces"))
			if in_pieces:
				payment_rows.append({"text": in_pieces})
		if figures.tips_by_mode.get(payment.mode_of_payment):
			tips = _figure(figures.tips_by_mode[payment.mode_of_payment])
			payment_rows.append({"label": _("of which tips"), "value": f"{tips} {home}".strip()})
		if currency:
			payment_rows += _rates_so_far([doc], currency, home)
	paid_online = get_paid_online(doc)
	if paid_online:
		payment_rows.append({"label": paid_online["label"], "value": _figure(paid_online["amount"])})
	# //// Neoffice — where the cash gap comes from, and the reopened closing this one replaces (23.12.2026)
	payment_rows += [{"text": line} for line in cash_gap.get_closing_remarks(doc)]
	sections.append({"title": _("Payments"), "rows": payment_rows or [{"text": _("No payment rows")}]})

	# //// Neoffice — who the tips of the shift are for, to hand out (the drawer holds them with the takings).
	if figures.tips_total:
		tip_rows = [
			{"label": person["person"] or _("Tips", context="Closing"), "value": _figure(person["amount"])}
			for person in figures.tips_by_person
		]
		tip_rows.append(
			{"label": _("Tips", context="Closing"), "value": _figure(figures.tips_total), "bold": True}
		)
		# //// Neoffice — those handed out before this Z: by the closing from the drawer, or by the manager during the session (22.12.2026)
		handed_out = figures.tips_handed_out
		if handed_out:
			tip_rows.append({"label": _("Handed out"), "value": _figure(handed_out)})
			if round(figures.tips_total - handed_out, 2):
				tip_rows.append(
					{"label": _("Left to hand out"), "value": _figure(figures.tips_total - handed_out)}
				)
		sections.append(
			{"title": _("Tips", context="Closing") if handed_out else _("Tips to hand out"), "rows": tip_rows}
		)

	if movements:
		movement_rows = []
		for movement in movements:
			sign = "+" if movement.direction == "In" else "-"
			movement_rows += [
				{"text": movement.operation or movement.journal_entry_template or "", "bold": True},
				{
					"label": movement.note or movement.journal_entry or "",
					"value": sign + _figure(movement.amount),
				},
			]
		cash_in = sum(flt(m.amount) for m in movements if m.direction == "In")
		cash_out = sum(flt(m.amount) for m in movements if m.direction == "Out")
		movement_rows += [
			{"label": _("Cash In"), "value": _figure(cash_in)},
			{"label": _("Cash Out"), "value": _figure(cash_out)},
		]
		sections.append({"title": _("Cash Movements"), "rows": movement_rows})

	# //// Neoffice — what left the drawer before this Z (22.12.2026)
	# //// Neoffice — and, for a drawer kept in another currency, what the day brought and at which rate: said even when nothing left (24.12.2026)
	if not is_x and (tips_paid(doc) or flt(doc.get("cash_withdrawal_amount")) or has_another_currency([doc])):
		sections.append({"title": _("Cash Withdrawal"), "rows": rows_of_the_cash_taken_out([doc])})

	if not is_all_counted(doc):
		sections.append(
			{
				"title": _("Final Summary"),
				"rows": [{"label": _("Total Expected"), "value": _figure(total_expected), "bold": True}],
			}
		)
	else:
		sections.append(
			{
				"title": _("Final Summary"),
				"rows": [
					{"label": _("Total Expected"), "value": _figure(total_expected)},
					{"label": counted_label if is_x else _("Total Counted"), "value": _figure(total_counted)},
					{
						"label": _("Short / Over"),
						"value": _figure(total_counted - total_expected),
						"bold": True,
					},
				],
			}
		)

	return {
		"title": _("X REPORT (SHIFT NOT CLOSED)") if is_x else _("END-OF-DAY REPORT"),
		"lines": header,
		"sections": sections,
		"footer": [
			*([_("The shift is still open: nothing was closed.")] if is_x else []),
			f"{_('Printed at')} {format_datetime(now_datetime())}",
			f"{_('Printed by')} {get_fullname(frappe.session.user)}",
			"Neopos",
		],
	}
