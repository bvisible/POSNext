# //// Neoffice — added file (no upstream equivalent). Upstream POSNext shows a table order's lines on the
# //// kitchen screens only. Apps that print kitchen tickets (cloudprnt: one ticket per preparation station on
# //// its own printer) listen to the moment lines go to the kitchen through the hook pos_next_kitchen_send,
# //// declared in their own hooks.py; POSNext names the moment and the send, nothing more (maintenance#1935).
# Copyright (c) 2026, POS Next and contributors
# For license information, please see license.txt

import frappe
from frappe import _

# //// Neoffice — `paid_orders` joined the import: a paid order whose dishes cook is still a ticket (neoffice-maintenance#2163)
from pos_next.restaurant import call_seen, devices, dish_way, kitchen_receipt, paid_orders, permissions, scope

HOOK = "pos_next_kitchen_send"
#: print a COPY of a ticket: listener(invoice, station=None, whole_order=False, mark_copy=True) answers
#: {"tickets": [{station, job_token, printer, printer_online, ...}], "no_printer": [stations], "valid_minutes", "duplicate"}
HOOK_REPRINT = "pos_next_kitchen_reprint"
#: where a copy stands: listener(job, invoice) answers {"status", "printer_online", "reason"}, or nothing for a job it does not know
HOOK_REPRINT_STATUS = "pos_next_kitchen_reprint_status"
#: the stations some printer prints for: listener() answers a list of station names
HOOK_PRINTERS = "pos_next_kitchen_printers"
#: a table's draft order that had been at the kitchen is deleted: listener(invoice) cancels on paper what its printers printed
HOOK_VOID = "pos_next_kitchen_void"
#: lines of a table's open order moved to another order of the same table (paying a part of the ticket): listener(source, target, lines, left)
#: carries to `target` what the printers printed of `lines`, so that neither order prints them again nor cancels them
HOOK_MOVE = "pos_next_kitchen_move"


def kitchen_send(invoice, batch):
	"""A save of table order `invoice` has lines at the kitchen (send `batch` when the till numbered it): call
	every listener of HOOK with (invoice, batch). It is called at every such save, so a listener acts once per
	line itself. A listener's failure is logged and never stops the order."""
	if not invoice or not batch:
		return
	for method in frappe.get_hooks(HOOK):
		try:
			frappe.get_attr(method)(invoice, int(batch))
		except Exception:
			frappe.log_error(f"POS Next: kitchen-send listener {method} failed", frappe.get_traceback())


def kitchen_move(source, target, lines, left):
	"""Lines of the table's open order `source` were moved to its order `target` (the lines of a part paid, or given back): call every listener
	of HOOK_MOVE with (source, target, lines, left). `lines` are the rows moved, as values (the kitchen's fields with them), `left` those that stay
	on `source` (none when it was deleted). A listener's failure is logged and never stops the move."""
	for listener in _listeners(HOOK_MOVE):
		try:
			listener(source, target, lines, left)
		except Exception:
			frappe.log_error("POS Next: kitchen-move listener failed", frappe.get_traceback())


def kitchen_void(invoice):
	"""Table order `invoice`, a draft that had lines at the kitchen, is being deleted: call every listener of HOOK_VOID with (invoice).
	A listener's failure is logged and never stops the deletion."""
	for listener in _listeners(HOOK_VOID):
		try:
			listener(invoice)
		except Exception:
			frappe.log_error("POS Next: kitchen-void listener failed", frappe.get_traceback())


def void_on_trash(doc, method=None):
	"""Hook of a Sales Invoice deleted: a draft table or takeaway order that had lines at the kitchen tells the kitchen's printers. A
	sale that is paid (submitted) and cancelled later is no business of the kitchen's, and a draft whose lines were all held back never
	left."""
	if doc.docstatus != 0 or not (doc.get("restaurant_table") or doc.get("is_takeaway")):
		return
	if any((row.get("kds_status") or "") not in ("", "Waiting") for row in doc.get("items") or []):
		kitchen_void(doc.name)


def _listeners(hook):
	return [frappe.get_attr(method) for method in frappe.get_hooks(hook)]


def _flag(value, default):
	"""A setting of the screen as a bool, whatever form it came in (true, 1, "1", "true"); `default` when it came as nothing."""
	if value is None or value == "":
		return default
	if isinstance(value, str):
		return value.strip().lower() in ("1", "true", "yes", "on")
	return bool(value)


