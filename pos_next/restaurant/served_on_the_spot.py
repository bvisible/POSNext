# //// Neoffice — added file (no upstream equivalent). What is typed at the counter is served on the spot (asked on 25.12.2026: « une coche pour dire que sur le comptoir,
# //// donc la table qui est le service par défaut, […] ne passe pas par la tablette bar »).
"""A sale typed at a counter, which whoever rings it up prepares and hands over.

A flow says it of a station (the box `served_at_counter` of its row, off by default). A dish of that station typed at a table of direct service is then served the moment it
is sent: its line is « Delivered » and NO station has it, so no kitchen screen shows it, nothing rings, no paper is printed, and the bill and the closing count it as consumed.

The site decides, at every save of an order (`decide`); the till says the same before the send (POS/src/utils/stationRouting.js), and a page opened before the box was ticked
changes nothing. Left alone: what a station already has, what the waiter holds back (until he calls it), and what a guest orders from his phone, which nobody at the counter typed.
"""

import frappe
from frappe.utils import cint

from pos_next.restaurant import direct_service, flows, routing, scope, service_families

DELIVERED = "Delivered"


def _nobody_was(line) -> bool:
	return False


def _was(line) -> bool:
	return (line.get("kds_status") or "") == DELIVERED and not line.get("preparation_station")


def told_by(loaded):
	"""The test of a line, for a restaurant whose flows are `loaded`: whether it was served on the spot. No line was where no flow ticks the box: a delivered line that no
	station has is there a dish nobody prepares, and it stays on its ticket."""
	ticked = any(cint(row.get(flows.COUNTER)) for flow in loaded for row in flow["stations"])
	return _was if ticked else _nobody_was


def in_use() -> bool:
	"""Whether some flow of the site ticks the box: the orders of every other site cost this one question."""
	return bool(
		frappe.db.has_column("Service Flow Station", flows.COUNTER)
		and frappe.db.exists("Service Flow Station", {flows.COUNTER: 1})
	)


def decide(data, stored):
	"""Serve, in the payload of a save of the till, what is typed at the counter and its station does not see there. Answers the test of a line (`told_by`), for those of the
	payload and for those stored before (`stored`, as `service_families.stored_lines` reads them)."""
	items, table = data.get("items") or [], data.get("restaurant_table")
	if not items or not table or data.get("doctype", "Sales Invoice") != "Sales Invoice" or not in_use():
		return _nobody_was
	restaurant = scope.restaurant_of_record("Restaurant Table", table)
	loaded = flows.load(restaurant)
	served = told_by(loaded)
	if served is _nobody_was:
		return served

	# Units an offer or an option took out of a line are that dish: they stay with it
	from pos_next.api.invoices import _line_it_was_split_from

	order = {
		"till": data.get("pos_profile"),
		"area": routing.area_of_table(table),
		"takeaway": bool(cint(data.get("is_takeaway"))),
	}
	flow = flows.choose(loaded, **order) if direct_service.is_direct(table) else None

	def unseen(line):
		if line.get("preparation_station"):
			return flows.serves_at_the_counter(flow, line["preparation_station"])
		found = routing.route(line.get("item_code"), restaurant=restaurant, loaded=loaded, counter=True, **order)
		return found["status"] == flows.SERVED

	taken = set()
	for position, line in enumerate(items):
		own = service_families.row_of_the_line(stored, position, line, taken)
		if own:
			taken.add(own.name)
		own = own or _line_it_was_split_from(stored, line)
		if (own and served(own)) or (flow and _leaves(line, own) and unseen(line)):
			line.update({"kds_status": DELIVERED, "preparation_station": None, "kds_ahead": 0})

	if data.get("kds_status") and any(served(line) for line in items):
		# The word of the order itself follows its dishes, as it does after a press of the kitchen
		from pos_next.api.restaurant import _order_status_of

		data["kds_status"] = _order_status_of(
			[line.get("kds_status") for line in items], [service_families.is_uncalled(line) for line in items]
		)
	return served


def _leaves(line, own) -> bool:
	"""Whether a line leaves in this save by the hand of whoever is at the counter: not one a station has, nor a guest's that waits to be accepted (held, with the number of
	its send)."""
	if (line.get("kds_status") or "") != "Pending":
		return False
	if not own:
		return True
	return (own.get("kds_status") or "") in ("", service_families.HELD) and not cint(own.get("kds_batch"))
