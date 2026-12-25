# //// Neoffice — added file (no upstream equivalent). Every restaurant with stations gets its service flows, built from them (22.12.2026).
"""The flows of a restaurant made of the stations it already has, so that a dish goes where it went and is told ready as it was.

- The default flow, « Service », holds every station that prepares, the oldest first, each with the way it said a dish was ready. Where the
  restaurant has no runner, no station had one either, whatever its own box said (each is born with it ticked): the till shows the dish.
- A station could name the rooms it served (`Preparation Station Area`): each set of rooms served by the same stations gets a flow of its
  own, with the stations that named the room first, then those that served every room, as the routing read them.

A pass prepares nothing: it is the place a station puts its dishes on. Run again, it makes nothing twice. The rooms and the pass of a station
are read from the tables themselves: the documents no longer hold them.
"""

import frappe
from frappe import _
from frappe.utils import cint

from pos_next.restaurant import flows


def _rooms_named(stations):
	"""{station: rooms it named}, from the table the former document left."""
	if not stations or not frappe.db.table_exists("Preparation Station Area"):
		return {}
	named = {}
	for station, area in frappe.db.sql(
		"SELECT parent, area FROM `tabPreparation Station Area` WHERE parent IN %s ORDER BY idx",
		[tuple(stations)],
	):
		named.setdefault(station, []).append(area)
	return named


def _placed(station, runner):
	if not runner:
		return {"station": station.name, "ready": flows.TILL}
	if station.via_pass:
		return {"station": station.name, "ready": flows.PASS, "via": station.via_pass}
	return {"station": station.name, "ready": flows.RUNNER if cint(station.use_runner) else flows.TILL}


def build_for(restaurant):
	"""The names of the flows made for the restaurant (none when it has flows already, or no station that prepares)."""
	if frappe.db.exists("Service Flow", {"restaurant": restaurant}):
		return []
	via = "via_pass" if frappe.db.has_column("Preparation Station", "via_pass") else "NULL"
	stations = [
		station
		for station in frappe.db.sql(
			f"""SELECT name, station_type, use_runner, {via} AS via_pass FROM `tabPreparation Station`
			WHERE restaurant = %s ORDER BY creation, name""",
			restaurant,
			as_dict=True,
		)
		if station.station_type != "Pass"
	]
	if not stations:
		return []
	# Read before the first flow is made: from then on the restaurant's switch says what its flows say
	runner = flows.has_a_runner(restaurant)
	made = [_make(restaurant, _("Service"), stations, runner)]
	named = _rooms_named([station.name for station in stations])
	if not named:
		return made
	served = {}
	for room in frappe.get_all(
		"Restaurant Area",
		filters={"restaurant": restaurant},
		fields=["name", "area_name"],
		order_by="sort_order asc, area_name asc",
	):
		here = [s for s in stations if room.name in named.get(s.name, ())]
		here += [s for s in stations if s.name not in named]
		if here:
			served.setdefault(tuple(s.name for s in here), []).append(room)
	by_name = {station.name: station for station in stations}
	for names, rooms in served.items():
		label = ", ".join(room.area_name for room in rooms)[: flows.NAME_LENGTH]
		made.append(
			_make(restaurant, label, [by_name[name] for name in names], runner, [room.name for room in rooms])
		)
	return made


def _make(restaurant, name, stations, runner, areas=()):
	doc = frappe.new_doc("Service Flow")
	doc.update({"restaurant": restaurant, "flow_name": name, "is_active": 1})
	doc.set("areas", [{"area": area} for area in areas])
	doc.set("stations", [_placed(station, runner) for station in stations])
	return doc.insert(ignore_permissions=True).name


def execute():
	for restaurant in frappe.get_all("Restaurant", pluck="name"):
		build_for(restaurant)