def _refuse():
	frappe.throw(_("Not permitted"), frappe.PermissionError)


def _open_to(screen, invoice=None, station=None, restaurant=None, needs=("Sales Invoice", "write")):
	"""Who may use the screen's print button: the (restaurant, station) the call is for.

	A paired tablet of that screen (the kitchen's or the runner's), on an open order of its restaurant, cut to its restaurant
	and to its station when it has one (pos_next.restaurant.devices); a desk account that holds the right `needs` otherwise,
	on an open order too. The screen is the kitchen's or the runner's, nothing else. A refusal says nothing of whether the
	invoice exists.
	"""
	if screen not in devices.SCREENS:
		frappe.throw(_("This is not a screen of the restaurant."))
	device = devices.screen_device(screen)
	if device:
		if invoice is not None:
			devices.require_order_of_device(device, invoice)
		return devices.cut_to_device(device, restaurant, station)
	permissions.require(*needs)
	if invoice is not None:
		# //// Neoffice — `modified`: a ticket paid while a dish cooks is still on the screens, and its copy prints like a
		# //// draft's (neoffice-maintenance#2163, restaurant.paid_orders)
		order = (
			frappe.db.get_value(
				"Sales Invoice",
				invoice,
				["docstatus", "restaurant_table", "is_takeaway", "modified"],
				as_dict=True,
			)
			if isinstance(invoice, str) and invoice
			else None
		)
		if not order or not (order.restaurant_table or order.is_takeaway):
			_refuse()
		if order.docstatus != 0 and not paid_orders.is_paid_order_of_the_kitchen(order):
			_refuse()
	if station and not (isinstance(station, str) and frappe.db.exists("Preparation Station", station)):
		frappe.throw(_("Station {0} not found").format(station))
	return restaurant, station or None


# A tap prints on a printer: POST only, so that a link opened on a tablet (a top-level GET carries its cookie) prints nothing.
@frappe.whitelist(methods=["POST"])
def print_kitchen_copy(invoice, screen=devices.KITCHEN, station=None, whole_order=0, mark_copy=1):
	"""The printer button of a ticket (the kitchen's card, the runner's card): print a COPY of it, by the server, on the
	printer of the station the screen is opened on.

	`station`: the station the screen is opened on; none, the screen shows them all (each station with a printer then prints
	its own lines). `whole_order`: the whole order and not this station's lines. `mark_copy`: COPY and the time at the head of
	the paper, so that nobody cooks twice. Both are the screen's settings; their defaults are the settings'.

	Answers {"printed": whether something is on its way, "tickets": [{station, job_token, printer, printer_online}] to follow
	with `kitchen_copy_status`, "no_printer": the stations that have none (the screen hides their button), "valid_minutes":
	how long a printer that is off has to come back, "duplicate": the same copy was just asked for, this is that one}.
	A copy changes nothing on the order and is no send: what the next send prints is not changed.
	"""
	_restaurant, station = _open_to(screen, invoice, station)
	whole_order, mark_copy = _flag(whole_order, False), _flag(mark_copy, True)
	# The printers know the station the till sent each dish to: for one that only receives dishes from another (its flow says so) they would print nothing
	whole_order = whole_order or bool(station and dish_way.only_receives(invoice, station))
	tickets, no_printer, valid_minutes, duplicate = [], [], 0, False
	listeners = _listeners(HOOK_REPRINT)
	for listener in listeners:
		# A listener that fails is a copy that did not come out: the screen is told, it is not swallowed as a send's is
		answer = listener(invoice, station=station, whole_order=whole_order, mark_copy=mark_copy) or {}
		tickets += answer.get("tickets") or []
		no_printer += answer.get("no_printer") or []
		valid_minutes = max(valid_minutes, int(answer.get("valid_minutes") or 0))
		duplicate = duplicate or bool(answer.get("duplicate"))
	if not listeners:
		# No app prints: no station has a printer
		no_printer = [station or ""]
	printing = {ticket.get("station") for ticket in tickets}
	return {
		"printed": bool(tickets),
		"tickets": tickets,
		"no_printer": sorted(set(no_printer) - printing),
		"valid_minutes": valid_minutes,
		"duplicate": duplicate,
	}


