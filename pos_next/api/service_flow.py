# //// Neoffice — added file (no upstream equivalent). The endpoints of the service-flow editor of the management screen
# //// (asked on 21.12.2026); the reading and the rules are `pos_next.restaurant.service_flow`.
"""The three endpoints of « Stations and flow »: read it, save one station, try a dish."""

import json

import frappe

from pos_next.restaurant import permissions, scope, service_flow


@frappe.whitelist()
def get_service_flow(restaurant=None):
	"""The whole flow of the restaurant (its stations, its rooms, what does not hold together)."""
	permissions.require("Preparation Station", "read")
	restaurant = restaurant if isinstance(restaurant, str) and restaurant else scope.current_restaurant()
	permissions.require_restaurant(restaurant)
	# A restaurant made in the desk has no station yet: whoever may make one is given the three it always needs
	if frappe.has_permission("Preparation Station", "create"):
		service_flow.ensure_defaults(restaurant)
	return service_flow.read(restaurant)


@frappe.whitelist()
def save_service_flow_station(
	name: str | None,
	ready=None,
	via_pass=None,
	areas=None,
	workflow=None,
	tills=None,
	active=None,
	place=None,
):
	"""Set how a station says a dish is ready, the rooms it serves, its workflow; returns the flow read again."""
	permissions.require("Preparation Station", "write", name)
	permissions.require_right("manage_workflows")
	if isinstance(areas, str):
		areas = json.loads(areas)
	if isinstance(tills, str):
		tills = json.loads(tills)
	return service_flow.save_station(
		name, ready, via_pass, areas, workflow, tills, active, place if isinstance(place, str) else None
	)


@frappe.whitelist(methods=["POST"])
def create_service_flow_station(station_name: str | None, station_type="Kitchen", restaurant=None):
	"""A new station in service; returns the flow read again (`created`: its name)."""
	permissions.require("Preparation Station", "create")
	permissions.require_right("manage_workflows")
	restaurant = restaurant if isinstance(restaurant, str) and restaurant else scope.current_restaurant()
	permissions.require_restaurant(restaurant)
	return service_flow.create_station(station_name, station_type, restaurant)


@frappe.whitelist(methods=["POST"])
def delete_service_flow_station(name: str | None):
	"""Remove a station (put out of service when sales used it); returns the flow read again."""
	permissions.require("Preparation Station", "delete", name)
	permissions.require_right("manage_workflows")
	return service_flow.delete_station(name)


@frappe.whitelist()
def try_service_flow(item: str | None, area=None, restaurant=None, till=None):
	"""Walk one dish to one room as the till would; writes nothing."""
	permissions.require("Preparation Station", "read")
	restaurant = restaurant if isinstance(restaurant, str) and restaurant else scope.current_restaurant()
	permissions.require_restaurant(restaurant)
	if not item or not frappe.db.exists("Item", item):
		frappe.throw(frappe._("Pick a dish."))
	return service_flow.trial(
		item,
		area if isinstance(area, str) and area else None,
		restaurant,
		till if isinstance(till, str) and till else None,
	)
