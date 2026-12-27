# //// Neoffice — added file (no upstream equivalent). What the « Stations and flows » screen of the management page reads and writes
# //// (asked on 21.12.2026, « tout ce flux à un seul endroit » ; several named flows on 22.12.2026).
"""The screen where a restaurant says how its orders walk: its flows, and the stations they place.

A flow is written whole, as it stands on the screen (`save`), once the person has tried it (`trial` walks one dish by the very rule the till
follows, over the flow being drawn, and writes nothing): its stations, the steps each asks for, and where a dish goes when it is done there.
A station is made, put out of service or removed here too; which dishes it prepares is its own business. The rules are
`pos_next.restaurant.flows`.
"""

import frappe
from frappe import _
from frappe.utils import cint

from pos_next.restaurant import direct_service, dish_way, flows, open_orders, routing, scope, station_steps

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
	"""The flows of the restaurant, its stations, its rooms, its counters and its tills, what does not hold together, and the dishes of its cards that no
	station prepares."""
	restaurant = restaurant or scope.current_restaurant()
	drawn = flows.load(restaurant)
	held = {row["station"] for flow in drawn for row in flow["stations"]}
	stations = [
		{
			"name": row.name,
			"label": row.station_name,
			"type": row.station_type,
			"color": row.color,
			"active": cint(row.is_active),
			"paper_only": cint(row.get("paper_only")),
			"steps": station_steps.of(row.name, drawn) if row.name in held else station_steps.first(row),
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
			fields=["name", "station_name", "station_type", "color", "is_active", "paper_only", "workflow"],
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
	for flow in drawn:
		for row in flow["stations"]:
			# The screen draws the steps there are, those of a row that never said them included
			row["steps"] = row["steps"] or station_steps.before(row["station"])
	return {
		"flows": [_shape(flow) for flow in drawn],
		"stations": stations,
		"rooms": [{"name": room.name, "label": room.area_name} for room in rooms],
		"counters": direct_service.tables_of(restaurant),
		"tills": restaurant_tills(restaurant),
		"problems": problems(drawn, stations),
		"without_station": without_station(restaurant, stations),
	}


def without_station(restaurant, stations):
	"""The dishes on the restaurant's cards in service that no station in service prepares, as `[{"item", "label"}]`, in the order of the cards.

	Such a dish is served as it is, with no ticket: right for a pack of gum, not for one whose family was never given to a station, which the
	kitchen never sees (27.12.2026)."""
	active = [station["name"] for station in stations if station["active"]]
	cards = frappe.get_all(
		"Restaurant Card",
		filters={"is_active": 1},
		or_filters=scope.restaurant_or_filters(restaurant),
		order_by="creation asc, name asc",
		pluck="name",
	)
	if not active or not cards:
		return []
	rows = frappe.get_all(
		"Restaurant Card Item",
		filters={"parent": ["in", cards], "item_type": "Item", "disabled": 0},
		fields=["item", "parent"],
		order_by="idx asc",
	)
	sold = list(dict.fromkeys(row.item for row in sorted(rows, key=lambda row: cards.index(row.parent)) if row.item))
	articles = {
		row.name: row
		for row in frappe.get_all(
			"Item", filters={"name": ["in", sold], "disabled": 0}, fields=["name", "item_name", "item_group"]
		)
	}
	prepared = set(frappe.get_all("Preparation Station Item", filters={"parent": ["in", active]}, pluck="item"))
	families = set(
		frappe.get_all("Preparation Station Item Group", filters={"parent": ["in", active]}, pluck="item_group")
	)
	return [
		{"item": name, "label": articles[name].item_name or name}
		for name in sold
		if name in articles and name not in prepared and articles[name].item_group not in families
	]


def give_dish(item, station):
	"""Have a station prepare an article: it joins the station's own list, after those it holds; nothing of the article changes. Returns the screen
	read again."""
	doc = frappe.get_doc("Preparation Station", station)
	if all(row.item != item for row in doc.items):
		doc.append("items", {"item": item})
		doc.save()
	return read(doc.restaurant)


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
	active = [station["name"] for station in stations if station["active"]]
	paper = {station["name"] for station in stations if station["paper_only"]}
	found = []

	def say(code, text, flow, station=None):
		found.append({"code": code, "flow": flow["name"], "station": station, "text": text})

	for flow in drawn:
		if not cint(flow["is_active"]):
			continue
		here = [known[row["station"]] for row in flow["stations"] if row["station"] in known]
		if here and not any(station["active"] for station in here):
			say(
				"all_out",
				_("{0}: every station is out of service, its dishes are sent nowhere.").format(
					flow["flow_name"]
				),
				flow,
			)
		# A station that takes the dishes of another one has work without preparing any itself
		receives = {row["via"] for row in flow["stations"] if row["ready"] == flows.NEXT}
		for station in here:
			if (
				station["active"]
				and not station["dishes"]
				and not station["families"]
				and station["name"] != flow["default_station"]
				and station["name"] not in receives
			):
				say(
					"prepares_nothing",
					_("{0} prepares no dish and no family of dishes: nothing is sent to it.").format(
						station["label"]
					),
					flow,
					station["name"],
				)
		for row in flow["stations"]:
			told = _what_follows(flow, row, known, active, paper)
			if told:
				say(*told, flow, row["station"])
	# The same station in two flows is said once
	seen, once = set(), []
	for problem in found:
		key = (problem["code"], problem["text"])
		if key not in seen:
			seen.add(key)
			once.append(problem)
	return once


def _what_follows(flow, row, known, active, paper):
	"""What the dishes of a station in service find after it instead of what the flow draws, as `(code, text)`; None when they go as drawn."""
	this, that = known.get(row["station"]), known.get(row["via"])
	if not that or row["station"] not in active:
		return None
	name, here, there = flow["flow_name"], this["label"], that["label"]
	if row["ready"] == flows.PASS:
		if that["active"]:
			return None
		text = _("{0}: the pass {1} is out of service, the runner is told at the station itself.")
		return "pass_out", text.format(name, there)
	if row["ready"] != flows.NEXT:
		return None
	if row["station"] in paper:
		return "next_on_paper", _("{0}: {1} works on paper, its dishes do not go on to {2}.").format(name, here, there)
	if that["active"] and row["via"] not in paper:
		return None
	after = flows.way_of(flow, row["station"], active, paper)["next"]
	if that["active"]:
		code = "next_on_paper"
		text = (
			_("{0}: {1} works on paper, the dishes of {2} go on to {3}.")
			if after
			else _("{0}: {1} works on paper, the dishes of {2} do without it.")
		)
	else:
		code = "next_out"
		text = (
			_("{0}: {1} is out of service, the dishes of {2} go on to {3}.")
			if after
			else _("{0}: {1} is out of service, the dishes of {2} do without it.")
		)
	return code, text.format(name, there, here, known[after]["label"] if after else "")


def _drawn(flow, held=None) -> dict:
	"""A flow as the screen sends it, reduced to what a flow holds. `held`: the flow it changes, as it is kept (`flows.load`): a page opened
	before the steps or the box of the counter were here sends rows that do not say them, and they stay as they are."""
	if not isinstance(flow, dict):
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	def names(key):
		return [name for name in dict.fromkeys(flow.get(key) or []) if isinstance(name, str) and name]

	def steps(row):
		if isinstance(row.get("steps"), list):
			return station_steps.clean(step for step in row["steps"] if isinstance(step, str))
		return (flows.row_of(held, row["station"]) or {}).get("steps") or station_steps.of(row["station"])

	def served_at_the_counter(row):
		said = row if flows.COUNTER in row else flows.row_of(held, row["station"]) or {}
		return 1 if cint(said.get(flows.COUNTER)) else 0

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
				"steps": steps(row),
				flows.COUNTER: served_at_the_counter(row),
			}
			for row in flow.get("stations") or []
			if isinstance(row, dict) and isinstance(row.get("station"), str)
		],
		"default_station": flow.get("default_station") or None,
	}


