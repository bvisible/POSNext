# Copyright (c) 2020, Youssef Restom and contributors
# For license information, please see license.txt


import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint


class POSOpeningShift(Document):
	def validate(self):
		self.validate_pos_profile_and_cashier()
		# //// Neoffice — a drawer kept in another currency than the company's says its currency, the rate this session takes it at and both
		# //// its amounts (asked on 2026-12-21, pos_next.currency_drawers). Upstream has one currency per till. On the document and not in the
		# //// till's endpoint, so that an opening made at the desk says the same and no rate sent by a caller is believed.
		from pos_next.cash_float import open_without_float
		from pos_next.currency_drawers import write_the_opening

		# //// Neoffice — a person the till lists without a cash float opens every drawer at zero, whatever was sent (24.12.2026,
		# //// pos_next.cash_float): before the rate of a foreign drawer is written, so that it is written on zero.
		open_without_float(self)
		write_the_opening(self)
		self.set_status()

	def validate_pos_profile_and_cashier(self):
		# //// Neoffice — `.format()` was inside `_()`: the key changed with every profile / user and never
		# //// matched the catalogue entries, so both messages stayed English. Format after the translation.
		if self.company != frappe.db.get_value("POS Profile", self.pos_profile, "company"):
			frappe.throw(
				_("POS Profile {} does not belongs to company {}").format(self.pos_profile, self.company)
			)

		if not cint(frappe.db.get_value("User", self.user, "enabled")):
			# //// Neoffice — same as above: format after the translation, or the message stays English.
			frappe.throw(_("User {} has been disabled. Please select valid user/cashier").format(self.user))

	def on_submit(self):
		self.set_status(update=True)

	# //// Neoffice — upstream sets the status on validate and on submit only, and Frappe runs no validate on a cancel: a
	# //// cancelled opening shift kept the status « Open », so the list showed it open while the form said « Cancelled ».
	# //// The till never took it for an open shift (it filters on docstatus = 1), only the list and its filters were wrong.
	# //// The same change grants « Admin » the right to delete: in this doctype's permissions (pos_opening_shift.json) for a
	# //// site that never customised them, and by a patch (the_admin_may_delete_an_opening_shift) on the sites that did, whose
	# //// Custom DocPerm rows replace the JSON. A cancelled shift could only be deleted by System Manager, which no client holds.
	def on_cancel(self):
		self.set_status(update=True)

	def set_status(self, update=False):
		"""Set the status of the opening shift"""
		if self.docstatus == 0:
			status = "Draft"
		elif self.docstatus == 1:
			if self.pos_closing_shift:
				status = "Closed"
			else:
				status = "Open"
		else:
			status = "Cancelled"

		if update:
			frappe.db.set_value("POS Opening Shift", self.name, "status", status)
		else:
			self.status = status
