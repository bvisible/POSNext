# //// Neoffice — added file (no upstream equivalent). Where a dish goes: the one rule every screen and every read shares.
"""Which preparation station prepares a dish.

A dish goes to a station by what it is (the item itself, else its item group) and by where it is eaten (the area of
its table). A station with no area serves every area; one with areas serves those only. When several stations prepare
the dish for the area, the ones that name the area win over the ones that serve every area, then the oldest station
wins: the answer never depends on the order a database returns rows in. A dish with no table (takeaway, a web order)
has no area, so every station that prepares it is a candidate.

A dish that some station prepares, but none for its area, is UNROUTED: `route` says so instead of dropping it in the
first station, so the till can tell the waiter before the order is sent and the dish is never lost.

A station can also name the tills whose orders it receives (`tills`, asked on 21.12.2026, for a restaurant of several buildings
with a till each): the till that took the order must be one of them, and a station that names none receives every till's.
An order with no known till (a web order, a guest's QR order) is received by every station, as before.
"""

import frappe


def _stations(restaurant):
	from pos_next.restaurant import scope

	return frappe.get_all(
		"Preparation Station",
		filters={"is_active": 1},
		or_filters=scope.restaurant_or_filters(restaurant),
		fields=["name", "creation"],
		order_by="creation asc, name asc",
	)


def _areas_of(station):
	return {
		row.area
		for row in frappe.get_all("Preparation Station Area", filters={"parent": station}, fields=["area"])
	}


def area_of_table(table):
	"""The area of a restaurant table, or None (no table, or a table with no area)."""
	return (frappe.db.get_value("Restaurant Table", table, "area") or None) if table else None


def _tills_of(station):
	return {
		row.pos_profile
		for row in frappe.get_all(
			"Preparation Station Till", filters={"parent": station}, fields=["pos_profile"]
		)
	}


def route(item_code, area=None, restaurant=None, item_group=None, till=None):
	"""{"station": name or None, "status": "routed" | "unrouted" | "no_station"} for one dish.

	`no_station`: no station prepares the dish at all (it is served as it is, as before). `unrouted`: stations prepare
	it, none for this area or none that receives the till's orders.
	"""
	item_group = item_group or frappe.db.get_value("Item", item_code, "item_group")
	by_item, by_group = [], []
	for station in _stations(restaurant):
		if frappe.db.exists("Preparation Station Item", {"parent": station.name, "item": item_code}):
			by_item.append(station.name)
		elif item_group and frappe.db.exists(
			"Preparation Station Item Group", {"parent": station.name, "item_group": item_group}
		):
			by_group.append(station.name)
	# An item named on a station beats its group, as it always did
	candidates = by_item or by_group
	if not candidates:
		return {"station": None, "status": "no_station"}
	served = []
	for name in candidates:
		# //// Neoffice — a station that names the tills it receives keeps the orders of those tills only (21.12.2026)
		tills = _tills_of(name) if till else set()
		if tills and till not in tills:
			continue
		areas = _areas_of(name)
		if not areas:
			served.append((1, name))
		elif area and area in areas:
			served.append((0, name))
		elif not area:
			served.append((1, name))
	if not served:
		return {"station": None, "status": "unrouted"}
	served.sort(key=lambda pair: pair[0])
	return {"station": served[0][1], "status": "routed"}


def station_for(item_code, area=None, restaurant=None, item_group=None, till=None):
	"""The station name that prepares the dish for the area and the till, or None."""
	return route(item_code, area, restaurant, item_group, till)["station"]
