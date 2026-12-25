# //// Neoffice — added file (no upstream equivalent). The steps a station's dishes go through, noted in the flow that holds the station
# //// (asked on 21 and 22.12.2026: one place where the flows are kept, the actions of a station noted in the flow), and the station whose
# //// tickets leave in ONE tap: a bar pours a drink and hands it over (asked on 24.12.2026).
"""What the screen of a station asks for each dish.

The row of a station in a flow holds its steps, one per line, from "to do" to "ready": whatever stands between is a step somebody taps, and
nothing between is a ticket that leaves in one tap. The kitchen screen follows them (POS/src/utils/kitchenRunner.js); they are drawn and
changed in "Stations and flows" (`restaurant.service_flow`), nowhere else.

A row that never said its steps (a flow made before they were there, a site not migrated yet) follows the workflow of its station, else the
site's default one, else the usual three (`before`): the list of workflows of before, which nobody changes any more.
"""

import frappe
from frappe import _

STATION = "Preparation Station"
USUAL = ("Pending", "Preparing", "Ready")
ONE_TAP = ("Pending", "Ready")
# The two ends of a dish's way at a station: whatever stands between them is a step somebody taps
ENDS = {"Pending", "Ready", "Delivered"}
# The states of the kitchen, which every screen knows and says in the language of its reader
STATES = ("Pending", "Preparing", "Ready", "Delivered", "Waiting")
MOST_BETWEEN = 6
LONGEST_NAME = 40


def said(step) -> str:
	"""A step in the kitchen's own words (POS/src/utils/kitchenStatus.js); one the restaurant named itself is said as it named it."""
	return _("To do" if step == "Pending" else step, context="Kitchen order status")


def in_one_tap(steps) -> bool:
	return bool(steps) and ENDS.issuperset(steps)


def written(text) -> list[str]:
	"""The steps a row holds, in order; none when nobody said them."""
	return [line.strip() for line in str(text or "").splitlines() if line.strip()]


def _tidied(step) -> str:
	step = " ".join(str(step).split())[:LONGEST_NAME].strip()
	# One of the kitchen's own words, typed in the language of whoever draws the flow: kept as the state itself, said to each in theirs
	return next((state for state in STATES if step.casefold() in (state.casefold(), said(state).casefold())), step)


def clean(steps) -> list[str]:
	"""The steps as a flow keeps them, "to do" first and "ready" last; what cannot stand between is refused in words."""
	between = [step for step in (_tidied(step) for step in steps or []) if step]
	if between[:1] == ["Pending"]:
		between = between[1:]
	if between[-1:] == ["Ready"]:
		between = between[:-1]
	for step in between:
		if step in STATES and step != "Preparing":
			frappe.throw(_("{0} already says where a dish is: give this step another name.").format(said(step)))
		if sum(step.casefold() == other.casefold() for other in between) > 1:
			frappe.throw(_("The step {0} is there twice.").format(said(step)))
	if len(between) > MOST_BETWEEN:
		frappe.throw(_("A station has at most {0} steps between « to do » and « ready ».").format(MOST_BETWEEN))
	return ["Pending", *between, "Ready"]


def before(station) -> list[str]:
	"""The steps of a station whose flow never said them: one tap where nothing stood between the two ends of its workflow (else of the site's
	default one), the usual three otherwise.

	The names of that workflow are left behind: no kitchen screen ever said them, and a step more is a press more in the middle of a service."""
	from pos_next.api.restaurant import _resolve_workflow

	names = [row["step_name"] for row in _resolve_workflow(station_name=station)]
	return list(ONE_TAP if in_one_tap(names) else USUAL)


def of(station, loaded=None) -> list[str]:
	"""The steps of the dishes of a station: those of its restaurant's default flow, else of the oldest flow that holds it.

	`loaded`: the flows of the restaurant, when they are read already."""
	from pos_next.restaurant import flows

	if loaded is None:
		loaded = flows.load(frappe.db.get_value(STATION, station, "restaurant"))
	for flow in sorted(loaded, key=lambda flow: not flow["is_active"]):
		row = flows.row_of(flow, station)
		if row and row.get("steps"):
			return row["steps"]
	return before(station)


def first(station) -> list[str]:
	"""The steps a station starts with in a flow: a bar hands over in one tap, any other as the stations of the site always did.

	`station`: its document, or `{"name", "station_type", "workflow"}`."""
	if station.get("station_type") == "Bar" and not station.get("workflow"):
		return list(ONE_TAP)
	return before(station.get("name"))


def set_one_tap(station, on) -> None:
	"""The box "One tap" of a page opened before the steps were in the flow: it writes the row of the station in every flow that holds it."""
	for name in frappe.get_all(
		"Service Flow Station", filters={"station": station}, pluck="parent", distinct=True, order_by="parent asc"
	):
		flow = frappe.get_doc("Service Flow", name)
		for row in flow.stations:
			if row.station == station and in_one_tap(written(row.steps) or before(station)) != bool(on):
				row.steps = "\n".join(ONE_TAP if on else USUAL)
		flow.save()
