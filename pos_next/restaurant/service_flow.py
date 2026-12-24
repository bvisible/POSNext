# //// Neoffice — added file (no upstream equivalent). What the « Stations and flows » screen of the management page reads and writes
# //// (asked on 21.12.2026, « tout ce flux à un seul endroit » ; several named flows on 22.12.2026).
"""The screen where a restaurant says how its orders walk: its flows, and the stations they place.

A flow is written whole, as it stands on the screen (`save`), once the person has tried it (`trial` walks one dish by the very rule the till
follows, over the flow being drawn, and writes nothing). A station is made, put out of service or removed here too; which dishes it
prepares is its own business. The rules are `pos_next.restaurant.flows`.
"""

import frappe
from frappe import _
from frappe.utils import cint

from pos_next.restaurant import flows, routing, scope, station_steps

STATION_TYPES = ("Kitchen", "Bar", "Pass", "Other")
STATION_COLORS = {"Kitchen": "#F97316", "Bar": "#3B82F6", "Pass": "#8B5CF6", "Other": "#16A34A"}


def restaurant_tills(restaurant):
	"""The restaurant's tills (restaurant mode on), as `[{"name", "label"}]`: the choice of « where the order is taken »."""
	rows = frappe.get_all(
		"POS Settings",
		filters={"enabled": 1, "enable_restaurant_mode": 1, "restaurant": restaurant},
		fields=["pos_profile"],
		order_by="pos_profile asc",
	)
	return [{"name": row.pos_profile, "label": row.pos_profile} for row in rows if row.pos_profile]


def read(restaurant=None):
	"""The flows of the restaurant, its stations, its rooms and its tills, and what does not hold together."""
	restaurant = restaurant or scope.current_restaurant()
	stations = [
		{
			"name": row.name,
			"label": row.station_name,
			"type": row.station_type,
			"color": row.color,
			"active": cint(row.is_active),
			"paper_only": cint(row.get("paper_only")),
			"steps": station_steps.of(row.name),
			"dishes": frappe.db.count("Preparation Station Item", {"parent": row.name}),
			"families": frappe.get_all(
				"Preparation Station Item Group",
				filters={"parent": row.name},
				order_by="idx asc",
				pluck="item_group",
			),
		}
		for row in frappe.get_all(
			"Preparation Station",
			or_filters=scope.restaurant_or_filters(restaurant),
			fields=["name", "station_name", "station_type", "color", "is_active", "paper_only"],
			order_by="creation asc, name asc",
		)
	]
	rooms = frappe.get_all(
		"Restaurant Area",
		or_filters=scope.restaurant_or_filters(restaurant),
		fields=["name", "area_name"],
		order_by="sort_order asc, area_name asc",
	)
	for station in stations:
		station["one_tap"] = cint(station_steps.in_one_tap(station["steps"]))
	drawn = flows.load(restaurant)
	return {
		"flows": [_shape(flow) for flow in drawn],
		"stations": stations,
		"rooms": [{"name": room.name, "label": room.area_name} for room in rooms],
		"tills": restaurant_tills(restaurant),
		"problems": problems(drawn, stations),
	}


def _shape(flow):
	return {
		"name": flow["name"],
		"flow_name": flow["flow_name"],
		"is_default": cint(flow["is_default"]),
		"is_active": cint(flow["is_active"]),
		"order_type": flow["order_type"] or flows.ANY,
		"tills": flow["tills"],
		"areas": flow["areas"],
		"stations": flow["stations"],
		"default_station": flow["default_station"] or None,
	}


def problems(drawn, stations):
	"""What a flow lets fall, each as `{"code", "text", "flow", "station"?}`, in the words of the person who sets it up."""
	known = {station["name"]: station for station in stations}
	found = []

	def say(code, flow, text, station=None):
		found.append({"code": code, "flow": flow["name"], "station": station, "text": text})

	for flow in drawn:
		if not cint(flow["is_active"]):
			continue
		here = [known[row["station"]] for row in flow["stations"] if row["station"] in known]
		if here and not any(station["active"] for station in here):
			say(
				"all_out",
				flow,
				_("{0}: every station is out of service, its dishes are sent nowhere.").format(
					flow["flow_name"]
				),
			)
		for station in here:
			if (
				station["active"]
				and not station["dishes"]
				and not station["families"]
				and station["name"] != flow["default_station"]
			):
				say(
					"prepares_nothing",
					flow,
					_("{0} prepares no dish and no family of dishes: nothing is sent to it.").format(
						station["label"]
					),
					station["name"],
				)
		for row in flow["stations"]:
			gone = row["ready"] == flows.PASS and known.get(row["via"])
			if gone and not gone["active"]:
				say(
					"pass_out",
					flow,
					_(
						"{0}: the pass {1} is out of service, the runner is told at the station itself."
					).format(flow["flow_name"], gone["label"]),
					row["station"],
				)
	# The same station in two flows is said once
	seen, once = set(), []
	for problem in found:
		key = (problem["code"], problem["text"])
		if key not in seen:
			seen.add(key)
			once.append(problem)
	return once


