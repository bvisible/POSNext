# //// Neoffice — added file (no upstream equivalent). The steps a station's dishes go through, and the station whose tickets leave in ONE tap:
# //// a bar pours a drink and hands it over (asked on 24.12.2026).
"""What the screen of a station asks for each dish.

A station follows its own workflow, else the site's default one, else the usual three (`api.restaurant._resolve_workflow`). When its
steps name nothing between "to do" and "ready", its tickets leave in one tap: the button of the kitchen screen says its last word at
once, "Deliver", or "Ready" where a runner takes the dish. The screen applies that same rule on the steps it is told
(POS/src/utils/kitchenRunner.js, `stationInOneTap`), so the steps are the one place that says it.
"""

import frappe
from frappe import _
from frappe.model.naming import append_number_if_name_exists

STATION = "Preparation Station"
WORKFLOW = "Preparation Workflow"
USUAL = ("Pending", "Preparing", "Ready")
ONE_TAP = ("Pending", "Ready")
COLORS = {"Pending": "#EAB308", "Preparing": "#3B82F6", "Ready": "#22C55E"}
# The two ends of a dish's way at a station: whatever a workflow names between them is a step somebody taps
ENDS = {"Pending", "Ready", "Delivered"}


def of(station) -> list[str]:
	"""The steps of the dishes of a station, in order."""
	from pos_next.api.restaurant import _resolve_workflow

	return [row["step_name"] for row in _resolve_workflow(station_name=station)]


def in_one_tap(steps) -> bool:
	return bool(steps) and ENDS.issuperset(steps)


def said(step) -> str:
	"""A step in the kitchen's own words (POS/src/utils/kitchenStatus.js); one the restaurant named itself is said as it named it."""
	return _("To do" if step == "Pending" else step, context="Kitchen order status")


def workflow_through(steps) -> str | None:
	"""The oldest workflow of the site that goes through exactly these steps."""
	for name in frappe.get_all(WORKFLOW, pluck="name", order_by="creation asc, name asc"):
		held = frappe.get_all(
			"Preparation Workflow Step", filters={"parent": name}, pluck="step_name", order_by="idx asc"
		)
		if held == list(steps):
			return name
	return None


def make_workflow(steps, title) -> str:
	"""A workflow through these steps, by that name or the next one free. Whoever may make or change a station gives it its steps."""
	doc = frappe.get_doc(
		{
			"doctype": WORKFLOW,
			"workflow_name": append_number_if_name_exists(WORKFLOW, title),
			"steps": [
				{"step_name": step, "color": COLORS[step], "allow_edit": 1 if index == 0 else 0}
				for index, step in enumerate(steps)
			],
		}
	)
	doc.flags.ignore_permissions = True
	return doc.insert().name


def workflow_in_one_tap() -> str:
	return workflow_through(ONE_TAP) or make_workflow(ONE_TAP, name_in_one_tap())


def name_in_one_tap() -> str:
	return _("One tap", lang=_site_language())


def _site_language():
	# Not that of whoever ticks the box: the list of steps is everybody's, and a migration speaks English whatever the site speaks
	return frappe.db.get_single_value("System Settings", "language")


def first_workflow(station_type) -> str | None:
	"""The workflow a new station starts with: a bar hands over in one tap, the others follow the site's steps."""
	return workflow_in_one_tap() if station_type == "Bar" else None


def set_one_tap(station, on) -> None:
	"""Have the tickets of a station leave in one tap, or with the "in preparation" tap between; as it already is, nothing is written."""
	if in_one_tap(of(station)) == bool(on):
		return
	doc = frappe.get_doc(STATION, station)
	doc.workflow = workflow_in_one_tap() if on else None
	doc.save()
	if not on and in_one_tap(of(station)):
		# The site's default workflow is itself in one tap: this station needs steps of its own to differ
		doc.workflow = workflow_through(USUAL) or make_workflow(
			USUAL, _("With a preparation step", lang=_site_language())
		)
		doc.save()
