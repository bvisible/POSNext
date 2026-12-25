# //// Neoffice — added file (no upstream equivalent). Where a dish is on the way of its order, and how it goes on from one station to the next
# //// (asked on 21 and 22.12.2026: after its last action a station sends the dish to another one, which has its own actions).
"""A dish walks the stations of its flow.

The till sends a line to a station once (`preparation_station`), and that never changes: the paper of the kitchen printers is keyed on it. When
the station is done and its flow hands its dishes on (`flows.way_of`), the line is at the next one, to do again. Two fields of the line say it:

- `kds_passed`: the stations it left, the oldest first, each `{"station", "to", "at", "was", "ahead"}`; `was` is what the line said there, so that
  a press taken back puts the dish back exactly as it was; `ahead` names the stations that followed `to` at that moment, for the day `to` is
  taken out of the flow while the dish is there: it is finished there, then goes on to the first of them the flow still holds;
- `kds_step`: the step it reached at the station where it is. « Pending » for a dish handed on that nobody has begun there, the name of a step of
  the flow for one in progress, nothing for the first step.

Its `kds_status` speaks to everybody else: a dish that waits at its second station is « Preparing » for the tills, the guests and its order, until
the last station says « Ready ». `state_here` is what the screen of the station says.
"""

import json

import frappe
from frappe.utils import flt, now_datetime

from pos_next.restaurant import flows, open_orders, routing, scope, station_steps, tickets

STATION, LINE = "Preparation Station", "Sales Invoice Item"
STEP, PASSED = "kds_step", "kds_passed"
FIELDS = (STEP, PASSED)
TO_DO, BEGUN, READY, DELIVERED = "Pending", "Preparing", "Ready", "Delivered"
# What a line says at a station, kept to put it back there
_SAID = ("kds_status", STEP, "kds_ready_qty", "kds_delivered_qty", "kds_seen_at")


def available() -> bool:
	"""Whether the site can say where a dish is (a site not migrated yet cannot: its dishes stay at their first station)."""
	return frappe.db.has_column(LINE, STEP) and frappe.db.has_column(LINE, PASSED)


def fields() -> list[str]:
	return list(FIELDS) if available() else []


def passed(line) -> list[dict]:
	"""The stations a line left, the oldest first. A text nobody can read is no history: the dish is where the till sent it."""
	text = line.get(PASSED)
	try:
		left = json.loads(text) if text else []
	except (TypeError, ValueError):
		return []
	whole = isinstance(left, list) and all(
		isinstance(one, dict)
		and isinstance(one.get("station"), str)
		and isinstance(one.get("to"), str)
		and isinstance(one.get("was"), dict)
		for one in left
	)
	return left if whole else []


def _kept(left) -> str | None:
	return json.dumps(left, ensure_ascii=False, default=str) if left else None


def station_of(line) -> str | None:
	"""The station where a dish is."""
	left = passed(line)
	return left[-1]["to"] if left else line.get("preparation_station") or None


def arrived_at(line):
	"""When a dish reached the station where it is: when it was handed on, else when the till sent it."""
	left = passed(line)
	return left[-1].get("at") if left else line.get("kds_sent_at")


def state_here(line) -> str | None:
	"""The state of a dish at the station where it is: one just handed on is to do there, though the room reads « in preparation »."""
	status = line.get("kds_status")
	return TO_DO if status == BEGUN and line.get(STEP) == TO_DO else status


def step_here(line) -> str | None:
	"""The step a dish in progress reached at the station where it is; nothing for the first one, and in any other state."""
	return (line.get(STEP) or None) if state_here(line) == BEGUN else None


def between(steps) -> list[str]:
	return [step for step in steps if step not in station_steps.ENDS]


def position(status, step, steps) -> int:
	"""How far a dish is on the way of a station that has these steps: a press of the kitchen only moves it forward along it."""
	middle = between(steps)
	if status == BEGUN:
		return 1 + (middle.index(step) if step in middle else 0)
	last = max(len(middle), 1) + 1
	return {READY: last, DELIVERED: last + 1}.get(status, 0)


def brought_to(line, status, step=None) -> dict:
	"""The values of a line brought to a state of the station where it is."""
	if not available():
		return {"kds_status": status}
	if status == TO_DO and passed(line):
		return {"kds_status": BEGUN, STEP: TO_DO}
	return {"kds_status": status, STEP: step if status == BEGUN else None}


def goes_on(line, status, way) -> bool:
	"""Whether this press is the last word of a station that hands its dishes on. One already ready was told so to the room: it is delivered."""
	return bool(way["next"]) and status in (READY, DELIVERED) and state_here(line) in (TO_DO, BEGUN, None)


def handed_on(line, to, moment, ahead=()) -> dict:
	"""The values of a line that goes on to the station `to`: to do there, none of it cooked but what was served already, shown by no screen of
	it yet. The time it was sent does not change: the guest waits since then. `moment`: when it arrives, the same for every dish of one press."""
	was = {field: line.get(field) for field in _SAID if field in line}
	gone = {"station": station_of(line), "to": to, "at": str(moment), "was": was}
	if ahead:
		gone["ahead"] = list(ahead)
	served = line.get("kds_delivered_qty")
	values = {
		"kds_status": BEGUN,
		STEP: TO_DO,
		PASSED: _kept([*passed(line), gone]),
	}
	for field, value in (("kds_ready_qty", served), ("kds_delivered_qty", served), ("kds_seen_at", None)):
		if field in line:
			values[field] = value
	return values


