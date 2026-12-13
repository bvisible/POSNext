# //// Neoffice — added file (no upstream equivalent). Upstream can only print the end-of-day
# //// report. Here the report is also kept as a PDF attached to the POS Closing Shift, and can
# //// be sent by e-mail, so it can be found and forwarded without a printer
# //// (neoffice-maintenance#1235).
from contextlib import contextmanager

import frappe
from frappe import _
from frappe.utils import flt, format_datetime, now_datetime, validate_email_address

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
	"""Same gate as the till's money endpoints: a desk account that may work at this till."""
	from pos_next.api.cash_entry import require_till_access

	pos_profile = frappe.db.get_value("POS Closing Shift", closing_shift, "pos_profile")
	if pos_profile is None and not frappe.db.exists("POS Closing Shift", closing_shift):
		frappe.throw(_("Closing shift not found"), frappe.DoesNotExistError)
	require_till_access(pos_profile)


def _parse_recipients(recipients):
	if isinstance(recipients, str):
		recipients = [
			r.strip() for r in recipients.replace(";", ",").replace("\n", ",").split(",") if r.strip()
		]
	return [validate_email_address(r, throw=True) for r in recipients or []]


def _send(closing_shift, recipients, message=None):
	"""Send the report through Frappe's Communication, so it shows on the shift's timeline."""
	company = frappe.db.get_value("POS Closing Shift", closing_shift, "company") or ""
	from frappe.core.doctype.communication.email import make

	# A cashier may lack e-mail rights on the document; the callers gate access themselves.
	previous = frappe.flags.ignore_permissions
	frappe.flags.ignore_permissions = True
	try:
		with _on_a4():
			make(
				doctype="POS Closing Shift",
				name=closing_shift,
				subject=_("End-of-day report {0} - {1}").format(closing_shift, company),
				content=message or _("Please find the end-of-day report attached."),
				recipients=",".join(recipients),
				send_email=True,
				print_format=EOD_PRINT_FORMAT,
				print_letterhead=False,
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
	"""Render the end-of-day report and attach it, privately, to its POS Closing Shift.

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
		with _on_a4():
			pdf = frappe.get_print(
				"POS Closing Shift",
				closing_shift,
				print_format=EOD_PRINT_FORMAT,
				as_pdf=True,
				no_letterhead=1,
			)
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
def get_eod_email_defaults(closing_shift: str | None = None):
	"""Recipients pre-filled in the e-mail form: the profile's configured list, else the
	signed-in user's own address."""
	configured = []
	if closing_shift:
		_require_closing_shift_access(closing_shift)
		pos_profile = frappe.db.get_value("POS Closing Shift", closing_shift, "pos_profile")
		configured, _automatic = _configured_recipients(pos_profile)
	own = frappe.db.get_value("User", frappe.session.user, "email") or ""
	return {"recipients": ", ".join(configured) or own}


@frappe.whitelist()
def send_eod_email(closing_shift, recipients, message=None):
	"""E-mail the end-of-day report (PDF) of a closing shift."""
	if not closing_shift or not recipients:
		frappe.throw(_("Closing shift and recipients are required"))
	_require_closing_shift_access(closing_shift)
	recipients = _parse_recipients(recipients)
	if not recipients:
		frappe.throw(_("Closing shift and recipients are required"))
	_send(closing_shift, recipients, message)
	return {"success": True, "recipients": recipients}


# //// Neoffice — the end-of-day report on the till's own receipt printer, the Star CloudPRNT one (cloudprnt app). Upstream prints
# //// it through QZ Tray or the browser only, which a tablet has neither of. The report is laid out here, in the words of the
# //// print format (same msgids, so the same translations), and the cloudprnt app lays it out for the paper and queues it.
@frappe.whitelist()
def print_on_till_printer(closing_shift: str):
	"""Queue the end-of-day report of a closing shift on the CloudPRNT receipt printer of the till it was worked at."""
	_require_closing_shift_access(closing_shift)
	try:
		from cloudprnt.report_ticket import print_report
	except ImportError:
		frappe.throw(_("The till has no receipt printer to print the report on"), frappe.ValidationError)
	doc = frappe.get_doc("POS Closing Shift", closing_shift)
	return print_report(
		build_ticket_report(doc),
		doc.pos_profile,
		reference_doctype="POS Closing Shift",
		reference_name=doc.name,
	)


def _figure(value):
	return f"{flt(value):.2f}"


def build_ticket_report(doc):
	"""The end-of-day report of a POS Closing Shift as the title, the sections and the foot the receipt printer lays out
	(cloudprnt.report_ticket). It says what the print format "POS Next EOD Report" says, section for section."""
	from pos_next.offered import get_offered_line
	from pos_next.paid_online import get_paid_online
	from pos_next.pos_next.utils.pos_closing_print import get_items_sold

	items_sold = get_items_sold(doc)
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

	sections = [
		{
			"title": _("Session"),
			"rows": [
				{"label": _("Profile"), "value": doc.pos_profile},
				{"label": _("Cashier"), "value": doc.user},
				{"label": _("Opened"), "value": format_datetime(doc.period_start_date)},
				{"label": _("Closed"), "value": format_datetime(doc.period_end_date)},
				{"label": _("Closing Shift"), "value": doc.name},
			],
		}
	]

	totals = [
		{"label": _("Invoice Count"), "value": str(len(doc.get("pos_transactions") or []))},
		{"label": _("Total Qty"), "value": _figure(doc.total_quantity)},
		{"label": _("Net"), "value": _figure(doc.net_total)},
		{"label": _("Tax"), "value": _figure(tax_total)},
		{"label": _("Grand Total"), "value": _figure(doc.grand_total), "bold": True},
	]
	offered_line = get_offered_line(doc)
	if offered_line:
		totals.append({"text": offered_line})
	sections.append({"title": _("Sales Totals"), "rows": totals})

	item_rows = []
	for item in items_sold:
		item_rows.append({"text": item.get("item_name") or item.get("item_code"), "bold": True})
		item_rows.append(
			{"label": f"{_('Qty')}: {_figure(item.get('qty'))}", "value": _figure(item.get("amount"))}
		)
	sections.append({"title": _("Items Sold"), "rows": item_rows or [{"text": _("No item rows found")}]})

	tax_rows = [
		{
			"label": f"{tax.account_head} ({_figure(tax.rate)}%)" if tax.rate else tax.account_head,
			"value": _figure(tax.amount),
		}
		for tax in taxes
	]
	sections.append({"title": _("Taxes"), "rows": tax_rows or [{"text": _("No tax rows")}]})

	payment_rows = []
	for payment in payments:
		difference = flt(payment.difference)
		tag = f" {_('SHORT')}" if difference < 0 else f" {_('OVER')}" if difference > 0 else ""
		payment_rows += [
			{"text": payment.mode_of_payment, "bold": True},
			{"label": _("Opening"), "value": _figure(payment.opening_amount)},
			{"label": _("Expected"), "value": _figure(payment.expected_amount)},
			{"label": _("Counted"), "value": _figure(payment.closing_amount)},
			{"label": _("Difference"), "value": _figure(difference) + tag},
		]
	paid_online = get_paid_online(doc)
	if paid_online:
		payment_rows.append({"label": paid_online["label"], "value": _figure(paid_online["amount"])})
	sections.append({"title": _("Payments"), "rows": payment_rows or [{"text": _("No payment rows")}]})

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

	sections.append(
		{
			"title": _("Final Summary"),
			"rows": [
				{"label": _("Total Expected"), "value": _figure(total_expected)},
				{"label": _("Total Counted"), "value": _figure(total_counted)},
				{"label": _("Short / Over"), "value": _figure(total_counted - total_expected), "bold": True},
			],
		}
	)

	return {
		"title": _("END-OF-DAY REPORT"),
		"lines": header,
		"sections": sections,
		"footer": [
			f"{_('Printed at')} {format_datetime(now_datetime())}",
			f"{_('Printed by')} {frappe.session.user}",
			"Neopos",
		],
	}