@frappe.whitelist()
def kitchen_copy_status(invoice, job, screen=devices.KITCHEN):
	"""Where the copy `job` of order `invoice` stands, for the screen that asked for it: {"status": Pending, Fetched, Printed,
	Failed or Expired, "printer_online", "reason"}. A job no listener knows does not exist."""
	_open_to(screen, invoice)
	if isinstance(job, str) and job:
		for listener in _listeners(HOOK_REPRINT_STATUS):
			answer = listener(job, invoice)
			if answer:
				return answer
	frappe.throw(_("Print job not found"), frappe.DoesNotExistError)


@frappe.whitelist()
def kitchen_copy_stations(screen=devices.KITCHEN, restaurant=None, station=None):
	"""The preparation stations of the restaurant that have a printer: {"stations": [names]}. The screen draws the print
	button of a ticket only for these. A tablet of one station is told about its own alone; no printing app, no station."""
	restaurant, station = _open_to(screen, None, station, restaurant, needs=("Preparation Station", "read"))
	restaurant = restaurant or scope.current_restaurant()
	if not devices.screen_device(screen):
		permissions.require_restaurant(restaurant)
	printing = set()
	for listener in _listeners(HOOK_PRINTERS):
		try:
			printing.update(listener() or [])
		except Exception:
			# The printers cannot be read: no button, and the screen goes on
			frappe.log_error("POS Next: kitchen-printers listener failed", frappe.get_traceback())
	filters = {"is_active": 1}
	if station:
		filters["name"] = station
	of_the_restaurant = frappe.get_all(
		"Preparation Station",
		filters=filters,
		or_filters=scope.restaurant_or_filters(restaurant),
		pluck="name",
	)
	return {"stations": sorted(printing.intersection(of_the_restaurant))}


# A tap changes what the other screens show: POST only, so that a link opened on a tablet (a top-level GET carries its cookie) takes up nothing.
@frappe.whitelist(methods=["POST"])
def acknowledge_kitchen_call(invoice, call, station=None):
	"""The « to do » of a blinking ticket: the screen took up `call` of order `invoice` (the key of the send it was told of, built by the
	screen). The other screens that show the same station, or all of them, read it with their next reading of the orders (`call_seen`) and
	stop blinking; a screen of another station keeps blinking (pos_next.restaurant.call_seen). A tablet takes up for its own station.
	"""
	_restaurant, station = _open_to(devices.KITCHEN, invoice, station)
	call_seen.remember(invoice, station, call)
	# The other screens read again at once, not at their next timed reading
	frappe.publish_realtime("kds_update")
	return {"seen": call}


# //// Neoffice — the kitchen's receipt (NeoResto lot 1, Daniel, 15.12.2026): a screen tells which lines it displayed, so that the till can say when an order
# //// was sent and no screen has shown it. POST only: it writes.
@frappe.whitelist(methods=["POST"])
def acknowledge_kitchen_screen(rows, station=None):
	"""The kitchen screen displayed these lines (`rows`: the names of lines of open orders, as the reading of the orders gives them). Each line is
	stamped once, with the time of the first screen that showed it (`kds_seen_at`); a line already stamped is left as it is. A tablet speaks for its own
	restaurant and station; a desk account that reads invoices, for an open order. Answers how many lines were stamped now."""
	rows = kitchen_receipt.clean_rows(rows)
	parents = kitchen_receipt.parents_of(rows)
	allowed = []
	checked = {}
	for row in rows:
		order = parents.get(row)
		if not order:
			continue
		if order not in checked:
			try:
				_open_to(devices.KITCHEN, order, station, needs=("Sales Invoice", "read"))
				checked[order] = True
			except (frappe.PermissionError, frappe.ValidationError):
				# a line of an order this screen may not speak for is left out; the others are stamped
				checked[order] = False
		if checked[order]:
			allowed.append(row)
	# //// Neoffice — the screen of a station speaks for the dishes that are there (25.12.2026): one that went on to the next station waits for that one's own receipt
	device = devices.screen_device(devices.KITCHEN)
	stamped = kitchen_receipt.stamp_seen(
		kitchen_receipt.at_station(allowed, device.station if device and device.station else station)
	)
	if stamped:
		# The tills read their tables again at once: a table told « not received » is told no more. The kitchen's own screens show nothing new, so
		# they are not told to read.
		frappe.publish_realtime("table_update")
	return {"stamped": stamped}
