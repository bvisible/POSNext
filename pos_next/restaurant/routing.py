# //// Neoffice — added file (no upstream equivalent). Where a dish goes: the one rule every screen and every read shares.
"""Which preparation station prepares a dish.

The order takes one of the restaurant's flows (`flows.choose`: by its till, the room of its table, on site or taken away), and the dish goes
to the first station of that flow that prepares it: the item itself, else its item group, else the flow's own station for the dishes
nobody prepares (`flows.place`). A dish that a station of the restaurant prepares, but none of this flow, is UNROUTED: `route` says so
instead of dropping it in the first station, so the till can tell the waiter before the order is sent and the dish is never lost.
"""

import frappe

from pos_next.restaurant import flows, scope


def area_of_table(table):
	"""The area of a restaurant table, or None (no table, or a table with no area)."""
	return (frappe.db.get_value("Restaurant Table", table, "area") or None) if table else None


def _asked_of_an_order() -> list[str]:
	return [
		field
		for field in ("pos_profile", "restaurant_table", "is_takeaway")
		if frappe.db.has_column("Sales Invoice", field)
	]


def _where(row, area) -> dict:
	return {"till": row.get("pos_profile"), "area": area or None, "takeaway": bool(row.get("is_takeaway"))}


def where(order) -> dict:
	"""What chooses the flow of an order (a Sales Invoice, by name): `{"till", "area", "takeaway"}`."""
	row = frappe.db.get_value("Sales Invoice", order, _asked_of_an_order(), as_dict=True) or {}
	return _where(row, area_of_table(row.get("restaurant_table")))


def where_of(orders) -> dict[str, dict]:
	"""`{order: where(order)}` for many orders, in two reads whatever their number: the lists of the kitchen and of the pass ask it for all of theirs."""
	names = [name for name in dict.fromkeys(orders) if name]
	if not names:
		return {}
	rows = frappe.get_all(
		"Sales Invoice", filters={"name": ["in", names]}, fields=["name", *_asked_of_an_order()]
	)
	areas = scope.labels_of("Restaurant Table", "area", {row.get("restaurant_table") for row in rows})
	return {row.name: _where(row, areas.get(row.get("restaurant_table"))) for row in rows}


def in_service(restaurant):
	"""The stations in service, the oldest first: the answer never depends on the order a database returns rows in."""
	return frappe.get_all(
		"Preparation Station",
		filters={"is_active": 1},
		or_filters=scope.restaurant_or_filters(restaurant),
		order_by="creation asc, name asc",
		pluck="name",
	)


def _holding(table, column, value, stations):
	if not value or not stations:
		return set()
	return set(frappe.get_all(table, filters={column: value, "parent": ["in", stations]}, pluck="parent"))


def route(
	item_code, area=None, restaurant=None, item_group=None, till=None, takeaway=None, loaded=None, counter=False
):
	"""{"station": name or None, "status": "routed" | "unrouted" | "no_station" | "served"} for one dish.

	`no_station`: no station prepares the dish at all (it is served as it is, as before). `unrouted`: a station prepares it, none of the
	flow this order takes. `served`: typed at a `counter`, where its station does not see it. `loaded`: the flows to follow, when they are
	read already or still being drawn."""
	item_group = item_group or frappe.db.get_value("Item", item_code, "item_group")
	active = in_service(restaurant)
	flow = flows.choose(flows.load(restaurant) if loaded is None else loaded, till, area, takeaway)
	return flows.place(
		flow,
		_holding("Preparation Station Item", "item", item_code, active),
		_holding("Preparation Station Item Group", "item_group", item_group, active),
		active,
		counter,
	)


def station_for(
	item_code, area=None, restaurant=None, item_group=None, till=None, takeaway=None, loaded=None
):
	"""The station name that prepares the dish for the order, or None."""
	return route(item_code, area, restaurant, item_group, till, takeaway, loaded)["station"]
