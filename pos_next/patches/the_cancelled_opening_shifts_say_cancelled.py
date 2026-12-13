# //// Neoffice — added file (no upstream equivalent). A POS Opening Shift cancelled before the controller wrote its status on
# //// cancel kept the status « Open »: the list showed it open while the form said « Cancelled ». The
# //// controller now writes « Cancelled » on cancel; this patch corrects the ones cancelled before it. The till never took
# //// them for open shifts (it reads docstatus = 1), so nothing else moves.
"""Set the status « Cancelled » on every cancelled POS Opening Shift that still says something else."""

import frappe


def execute():
	"""Once (the Patch Log): the status of each cancelled opening shift is written, and nothing else of it."""
	if not frappe.db.has_column("POS Opening Shift", "status"):
		return
	frappe.db.sql(
		"update `tabPOS Opening Shift` set status = 'Cancelled' where docstatus = 2 and ifnull(status, '') != 'Cancelled'"
	)
