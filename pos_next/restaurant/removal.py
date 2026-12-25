# //// Neoffice — added file (no upstream equivalent). How a table and a room leave the floor plan (asked on 23.12.2026: « on doit pouvoir supprimer une table »).
"""A table or a room leaves the floor plan, whatever it served.

The database refuses to delete a record that another one names, and a table is named by every ticket it served: a table that
had been used once could never be deleted, nor could its room. So a record that nothing names is deleted, and one that the
history names is taken off the plan: it keeps its place in the tickets, the invoices, the tips and the bookings that name it,
and nothing offers it any more (the Check `disabled`, which `on_the_plan` filters on wherever a table or a room is offered).
Its label is free again for another.

What is in use stays, and whoever asks is told why: guests or an open ticket at the table, a booking to come, a till that opens
on it, a station that stands in the room.

A site that has not run `bench migrate` since the Check came has no such column: everything is on its plan, and a record that
the history names cannot leave it yet.
"""

import frappe
from frappe import _
from frappe.utils import nowdate

FIELD = "disabled"
TABLE = "Restaurant Table"
ROOM = "Restaurant Area"
DELETED = "deleted"
REMOVED = "removed"


def has_column(doctype: str) -> bool:
	"""Whether the doctype has the Check on this site (the code can be updated before the site is migrated)."""
	return doctype in (TABLE, ROOM) and bool(frappe.db.has_column(doctype, FIELD))


def on_the_plan(doctype: str = TABLE) -> dict:
	"""The filter that leaves out what was taken off the plan (nothing to filter on a site not migrated yet)."""
	return {FIELD: 0} if has_column(doctype) else {}


def is_on_the_plan(doctype: str, name) -> bool:
	"""Whether the record named exists and is still on the plan. A name is a text: anything else is no record."""
	return (
		isinstance(name, str)
		and bool(name)
		and bool(frappe.db.exists(doctype, {"name": name, **on_the_plan(doctype)}))
	)


def remove_table(name: str) -> str:
	"""Take a table off the plan: `deleted` when nothing names it, `removed` when the history does. Refused while it is in use."""
	table = _held(TABLE, name)
	if not table:
		return DELETED
	_refuse_a_table_in_use(table)
	return _take_away_table(table)


def remove_room(name: str) -> tuple[str, int]:
	"""Take a room off the plan with its tables: how it left, and how many tables left with it. One table in use keeps it all."""
	room = _held(ROOM, name)
	if not room:
		return DELETED, 0
	_refuse_a_room_in_use(room)
	names = frappe.get_all(
		TABLE, filters={"area": room.name, **on_the_plan()}, pluck="name", order_by="table_name asc"
	)
	tables = [table for table in (_held(TABLE, name) for name in names) if table]
	for table in tables:
		_refuse_a_table_in_use(table)
	for table in tables:
		_take_away_table(table)
	return _take_away(room, room.area_name), len(tables)


def refuse_a_station_that_worked(station) -> None:
	"""A station that prepared dishes stays in their history: whoever deletes it is told what to do instead."""
	frappe.throw(
		_(
			"The station {0} has already prepared dishes: untick « Active » in its window, it leaves the plan and its history stays"
		).format(frappe.bold(station.station_name))
	)


def _held(doctype: str, name):
	"""The record, its row held until the request ends, or None when it is gone: another till has just deleted it, or the same
	button was pressed twice and this press waited for the first one. Gone is what was asked, so it is no error."""
	if (
		not name
		or not isinstance(name, str)
		or not frappe.db.get_value(doctype, name, "name", for_update=True)
	):
		return None
	return frappe.get_doc(doctype, name, for_update=True)


def is_named_elsewhere(doc) -> bool:
	"""Whether another record names this one, which the database then refuses to delete."""
	from frappe.model.delete_doc import check_if_doc_is_dynamically_linked, check_if_doc_is_linked

	try:
		check_if_doc_is_linked(doc)
		check_if_doc_is_dynamically_linked(doc)
	except frappe.LinkExistsError:
		# The refusal is an answer here, not a message for whoever asked
		frappe.clear_last_message()
		return True
	return False


def _take_away_table(table) -> str:
	from pos_next.api.restaurant import expire_codes_of_emptied_tables

	# A guest who kept the QR code of the table orders nothing on it any more
	expire_codes_of_emptied_tables([table.name])
	table.status = "Empty"
	return _take_away(table, table.table_name)


def _take_away(doc, label) -> str:
	if not is_named_elsewhere(doc):
		frappe.delete_doc(doc.doctype, doc.name)
		return DELETED
	if not has_column(doc.doctype):
		frappe.throw(
			_("{0} was already used: it can be removed once this site has been updated").format(
				frappe.bold(label)
			)
		)
	doc.set(FIELD, 1)
	doc.save()
	return REMOVED


def _refuse_a_table_in_use(table) -> None:
	label = frappe.bold(table.table_name)
	if table.status == "Occupied":
		frappe.throw(_("Table {0} has guests: free it first").format(label))
	if frappe.db.exists("Sales Invoice", {"restaurant_table": table.name, "docstatus": 0}):
		frappe.throw(
			_("Table {0} has an open ticket: pay it or move it to another table first").format(label)
		)
	booked = _next_booking(table.name)
	if booked:
		frappe.throw(
			_("Table {0} is booked for the {1}: give this booking another table first").format(
				label, frappe.format(booked, "Date")
			)
		)
	_refuse_what_a_till_opens_on("default_restaurant_table", table.name, label)


def _refuse_a_room_in_use(room) -> None:
	stations = frappe.get_all(
		"Preparation Station",
		filters={"area": room.name, "is_active": 1, "show_on_floor_plan": 1},
		pluck="station_name",
		order_by="station_name asc",
	)
	if stations:
		frappe.throw(
			_(
				"{0}: this station stands in the room {1}. Delete it, or untick « Active » in its window, first"
			).format(frappe.bold(", ".join(stations)), frappe.bold(room.area_name))
		)
	_refuse_what_a_till_opens_on("default_restaurant_area", room.name, frappe.bold(room.area_name))


def _refuse_what_a_till_opens_on(field: str, name: str, label: str) -> None:
	till = frappe.db.get_value("POS Settings", {field: name, "enabled": 1}, "pos_profile")
	if till:
		frappe.throw(
			_("The till {0} opens on {1}: choose another one in the settings of this till first").format(
				frappe.bold(till), label
			)
		)


def _next_booking(table: str):
	"""The day of the next booking that holds the table, from today on."""
	booked = frappe.get_all(
		"Restaurant Reservation",
		filters=[
			["Restaurant Reservation Table", "restaurant_table", "=", table],
			["Restaurant Reservation", "reservation_date", ">=", nowdate()],
			["Restaurant Reservation", "status", "in", ["Pending", "Confirmed", "Seated"]],
		],
		order_by="reservation_date asc",
		pluck="reservation_date",
		limit=1,
	)
	return booked[0] if booked else None