def _drawn(flow) -> dict:
	"""A flow as the screen sends it, reduced to what a flow holds."""
	if not isinstance(flow, dict):
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	def names(key):
		return [name for name in dict.fromkeys(flow.get(key) or []) if isinstance(name, str) and name]

	return {
		"flow_name": str(flow.get("flow_name") or ""),
		"is_active": 1 if cint(flow.get("is_active")) else 0,
		"order_type": flow.get("order_type") or flows.ANY,
		"tills": names("tills"),
		"areas": names("areas"),
		"stations": [
			{
				"station": row.get("station"),
				"ready": row.get("ready") or flows.RUNNER,
				"via": row.get("via") or None,
			}
			for row in flow.get("stations") or []
			if isinstance(row, dict) and isinstance(row.get("station"), str)
		],
		"default_station": flow.get("default_station") or None,
	}


def save(flow, restaurant=None):
	"""Write a flow whole: a new one (no `name`) or the one named; returns the screen read again (`saved`: its name)."""
	restaurant = restaurant or scope.current_restaurant()
	drawn = _drawn(flow)
	name = flow.get("name")
	if name:
		if frappe.db.get_value(flows.DOCTYPE, name, "restaurant") != restaurant:
			frappe.throw(_("Not permitted"), frappe.PermissionError)
		doc = frappe.get_doc(flows.DOCTYPE, name)
	else:
		doc = frappe.new_doc(flows.DOCTYPE)
		doc.restaurant = restaurant
	doc.update({key: drawn[key] for key in ("flow_name", "is_active", "order_type", "default_station")})
	doc.set("tills", [{"pos_profile": till} for till in drawn["tills"]])
	doc.set("areas", [{"area": area} for area in drawn["areas"]])
	doc.set("stations", drawn["stations"])
	doc.save()
	return {**read(restaurant), "saved": doc.name}


def delete(name):
	"""Remove a flow (never the default one): its orders take the default flow, what is already sent stays where it is."""
	restaurant = frappe.db.get_value(flows.DOCTYPE, name, "restaurant")
	frappe.delete_doc(flows.DOCTYPE, name)
	return read(restaurant)


def set_station_active(name, active):
	"""Put a station in service or out of it; the flows keep its place."""
	doc = frappe.get_doc("Preparation Station", name)
	doc.is_active = 1 if cint(active) else 0
	doc.save()
	return read(doc.restaurant)


def set_station_one_tap(name, one_tap):
	"""Have the tickets of a station leave its screen in one tap, or with the "in preparation" tap between."""
	station_steps.set_one_tap(name, cint(one_tap))
	return read(frappe.db.get_value("Preparation Station", name, "restaurant"))


def create_station(station_name, station_type="Kitchen", restaurant=None):
	"""A new station, in service, on the plan; returns the screen read again with the new station's name (`created`)."""
	restaurant = restaurant or scope.current_restaurant()
	station_name = " ".join(str(station_name or "").split())[:100]
	if not station_name:
		frappe.throw(_("A station needs a name."))
	if station_type not in STATION_TYPES:
		station_type = "Other"
	if frappe.db.exists("Preparation Station", {"restaurant": restaurant, "station_name": station_name}):
		frappe.throw(_("A station called {0} already exists.").format(station_name))
	doc = frappe.get_doc(
		{
			"doctype": "Preparation Station",
			"restaurant": restaurant,
			"station_name": station_name,
			"station_type": station_type,
			"color": STATION_COLORS[station_type],
			"is_active": 1,
			"workflow": station_steps.first_workflow(station_type),
			"show_on_floor_plan": 1,
		}
	).insert()
	return {**read(restaurant), "created": doc.name}


