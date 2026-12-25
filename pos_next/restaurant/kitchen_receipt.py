# //// Neoffice — added file (no upstream equivalent).
"""The kitchen's receipt: which lines a kitchen screen has displayed (NeoResto lot 1, Daniel, 15.12.2026).

A send to the kitchen answered « saved » on the till, and nothing told the waiter whether any screen of the kitchen had ever shown it: a
tablet whose connection was down kept its old tickets, and an order sent meanwhile waited unseen. The cut tests of 15.12.2026 found that
nothing recorded that a screen displayed an order.

A kitchen screen now tells the server which lines it displayed (`acknowledge_kitchen_screen`); the server stamps each line once
(`Sales Invoice Item.kds_seen_at`, the time of the first screen that showed it). The till reads the other side: a table whose lines were
sent, are still « Pending » and were not displayed after the seconds the restaurant sets (`unseen_after`, 45 unless it says otherwise, 0 for
never) is told to the waiter (`unseen_since_of_orders`, read by the floor plan), while a table every screen has shown says nothing.

It speaks only where screens are in use: a restaurant whose kitchen works on paper tickets alone has no screen to show an order, and
every table would read « not received » for ever. Screens are in use when a kitchen tablet is paired to the restaurant, or a line was
displayed in the last `SCREENS_USED_WITHIN_DAYS` days. The lines of a station that works on paper alone are on no screen and are never
waited for.
"""

import frappe
from frappe.utils import add_to_date, cint, now_datetime

from pos_next.restaurant import devices, dish_way

FIELD = "kds_seen_at"
#: the setting of a restaurant (`Restaurant.kitchen_unseen_after_seconds`): after how many seconds the till tells a table whose sent lines no screen has displayed
SETTING = "kitchen_unseen_after_seconds"
#: seconds after which a sent line that no screen has displayed is told to the waiter, unless the restaurant says otherwise (a screen reads every 15 s, and
#: every 4 s while its connection is known to be down: 45 s is three readings of a screen that hears the server)
DEFAULT_UNSEEN_AFTER_SECONDS = 45
#: the longest a restaurant may set (ten minutes: later, the waiter has long gone to ask)
MAX_UNSEEN_AFTER_SECONDS = 600
#: days within which a displayed line says that the kitchen's screens are in use (a restaurant closed for a weekend, or a long one)
SCREENS_USED_WITHIN_DAYS = 7
#: the most lines one acknowledgement carries (a busy service shows a few dozen)
MAX_ROWS = 500


def available() -> bool:
	"""The site has the field (a site not migrated yet has not: the receipt is then silent, never an error)."""
	return frappe.db.has_column("Sales Invoice Item", FIELD) and frappe.db.has_column(
		"Sales Invoice Item", "kds_sent_at"
	)


def unseen_after(restaurant=None) -> int:
	"""The seconds after which the till tells a table whose sent lines no screen has displayed (0: never). The default for a restaurant that never
	chose, and on a site not migrated yet; never more than `MAX_UNSEEN_AFTER_SECONDS`."""
	if not restaurant or not frappe.db.has_column("Restaurant", SETTING):
		return DEFAULT_UNSEEN_AFTER_SECONDS
	value = frappe.db.get_value("Restaurant", restaurant, SETTING)
	if value is None:
		return DEFAULT_UNSEEN_AFTER_SECONDS
	return min(MAX_UNSEEN_AFTER_SECONDS, max(0, cint(value)))


def clean_rows(rows) -> list[str]:
	"""The names of the lines a screen says it displayed, as a list of texts (a JSON body gives a string): no more than `MAX_ROWS`.
	Anything else than a list of texts is refused with a validation error, never an unhandled one."""
	if isinstance(rows, str):
		try:
			rows = frappe.parse_json(rows)
		except ValueError:
			frappe.throw(frappe._("Lines to acknowledge must be a list."))
	if not isinstance(rows, list | tuple) or not all(isinstance(row, str) for row in rows):
		frappe.throw(frappe._("Lines to acknowledge must be a list."))
	return [row for row in dict.fromkeys(rows) if row][:MAX_ROWS]


