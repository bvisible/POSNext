# //// Neoffice — added file (no upstream equivalent). The bars already in service take what a new bar starts with: their tickets leave in one
# //// tap (asked on 24.12.2026 by a bar that had to tap twice for every drink). One that chose its own steps keeps them. It runs after the doctype sync.
import frappe

from pos_next.restaurant import station_steps


def execute():
	bars = [
		bar
		for bar in frappe.get_all(
			station_steps.STATION,
			filters={"station_type": "Bar", "workflow": ["is", "not set"]},
			pluck="name",
			order_by="creation asc",
		)
		if not station_steps.in_one_tap(station_steps.of(bar))
	]
	if not bars:
		return
	workflow = station_steps.workflow_in_one_tap()
	for bar in bars:
		# Written straight to the field: a bar whose sheet no longer validates must not stop an update
		frappe.db.set_value(station_steps.STATION, bar, "workflow", workflow)
