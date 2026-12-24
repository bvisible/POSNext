# //// Neoffice — added file (no upstream equivalent). Paying a part of a table's ticket (NeoResto lot 1, asked on 20.12.2026: « payer une partie d'articles » on a table).
"""Lines of a table's note that move to another note, the kitchen's state going with them.

A note of a table is a draft Sales Invoice with its own payment (pos_next.restaurant.notes). To pay a part of a ticket the waiter ticks lines
and the till moves them to a note of their own, which is then paid like any note. Lines that were already sent to the kitchen move too,
which the till's own save never does (a save rebuilds a draft from the cart, and a line that leaves a draft is read as a dish cancelled).
So the move is made here, in one transaction, on the stored drafts:

- a line moves with everything the kitchen knows of it (status, batch, times sent and seen, course, station, units cooked and delivered):
  nothing is sent again, nothing is cancelled, no ticket is printed;
- a line of several units may move in part: the units that move go to a row of their own, and the cooked and delivered units are shared out
  between the two rows so that their sum is what it was;
- both notes are saved again so that their totals and taxes are worked out for their own lines, and the order keeps the modification time its
  ticket counts from (the kitchen reads a changed time as a new order, as `set_table_note_name` explains);
- the note a line leaves is deleted when it has none left (after the rows are gone, so the kitchen is not told a dish was cancelled).

The lines are named by their position among the lines the till shows (the order without its tip row), with their item and the quantity,
and the server checks all three against the stored draft: a ticket that changed since the till read it is refused, never half moved.
"""

import json

import frappe
from frappe import _
from frappe.utils import cint, flt

from pos_next.restaurant import notes as notes_module
from pos_next.restaurant import service_families
from pos_next.restaurant import settings as restaurant_config

# What a row keeps of a stored row when it is copied to another note: everything but what names it and places it in its parent
NOT_COPIED = {
	"name",
	"idx",
	"parent",
	"parentfield",
	"parenttype",
	"doctype",
	"owner",
	"creation",
	"modified",
	"modified_by",
	"docstatus",
}
# What belongs to a ticket as a whole, and what a ticket without it holds
OF_THE_WHOLE_TICKET = {
	"discount_amount": 0,
	"additional_discount_percentage": 0,
	"coupon_code": None,
	"posa_coupon_code": None,
	"posa_gift_card_amount_used": 0,
}
MAX_PICKS = 200
# A quantity is compared and kept to four decimals, as the till's selection does
QTY_PRECISION = 4


def clean_picks(picks) -> list[dict]:
	"""The lines asked for, checked in shape: `[{"pos": 1-based position, "item_code": text, "qty": number above 0}]`, each position once.

	`picks` may come as a JSON text. Anything else (not a list, an unknown key kept, a position twice, a quantity that is not a positive number) is refused."""
	if isinstance(picks, str):
		try:
			picks = json.loads(picks)
		except ValueError:
			picks = None
	if not isinstance(picks, list) or not picks or len(picks) > MAX_PICKS:
		frappe.throw(_("Choose the lines to move"), frappe.ValidationError)
	cleaned, seen = [], set()
	for pick in picks:
		if not isinstance(pick, dict):
			frappe.throw(_("Choose the lines to move"), frappe.ValidationError)
		pos, item_code, qty = pick.get("pos"), pick.get("item_code"), pick.get("qty")
		if isinstance(pos, bool) or not isinstance(pos, int) or pos < 1 or pos in seen:
			frappe.throw(_("Choose the lines to move"), frappe.ValidationError)
		if not isinstance(item_code, str) or not item_code:
			frappe.throw(_("Choose the lines to move"), frappe.ValidationError)
		if isinstance(qty, bool) or not isinstance(qty, (int, float)) or not 0 < qty < 1_000_000:
			frappe.throw(_("Choose the lines to move"), frappe.ValidationError)
		seen.add(pos)
		cleaned.append({"pos": pos, "item_code": item_code, "qty": round(float(qty), QTY_PRECISION)})
	return cleaned


def shared_counters(ready, delivered, moved_qty) -> tuple[tuple[float, float], tuple[float, float]]:
	"""The units cooked and delivered of a row that is cut: `((kept_ready, kept_delivered), (moved_ready, moved_delivered))`.

	The units that move take the cooked ones first (up to their number), and the delivered ones up to what they took; the row that stays
	keeps the rest. The sums are what they were."""
	ready, delivered = max(flt(ready), 0.0), max(flt(delivered), 0.0)
	moved_ready = min(ready, flt(moved_qty))
	moved_delivered = min(delivered, moved_ready)
	return (ready - moved_ready, delivered - moved_delivered), (moved_ready, moved_delivered)


