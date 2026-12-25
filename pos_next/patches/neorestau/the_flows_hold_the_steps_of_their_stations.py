# //// Neoffice — added file (no upstream equivalent). The steps of a station leave the station, and the list of workflows beside it, for the
# //// flows that hold it: one place says how a dish walks (asked on 21 and 22.12.2026). It runs after the doctype sync.
"""Every row of a flow gets the steps its station had: "to do" then "ready" where one press handed the ticket over, the usual three elsewhere.

The names a restaurant had typed in its workflows are left behind: no kitchen screen ever said them (it asked for "in preparation" whatever
stood between), and one press more per name would come out of an update in the middle of a service. They are typed again in the flow by
whoever wants them. Run again, it changes nothing: a row that says its steps keeps them.
"""

import frappe

from pos_next.restaurant import station_steps


def execute():
	for row in frappe.get_all(
		"Service Flow Station",
		filters={"steps": ["is", "not set"]},
		fields=["name", "station"],
		order_by="parent asc, idx asc",
	):
		steps = station_steps.before(row.station)
		# Written straight to the row: a flow that no longer validates must not stop an update
		frappe.db.set_value("Service Flow Station", row.name, "steps", "\n".join(steps), update_modified=False)
