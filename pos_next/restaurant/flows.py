# //// Neoffice — added file (no upstream equivalent). The named service flows of a restaurant: which flow an order takes, who prepares
# //// its dishes there, and how each is told ready (22.12.2026, « plusieurs flux, les cas compliqués »).
"""The one place that says how an order walks from the till to the table.

A restaurant has a default flow, made with its first station, and as many others as it needs. An order takes ONE flow:

- a flow may name the tills it takes orders from, the rooms of its tables, and whether the order is eaten on site or taken away; it takes
  the orders that match all it names;
- among those that match, the one that names the most wins, then the oldest. The default flow names nothing: it takes every order left.

In a flow the stations stand in their order, each with the way it says a dish is ready there: the till shows it, a runner takes it, or it
is put on a pass. A dish goes to the first station of the flow that prepares it (named on the station, else by its item group), else to
the flow's `default_station`. A station is one document, placed in as many flows as use it, and says nothing of the way of a dish itself.

`choose` and `place` work on plain dicts (`load` makes them), so that a flow still being drawn is tried by the very rule the till follows
(`service_flow.trial`), and the till's own copy of the rule (POS/src/utils/stationRouting.js) is held to the same cases.
"""

import frappe
from frappe import _
from frappe.utils import cint

from pos_next.restaurant import scope

DOCTYPE = "Service Flow"
STATION = "Preparation Station"
ANY, ON_SITE, TAKEAWAY = "Any", "On site", "Takeaway"
TILL, RUNNER, PASS = "Till", "Runner", "Pass"
READY = (TILL, RUNNER, PASS)
NAME_LENGTH = 100


def load(restaurant) -> list[dict]:
	"""The flows of the restaurant, the default one first, then the oldest: plain dicts with their tills, rooms and stations."""
	flows = frappe.get_all(
		DOCTYPE,
		or_filters=scope.restaurant_or_filters(restaurant),
		fields=["name", "flow_name", "is_default", "is_active", "order_type", "default_station"],
		order_by="is_default desc, creation asc, name asc",
	)
	names = [flow.name for flow in flows]
	held = {}
	for table, fields in (
		("Service Flow Till", ["pos_profile"]),
		("Service Flow Area", ["area"]),
		("Service Flow Station", ["station", "ready", "via"]),
	):
		held[table] = {}
		if names:
			for row in frappe.get_all(
				table, filters={"parent": ["in", names]}, fields=["parent", *fields], order_by="idx asc"
			):
				held[table].setdefault(row.pop("parent"), []).append(dict(row))
	for flow in flows:
		flow["tills"] = [row["pos_profile"] for row in held["Service Flow Till"].get(flow.name, [])]
		flow["areas"] = [row["area"] for row in held["Service Flow Area"].get(flow.name, [])]
		flow["stations"] = held["Service Flow Station"].get(flow.name, [])
	return flows


def choose(flows, till=None, area=None, takeaway=None) -> dict | None:
	"""The flow an order takes; None only where the restaurant has no flow at all."""
	best, most = None, 0
	for flow in flows:
		if cint(flow.get("is_default")) or not cint(flow.get("is_active")):
			continue
		named = 0
		if flow.get("tills"):
			if till not in flow["tills"]:
				continue
			named += 1
		if flow.get("areas"):
			if area not in flow["areas"]:
				continue
			named += 1
		kind = flow.get("order_type") or ANY
		if kind != ANY:
			if (kind == TAKEAWAY) != bool(takeaway):
				continue
			named += 1
		if named > most:
			best, most = flow, named
	return best or next((flow for flow in flows if cint(flow.get("is_default"))), None)


def place(flow, by_item, by_group, active) -> dict:
	"""`{"station", "status"}` of a dish in a flow, given the stations that name the item, those that name its group, and those in service.

	`routed`; `unrouted`: a station of the restaurant prepares the dish, none of this flow does; `no_station`: none prepares it at all, or the
	flow prepares nothing (a self-service: the dish is served as it is)."""
	if flow is None:
		found = next((name for name in active if name in by_item), None) or next(
			(name for name in active if name in by_group), None
		)
		return {"station": found, "status": "routed" if found else "no_station"}
	here = [row["station"] for row in flow.get("stations") or [] if row["station"] in active]
	found = next((name for name in here if name in by_item), None) or next(
		(name for name in here if name in by_group), None
	)
	if not found and flow.get("default_station") in active:
		found = flow["default_station"]
	if found:
		return {"station": found, "status": "routed"}
	prepared = any(name in by_item or name in by_group for name in active)
	return {"station": None, "status": "unrouted" if here and prepared else "no_station"}


def pickup_place(flow, station) -> str:
	"""Where the runner takes the dishes of a station: the pass they are put on in this flow, else the station itself."""
	row = next((row for row in (flow or {}).get("stations") or [] if row["station"] == station), None)
	return row["via"] if row and row["ready"] == PASS and row.get("via") else station


def check(doc) -> None:
	"""What must hold together before a flow is saved, in plain words."""
	doc.flow_name = " ".join(str(doc.flow_name or "").split())[:NAME_LENGTH]
	if not doc.flow_name:
		frappe.throw(_("Name the flow."))
	others = [flow for flow in load(doc.restaurant) if flow.name != doc.name]
	if any(flow.flow_name.casefold() == doc.flow_name.casefold() for flow in others):
		frappe.throw(_("A flow is already called {0}.").format(doc.flow_name))
	doc.is_default = 0 if any(cint(flow.is_default) for flow in others) else 1
	doc.order_type = doc.order_type if doc.order_type in (ANY, ON_SITE, TAKEAWAY) else ANY
	_check_which_orders(doc, others)
	_check_the_stations(doc)