def taken_back(line, station=None) -> dict | None:
	"""The values that put a line back at the station it has just left (`station`, when the screen names the one it speaks for), as it was there.
	None when the next one has begun it, or when it did not come from there."""
	left = passed(line)
	if not left or state_here(line) != TO_DO or (station and left[-1]["station"] != station):
		return None
	was = left[-1]["was"]
	values = {**{field: was.get(field) for field in _SAID if field in line}, PASSED: _kept(left[:-1])}
	if "kds_delivered_qty" in line:
		# The line may have lost units since, paid apart: those served are the ones it has, and as many wait at the pass as did, within what is left
		served = flt(line.get("kds_delivered_qty"))
		waiting = max(flt(was.get("kds_ready_qty")) - flt(was.get("kds_delivered_qty")), 0)
		values["kds_ready_qty"] = min(served + waiting, flt(line.get("qty")))
		values["kds_delivered_qty"] = served
	return values


def kept_of(line) -> dict:
	"""What the kitchen says of a line and the cart of a till does not know, given back to the row a save rebuilds from the cart; nothing for a dish at the
	first step of its first station. With the state: the till may have read the order before the kitchen began the dish."""
	way = {field: line.get(field) or None for field in FIELDS}
	return {"kds_status": line.get("kds_status"), **way} if any(way.values()) else {}


def only_receives(order, station) -> bool:
	"""Whether the dishes a station has of an order all came from another one: the till sent it none itself."""
	if not available():
		return False
	lines = frappe.get_all(LINE, filters={"parent": order}, fields=["preparation_station", PASSED], order_by="idx asc")
	return all(line.preparation_station != station for line in lines) and any(
		one["to"] == station for line in lines for one in passed(line)
	)


def drawn_at(line, station=None) -> dict | None:
	"""What the kitchen's screen of `station` (none: the screen of them all) says of a line: `{"preparation_station", "kds_status", "kds_step",
	"arrived_at", "went_to"}`; None when that screen has nothing to say of it. A dish that left the station is done there, and says where it went."""
	here = station_of(line)
	if not station or here == station:
		return {
			"preparation_station": here,
			"kds_status": state_here(line),
			STEP: step_here(line),
			"arrived_at": str(arrived_at(line) or ""),
			"went_to": None,
		}
	gone = next((one for one in reversed(passed(line)) if one["station"] == station), None)
	if not gone:
		return None
	return {"preparation_station": station, "kds_status": DELIVERED, STEP: None, "arrived_at": "", "went_to": gone["to"]}


class Ways:
	"""What the flow of one order says of each station: the steps of its dishes there, and the station they go on to. Read once for the order.

	`active`: the stations in service; `paper`: those that work on paper alone, which take no dish over and hand none on."""

	def __init__(self, flow, active, loaded, paper):
		self._flow, self._loaded, self._paper, self._known = flow, loaded, paper, {}
		self.moment = now_datetime()
		# Where nobody can say that a dish went on, the end of the chain speaks at its first station
		self._active = active if available() else ()

	def of(self, station) -> dict:
		if station not in self._known:
			way = flows.way_of(self._flow, station, self._active, self._paper)
			if not way["steps"]:
				way["steps"] = station_steps.of(station, self._loaded) if station else list(station_steps.USUAL)
			self._known[station] = way
		return self._known[station]

	def at(self, line) -> dict:
		"""The way of a dish from the station where it is. One taken out of the flow meanwhile finishes the dishes it holds, and those that came to
		it from another station go on to the first that followed it (`ahead`) among those of the flow in service."""
		here, left = station_of(line), passed(line)
		way = self.of(here)
		if way["ready"] or not left or here in self._paper:
			return way
		ahead = left[-1].get("ahead")
		for name in ahead if isinstance(ahead, list) else ():
			if name in self._active and name not in self._paper and flows.row_of(self._flow, name):
				return {**way, "next": name}
		return way

	def after(self, station) -> list[str]:
		"""The stations that follow one, as the flow says now."""
		return flows.after(self._flow, station)


def ways_of(order) -> Ways:
	"""The ways of the dishes of an order (a Sales Invoice, by name)."""
	row = frappe.db.get_value(
		"Sales Invoice",
		order,
		[
			field
			for field in ("restaurant_table", "is_takeaway", "pos_profile")
			if frappe.db.has_column("Sales Invoice", field)
		],
		as_dict=True,
	)
	restaurant = tickets.restaurant_of_order(row or {}) or scope.default_restaurant()
	loaded = flows.load(restaurant)
	return Ways(
		flows.choose(loaded, **routing.where(order)),
		routing.in_service(restaurant),
		loaded,
		open_orders.paper_only_stations(),
	)


def seen_where(at) -> dict[str, str | None] | None:
	"""Where a screen showed the dishes of the ticket it speaks for: `{line: station}`, from the JSON it sends; None when it did not say."""
	if at is None:
		return None
	try:
		at = json.loads(at) if isinstance(at, str) else at
	except ValueError:
		at = None
	if not isinstance(at, dict) or not all(value is None or isinstance(value, str) for value in at.values()):
		frappe.throw(frappe._("The dishes of the ticket are not understood."))
	return {row: station or None for row, station in at.items()}


def went_through(station) -> bool:
	"""Whether a dish ever went on to a station or left it (the deletion of a station asks)."""
	return available() and bool(
		frappe.db.exists(LINE, {PASSED: ["like", f"%{json.dumps(station, ensure_ascii=False)}%"]})
	)