def save(flow, restaurant=None):
	"""Write a flow whole: a new one (no `name`) or the one named; returns the screen read again (`saved`: its name)."""
	restaurant = restaurant or scope.current_restaurant()
	name = flow.get("name")
	drawn = _drawn(flow, next((held for held in flows.load(restaurant) if held["name"] == name), None))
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
	doc.set("stations", [{**row, "steps": "\n".join(row["steps"])} for row in drawn["stations"]])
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
	"""Have the tickets of a station leave its screen in one tap, or with the "in preparation" tap between, in every flow that holds it: the
	box of a page opened before the steps were drawn in the flow."""
	station_steps.set_one_tap(name, cint(one_tap))
	return read(frappe.db.get_value("Preparation Station", name, "restaurant"))


def create_station(station_name, station_type="Kitchen", restaurant=None, placed=1):
	"""A new station, in service, on the plan; returns the screen read again with the new station's name (`created`).

	It joins the default flow, so that its dishes are sent from the first order. Not `placed`, it is made for the middle of the flow being
	drawn, which takes it in when it is saved."""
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
	)
	doc.flags.placed_by_the_screen = not cint(placed)
	doc.insert()
	return {**read(restaurant), "created": doc.name}


def delete_station(name):
	"""Remove a station; one a sale already used is kept (the sales still name it): it is put out of service instead."""
	restaurant = frappe.db.get_value("Preparation Station", name, "restaurant")
	if frappe.db.exists("Sales Invoice Item", {"preparation_station": name}) or dish_way.went_through(name):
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
					"show_on_floor_plan": 1,
				}
			)
			.insert()
			.name
		)
	return made


