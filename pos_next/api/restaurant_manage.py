# //// Neoffice — added file (no upstream equivalent). The restaurant's management screen: the till's side rail (floor plan, cards,
# //// options, workflows, items, settings) opened from the desk with no shift to open (asked on 19.12.2026: « ouvrir ça sans passer
# //// par la caisse »). The rail's panels read a till's profile and the settings of that till; this says which profile to read.
"""The one endpoint of the management screen: which till's profile it reads."""

import frappe

from pos_next.api import cash_entry


@frappe.whitelist()
def get_manage_profile(restaurant=None):
	"""The till the management screen reads its settings from, `{"pos_profile", "company", "currency", "warehouse", "restaurant"}`.

	A restaurant till (a POS Settings with the restaurant mode on) that the user may run, the restaurant asked for first, else the
	first by name. The user is the till's own cashier, or a till manager (who runs every till, the User Permissions aside); anyone
	else, and a site with no restaurant till, gets nothing. It opens no shift and changes nothing.

	``history_tills``: the restaurant tills whose invoice history a till manager reads there, `[{"pos_profile", "currency"}]`, and corrects
	how a ticket was paid (asked on 27.12.2026); empty for a cashier, who asks them.
	"""
	cash_entry.require_system_user()
	filters = {"enabled": 1, "enable_restaurant_mode": 1}
	rows = frappe.get_all(
		"POS Settings",
		filters=filters,
		fields=["pos_profile", "restaurant"],
		order_by="pos_profile asc",
		limit=200,
	)
	if isinstance(restaurant, str) and restaurant:
		rows.sort(key=lambda row: row.restaurant != restaurant)
	found = {}
	history_tills = []
	manager = cash_entry.is_till_manager()
	for row in rows:
		try:
			cash_entry.require_till_access(row.pos_profile)
		except frappe.PermissionError:
			continue
		profile = frappe.db.get_value(
			"POS Profile", row.pos_profile, ["company", "currency", "warehouse"], as_dict=True
		)
		if not profile:
			continue
		found = found or {"pos_profile": row.pos_profile, "restaurant": row.restaurant, **profile}
		if not manager:
			break
		history_tills.append({"pos_profile": row.pos_profile, "currency": profile.currency})
	return {**found, "history_tills": history_tills} if found else {}