def delete_station(name):
	"""Remove a station; one a sale already used is kept (the sales still name it): it is put out of service instead."""
	restaurant = frappe.db.get_value("Preparation Station", name, "restaurant")
	if frappe.db.exists("Sales Invoice Item", {"preparation_station": name}):
		return {**set_station_active(name, 0), "kept": 1}
	frappe.delete_doc("Preparation Station", name)
	return read(restaurant)


def ensure_defaults(restaurant):
	"""A restaurant that has no station yet gets the three it always needs: a kitchen and a bar in service, a pass ready to
	be switched on. Nothing is done once the restaurant has any station, put out of service or not, nor while the stations a site made
	before the restaurants wait to be attached to the default one (asked on 21.12.2026,
	« une structure intelligente, prête et fonctionnelle »). Returns the names made."""
	if not restaurant or frappe.get_all(
		"Preparation Station", or_filters=scope.restaurant_or_filters(restaurant), limit=1, pluck="name"
	):
		return []
	made = []
	for label, kind, active in ((_("Kitchen"), "Kitchen", 1), (_("Bar"), "Bar", 1), (_("Pass"), "Pass", 0)):
		made.append(
			frappe.get_doc(
				{
					"doctype": "Preparation Station",
					"restaurant": restaurant,
					"station_name": label,
					"station_type": kind,
					"color": STATION_COLORS[kind],
					"is_active": active,
					"workflow": station_steps.first_workflow(kind),
					"show_on_floor_plan": 1,
				}
			)
			.insert()
			.name
		)
	return made


def trial(item, area=None, restaurant=None, till=None, takeaway=None, flow=None):
	"""Walk one dish as the till would, and say what happens, step by step. It writes nothing.

	`flow`: a flow still being drawn, tried in the place of the one it changes (or beside the others when it is new). Answers
	`{"flow", "steps": [{"title", "text"}], "warning"}`: a dish nobody prepares is served as it is, one that stations prepare but none of
	the flow this order takes is the warning the till gives before sending."""
	restaurant = restaurant or scope.current_restaurant()
	loaded = flows.load(restaurant)
	if flow:
		name = flow.get("name") or "new"
		held = next((row for row in loaded if row["name"] == name), None)
		tried = {**_drawn(flow), "name": name, "is_default": cint((held or {}).get("is_default"))}
		loaded = [tried if row is held else row for row in loaded] + ([] if held else [tried])
	taken = flows.choose(loaded, till, area, takeaway)
	found = routing.route(item, area, restaurant, till=till, takeaway=takeaway, loaded=loaded)
	item_name = frappe.db.get_value("Item", item, "item_name") or item
	room = frappe.db.get_value("Restaurant Area", area, "area_name") if area else None
	arrival = room or (_("Takeaway") if takeaway else _("Table"))
	answer = {"flow": taken and taken["flow_name"], "steps": [], "warning": None}
	if found["status"] == "no_station":
		answer["warning"] = _("No station prepares {0}: it is served as it is, with no ticket.").format(
			item_name
		)
		return answer
	if found["status"] == "unrouted":
		answer["warning"] = _(
			"A station prepares {0}, but it is not in the flow {1}: place it there, or the dish is sent nowhere."
		).format(item_name, taken["flow_name"])
		return answer
	labels = scope.labels_of("Preparation Station", "station_name", {found["station"]})
	steps = answer["steps"]
	steps.append(
		{
			"title": labels.get(found["station"]) or found["station"],
			"text": _("Receives {0}, prepares it: {1}.").format(
				item_name, " → ".join(station_steps.said(step) for step in station_steps.of(found["station"]))
			),
		}
	)
	row = next((row for row in (taken or {}).get("stations") or [] if row["station"] == found["station"]), {})
	place = flows.pickup_place(taken, found["station"])
	if place != found["station"]:
		passes = scope.labels_of("Preparation Station", "station_name", {place})
		steps.append({"title": passes.get(place) or place, "text": _("The dish is put on this pass.")})
	if row.get("ready") == flows.TILL:
		steps.append(
			{"title": _("The till"), "text": _("The till shows the dish as ready: the waiter takes it.")}
		)
	else:
		steps.append({"title": _("Runner"), "text": _("The runner is told the dish is ready and brings it.")})
	steps.append({"title": arrival, "text": _("The dish arrives.")})
	return answer
