# //// Neoffice — added file (no upstream equivalent). « Returns are allowed » (POS Settings.allow_return) does what it says now
# //// (bvisible/neoffice-maintenance#3063, decision of 01.12.2026): unticked, the till shows no return and the server refuses one. Until then no code read it and
# //// its default was 0, so every till took returns whatever its box said. The tills that exist keep taking them: their box is
# //// ticked once, and the default of a new till is 1.
"""Tick « Returns are allowed » once on every till, so that no till loses the returns it always took."""

import frappe


def execute():
	"""Once (the Patch Log): every till's box ticked. Nothing is done where the column does not exist yet."""
	if not frappe.db.has_column("POS Settings", "allow_return"):
		return
	frappe.db.sql("update `tabPOS Settings` set allow_return = 1 where ifnull(allow_return, 0) = 0")
