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
	return service_flow.read(restaurant)


@frappe.whitelist()
def save_service_flow_station(
	name: str | None, ready=None, via_pass=None, areas=None, workflow=None, tills=None
):
	"""Set how a station says a dish is ready, the rooms it serves, its workflow; returns the flow read again."""
	permissions.require("Preparation Station", "write", name)
	permissions.require_right("manage_workflows")
	if isinstance(areas, str):
		areas = json.loads(areas)
	if isinstance(tills, str):
		tills = json.loads(tills)
	return service_flow.save_station(name, ready, via_pass, areas, workflow, tills)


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
