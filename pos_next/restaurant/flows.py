# //// Neoffice — added file (no upstream equivalent). The named service flows of a restaurant: which flow an order takes, who prepares
# //// its dishes there, and how each is told ready (22.12.2026, « plusieurs flux, les cas compliqués »).
"""The one place that says how an order walks from the till to the table.

A restaurant has a default flow, made with its first station, and as many others as it needs. An order takes ONE flow:

- a flow may name the tills it takes orders from, the rooms of its tables, and whether the order is eaten on site or taken away; it takes
  the orders that match all it names;
- among those that match, the one that names the most wins, then the oldest. The default flow names nothing: it takes every order left.

In a flow the stations stand in their order, each with the steps its screen asks for (`station_steps`) and what happens when a dish is done
there: the till shows it, a runner takes it, it is put on a pass, or it goes on to another station of the flow, which has its own steps and
its own way in turn. A dish goes to the first station of the flow that prepares it (named on the station, else by its item group), else to
the flow's `default_station`. A station is one document, placed in as many flows as use it, and says nothing of the way of a dish itself.

`choose`, `place` and `way_of` work on plain dicts (`load` makes them), so that a flow still being drawn is tried by the very rule the till
follows (`service_flow.trial`), and the till's own copy of the rule (POS/src/utils/stationRouting.js) is held to the same cases.
"""

import frappe
from frappe import _
from frappe.utils import cint

from pos_next.restaurant import scope, station_steps

DOCTYPE = "Service Flow"
STATION = "Preparation Station"
ANY, ON_SITE, TAKEAWAY = "Any", "On site", "Takeaway"
TILL, RUNNER, PASS, NEXT = "Till", "Runner", "Pass", "Station"
READY = (TILL, RUNNER, PASS, NEXT)
# The ends of a flow where somebody takes the dish to the table, told on the pass screen
CARRIED = {RUNNER, PASS}
# The box « at the counter, served on the spot » of a station in a flow (asked on 25.12.2026), and what `place` answers for a dish it keeps from the station
COUNTER = "served_at_counter"
SERVED = "served"
NAME_LENGTH = 100


def _row_fields() -> list[str]:
	# The steps are read once the migration has made their column: a site between the two follows its stations' workflows. The box of the counter likewise
	made_since = [field for field in ("steps", COUNTER) if frappe.db.has_column("Service Flow Station", field)]
	return ["station", "ready", "via", *made_since]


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
		("Service Flow Station", _row_fields()),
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
		flow["stations"] = [
			{**row, "steps": station_steps.written(row.get("steps"))}
			for row in held["Service Flow Station"].get(flow.name, [])
		]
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


def serves_at_the_counter(flow, station) -> bool:
	"""Whether a flow says of a station that it does not see what is typed at a counter: whoever rings it up prepares it and hands it over."""
	return bool(cint((row_of(flow, station) or {}).get(COUNTER)))


def place(flow, by_item, by_group, active, counter=False) -> dict:
	"""`{"station", "status"}` of a dish in a flow, given the stations that name the item, those that name its group, and those in service.

	`routed`; `unrouted`: a station of the restaurant prepares the dish, none of this flow does; `no_station`: none prepares it at all, or the
	flow prepares nothing (a self-service: the dish is served as it is). `served`: typed at a `counter` (a table of direct service), it is
	served on the spot, and its station does not see it."""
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
	if found and counter and serves_at_the_counter(flow, found):
		return {"station": None, "status": SERVED}
	if found:
		return {"station": found, "status": "routed"}
	prepared = any(name in by_item or name in by_group for name in active)
	return {"station": None, "status": "unrouted" if here and prepared else "no_station"}


def row_of(flow, station) -> dict | None:
	"""The row of a station in a flow."""
	return next((row for row in (flow or {}).get("stations") or [] if row["station"] == station), None)


