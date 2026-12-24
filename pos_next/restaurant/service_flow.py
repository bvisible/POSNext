# //// Neoffice — added file (no upstream equivalent). The service flow of a restaurant, read and written in one place:
# //// where a dish is prepared, how its station says it is ready, and where it arrives. It is a view over the stations
# //// (one document each, the one structure there is), never a second copy: asked on 21.12.2026, « tout ce flux à un seul endroit ».
"""One reading and one writing of the way a dish walks from the order to the table.

The flow is the preparation stations, nothing else. Each station says which dishes it prepares (`items`, `item_groups`), for
which rooms (`areas`, empty: every room), and how the dish is told ready: the till shows it (`use_runner` off), a runner
takes it (`use_runner` on) or the dish goes through a pass station (`via_pass`). The reading gathers that for the whole
restaurant and names what is wrong in plain words; the trial walks one dish to one room by the very rule the till follows
(`routing.route`), and changes nothing.
"""

import frappe
from frappe import _
from frappe.utils import cint

from pos_next.restaurant import routing, scope

READY_MODES = ("till", "runner", "pass")
STATION_TYPES = ("Kitchen", "Bar", "Pass", "Other")
STATION_COLORS = {"Kitchen": "#F97316", "Bar": "#3B82F6", "Pass": "#8B5CF6", "Other": "#16A34A"}


def _has(column):
	return frappe.db.has_column("Preparation Station", column)


def ready_mode(station):
	"""How a station tells a dish is ready: `pass` (it goes through a pass), `runner`, else `till` (the till shows it)."""
	if station.get("via_pass"):
		return "pass"
	return "runner" if cint(station.get("use_runner")) else "till"


def _steps(station_name):
	from pos_next.api.restaurant import _resolve_workflow

	return [row["step_name"] for row in _resolve_workflow(station_name=station_name)]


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
	"""The whole flow of the restaurant: its stations, its rooms and what does not hold together."""
	restaurant = restaurant or scope.current_restaurant()
	fields = ["name", "station_name", "station_type", "color", "workflow", "use_runner"]
	fields += [column for column in ("via_pass", "paper_only") if _has(column)]
	fields += ["is_active", "area"]
	rows = frappe.get_all(
		"Preparation Station",
		or_filters=scope.restaurant_or_filters(restaurant),
		fields=fields,
		order_by="creation asc, name asc",
	)
	rooms = frappe.get_all(
		"Restaurant Area",
		or_filters=scope.restaurant_or_filters(restaurant),
		fields=["name", "area_name"],
		order_by="sort_order asc, area_name asc",
	)
	room_names = {room.name for room in rooms}
	tills = restaurant_tills(restaurant)
	till_names = {till["name"] for till in tills}
	stations = []
	for row in rows:
		reached = [
			area.area
			for area in frappe.get_all(
				"Preparation Station Area", filters={"parent": row.name}, fields=["area"], order_by="idx asc"
			)
			if area.area in room_names
		]
		named_tills = [
			till.pos_profile
			for till in frappe.get_all(
				"Preparation Station Till",
				filters={"parent": row.name},
				fields=["pos_profile"],
				order_by="idx asc",
			)
			if till.pos_profile in till_names
		]
		stations.append(
			{
				"tills": named_tills,
				"active": cint(row.is_active),
				# The room the station stands in on the plan; none: outside the rooms (a kitchen next door)
				"place": row.area if row.area in room_names else None,
				"name": row.name,
				"label": row.station_name,
				"type": row.station_type,
				"color": row.color,
				"ready": ready_mode(row),
				"via_pass": row.get("via_pass") or None,
				"paper_only": cint(row.get("paper_only")),
				"workflow": row.workflow or None,
				"steps": _steps(row.name),
				"areas": reached,
				"dishes": frappe.db.count("Preparation Station Item", {"parent": row.name}),
				"families": frappe.db.count("Preparation Station Item Group", {"parent": row.name}),
			}
		)
	return {
		"stations": stations,
		"rooms": [{"name": room.name, "label": room.area_name} for room in rooms],
		"tills": tills,
		# Where the order is taken only matters from two tills: with one, the question is not asked
		"tills_matter": len(tills) >= 2,
		"problems": problems(
			[station for station in stations if station["active"]], rooms, tills if len(tills) >= 2 else []
		),
	}