def rows_of_the_order(doc) -> list:
	"""The rows of a draft the till shows: all of them but the tip row, in the order of the sale."""
	tip_item = restaurant_config.get_restaurant_settings().get("tip_item")
	return [row for row in doc.get("items") or [] if not (tip_item and row.item_code == tip_item)]


def refuse_a_ticket_that_cannot_be_cut(doc) -> None:
	"""A discount, a coupon or a gift card on the whole ticket belongs to the whole ticket: it is paid whole, not cut."""
	if (
		flt(doc.get("discount_amount"))
		or doc.get("coupon_code")
		or flt(doc.get("posa_gift_card_amount_used"))
	):
		frappe.throw(
			_("This ticket holds a discount on the whole ticket: pay it whole."), frappe.ValidationError
		)


def _values_of_a_saved_row(row) -> dict:
	"""What a stored row holds that a row of another draft takes with it: every field, the kitchen's included, but what names and places it."""
	return {
		key: value
		for key, value in row.as_dict().items()
		if key not in NOT_COPIED and not key.startswith("__")
	}


def _save_as_the_till_does(doc) -> None:
	"""Save a draft with the flags the till's own save sets: the till's gate was passed by the caller, and the lines already hold their prices."""
	doc.flags.ignore_permissions = True
	frappe.flags.ignore_account_permission = True
	doc.ignore_pricing_rule = 1
	doc.flags.ignore_pricing_rule = True
	doc.flags.pos_missing_values_done = True
	doc.save()


