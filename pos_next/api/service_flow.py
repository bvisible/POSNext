# //// Neoffice — added file (no upstream equivalent). The endpoints of the « Stations and flows » screen of the management page
# //// (asked on 21.12.2026); the reading and the writing are `pos_next.restaurant.service_flow`.
"""« Stations and flows »: read it, save or delete a flow, make, switch or remove a station, give it a dish, try a dish."""

import json

import frappe
from frappe import _
from frappe.utils import cint

from pos_next.restaurant import permissions, scope, service_flow


def _restaurant(restaurant):
	restaurant = restaurant if isinstance(restaurant, str) and restaurant else scope.current_restaurant()
	permissions.require_restaurant(restaurant)
	return restaurant


def _flow(flow):
	if isinstance(flow, str):
		try:
			flow = json.loads(flow)
		except ValueError:
			flow = None
	if not isinstance(flow, dict):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	return flow


@frappe.whitelist()
def get_service_flow(restaurant=None):
	"""The flows of the restaurant, its stations, its rooms, its counters, its tills, and what does not hold together."""
	permissions.require("Service Flow", "read")
	restaurant = _restaurant(restaurant)
	# A restaurant made in the desk has no station yet: whoever may make one is given the three it always needs
	if frappe.has_permission("Preparation Station", "create"):
		service_flow.ensure_defaults(restaurant)
	return service_flow.read(restaurant)


@frappe.whitelist(methods=["POST"])
def save_service_flow(flow, restaurant=None):
	"""Write a flow as it stands on the screen; returns the screen read again (`saved`: its name)."""
	flow = _flow(flow)
	name = flow.get("name") if isinstance(flow.get("name"), str) else None
	permissions.require("Service Flow", "write" if name else "create", name)
	permissions.require_right("manage_workflows")
	return service_flow.save({**flow, "name": name}, _restaurant(restaurant))


@frappe.whitelist(methods=["POST"])
def delete_service_flow(name: str | None):
	"""Remove a flow, never the default one; returns the screen read again."""
	permissions.require("Service Flow", "delete", name)
	permissions.require_right("manage_workflows")
	_restaurant(frappe.db.get_value("Service Flow", name, "restaurant"))
	return service_flow.delete(name)


@frappe.whitelist(methods=["POST"])
def create_service_flow_station(station_name: str | None, station_type="Kitchen", restaurant=None, placed=1):
	"""A new station in service, at the end of the default flow, or of no flow yet when it is made for the middle of the one being drawn (`placed`
	0); returns the screen read again (`created`: its name)."""
	permissions.require("Preparation Station", "create")
	permissions.require_right("manage_workflows")
	return service_flow.create_station(station_name, station_type, _restaurant(restaurant), cint(placed))


@frappe.whitelist(methods=["POST"])
def set_service_flow_station(name: str | None, active=1, one_tap=None):
	"""Put a station in service or out of it or, when `one_tap` is given, say whether its tickets leave its screen in one tap;
	returns the screen read again."""
	permissions.require("Preparation Station", "write", name)
	permissions.require_right("manage_workflows")
	if one_tap is not None:
		return service_flow.set_station_one_tap(name, cint(one_tap))
	return service_flow.set_station_active(name, cint(active))


@frappe.whitelist(methods=["POST"])
def give_service_flow_dish(item: str | None, station: str | None):
	"""Have a station prepare an article of the card that none prepared (27.12.2026); returns the screen read again."""
	permissions.require("Preparation Station", "write")
	permissions.require_right("manage_workflows")
	if not item or not frappe.db.exists("Item", item):
		frappe.throw(_("Pick a dish."))
	if not station or not frappe.db.exists("Preparation Station", station):
		frappe.throw(_("Pick a station."))
	permissions.require("Preparation Station", "write", station)
	_restaurant(frappe.db.get_value("Preparation Station", station, "restaurant"))
	return service_flow.give_dish(item, station)


@frappe.whitelist(methods=["POST"])
def delete_service_flow_station(name: str | None):
	"""Remove a station (put out of service when sales used it); returns the screen read again."""
	permissions.require("Preparation Station", "delete", name)
	permissions.require_right("manage_workflows")
	return service_flow.delete_station(name)


@frappe.whitelist()
def try_service_flow(item: str | None, area=None, restaurant=None, till=None, takeaway=None, flow=None, table=None):
	"""Walk one dish as the till would, over the flow being drawn when one is sent, typed at a counter when its `table` is named; writes nothing."""
	permissions.require("Service Flow", "read")
	restaurant = _restaurant(restaurant)
	if not item or not frappe.db.exists("Item", item):
		frappe.throw(_("Pick a dish."))
	return service_flow.trial(
		item,
		area if isinstance(area, str) and area else None,
		restaurant,
		till if isinstance(till, str) and till else None,
		bool(cint(takeaway)),
		_flow(flow) if flow else None,
		table if isinstance(table, str) and table else None,
	)