def problems(stations, rooms, tills=()):
	"""What the flow lets fall, each as `{"code", "text", "station"?, "room"?}`, in the words of the person who sets it up."""
	found = []
	names = {station["name"]: station for station in stations}
	for station in stations:
		if station["ready"] == "pass":
			target = names.get(station["via_pass"])
			if not target:
				found.append(
					{
						"code": "pass_missing",
						"station": station["name"],
						"text": _(
							"{0} hands its dishes to a pass that is not in service: pick another way to say a dish is ready."
						).format(station["label"]),
					}
				)
			elif target["name"] == station["name"]:
				found.append(
					{
						"code": "pass_is_self",
						"station": station["name"],
						"text": _("{0} cannot hand its dishes to itself.").format(station["label"]),
					}
				)
		if not station["dishes"] and not station["families"]:
			found.append(
				{
					"code": "prepares_nothing",
					"station": station["name"],
					"text": _("{0} prepares no dish and no family of dishes: nothing is sent to it.").format(
						station["label"]
					),
				}
			)
	# A room none of the stations serves: when every station names its rooms and this one is in none of them
	if stations and all(station["areas"] for station in stations):
		served = {area for station in stations for area in station["areas"]}
		for room in rooms:
			if room.name not in served:
				found.append(
					{
						"code": "room_unserved",
						"room": room.name,
						"text": _("No station serves the room {0}: its dishes are sent nowhere.").format(
							room.area_name
						),
					}
				)
	# A till whose orders no station receives: every station names its tills and this one is in none of them
	if stations and tills and all(station["tills"] for station in stations):
		received = {till for station in stations for till in station["tills"]}
		for till in tills:
			if till["name"] not in received:
				found.append(
					{
						"code": "till_unserved",
						"till": till["name"],
						"text": _(
							"No station receives the orders of the till {0}: its dishes are sent nowhere."
						).format(till["label"]),
					}
				)
	return found


def save_station(
	name, ready=None, via_pass=None, areas=None, workflow=None, tills=None, active=None, place=None
):
	"""Write what the flow editor sets on one station: how it says a dish is ready, the rooms it serves, its workflow.

	`ready`: `till`, `runner` or `pass` (then `via_pass` names the pass station). `areas`: the rooms served, empty for every
	room. `workflow`: a Preparation Workflow, empty for the default one. `tills`: the tills whose
	orders it receives, empty for every till. `active`: in service or not. `place`: the room it stands in on the
	plan, empty for outside the rooms. A field left out (None) stays as it is.
	"""
	doc = frappe.get_doc("Preparation Station", name)
	if active is not None:
		doc.is_active = 1 if cint(active) else 0
	if place is not None:
		if place and not frappe.db.exists("Restaurant Area", place):
			frappe.throw(_("Unknown room: {0}").format(place))
		doc.area = place or None
	if ready is not None:
		if ready not in READY_MODES:
			frappe.throw(_("Unknown way of telling a dish is ready: {0}").format(ready))
		if ready == "pass":
			if not via_pass:
				# The pass of the restaurant, put in service, or made: the runner picks the dishes up there
				via_pass = pass_of(doc.get("restaurant"), exclude=doc.name)
			if via_pass == doc.name or not frappe.db.exists("Preparation Station", via_pass):
				frappe.throw(_("Pick the pass station the dishes are put on."))
			if not frappe.db.get_value("Preparation Station", via_pass, "is_active"):
				frappe.db.set_value("Preparation Station", via_pass, "is_active", 1)
			if _has("via_pass"):
				doc.via_pass = via_pass
			doc.use_runner = 0
		else:
			if _has("via_pass"):
				doc.via_pass = None
			doc.use_runner = 1 if ready == "runner" else 0
	if areas is not None:
		doc.areas = []
		for area in dict.fromkeys(areas):
			doc.append("areas", {"area": area})
	if tills is not None:
		doc.tills = []
		for till in dict.fromkeys(tills):
			doc.append("tills", {"pos_profile": till})
	if workflow is not None:
		doc.workflow = workflow or None
	doc.save()
	return read(doc.get("restaurant"))


