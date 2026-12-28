# //// Neoffice — added file (no upstream equivalent).
"""Whether the article of a line has a stock, for the lines the site hands to the till: an appointment's, a phone's cart (28.12.2026).

The till takes a line that says nothing for an article with a stock, of which it knows none: a service could not be raised from 1 to 2, « out of stock ».
"""

import frappe
from frappe.utils import cint, flt


def with_their_stock(lines: list[dict], pos_profile: str | None) -> list[dict]:
	"""The lines, each with `is_stock_item`, and what the till's warehouse holds of an article that has one (`actual_qty`)."""
	codes = {line["item_code"] for line in lines if line.get("item_code")}
	if not codes:
		return lines
	tracked = {
		row.name: cint(row.is_stock_item)
		for row in frappe.get_all(
			"Item", filters={"name": ["in", sorted(codes)]}, fields=["name", "is_stock_item"]
		)
	}
	stocked = sorted(code for code in codes if tracked.get(code))
	warehouse = (
		frappe.db.get_value("POS Profile", pos_profile, "warehouse") if stocked and pos_profile else None
	)
	held = (
		{
			row.item_code: flt(row.actual_qty)
			for row in frappe.get_all(
				"Bin",
				filters={"item_code": ["in", stocked], "warehouse": warehouse},
				fields=["item_code", "actual_qty"],
			)
		}
		if warehouse
		else {}
	)
	for line in lines:
		code = line.get("item_code")
		if code not in tracked:
			continue
		line["is_stock_item"] = tracked[code]
		if tracked[code]:
			line["actual_qty"] = held.get(code, 0.0)
	return lines