def way_of(flow, station, active, paper=()) -> dict:
	"""What happens to the dishes of a station in a flow: `{"steps", "ready", "via", "next"}`.

	`next`: the station they go on to when they are done here, the first IN SERVICE along the chain (`active`: the stations in service).
	With none left, `ready` and `via` are those of the end of the chain: the till, the runner or the pass is told as it would have been
	there. All empty for a station the flow does not hold: its dishes are told as the station itself says (`use_runner`).

	`paper`: the stations that work on paper alone. Such a station takes no dish over and hands none on: no screen says when one is done
	there, or shows one that has come to it. `check` refuses to draw it; this is for the one put on paper since, away from the flows."""
	row = row_of(flow, station)
	if not row:
		return {"steps": [], "ready": None, "via": None, "next": None}
	way = {"steps": row.get("steps") or [], "ready": row["ready"], "via": row.get("via"), "next": None}
	passed, at = {station}, row
	while at and at["ready"] == NEXT:
		after = at.get("via")
		if after in passed:
			at = None
		elif after in active and after not in paper and station not in paper:
			return {**way, "next": after}
		else:
			passed.add(after)
			at = row_of(flow, after)
	# `check` lets no chain end nowhere; one written past it is told to the runner, who takes what nobody else does
	return {**way, "ready": at["ready"] if at else RUNNER, "via": at.get("via") if at else None}


def after(flow, station) -> list[str]:
	"""The stations that follow one along its chain, in their order, in service or not."""
	found, at = [], row_of(flow, station)
	while at and at["ready"] == NEXT and at.get("via") and at["via"] not in (station, *found):
		found.append(at["via"])
		at = row_of(flow, at["via"])
	return found


def pickup_place(flow, station, active=(), paper=()) -> str:
	"""Where the runner takes the dishes of a station: the pass they are put on in this flow, else the station itself."""
	way = way_of(flow, station, active, paper)
	return way["via"] if way["ready"] == PASS and way["via"] else station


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
			fields=["name", "station_name", "station_type", *_paper_only()],
		)
	}
	for row in doc.stations:
		row.ready = row.ready if row.ready in READY else RUNNER
		if row.ready not in (PASS, NEXT):
			row.via = None
		if station_steps.written(row.get("steps")):
			row.steps = "\n".join(station_steps.clean(station_steps.written(row.steps)))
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
		if row.ready == NEXT and not row.via:
			frappe.throw(
				_("Say which station takes the dishes of {0} next.").format(labels[row.station].station_name)
			)
		if row.via == row.station:
			frappe.throw(_("{0} cannot hand its dishes to itself.").format(labels[row.station].station_name))
	# A station of a chain put on paper since is passed over (`way_of`) and said on the screen: it does not keep another one from being made,
	# deleted or placed, all of which write the flow again
	since = {name for name in _in_a_chain(doc.get_doc_before_save()) if name in labels}
	goes_on = {row.station: row.via for row in doc.stations if row.ready == NEXT}
	_check_the_chain(goes_on, placed, labels, since)
	if doc.default_station and doc.default_station not in placed:
		frappe.throw(_("The station of a dish no station prepares must be one of the flow."))


def _in_a_chain(doc) -> set[str]:
	"""The stations of a flow that hand their dishes on to another one, or take those of another one over."""
	return {name for row in (doc.stations if doc else ()) if row.ready == NEXT for name in (row.station, row.via)}


def _paper_only() -> list[str]:
	return ["paper_only"] if frappe.db.has_column(STATION, "paper_only") else []


def _check_the_chain(goes_on, placed, labels, since) -> None:
	"""The dishes that go on from station to station (`goes_on`: {station: the next one}) stay in the flow, on screens, and never come back.
	`since`: the stations that were in a chain of the flow already."""
	for station, after in goes_on.items():
		this, that = labels[station].station_name, labels[after].station_name
		if labels[after].station_type == "Pass":
			frappe.throw(_("{0} is a pass, nothing is prepared there: put the dishes of {1} on it instead.").format(that, this))
		if after not in placed:
			frappe.throw(_("The dishes of {0} go on to {1}: place it in this flow too.").format(this, that))
		for name in (station, after):
			if cint(labels[name].get("paper_only")) and name not in since:
				frappe.throw(
					_("{0} works on paper: no screen says when a dish is done there, so no dish goes on from it or to it.").format(
						labels[name].station_name
					)
				)
	for station in goes_on:
		passed, at = {station}, goes_on[station]
		while at:
			if at in passed:
				frappe.throw(_("The dishes of {0} would come back to it: a flow only goes forward.").format(labels[at].station_name))
			passed.add(at)
			at = goes_on.get(at)


