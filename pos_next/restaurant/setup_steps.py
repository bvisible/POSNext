# //// Neoffice — added file (no upstream equivalent). The first steps of a restaurant that only a gesture can do (its tables, who
# //// prepares, its menu, a trial order), shown in the « Mise en route · Resto » band of the desk with the welcome's questions, and
# //// opened in a window each (`public/js/restaurant_setup.js`). A restaurant set up from nothing showed only settings: nothing said
# //// that tables, stations and a menu had to be made, nor where (asked on 16.12.2026: how would someone who knows nothing get there?).
"""The steps of a restaurant's getting started that the desk's home band draws (hook `neoffice_module_home`)."""

import frappe
from frappe import _

from pos_next.restaurant.mode import neoresto_active

TRIAL_DONE = "neoresto_trial_done"
WORKSPACE = "Resto"


def module_home() -> dict:
	"""The band's steps for the Resto home, none while NeoResto is off."""
	if not neoresto_active():
		return {}
	return {WORKSPACE: {"steps": steps, "promise": _("Your restaurant, in a few minutes")}}


def _restaurant():
	from pos_next.restaurant import scope

	return scope.current_restaurant()


def _has_tables(restaurant=None) -> bool:
	from pos_next.restaurant import scope

	restaurant = restaurant or _restaurant()
	return bool(
		frappe.get_all(
			"Restaurant Table", or_filters=scope.restaurant_or_filters(restaurant), limit=1, pluck="name"
		)
	)


def _has_stations(restaurant=None) -> bool:
	from pos_next.restaurant import scope

	restaurant = restaurant or _restaurant()
	return bool(
		frappe.get_all(
			"Preparation Station",
			filters={"is_active": 1},
			or_filters=scope.restaurant_or_filters(restaurant),
			limit=1,
			pluck="name",
		)
	)


def _has_menu(restaurant=None) -> bool:
	"""A menu is under way: a station holds a family of dishes, or a card of the restaurant has a line."""
	from pos_next.restaurant import scope

	restaurant = restaurant or _restaurant()
	stations = frappe.get_all(
		"Preparation Station", or_filters=scope.restaurant_or_filters(restaurant), pluck="name"
	)
	if stations and frappe.get_all(
		"Preparation Station Item Group", filters={"parent": ["in", stations]}, limit=1, pluck="name"
	):
		return True
	cards = frappe.get_all(
		"Restaurant Card", or_filters=scope.restaurant_or_filters(restaurant), pluck="name"
	)
	return bool(
		cards
		and frappe.get_all(
			"Restaurant Card Item",
			filters={"parent": ["in", cards], "parenttype": "Restaurant Card"},
			limit=1,
			pluck="name",
		)
	)


def stored(key):
	"""A value the first steps keep among the site's defaults, read from the table: the cached defaults can hold the state from
	before it was committed, when another request filled them in the meantime."""
	return frappe.db.get_value("DefaultValue", {"parent": "__default", "defkey": key}, "defvalue")


def _trial_done() -> bool:
	return bool(frappe.utils.cint(stored(TRIAL_DONE)))


def steps() -> list[dict]:
	"""The four steps; `after` places each among the welcome's groups (`open` is what the band's button opens)."""
	return [
		{
			"name": "restaurant.tables",
			"label": _("Your tables", context="Restaurant setup step"),
			"minutes": 3,
			"doctype": "Restaurant Table",
			"primary_label": _("Create my tables"),
			"open": "restaurant_setup:tables",
			"after": "space_welcome.place",
			"check": _has_tables,
		},
		{
			"name": "restaurant.stations",
			"label": _("Who prepares", context="Restaurant setup step"),
			"minutes": 3,
			"doctype": "Preparation Station",
			"primary_label": _("Choose who prepares"),
			"open": "restaurant_setup:stations",
			"after": "restaurant.tables",
			"check": _has_stations,
		},
		{
			"name": "restaurant.menu",
			"label": _("Your menu", context="Restaurant setup step"),
			"minutes": 5,
			"doctype": "Restaurant Card",
			"perm": "write",
			"primary_label": _("Start my menu"),
			"open": "restaurant_setup:menu",
			"after": "restaurant.stations",
			"check": _has_menu,
		},
		{
			"name": "restaurant.trial",
			"label": _("A trial order", context="Restaurant setup step"),
			"minutes": 2,
			"doctype": "Sales Invoice",
			"primary_label": _("Send a trial order"),
			"open": "restaurant_setup:trial",
			"check": _trial_done,
		},
	]