def _check_which_orders(doc, others) -> None:
	if doc.is_default:
		if not cint(doc.is_active):
			frappe.throw(_("The default flow stays in service: it takes the orders no other flow takes."))
		# It takes what is left: it names nothing
		doc.tills, doc.areas, doc.order_type = [], [], ANY
		return
	for row in doc.areas:
		if scope.restaurant_of_record("Restaurant Area", row.area) != doc.restaurant:
			frappe.throw(_("The room {0} belongs to another restaurant.").format(row.area))
	if not cint(doc.is_active):
		return
	mine = _criteria(doc.tills, doc.areas, doc.order_type)
	if mine == (frozenset(), frozenset(), ANY):
		frappe.throw(
			_("Say which orders take the flow {0}: a till, a room, or on site or takeaway.").format(
				doc.flow_name
			)
		)
	for flow in others:
		if cint(flow.is_active) and mine == (
			frozenset(flow["tills"]),
			frozenset(flow["areas"]),
			flow.order_type or ANY,
		):
			frappe.throw(_("The flow {0} already takes these very orders.").format(flow.flow_name))


def _criteria(tills, areas, order_type):
	return frozenset(row.pos_profile for row in tills), frozenset(row.area for row in areas), order_type


def _check_the_stations(doc) -> None:
	placed = [row.station for row in doc.stations]
	if len(placed) != len(set(placed)):
		frappe.throw(_("A station stands once in a flow."))
	labels = {
		row.name: row
		for row in frappe.get_all(
			STATION,
			filters={"name": ["in", [*placed, *(row.via for row in doc.stations if row.via), ""]]},
			fields=["name", "station_name"],
		)
	}
	for row in doc.stations:
		row.ready = row.ready if row.ready in READY else RUNNER
		if row.ready != PASS:
			row.via = None
		for name in filter(None, (row.station, row.via)):
			if name not in labels:
				frappe.throw(_("The station {0} does not exist.").format(name), frappe.DoesNotExistError)
			if scope.restaurant_of_record(STATION, name) != doc.restaurant:
				frappe.throw(
					_("The station {0} belongs to another restaurant.").format(labels[name].station_name)
				)
		if row.ready == PASS and not row.via:
			frappe.throw(
				_("Say which pass takes the dishes of {0}.").format(labels[row.station].station_name)
			)
		if row.via == row.station:
			frappe.throw(_("{0} cannot hand its dishes to itself.").format(labels[row.station].station_name))
	if doc.default_station and doc.default_station not in placed:
		frappe.throw(_("The station of a dish no station prepares must be one of the flow."))


def tell_the_kitchen_screens(restaurant) -> None:
	"""The last button of a kitchen screen follows the flows: « Ready » where a runner or a pass takes the dish in one of them, else the
	dish is done there (`Preparation Station.use_runner`, read by the screen; nobody sets it by hand any more)."""
	taken = {}
	for flow in load(restaurant):
		if cint(flow.is_active):
			for row in flow["stations"]:
				taken[row["station"]] = taken.get(row["station"]) or row["ready"] != TILL
	for station, runner in taken.items():
		if cint(frappe.db.get_value(STATION, station, "use_runner")) != cint(runner):
			frappe.db.set_value(STATION, station, "use_runner", cint(runner))
			frappe.clear_document_cache(STATION, station)


def take_in(station) -> None:
	"""A station just made joins the default flow (made with it when the restaurant has none), so that its dishes are sent from the first
	order. A pass prepares nothing: it is a place a flow puts dishes on, chosen there."""
	if station.station_type == "Pass" or not station.restaurant:
		return
	name = frappe.db.get_value(DOCTYPE, {"restaurant": station.restaurant, "is_default": 1})
	flow = frappe.get_doc(DOCTYPE, name) if name else frappe.new_doc(DOCTYPE)
	if not name:
		flow.update({"restaurant": station.restaurant, "flow_name": _("Service"), "is_active": 1})
	flow.append("stations", {"station": station.name, "ready": RUNNER if cint(station.use_runner) else TILL})
	flow.flags.ignore_permissions = True
	flow.save()


def let_go(station) -> None:
	"""A station deleted leaves the flows; a dish that was put on it, when it was a pass, is the runner's at its own station."""
	for name in {
		*frappe.get_all("Service Flow Station", filters={"station": station}, pluck="parent"),
		*frappe.get_all("Service Flow Station", filters={"via": station}, pluck="parent"),
		*frappe.get_all(DOCTYPE, filters={"default_station": station}, pluck="name"),
	}:
		flow = frappe.get_doc(DOCTYPE, name)
		flow.set("stations", [row for row in flow.stations if row.station != station])
		for row in flow.stations:
			if row.via == station:
				row.ready, row.via = RUNNER, None
		if flow.default_station == station:
			flow.default_station = None
		flow.flags.ignore_permissions = True
		flow.save()


def leave_with(restaurant) -> None:
	"""A restaurant deleted takes its flows along: its default one is deleted by nobody while it stands, and held it back for ever."""
	for name in frappe.get_all(DOCTYPE, filters={"restaurant": restaurant}, pluck="name", order_by="name asc"):
		frappe.delete_doc(
			DOCTYPE, name, force=True, ignore_permissions=True, flags={"with_its_restaurant": True}
		)
