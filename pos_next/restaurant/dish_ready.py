# //// Neoffice — added file (no upstream equivalent). The till is told when a dish is ready, where no runner takes it
# //// (NeoResto lot 1, asked on 19.12.2026): the cook is a few steps from the room and whoever works the till carries the dish, so
# //// no pass screen and no runner tablet is needed. The kitchen's or the bar's screen marks a dish ready (or hands it over), and
# //// every till of the restaurant is told, with the table and the dishes, in a notice that goes by itself.
"""The « dish ready » alert of the tills.

The flow of the order says it of each station (« The till shows it »): a dish it gives to a runner or puts on a pass is told by the pass
screen and the runner's tablet, and a second alert would say it twice. A restaurant with no runner at all is told of every dish. A dish
counts when its line moves forward to Ready, or to Delivered (the last button of a station with no runner), from a state below Ready.
An undo, a line that was already ready and a table-less order (takeaway: nobody carries it to a table) tell nothing.
"""

import frappe
from frappe.utils import cint, flt

from pos_next.restaurant import dish_way, flows, scope

EVENT = "dish_ready"
# How many dishes the alert names: the till names three and counts the rest, five are sent so that the count and the names agree
MAX_LINES = 5
_TOLD = ("Ready", "Delivered")
_NOT_YET = ("", None, "Waiting", "Pending", "Preparing")


def statuses(invoice_name):
	"""The state of each line of the order right now, `{line name: state}`; empty where the site keeps no state per line."""
	if not frappe.db.has_column("Sales Invoice Item", "kds_status"):
		return {}
	rows = frappe.get_all(
		"Sales Invoice Item", filters={"parent": invoice_name, "parenttype": "Sales Invoice"}, fields=["name", "kds_status"]
	)
	return {row.name: row.kds_status for row in rows}


def _left_to_the_till(line, ways) -> bool:
	"""Whether the flow shows the dish on the till when it is ready; a station out of every flow goes by its own last word."""
	way, station = ways.at(line)["ready"], dish_way.station_of(line)
	if way:
		return way == flows.TILL
	return bool(station) and not cint(frappe.db.get_value("Preparation Station", station, "use_runner"))


def announce(invoice_name, before):
	"""Tell the tills of the lines that moved forward to Ready or Delivered since `before` (a reading by `statuses`).

	Answers the alert's payload, or None when nothing was told.
	"""
	if not before:
		return None
	order = frappe.db.get_value("Sales Invoice", invoice_name, ["restaurant_table", "is_takeaway"], as_dict=True)
	if not order or not order.restaurant_table or cint(order.is_takeaway):
		return None
	restaurant = scope.restaurant_of_record("Restaurant Table", order.restaurant_table)
	fields = ["name", "item_name", "qty", "kds_status"]
	has_station = frappe.db.has_column("Sales Invoice Item", "preparation_station")
	if has_station:
		fields += ["preparation_station", *dish_way.fields()]
	moved = [
		row
		for row in frappe.get_all(
			"Sales Invoice Item",
			filters={"parent": invoice_name, "parenttype": "Sales Invoice"},
			fields=fields,
			order_by="idx asc",
		)
		if row.kds_status in _TOLD and before.get(row.name, "") in _NOT_YET
	]
	# //// Neoffice — with a runner in the restaurant, only the dishes its flow leaves to the till (25.12.2026): none was told where one flow, or one
	# //// station of it, had a runner
	if moved and restaurant and flows.has_a_runner(restaurant):
		ways = dish_way.ways_of(invoice_name) if has_station else None
		moved = [row for row in moved if ways and _left_to_the_till(row, ways)]
	lines, stations = [], []
	for row in moved:
		lines.append({"item_name": row.item_name, "qty": flt(row.qty)})
		# The one that said « ready »: the last of its way, not the one the till sent the dish to
		station = has_station and dish_way.station_of(row)
		if station:
			label = frappe.db.get_value("Preparation Station", station, "station_name") or station
			if label not in stations:
				stations.append(label)
	if not lines:
		return None
	payload = {
		"restaurant": restaurant,
		"table": order.restaurant_table,
		"invoice": invoice_name,
		"items": lines[:MAX_LINES],
		"count": len(lines),
		"stations": stations,
	}
	frappe.publish_realtime(EVENT, payload)
	return payload
