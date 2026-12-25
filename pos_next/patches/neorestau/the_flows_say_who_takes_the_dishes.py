# //// Neoffice — added file (no upstream equivalent). The switch « Enable Runner » of a restaurant goes into its flows, the one place that says how a
# //// dish reaches the table (asked on 21 and 22.12.2026). It runs after the flows are made of the stations.
"""A restaurant that had no runner says so in its flows: the dishes of every station are the till's, as they were, whatever a station said. In
the others the switch follows what the flows say. Run again, it changes nothing."""

import frappe

from pos_next.restaurant import flows


def execute():
	for restaurant in frappe.get_all("Restaurant", fields=["name", "enable_runner"], order_by="creation asc, name asc"):
		if restaurant.enable_runner:
			flows.tell_the_kitchen_screens(restaurant.name)
		else:
			flows.give_the_dishes(restaurant.name, 0)
