# //// Neoffice — added file (no upstream equivalent). A restaurant that has no preparation station yet gets its kitchen,
# //// its bar and a pass (the pass out of service), as a new restaurant does now. It runs after the doctype sync.
import frappe

from pos_next.restaurant import service_flow


def execute():
	for restaurant in frappe.get_all("Restaurant", pluck="name"):
		service_flow.ensure_defaults(restaurant)