def trial(item, area=None, restaurant=None, till=None, takeaway=None, flow=None, table=None):
	"""Walk one dish as the till would, and say what happens, step by step. It writes nothing.

	`table`: the counter it is typed at (any other table is its room). `flow`: a flow still being drawn, tried in the place of the one it
	changes (or beside the others when it is new). Answers
	`{"flow", "steps": [{"title", "text"}], "warning"}`: a dish nobody prepares is served as it is, one that stations prepare but none of
	the flow this order takes is the warning the till gives before sending."""
	restaurant = restaurant or scope.current_restaurant()
	loaded = flows.load(restaurant)
	if flow:
		name = flow.get("name") or "new"
		held = next((row for row in loaded if row["name"] == name), None)
		tried = {**_drawn(flow, held), "name": name, "is_default": cint((held or {}).get("is_default"))}
		loaded = [tried if row is held else row for row in loaded] + ([] if held else [tried])
	counter = next((row for row in direct_service.tables_of(restaurant) if row["name"] == table), None)
	if counter:
		area = routing.area_of_table(counter["name"])
	taken = flows.choose(loaded, till, area, takeaway)
	found = routing.route(
		item, area, restaurant, till=till, takeaway=takeaway, loaded=loaded, counter=bool(counter)
	)
	item_name = frappe.db.get_value("Item", item, "item_name") or item
	room = frappe.db.get_value("Restaurant Area", area, "area_name") if area else None
	arrival = (counter and counter["label"]) or room or (_("Takeaway") if takeaway else _("Table"))
	arrives = {"title": arrival, "text": _("The dish arrives.")}
	answer = {"flow": taken and taken["flow_name"], "steps": [], "warning": None}
	if found["status"] == flows.SERVED:
		served = _("{0} is served on the spot: whoever rings it up prepares it and hands it over.")
		answer["steps"] = [{"title": _("Served on the spot"), "text": served.format(item_name)}, arrives]
		return answer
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
	steps, active, paper = answer["steps"], routing.in_service(restaurant), open_orders.paper_only_stations()

	def label(name):
		return scope.labels_of("Preparation Station", "station_name", {name}).get(name) or name

	at, walked = found["station"], set()
	while at:
		if at in walked:
			frappe.throw(_("The dishes of {0} would come back to it: a flow only goes forward.").format(label(at)))
		walked.add(at)
		way = flows.way_of(taken, at, active, paper)
		text = _("Takes {0} over: {1}.") if steps else _("Receives {0}, prepares it: {1}.")
		asked = " → ".join(station_steps.said(step) for step in way["steps"] or station_steps.of(at, loaded))
		steps.append({"title": label(at), "text": text.format(item_name, asked)})
		at = way["next"]
	if way["ready"] == flows.PASS and way["via"]:
		steps.append({"title": label(way["via"]), "text": _("The dish is put on this pass.")})
	if way["ready"] == flows.TILL:
		steps.append(
			{"title": _("The till"), "text": _("The till shows the dish as ready: the waiter takes it.")}
		)
	else:
		# The word of the choice (« A runner »): the screen's own title, « Runner », is « Passe » in French, the name of many a station.
		steps.append({"title": _("A runner"), "text": _("The runner is told the dish is ready and brings it.")})
	steps.append(arrives)
	return answer