def move_lines(invoice: str, picks, to_note=None, while_paying=False) -> dict:
	"""Move the lines picked from the draft `invoice` of a table to another note of the same table.

	`picks` may be the word « all » when `to_note` is named: every line of the note, in full. `to_note` is the rank of the open note they join; nothing makes a note of the next free rank. Answers `{"invoice": the note they are now on,
	"note": its rank, "from_note": the rank they left, "deleted": whether the note they left was deleted (it had no line left)}`. The caller has
	checked who may do it; this checks the ticket: a draft at a table that holds no payment, a lines list that still matches the stored rows,
	and, when no note is named, that something stays on the ticket (a ticket paid whole is not cut).

	`while_paying`: the ticket is the bill a guest's card was charged for, and the lines are what others ordered since (`shared_orders`, 24.12.2026). Its payment, its discount and
	its coupon belong to the lines that stay, so they do not stop the move, nor does a line held for a later course, which moves held.
	"""
	# « all » is every line of the note, in full: the way a group made for a payment goes back to the group it came from
	everything = isinstance(picks, str) and picks.strip().lower() == "all"
	if everything and to_note is None:
		frappe.throw(_("Choose the lines to move"), frappe.ValidationError)
	picks = [] if everything else clean_picks(picks)
	order = (
		frappe.db.get_value(
			"Sales Invoice",
			invoice,
			["name", "docstatus", "restaurant_table", "paid_amount", "modified", "creation"],
			as_dict=True,
		)
		if isinstance(invoice, str)
		else None
	)
	if not order:
		frappe.throw(_("Sales Invoice {0} not found").format(invoice), frappe.DoesNotExistError)
	if order.docstatus != 0 or not order.restaurant_table:
		frappe.throw(_("Only the open order of a table can be cut"), frappe.ValidationError)
	if flt(order.paid_amount) > 0 and not while_paying:
		frappe.throw(_("This order already holds a payment: it cannot be cut"), frappe.ValidationError)
	table = order.restaurant_table
	if not notes_module.has_columns():
		frappe.throw(_("The groups of a table cannot be used yet: this site has to be updated first"))

	# A save of the till locks the table and the lines before it reads the order: waiting for the same locks means this move sees the order as
	# the last save left it, and a save that comes after sees the move
	notes_module.lock_table(table)
	service_families.stored_lines(order.name, lock=True)
	source = frappe.get_doc("Sales Invoice", order.name)
	if not while_paying:
		refuse_a_ticket_that_cannot_be_cut(source)
	rows = rows_of_the_order(source)
	if everything:
		picks = [
			{"pos": index + 1, "item_code": row.item_code, "qty": round(flt(row.qty), QTY_PRECISION)}
			for index, row in enumerate(rows)
		]
		if not picks:
			frappe.throw(_("Choose the lines to move"), frappe.ValidationError)
	from_rank = notes_module.effective_rank(source.get(notes_module.FIELD))

	moved = []
	for pick in picks:
		row = rows[pick["pos"] - 1] if pick["pos"] <= len(rows) else None
		if (
			not row
			or row.item_code != pick["item_code"]
			or pick["qty"] > round(flt(row.qty), QTY_PRECISION) + 0.00005
		):
			frappe.throw(_("The ticket changed: tick the lines again"), frappe.ValidationError)
		if not everything and not while_paying and row.get("kds_status") == "Waiting":
			frappe.throw(
				_("A dish held back has not been ordered yet: order it first"), frappe.ValidationError
			)
		moved.append((row, min(pick["qty"], flt(row.qty))))
	whole_ticket = len(moved) == len(rows) and all(abs(flt(row.qty) - qty) < 0.00005 for row, qty in moved)

	if to_note is None:
		if whole_ticket:
			frappe.throw(_("Nothing stays on the ticket: pay it whole"), frappe.ValidationError)
		open_notes = notes_module.ranks_of_open_notes([table]).get(table, [])
		rank = notes_module.next_free_rank([other_rank for _name, other_rank in open_notes])
		if rank is None:
			frappe.throw(_("This table has no free group left"), frappe.ValidationError)
		target = None
	else:
		rank = notes_module.clean_rank(to_note)
		if rank is None or rank == from_rank:
			frappe.throw(_("Choose another group"), frappe.ValidationError)
		name = notes_module.draft_of_note(table, rank, lock=True)
		if not name or name == source.name:
			frappe.throw(
				_("This table has no open group {0}").format(notes_module.rank_number(rank)),
				frappe.ValidationError,
			)
		target = frappe.get_doc("Sales Invoice", name)
		refuse_a_ticket_that_cannot_be_cut(target)
		if flt(target.paid_amount) > 0:
			frappe.throw(_("This order already holds a payment: it cannot be cut"), frappe.ValidationError)
	target_was_modified = target.modified if target else None

	lines_moved = []
	frappe.db.savepoint("note_split")
	try:
		if target is None:
			target = frappe.copy_doc(source)
			target.set("items", [])
			target.set("payments", [])
			# What the copy leaves empty because it belongs to the note, not to the table: the shift of the till, and the rank
			target.posa_pos_opening_shift = source.get("posa_pos_opening_shift")
			target.set(notes_module.FIELD, rank)
			target.set(notes_module.NAME_FIELD, "")
			# What stays with the bill that is being paid (a ticket cut any other way holds none of it, see refuse_a_ticket_that_cannot_be_cut)
			for field, nothing in OF_THE_WHOLE_TICKET.items():
				if target.meta.has_field(field):
					target.set(field, nothing)
		for row, qty in moved:
			values = _values_of_a_saved_row(row)
			whole = abs(flt(row.qty) - qty) < 0.00005
			if not whole:
				kept, taken = shared_counters(row.get("kds_ready_qty"), row.get("kds_delivered_qty"), qty)
				row.qty = round(flt(row.qty) - qty, QTY_PRECISION)
				if frappe.db.has_column("Sales Invoice Item", "kds_ready_qty"):
					row.kds_ready_qty, row.kds_delivered_qty = kept
					values["kds_ready_qty"], values["kds_delivered_qty"] = taken
			values["qty"] = qty
			lines_moved.append(frappe._dict(values))
			target.append("items", values)
			if whole:
				source.remove(row)
		nothing_left = not source.get("items")
		_save_as_the_till_does(target)
		if nothing_left:
			# The rows go first: a draft deleted with dishes at the kitchen tells the kitchen's printers they were cancelled
			frappe.db.delete("Sales Invoice Item", {"parent": source.name})
			frappe.delete_doc("Sales Invoice", source.name, force=1, ignore_permissions=True)
		else:
			_save_as_the_till_does(source)
	except Exception:
		frappe.db.rollback(save_point="note_split")
		raise

	# //// Neoffice — what the kitchen's printers printed of the lines goes with them: the order they join has no ticket of its own to show it, so its
	# //// next save would print them again, and the order they left would print them as taken back at its next save. Not in the savepoint: a printer
	# //// that cannot say it is logged, it never undoes the move.
	from pos_next.api.kitchen_events import kitchen_move

	kitchen_move(
		source.name,
		target.name,
		lines_moved,
		[] if nothing_left else [frappe._dict(_values_of_a_saved_row(row)) for row in source.get("items")],
	)

	# The note is the waiter's, made at the time of the order it comes from: the kitchen counts its ticket from there, not from now
	frappe.db.set_value(
		"Sales Invoice",
		target.name,
		{
			"modified": target_was_modified or order.modified,
			**({} if target_was_modified else {"creation": order.creation, "owner": source.owner}),
		},
		update_modified=False,
	)
	if not nothing_left:
		frappe.db.set_value("Sales Invoice", source.name, "modified", order.modified, update_modified=False)

	# The status each note shows is the one its own dishes give it
	from pos_next.api import restaurant as restaurant_api

	restaurant_api._follow_the_dishes(target.name)
	if not nothing_left:
		restaurant_api._follow_the_dishes(source.name)

	return {
		"invoice": target.name,
		"note": cint(rank),
		"from_note": cint(from_rank),
		"deleted": bool(nothing_left),
	}
