# -*- coding: utf-8 -*-
# //// Neoffice — added file (no upstream equivalent). Upstream POSNext can only print a
# //// receipt, so a customer who wanted it by e-mail had to be served from the desk. Sends the
# //// invoice PDF through Frappe's Communication system, so the mail lands on the invoice's
# //// timeline like any other, with the print format taken from the POS Profile
# //// (4239ea8d, 2026-03-24 "feat: add email invoice functionality with PDF attachment";
# //// strings rebranded to Neopos by 771950bd, 2026-04-02).
import frappe
from frappe import _


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def send_invoice_email(invoice_name: str | None, recipients, subject=None, message=None, print_format=None):
	"""Send a Sales Invoice by email with PDF attachment.

	Uses Frappe's Communication system so the email is tracked
	on the Sales Invoice timeline.
	"""
	if not invoice_name or not recipients:
		frappe.throw(_("Invoice name and recipients are required"))

	# Validate invoice exists and user has access
	if not frappe.has_permission("Sales Invoice", doc=invoice_name, ptype="email"):
		frappe.throw(_("You don't have permission to email this invoice"), frappe.PermissionError)
	# //// Neoffice — an invoice of a company the caller is bound to, if he is (maintenance#2838)
	from pos_next.api.cash_entry import require_bound_company

	require_bound_company(frappe.db.get_value("Sales Invoice", invoice_name, "company"))

	# Resolve print format from POS Profile if not provided
	if not print_format:
		pos_profile = frappe.db.get_value("Sales Invoice", invoice_name, "pos_profile")
		if pos_profile:
			print_format = frappe.db.get_value("POS Profile", pos_profile, "print_format")
		if not print_format:
			print_format = "Neopos Receipt"

	# Build default subject/message if not provided
	if not subject:
		company = frappe.db.get_value("Sales Invoice", invoice_name, "company")
		subject = _("Invoice {0} from {1}").format(invoice_name, company or "")

	if not message:
		message = _("Please find your invoice attached.")

	# Normalize recipients to comma-separated string
	if isinstance(recipients, list):
		recipients = ",".join(recipients)

	# Use Frappe's Communication email system
	from frappe.core.doctype.communication.email import make

	comm = make(
		doctype="Sales Invoice",
		name=invoice_name,
		subject=subject,
		content=message,
		recipients=recipients,
		send_email=True,
		print_format=print_format,
		print_letterhead=True,
	)

	_keep_the_address(invoice_name, recipients)

	return {
		"success": True,
		"communication": comm.get("name") if isinstance(comm, dict) else comm,
		"message": _("Email sent successfully to {0}").format(recipients),
	}


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_invoice_email_context(invoice_name: str | None):
	"""Get pre-filled email context for an invoice (recipient, subject, etc.)."""
	# //// Neoffice — its caller is the till (EmailInvoiceDialog): whoever may work at the invoice's till
	# //// passes (cash_entry.require_document_till).
	from pos_next.api.cash_entry import require_document_till

	require_document_till("Sales Invoice", invoice_name)
	if not invoice_name:
		frappe.throw(_("Invoice name is required"))

	inv = frappe.db.get_value(
		"Sales Invoice",
		invoice_name,
		["customer", "customer_name", "company", "grand_total", "currency", "pos_profile"],
		as_dict=True,
	)
	if not inv:
		frappe.throw(_("Invoice not found"))

	# Get customer email
	customer_email = frappe.db.get_value("Customer", inv.customer, "email_id") or ""

	# Get print format from POS Profile
	print_format = ""
	if inv.pos_profile:
		print_format = frappe.db.get_value("POS Profile", inv.pos_profile, "print_format") or ""
	if not print_format:
		print_format = "Neopos Receipt"

	# Build default subject and message
	subject = _("Invoice {0} from {1}").format(invoice_name, inv.company or "")
	message = _("Dear {0},\n\nPlease find attached your invoice {1} for {2} {3}.\n\nThank you for your business.").format(
		inv.customer_name or inv.customer,
		invoice_name,
		inv.currency or "CHF",
		frappe.utils.fmt_money(inv.grand_total, currency=inv.currency),
	)

	missing = bool(_missing_address(inv.pos_profile, inv.customer))
	return {
		# //// Neoffice — an address the site says is none (the one written for a customer without e-mail) is not proposed (29.12.2026)
		"recipient": "" if missing else customer_email,
		"subject": subject,
		"message": message,
		"print_format": print_format,
		"customer_name": inv.customer_name or inv.customer,
		# //// Neoffice — the address typed here is then written on the file: the window says so before it is sent (29.12.2026)
		"keeps_address": missing,
	}


# //// Neoffice — the e-mail address of a customer who has none (29.12.2026, neoffice-maintenance#4341). Whoever books by telephone gives a name and a number, never an address: said aloud it is
# //// never written right. The till asks once they are there: on their card, in the window after a payment, and by the address an invoice is sent to. The site's hook decides who is missing one (never the
# //// customer of a quick sale) and writes it on the file; on a site that declares none, nothing is asked.
def _missing_address(pos_profile, customer) -> dict | None:
	from pos_next.api.appointments import ADDRESS_HOOK, _first_answer, address_words

	if not pos_profile or not customer:
		return None
	return address_words(_first_answer(ADDRESS_HOOK, pos_profile, customer))


def _note(pos_profile, customer, email) -> str:
	from pos_next.api.appointments import ADDRESS_HOOK, _first_answer

	noted = _first_answer(ADDRESS_HOOK, pos_profile, customer, email) if pos_profile and customer else None
	return (noted.get("email") or "") if isinstance(noted, dict) else ""


def _keep_the_address(invoice_name, recipients: str) -> None:
	"""The address an invoice was sent to, on the file of a customer who has none. The invoice has left: nothing here may say it did not."""
	if "," in recipients:
		return
	said = len(frappe.message_log)
	try:
		_note(*frappe.db.get_value("Sales Invoice", invoice_name, ["pos_profile", "customer"]), recipients)
	except Exception:
		del frappe.message_log[said:]
		frappe.log_error("POS: address not kept", frappe.get_traceback())


def _of_the_invoice(invoice_name) -> tuple:
	"""The till and the customer of a sale. Whoever calls it has asked for the right on that sale first."""
	return frappe.db.get_value("Sales Invoice", invoice_name, ["pos_profile", "customer"]) or (None, None)


@frappe.whitelist()
def get_missing_address(invoice_name: str) -> dict | None:
	"""The words that ask the customer of this sale for their e-mail address; None when nothing is missing."""
	from pos_next.api.cash_entry import require_document_till

	require_document_till("Sales Invoice", invoice_name)
	return _missing_address(*_of_the_invoice(invoice_name))


@frappe.whitelist(methods=["POST"])
def note_customer_address(
	email: str, invoice_name: str | None = None, pos_profile: str | None = None, customer: str | None = None
) -> dict:
	"""Write the address the customer just gave on their file: the customer of a sale, or the one of a card at this till. `{"email"}`: the address the file has now, its own when it had one."""
	from pos_next.api.cash_entry import require_document_till, require_till_access

	if invoice_name:
		require_document_till("Sales Invoice", invoice_name)
		pos_profile, customer = _of_the_invoice(invoice_name)
	else:
		require_till_access(pos_profile)
	return {"email": _note(pos_profile, customer, email)}
