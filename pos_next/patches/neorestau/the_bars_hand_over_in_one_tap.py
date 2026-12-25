# //// Neoffice — added file (no upstream equivalent). The bars already in service take what a new bar starts with: their tickets leave in one
# //// tap (asked on 24.12.2026 by a bar that had to tap twice for every drink). One that chose its own steps keeps them. It runs after the
# //// doctype sync, and before the steps of the other stations are written (`the_flows_hold_the_steps_of_their_stations`).
import frappe

from pos_next.restaurant import station_steps


def execute():
	bars = frappe.get_all(
		station_steps.STATION,
		filters={"station_type": "Bar", "workflow": ["is", "not set"]},
		pluck="name",
		order_by="creation asc",
	)
	for bar in bars:
		for row in frappe.get_all(
			"Service Flow Station", filters={"station": bar, "steps": ["is", "not set"]}, pluck="name", order_by="name asc"
		):
			# Written straight to the row: a flow that no longer validates must not stop an update
			frappe.db.set_value("Service Flow Station", row, "steps", "\n".join(station_steps.ONE_TAP), update_modified=False)