def parents_of(rows) -> dict[str, str]:
	"""`{line: its order}` for the lines named that are lines of a Sales Invoice."""
	if not rows:
		return {}
	return dict(
		frappe.db.sql(
			"select name, parent from `tabSales Invoice Item` where name in %(rows)s and parenttype = 'Sales Invoice'",
			{"rows": tuple(rows)},
		)
	)


def at_station(rows, station) -> list[str]:
	"""The lines named that are at a station now. Its screen still draws a dish that went on to the next one: that is no receipt of the next one."""
	if not rows or not station or not dish_way.available():
		return list(rows)
	went_on = frappe.get_all(
		dish_way.LINE,
		filters={"name": ["in", list(rows)], dish_way.PASSED: ["is", "set"]},
		fields=["name", "preparation_station", *dish_way.fields()],
		order_by="idx asc",
	)
	elsewhere = {line.name for line in went_on if dish_way.station_of(line) != station}
	return [row for row in rows if row not in elsewhere]


def stamp_seen(rows) -> int:
	"""Say that the lines named were displayed by a kitchen screen, now. A line is stamped once: the first screen that showed it. How many were."""
	if not rows or not available():
		return 0
	frappe.db.sql(
		f"update `tabSales Invoice Item` set {FIELD} = %(now)s where name in %(rows)s and parenttype = 'Sales Invoice' and {FIELD} is null",
		{"now": now_datetime(), "rows": tuple(rows)},
	)
	return cint(frappe.db.sql("select row_count()")[0][0])


def _paper_only_stations() -> set:
	if not frappe.db.has_column("Preparation Station", "paper_only"):
		return set()
	return set(frappe.get_all("Preparation Station", filters={"paper_only": 1}, pluck="name"))


def screens_in_use(restaurant=None) -> bool:
	"""Whether the kitchen has screens to show an order: a kitchen tablet is paired to the restaurant, or a line was displayed lately."""
	if not available():
		return False
	if restaurant and frappe.db.exists(devices.DEVICE, {"restaurant": restaurant, "screen": devices.KITCHEN}):
		return True
	since = add_to_date(now_datetime(), days=-SCREENS_USED_WITHIN_DAYS)
	return bool(
		frappe.db.sql(
			f"select 1 from `tabSales Invoice Item` where {FIELD} > %(since)s limit 1", {"since": since}
		)
	)


def unseen_since_of_orders(orders, restaurant=None) -> dict[str, str]:
	"""`{order: the time its oldest unseen line left the till}` (the server's wall clock, as `kds_sent_at` is written) for the open orders
	named that have a line sent, still « Pending » and displayed by no screen. An order every screen has shown, or on a site with no screen
	in use, is left out. Nothing is changed by the call."""
	orders = list(dict.fromkeys(order for order in orders if order))
	if not orders or not unseen_after(restaurant) or not screens_in_use(restaurant):
		return {}
	paper = _paper_only_stations()
	since = {}
	# A dish handed on to the next station waits there since it arrived, not since the till sent it (`dish_way`)
	for line in frappe.get_all(
		dish_way.LINE,
		filters={
			"parent": ["in", orders],
			"parenttype": "Sales Invoice",
			"kds_status": ["in", ["Pending", "Preparing"]],
			FIELD: ["is", "not set"],
			"kds_sent_at": ["is", "set"],
		},
		fields=["parent", "kds_status", "kds_sent_at", "preparation_station", *dish_way.fields()],
		order_by="idx asc",
	):
		if dish_way.state_here(line) != "Pending" or dish_way.station_of(line) in paper:
			continue
		waits_since = str(dish_way.arrived_at(line))
		since[line.parent] = min(since.get(line.parent, waits_since), waits_since)
	return since