def pass_of(restaurant, exclude=None):
	"""The restaurant's pass station (the one in service first, else one put out of service), made when there is none.

	The pass is the kitchen's pick-up point: the runner takes the dishes there, then carries them to the rooms."""
	rows = frappe.get_all(
		"Preparation Station",
		filters={"station_type": "Pass", "name": ["!=", exclude or ""]},
		or_filters=scope.restaurant_or_filters(restaurant),
		fields=["name", "is_active"],
		order_by="is_active desc, creation asc",
		limit=1,
	)
	if rows:
		return rows[0].name
	return (
		frappe.get_doc(
			{
				"doctype": "Preparation Station",
				"restaurant": restaurant,
				"station_name": _("Pass"),
				"station_type": "Pass",
				"color": STATION_COLORS["Pass"],
				"is_active": 1,
				"show_on_floor_plan": 1,
			}
		)
		.insert()
		.name
	)


def create_station(station_name, station_type="Kitchen", restaurant=None):
	"""A new station, in service, on the plan; returns the flow read again with the new station's name."""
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
			"show_on_floor_plan": 1,
		}
	).insert()
	flow = read(restaurant)
	flow["created"] = doc.name
	return flow


def delete_station(name):
	"""Remove a station; one a sale already used is kept (the sales still name it): it is put out of service instead."""
	doc = frappe.get_doc("Preparation Station", name)
	restaurant = doc.get("restaurant")
	if frappe.db.exists("Sales Invoice Item", {"preparation_station": name}):
		doc.is_active = 0
		doc.save()
		flow = read(restaurant)
		flow["kept"] = 1
		return flow
	frappe.delete_doc("Preparation Station", name)
	return read(restaurant)


def ensure_defaults(restaurant):
	"""A restaurant that has no station yet gets the three it always needs: a kitchen and a bar in service, a pass ready to
	be switched on. Nothing is done once the restaurant has any station, put out of service or not (asked on 21.12.2026,
	« une structure intelligente, prête et fonctionnelle »). Returns the names made."""
	if not restaurant or frappe.db.exists("Preparation Station", {"restaurant": restaurant}):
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
					"show_on_floor_plan": 1,
				}
			)
			.insert()
			.name
		)
	return made


def trial(item, area=None, restaurant=None, till=None):
	"""Walk one dish to one room as the till would, and say what happens, step by step. It writes nothing.

	`{"steps": [{"title", "text"}], "warning": text or None}`: a dish that no station prepares is served as it is, one that
	stations prepare but none for the room is the warning the till gives before sending.
	"""
	restaurant = restaurant or scope.current_restaurant()
	found = routing.route(item, area, restaurant, till=till)
	item_name = frappe.db.get_value("Item", item, "item_name") or item
	room = frappe.db.get_value("Restaurant Area", area, "area_name") if area else None
	if found["status"] == "no_station":
		return {
			"steps": [],
			"warning": _("No station prepares {0}: it is served as it is, with no ticket.").format(item_name),
		}
	if found["status"] == "unrouted":
		return {
			"steps": [],
			"warning": _(
				"Some stations prepare {0}, none for {1}: tick this room or this till on one of them so that the dish is sent."
			).format(item_name, room or _("this room")),
		}
	station = frappe.db.get_value(
		"Preparation Station",
		found["station"],
		["name", "station_name", "use_runner", *(["via_pass"] if _has("via_pass") else [])],
		as_dict=True,
	)
	steps = [
		{
			"title": station.station_name,
			"text": _("Receives {0}, prepares it: {1}.").format(item_name, " → ".join(_steps(station.name))),
		}
	]
	hop = station
	seen = {station.name}
	while hop.get("via_pass") and hop.via_pass not in seen:
		seen.add(hop.via_pass)
		hop = frappe.db.get_value(
			"Preparation Station",
			hop.via_pass,
			["name", "station_name", "use_runner", "via_pass"],
			as_dict=True,
		)
		if not hop:
			break
		steps.append(
			{"title": hop.station_name, "text": _("The dish is put on this pass, and handed on from here.")}
		)
	if hop and cint(hop.get("use_runner")):
		steps.append({"title": _("Runner"), "text": _("The runner is told the dish is ready and brings it.")})
	elif hop:
		steps.append(
			{"title": _("The till"), "text": _("The till shows the dish as ready: the waiter takes it.")}
		)
	steps.append(
		{
			"title": room or _("Table"),
			"text": _("The dish arrives; the table takes its colour back once served."),
		}
	)
	return {"steps": steps, "warning": None}
