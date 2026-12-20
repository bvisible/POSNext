# //// Neoffice — added file (no upstream equivalent). Upstream POSNext is a cashier-only retail POS:
# //// a guest never orders by himself. This doctype mints the one short-lived credential a QR
# //// self-ordering or takeaway guest ever holds — secrets.token_urlsafe(32) bound to a table and to
# //// a POS Opening Entry, so a token cannot outlive the shift that issued it (3939a848, 2026-03-28
# //// "QR self-ordering and takeaway web ordering"). expire() clears a dangling invoice link and
# //// sets ignore_validate on purpose: by the time the table is cleared the POS Opening may already
# //// be closed, and a LinkValidationError there would leave the token Active for ever (b96ddc17 +
# //// 70c81008). expire_tokens_for_table() is what the table-cleaning flow calls when a table goes
# //// back to Empty (07d0d493, 2026-03-29).
# //// Since 10.11.2026 nothing new is bound to a POS Opening Entry, the session of ERPNext's own till, which this till never opens:
# //// a table's code follows the table and dies when it is freed or after its delay (product owner, neoffice-maintenance#2484), a
# //// shop session follows the till's POS Opening Shift (`pos_opening_shift`, #2473), a takeaway session the restaurant's takeaway
# //// hours. A code bound to an entry by an older version still dies with that entry.
# Copyright (c) 2026, BrainWise and contributors
# For license information, please see license.txt

import secrets

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import now_datetime


# //// Neoffice — the shift the till opens to sell (POS Opening Shift, api/shifts.py): open while it is submitted, « Open »
# //// and has no closing, the rule of the customer display (customer_display.get_pos_opening_entry) (maintenance#2473)
def shift_is_open(shift: str) -> bool:
	row = frappe.db.get_value(
		"POS Opening Shift", shift, ["docstatus", "status", "pos_closing_shift"], as_dict=True
	)
	return bool(row and row.docstatus == 1 and row.status == "Open" and not row.pos_closing_shift)


class GuestOrderToken(Document):
	def before_insert(self):
		# Generate a cryptographically secure random token
		self.token = secrets.token_urlsafe(32)
		self.created_by_user = frappe.session.user

	def validate(self):
		# Ensure the linked POS Opening is still open
		if self.pos_opening:
			opening_status = frappe.db.get_value("POS Opening Entry", self.pos_opening, "status")
			if opening_status and opening_status != "Open":
				frappe.throw(_("The POS Opening Entry {0} is no longer open.").format(self.pos_opening))

	def is_valid(self):
		"""Check whether this token is still usable for ordering."""
		if self.status != "Active":
			return False

		# Check time-based expiry
		if self.expires_at:
			if now_datetime() > self.expires_at:
				return False

		# Check that the linked POS Opening is still open
		if self.pos_opening:
			opening_status = frappe.db.get_value("POS Opening Entry", self.pos_opening, "status")
			if opening_status != "Open":
				return False

		# //// Neoffice — a shop session dies with the till's shift it was opened in (maintenance#2473)
		if self.get("pos_opening_shift") and not shift_is_open(self.pos_opening_shift):
			return False

		return True

	def expire(self):
		"""Mark this token as Expired."""
		# Clear invoice link if it no longer exists (prevents LinkValidationError)
		if self.invoice and not frappe.db.exists("Sales Invoice", self.invoice):
			self.invoice = None
		self.status = "Expired"
		# //// Neoffice — a code outlives the till and the account that made it: when either was deleted, saving the code failed on its links
		# //// and the table could not be freed (« LinkValidationError » on « Available », 20.12.2026). Expiring only changes the status.
		self.flags.ignore_links = True
		self.flags.ignore_validate = True
		self.flags.ignore_version = True
		self.save(ignore_permissions=True)

	@staticmethod
	def expire_tokens_for_table(table_name):
		"""Expire all active tokens linked to a specific table."""
		active_tokens = frappe.get_all(
			"Guest Order Token",
			filters={"table": table_name, "status": "Active"},
			pluck="name",
		)
		for token_name in active_tokens:
			token_doc = frappe.get_doc("Guest Order Token", token_name)
			token_doc.expire()