def tell_the_kitchen_screens(restaurant) -> None:
	"""The last button of a kitchen screen follows the flows: « Ready » where a runner, a pass or another station takes the dish in one of
	them, else the dish is done there (`Preparation Station.use_runner`, nobody sets it by hand any more). The screen is told the way of each
	order (`dish_way`); this is what one opened before, or the dish of a station out of every flow, goes by.

	So does the restaurant's own switch (`Restaurant.enable_runner`): on, its pass screen is offered, as soon as one flow in service gives
	dishes to a runner or a pass. A restaurant that prepares nothing yet keeps the one it has."""
	taken, ends = {}, set()
	for flow in load(restaurant):
		if cint(flow.is_active):
			for row in flow["stations"]:
				taken[row["station"]] = taken.get(row["station"]) or row["ready"] != TILL
				ends.add(row["ready"])
	for station, runner in taken.items():
		_write_once(STATION, station, "use_runner", cint(runner))
	if ends and _write_once("Restaurant", restaurant, "enable_runner", int(bool(ends & CARRIED))):
		frappe.publish_realtime("pos_restaurant_settings_updated", {}, after_commit=True)


def _write_once(doctype, name, field, value) -> bool:
	"""Write a field that follows the flows where it says something else; whether it did."""
	if cint(frappe.db.get_value(doctype, name, field)) == value:
		return False
	frappe.db.set_value(doctype, name, field, value)
	frappe.clear_document_cache(doctype, name)
	return True


def has_a_runner(restaurant) -> bool:
	"""Whether somebody takes the dishes of the restaurant to the tables, as its flows say (`tell_the_kitchen_screens`)."""
	return bool(cint(frappe.db.get_value("Restaurant", restaurant, "enable_runner")))


def give_the_dishes(restaurant, runner) -> None:
	"""Somebody takes the dishes to the tables (`runner`), or nobody does, said of the whole restaurant at once: the start sheet asks it that
	way. Every station that said the contrary takes the answer, in every flow; one that hands its dishes on to another station still does.

	The rows are written themselves: the answer is not refused for a flow that no longer holds together (a room deleted since)."""
	for flow in load(restaurant):
		for row in flow["stations"]:
			if (row["ready"] == TILL) if runner else (row["ready"] in CARRIED):
				frappe.db.set_value(
					"Service Flow Station",
					{"parent": flow.name, "station": row["station"]},
					{"ready": RUNNER if runner else TILL, "via": None},
				)
		frappe.clear_document_cache(DOCTYPE, flow.name)
	tell_the_kitchen_screens(restaurant)


def take_in(station) -> None:
	"""A station just made joins the default flow (made with it when the restaurant has none), so that its dishes are sent from the first
	order. A pass prepares nothing: it is a place a flow puts dishes on, chosen there."""
	if station.station_type == "Pass" or not station.restaurant:
		return
	name = frappe.db.get_value(DOCTYPE, {"restaurant": station.restaurant, "is_default": 1})
	flow = frappe.get_doc(DOCTYPE, name) if name else frappe.new_doc(DOCTYPE)
	if not name:
		flow.update({"restaurant": station.restaurant, "flow_name": _("Service"), "is_active": 1})
	flow.append(
		"stations",
		{
			"station": station.name,
			"ready": RUNNER if cint(station.use_runner) and has_a_runner(station.restaurant) else TILL,
			"steps": "\n".join(station_steps.first(station)),
		},
	)
	flow.flags.ignore_permissions = True
	flow.save()


def let_go(station) -> None:
	"""A station deleted leaves the flows. The stations that sent it their dishes take its own way; a dish that was put on it, when it was a
	pass, is the runner's at its own station."""
	for name in {
		*frappe.get_all("Service Flow Station", filters={"station": station}, pluck="parent"),
		*frappe.get_all("Service Flow Station", filters={"via": station}, pluck="parent"),
		*frappe.get_all(DOCTYPE, filters={"default_station": station}, pluck="name"),
	}:
		flow = frappe.get_doc(DOCTYPE, name)
		gone = next((row for row in flow.stations if row.station == station), None)
		flow.set("stations", [row for row in flow.stations if row.station != station])
		for row in flow.stations:
			if row.via == station:
				row.ready, row.via = (gone.ready, gone.via) if gone and row.ready == NEXT else (RUNNER, None)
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
