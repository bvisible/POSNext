# //// Neoffice — added file (no upstream equivalent). The open orders of the tables, for a till to keep on its device (asked on 24.12.2026, the day after ten
# //// minutes without the network in a full room: can the waiter go on, and open a table?).
"""What a till keeps of the open orders of its tables, so that a table opens when the network is cut.

After each reading of its floor the till says which orders it has, each with its stamp, and is answered those that changed since. Each comes exactly as `open_table`
gives it: with or without the network, a table opens by one path. The answer names every open order, so that the till forgets the ones paid or cancelled.

What the till itself has just saved goes to its device with the answer of that save (`with_the_answer`): the next reading is up to ten seconds away, and a cut meanwhile
opened the table without the dish the waiter had just sent.
"""

import hashlib
import json

import frappe

from pos_next.restaurant import notes as notes_module
from pos_next.restaurant import removal, scope

# How many orders one answer holds: the till asks again for the others, and no answer is a long one
ORDERS_PER_ANSWER = 12
# What the kitchen writes on a line, without touching the date of the order
OF_THE_KITCHEN = ("kds_status", "kds_ready_qty", "kds_delivered_qty", "kds_ahead", "kds_called_at", "service_family")


def changed_since(pos_profile: str, known) -> dict:
	"""The open orders of the till's restaurant: `{"open": {order: stamp}, "orders": {order: {"table", "answer"}}, "more"}`.

	`orders` holds those whose stamp is not the one of `known` (`{order: stamp}`), as many as one answer takes; `more` says that others changed too."""
	from pos_next.api import restaurant as restaurant_api

	known = _stamps_said(known)
	tables = frappe.get_all(
		"Restaurant Table",
		filters=removal.on_the_plan(),
		or_filters=scope.restaurant_or_filters(scope.current_restaurant(pos_profile)),
		pluck="name",
		order_by="name asc",
		limit_page_length=0,
	)
	open_notes = notes_module.read_open(tables)
	table_of = {note["name"]: table for table, notes in open_notes.items() for note in notes}
	stamps = _stamps(open_notes)
	changed = [order for order in stamps if known.get(order) != stamps[order]]
	orders = {}
	for order in changed[:ORDERS_PER_ANSWER]:
		table = table_of[order]
		answer = restaurant_api.the_order_as_opened(order, table, open_notes[table], pos_profile)
		if answer:
			orders[order] = {"table": table, "answer": answer}
	return {"open": stamps, "orders": orders, "more": len(changed) > ORDERS_PER_ANSWER}


def read_as_written(order: str, table: str, pos_profile: str) -> dict | None:
	"""One open order of a table, as `changed_since` answers it: `{"name", "stamp", "table", "answer"}`; None when it is not open there."""
	from pos_next.api import restaurant as restaurant_api

	open_notes = notes_module.read_open([table])
	stamp = _stamps(open_notes).get(order)
	answer = stamp and restaurant_api.the_order_as_opened(order, table, open_notes[table], pos_profile)
	return {"name": order, "stamp": stamp, "table": table, "answer": answer} if answer else None


def with_the_answer(order: str | None, table: str | None, pos_profile: str) -> dict:
	"""`{"order": the order just saved, for the device}`, to go with the answer of the save. The save is written: whatever happens here, it is answered as such."""
	try:
		written = read_as_written(order, table, pos_profile) if order and table else None
	except Exception:
		frappe.log_error("Order of a table not read again after its save", frappe.get_traceback())
		written = None
	return {"order": written} if written else {}


def _stamps_said(known) -> dict:
	"""What the device says it has. Anything but stamps by orders is nothing: every order is answered."""
	if isinstance(known, str):
		try:
			known = json.loads(known)
		except ValueError:
			known = None
	return {order: stamp for order, stamp in known.items() if isinstance(stamp, str)} if isinstance(known, dict) else {}


def _stamps(open_notes) -> dict[str, str]:
	"""A short text for each open order, another one as soon as something the till shows of it moved: its date, its lines as the kitchen left them, the groups of its table."""
	orders = [note["name"] for notes in open_notes.values() for note in notes]
	if not orders:
		return {}
	dates = {
		row.name: row.modified
		for row in frappe.get_all(
			"Sales Invoice", filters={"name": ["in", orders]}, fields=["name", "modified"], order_by="name asc", limit_page_length=0
		)
	}
	columns = ["name", "qty", *(field for field in OF_THE_KITCHEN if frappe.db.has_column("Sales Invoice Item", field))]
	lines = {}
	for line in frappe.get_all(
		"Sales Invoice Item",
		filters={"parent": ["in", orders]},
		fields=["parent", *columns],
		order_by="parent asc, idx asc",
		limit_page_length=0,
	):
		lines.setdefault(line.parent, []).append([line.get(column) for column in columns])
	stamps = {}
	for notes in open_notes.values():
		groups = [[note["name"], note["note"], note["note_name"], note["covers"]] for note in notes]
		for note in notes:
			said = json.dumps([dates.get(note["name"]), lines.get(note["name"]), groups], default=str)
			stamps[note["name"]] = hashlib.sha256(said.encode()).hexdigest()[:16]
	return stamps
