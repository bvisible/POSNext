# //// Neoffice — added file (no upstream equivalent). A table's order has several hands on it (asked on 24.12.2026, the day after a cut of the network in a full room:
# //// does a pad cope with it, and is its order still right when it is back?).
"""What a till saves of a table's order is joined to what the others did of it since the till read it.

A till holds the whole order of a table in its cart, and « Validate » saves the whole cart. Two waiters with the same table open wiped each other's dishes: the
second to validate put the order back as he had read it, and the kitchen was told that the other's dishes were cancelled. A waiter wiped the same way what a
guest had just ordered from his phone, and a pad back from ten minutes out of the network's reach would do it with an older cart.

A line of an order has ONE name from the day it is ordered to the bill: the name of its row. With its save, the till says

- `read_order`: what it read when the table was opened: `rows`, `{name of a row: its quantity}` (empty for a table that had no order), and the values it shows of
  the order (`HEADER`);
- on each line, `order_rows`: the names of the rows the line stands for. A line born on the till names itself, so that the same line sent twice, because an
  answer never came back, is one line;
- `send_id`: the name of the send. A send already written is not written a second time;
- `tries`, in what it read: the sends it made of this same cart and never had an answer for, each with the order as it had made it. Nobody at the till knows which of them
  arrived, and what they had changed was made a second time. The site knows (`_as_last_written`). The sale of a bill paid without the network names itself as the last of them:
  its draft is committed before it is submitted, and a sale whose submission failed is sent again.

The save then writes the stored order with the changes of this cart, and nothing else:

- a stored row the till never read was added by somebody else: it stays;
- a row it read and holds no more was taken off by this waiter: it goes;
- a row it read, whose quantity somebody else changed, moves by both changes; taken off by somebody else, it does not come back;
- a dish the kitchen has is as far as the kitchen says: the cart repeats what it read, minutes ago or before a cut;
- a value of the order the cart only repeats is not written over what somebody else set.

A payment is not joined: what the guest was asked for would no longer be the bill. It is refused, and the till reads the table again. When a terminal has already
taken the money (`charged` in what it read), a refusal would leave the guest charged and no sale: the bill is booked as it was charged, and what others ordered
since goes to a group of its own on the table, to be paid there.
A payment names the order it settles (`pays_order`), so that a sale made while the network was cut is that order paid, and not a second bill beside it.
An order the waiter emptied, and that nobody else added to, is cancelled: an invoice with no line cannot be saved.
A guest's phone names its lines the same way (`rows_written`): it adds to the order and takes nothing off, so there is nothing else to join.
A cart that says nothing of what it read (a till not reloaded yet, a takeaway order) replaces the order, as it always did.
"""

import re

import frappe
from frappe import _
from frappe.utils import cstr, flt

from pos_next.restaurant import beepers, covers
from pos_next.restaurant import notes as notes_module

READ = "read_order"
ROWS = "order_rows"
SEND = "send_id"
# The values of the order a till shows, and sends back with every save whether the waiter touched them or not
HEADER = ("customer", "restaurant_table", notes_module.FIELD, covers.FIELD, beepers.FIELD)
MAX_ROWS = 500
TRIES = "tries"
MAX_TRIES = 200
A_ROW = re.compile(r"^[A-Za-z0-9_-]{1,140}$")
# The name a till gives a line of its own
A_NEW_ROW = re.compile(r"^[a-z0-9]{10,32}$")
A_SEND = re.compile(r"^[A-Za-z0-9-]{8,100}:s\d{1,3}$")
# How many days the trace of a send is kept: far more than a pad waits before it asks whether to send (see purge_old_sends)
SENDS_KEPT_DAYS = 14
# A quantity is compared to four decimals, as the till's cart keeps it
QTY_PRECISION = 4
# A line the kitchen was not asked for: not decided yet, or held back
NOT_AT_THE_KITCHEN = (None, "", "Waiting")
# What a stored row does not bring to the document that is built again from the lines
NOT_CARRIED = ("idx", "parent", "parentfield", "parenttype", "doctype", "docstatus", "modified", "modified_by")


class OrderNoLongerOpenError(frappe.ValidationError):
	"""The order this cart belongs to was paid or cancelled in the meantime: nothing is written, the till keeps its lines."""


class OrderChangedError(frappe.ValidationError):
	"""The order was changed at another device after this till read it, and the bill it is about to take is no longer the right one."""


class Reading:
	"""What a till had read of the order it saves."""

	def __init__(self, said):
		rows = said.get("rows") or {}
		if not isinstance(rows, dict) or len(rows) > MAX_ROWS or not all(_is_a_row(name) for name in rows):
			_refuse_the_shape()
		self.rows = {name: flt(qty) for name, qty in rows.items()}
		# A terminal has already taken the money of this payment
		self.charged = bool(said.get("charged"))
		# The draft an earlier try of this very sale left, when only its submission failed
		self.own_draft = said.get("own_draft")
		self.values = {field: said[field] for field in HEADER if field in said}

	def repeats(self, field, value) -> bool:
		"""Whether the cart sends back what it read, untouched by the waiter: such a value is not written over somebody else's."""
		return field in self.values and cstr(self.values[field] or "") == cstr(value or "")


def _refuse_the_shape():
	frappe.throw(_("Invalid invoice format"))


def _is_a_row(name) -> bool:
	return isinstance(name, str) and bool(A_ROW.match(name))


def take_the_reading(data):
	"""What the payload says of the order it read, taken out of it (none of it is a field of the invoice); None for a cart that says nothing."""
	if not isinstance(data, dict):
		return None
	said = data.pop(READ, None)
	for line in data.get("items") or []:
		if not isinstance(line, dict):
			continue
		names = line.pop(ROWS, None) or []
		if said is None:
			continue
		if not isinstance(names, list) or not all(_is_a_row(name) for name in names):
			_refuse_the_shape()
		line[ROWS] = names
	if said is None or data.get("doctype", "Sales Invoice") != "Sales Invoice":
		return None
	if not isinstance(said, dict):
		_refuse_the_shape()
	return Reading(_as_last_written(said, data))


def _tries_of(said) -> list:
	tries = said.get(TRIES) or []
	if not isinstance(tries, list) or len(tries) > MAX_TRIES or not all(isinstance(one, dict) and one.get(SEND) for one in tries):
		_refuse_the_shape()
	return tries


def _as_last_written(said, data) -> dict:
	"""What the cart goes on from: the order as the last of its earlier sends that was written had made it, else as the till read it.

	A send that was never written never will be: it is noted as if it had been, here, in the transaction of the send that takes its place. Should it still arrive, it is answered and
	changes nothing; should this one be refused, it may still be written."""
	tries = _tries_of(said)
	written = [one for one in tries if already_written(clean_send(one[SEND]), data.get("pos_profile"))]
	own_draft = None
	if said.get("charged") and written and written[-1] is tries[-1]:
		own_draft = _draft_with_the_lines_of(data)
		if not own_draft:
			# Somebody cancelled it since: the sale is made as if it came for the first time
			written.pop()
	return {**(written[-1] if written else said), "charged": said.get("charged"), "own_draft": own_draft}


def _draft_with_the_lines_of(data) -> str | None:
	"""The open order of this till that has a line of this cart, wherever an earlier try had to put it: guests may have been seated at the table since."""
	names = [name for line in data.get("items") or [] for name in line.get(ROWS) or []]
	if not names:
		return None
	line, order = frappe.qb.DocType("Sales Invoice Item"), frappe.qb.DocType("Sales Invoice")
	found = (
		frappe.qb.from_(line)
		.join(order)
		.on(order.name == line.parent)
		.select(order.name)
		.where(line.name.isin(names) & (order.docstatus == 0) & (order.pos_profile == data.get("pos_profile")))
		.limit(1)
		.run()
	)
	return found[0][0] if found else None


def joined_lines(lines, read, stored):
	"""The lines to write, and what others did since the till read the order: `(lines, added, removed)`.

	`lines` are the till's, each with its `order_rows`; `read` is `{name: quantity}` as the till read them; `stored` are the rows of the stored order, in their
	order, as dicts. Nothing is read from the database here."""
	by_name = {row["name"]: row for row in stored}
	taken = set()
	entries, added, removed = [], [], []
	for line in lines:
		names = [name for name in dict.fromkeys(line.pop(ROWS, None) or []) if name not in taken]
		taken.update(names)
		rows = [by_name[name] for name in names if name in by_name]
		if any(name in read for name in names):
			was = sum(read.get(name, 0) for name in names)
			now = sum(flt(row["qty"]) for row in rows if row["name"] in read)
			moved = flt(now - was, QTY_PRECISION)
			if moved:
				(added if moved > 0 else removed).append(_told(line, abs(moved)))
				line["qty"] = flt(flt(line.get("qty")) + moved, QTY_PRECISION)
				if line["qty"] <= 0:
					continue
		if rows:
			line["name"] = rows[0]["name"]
			if rows[0].get("kds_status") not in NOT_AT_THE_KITCHEN:
				line["kds_status"] = rows[0]["kds_status"]
		elif names and names[0] not in read and A_NEW_ROW.match(names[0]):
			line["name"] = names[0]
			line["__islocal"] = 1
		entries.append((line, {row["name"] for row in rows}))

	place = 0
	for row in stored:
		name = row["name"]
		held_at = next((index for index, (_line, names) in enumerate(entries) if name in names), None)
		if held_at is not None:
			place = held_at + 1
		elif name not in read and name not in taken:
			entries.insert(place, ({key: value for key, value in row.items() if key not in NOT_CARRIED}, {name}))
			added.append(_told(row, flt(row["qty"])))
			place += 1
	return [line for line, _names in entries], added, removed


def _told(line, qty) -> dict:
	"""A dish others added or took off, as the till names it to the waiter."""
	return {
		"item_code": line.get("item_code"),
		"item_name": line.get("item_name") or line.get("item_code"),
		"qty": flt(qty, QTY_PRECISION),
	}


def join(data, reading):
	"""Join the payload of a save to the stored order it names: `(the stored document, what others changed)`.

	The order is locked, so that two tills that validate at the same moment are written one after the other. The payload is changed in place: its lines are the
	lines to write, each under the name of its row, and the values it only repeats are the stored ones. What others changed is None, or `{"added", "removed"}`, with the
	`note` the dishes added went to when the bill was already charged.
	A payload that names no order starts one: there is no document yet, and its lines keep the names the till gave them.
	"""
	name = data.get("name")
	order, stored, set_aside = None, [], None
	if name:
		if frappe.db.get_value("Sales Invoice", name, "docstatus", for_update=True) != 0:
			_say_it_is_closed()
		order = frappe.get_doc("Sales Invoice", name, for_update=True)
		if reading.charged and "payments" in data:
			if _none_of_the_bill_is_left(order, reading, data.get("items") or []):
				return _booked_beside(data, order)
			order, set_aside = _keep_the_bill_that_was_charged(order, reading, data.get("items") or [])
		stored = [row.as_dict() for row in _rows_the_till_shows(order)]
	elif any(name in reading.rows for line in data.get("items") or [] for name in line.get(ROWS) or []):
		# A line stands for a row the till read, and no order is open where it looks: its order was closed, and the line would go below as a dish somebody took off
		_say_it_is_closed(paying="payments" in data)
	lines = _not_saved_elsewhere(data.get("items") or [], reading, stored)
	if data.get("items") and not lines and not stored:
		# Every line was written by an earlier send, in an order that is closed since
		_say_it_is_closed()
	data["items"], added, removed = joined_lines(lines, reading.rows, stored)
	if not order:
		return None, None
	for field in ("customer", "restaurant_table"):
		if order.get(field) and reading.repeats(field, data.get(field)):
			data[field] = order.get(field)
	return order, set_aside or ({"added": added, "removed": removed} if added or removed else None)


def _none_of_the_bill_is_left(order, reading, lines) -> bool:
	"""Whether a colleague took every dish of a bill off its order and ordered others there since."""
	mine = {name for line in lines for name in line.get(ROWS) or []} | set(reading.rows)
	return bool(order.get("items")) and mine.isdisjoint(row.name for row in order.items)


def _booked_beside(data, order):
	"""The bill of guests who paid dishes that are on no order any more: a sale of its own, on a group of its own of the table (`_save_draft` finds it a free one). The order keeps what was
	ordered since, still to be paid. The kitchen was told that the dishes of this bill are off: it is not asked for them again."""
	lines = data.get("items") or []
	told = {
		"added": [_told(row, flt(row.qty)) for row in _rows_the_till_shows(order)],
		"removed": [_told(line, flt(line.get("qty"))) for line in lines],
		"note": notes_module.effective_rank(order.get(notes_module.FIELD)),
	}
	data["name"] = None
	data.pop("kds_status", None)
	data["items"] = [{**line, "kds_status": "Waiting"} for line in joined_lines(lines, {}, [])[0]]
	return None, told


def _keep_the_bill_that_was_charged(order, reading, lines):
	"""The guest's card was charged for the bill he was shown: that bill is booked. What others ordered since goes to a group of its own on the table; a dish they took off stays on it.

	Answers the order, read again when lines left it, and what the waiter is told: `{"added", "removed"}` with the `note` of that group, or None when nobody touched the order.
	The reading becomes the order as it is now, so that nothing is joined after this."""
	from pos_next.restaurant import note_split

	mine = {name for line in lines for name in line.get(ROWS) or []} - set(reading.rows)
	positions = {row.name: position for position, row in enumerate(note_split.rows_of_the_order(order), start=1)}
	picks, added, removed = [], [], []
	for row in _rows_the_till_shows(order):
		more = 0 if row.name in mine else flt(flt(row.qty) - reading.rows.get(row.name, 0), QTY_PRECISION)
		if more > 0:
			picks.append({"pos": positions[row.name], "item_code": row.item_code, "qty": more})
			added.append(_told(row, more))
	here = {row.name: flt(row.qty) for row in order.items}
	for line in lines:
		read = [name for name in line.get(ROWS) or [] if name in reading.rows]
		less = flt(sum(max(reading.rows[name] - here.get(name, 0), 0) for name in read), QTY_PRECISION)
		if less > 0:
			removed.append(_told(line, less))
	told = {"added": added, "removed": removed}
	if picks:
		told["note"] = note_split.move_lines(order.name, picks, while_paying=True)["note"]
		order = frappe.get_doc("Sales Invoice", order.name, for_update=True)
	reading.rows = {row.name: flt(row.qty) for row in order.items if row.name in reading.rows}
	return order, (told if added or removed else None)


def _rows_the_till_shows(order) -> list:
	"""The rows of the stored order a till shows: all of them but a guest's tip, which the save keeps by itself (`invoices._extract_tip_items`: the same tip item)."""
	from pos_next.api.invoices import _tip_settings_of

	tip_item = _tip_settings_of(order).get("tip_item")
	return [row for row in order.get("items") or [] if not (tip_item and row.item_code == tip_item)]


def still_open(name) -> str:
	"""The order a payment settles, held for the save that follows. The till that takes the money had it open and names it: its table may hold another party since, or it may have moved.
	One that was paid or cancelled in the meantime is refused, not made again."""
	if frappe.db.get_value("Sales Invoice", name, "docstatus", for_update=True) != 0:
		_say_it_is_closed(paying=True)
	return name


def is_of_other_guests(order_name, data, reading) -> bool:
	"""Whether the open order found on a table is not the one a bill already charged is of: the till had read no order there, and none of its lines is on this one. Guests were seated
	at the table since (an order taken and paid while the network was cut is unknown to the site until its sale comes in)."""
	if not reading.charged or reading.rows:
		return False
	mine = {name for line in data.get("items") or [] for name in line.get(ROWS) or []}
	return mine.isdisjoint(frappe.get_all("Sales Invoice Item", filters={"parent": order_name}, pluck="name", order_by="idx asc"))


def _say_it_is_closed(paying=False):
	frappe.throw(
		_("The order this sale pays was already paid or cancelled: the sale is not booked.")
		if paying
		else _("The order of this table was paid or cancelled in the meantime: nothing was sent."),
		exc=OrderNoLongerOpenError,
	)


def _not_saved_elsewhere(lines, reading, stored):
	"""The lines without those an earlier send already wrote and that have left this order since (paid, or moved to another group): they are not ordered again."""
	here = {row["name"] for row in stored} | set(reading.rows)
	new = {name for line in lines for name in line.get(ROWS) or [] if name not in here}
	if not new:
		return lines
	elsewhere = set(frappe.get_all("Sales Invoice Item", filters={"name": ["in", sorted(new)]}, pluck="name", order_by="name asc"))
	return [line for line in lines if not elsewhere.intersection(line.get(ROWS) or [])]


def refuse_a_payment_of_a_changed_order(data, changes, reading) -> None:
	"""A payment pays the bill the guest was shown: an order somebody else changed is read again first (a bill already charged was set apart from what they changed)."""
	if not changes or "payments" not in data or reading.charged:
		return
	parts = []
	if changes["added"]:
		parts.append(_("Added: {0}").format(_dishes(changes["added"])))
	if changes["removed"]:
		parts.append(_("Taken off: {0}").format(_dishes(changes["removed"])))
	frappe.throw(
		_("This order was changed at another device. {0}. Read the bill again before taking the payment.").format("; ".join(parts)),
		exc=OrderChangedError,
	)


def refuse_a_draft_changed_since(order, total) -> None:
	"""A payment is made in two steps: the draft is saved with its payment, then submitted by its name. `total` is what the first step answered: a dish somebody else added in between
	(or before a second try) would be booked as unpaid. Nothing is checked for a till that says no total."""
	if total is None:
		return
	if isinstance(total, bool) or not isinstance(total, int | float):
		_refuse_the_shape()
	if not abs(flt(order.get("grand_total")) - total) < 0.005:
		frappe.throw(
			_("This order was changed at another device. Read the bill again before taking the payment."),
			exc=OrderChangedError,
		)


def _dishes(told) -> str:
	return ", ".join(f"{dish['qty']:g} \u00d7 {dish['item_name']}" for dish in told)


def clean_send(value) -> str | None:
	"""The name of a send, or None when the till gives none. One that is malformed is refused: ignored, the same send would be written twice."""
	if value is None or value == "":
		return None
	if not isinstance(value, str) or not A_SEND.match(value):
		_refuse_the_shape()
	return value


def rows_written(names) -> dict:
	"""Which of these lines, named where they were born, an order has already, and its quantity of each: nobody heard the answer of their send, and they are sent again, or asked about. A name
	that is malformed, or given twice, is refused: ignored, its line would be written twice."""
	if not names:
		return {}
	if (
		not isinstance(names, list)
		or len(names) > MAX_ROWS
		or not all(isinstance(name, str) and A_NEW_ROW.match(name) for name in names)
		or len(set(names)) != len(names)
	):
		_refuse_the_shape()
	written = frappe.get_all("Sales Invoice Item", filters={"name": ["in", names]}, fields=["name", "qty"], order_by="name asc")
	return {row.name: row.qty for row in written}


def already_written(send_id, pos_profile=None) -> bool:
	"""Whether this send was written before; if not, it is noted as written, in the transaction that writes it.

	The trace is a row of the till's ledger of what it saved (`Offline Invoice Sync`), which its unique index protects: two requests of the same send wait for
	one another. It names no order, so that it never keeps an order from being deleted."""
	try:
		row = frappe.get_doc(
			{
				"doctype": "Offline Invoice Sync",
				"offline_id": send_id,
				"sales_invoice": "",
				"pos_profile": pos_profile,
				# Not "Pending": the till's health report would list it as a sale that waits
				"status": "Synced",
				"synced_at": frappe.utils.now_datetime(),
			}
		)
		# The till's own bookkeeping, not data the caller asked for
		row.flags.ignore_permissions = True
		row.insert()
		return False
	except (frappe.DuplicateEntryError, frappe.UniqueValidationError):
		frappe.clear_messages()
		return True


def order_of_the_send(cart) -> str | None:
	"""The order a send that is written already went to, for a till that never had the answer: the one the cart names, the one its own key took (a takeaway), or the one open on its group."""
	if cart.get("name"):
		return cart["name"]
	key = cart.get("draft_key")
	if key and isinstance(key, str):
		return frappe.db.get_value("Offline Invoice Sync", {"offline_id": key}, "sales_invoice") or None
	table = cart.get("restaurant_table")
	return notes_module.draft_of_note(table, notes_module.clean_rank(cart.get(notes_module.FIELD)) or 1) if table else None


def given_up(cart) -> dict:
	"""The waiter gives up an order nobody answered the sends of: `{"written"}`, whether the kitchen had it all the same, and then its `name`. None of the sends that did not come will be
	written any more, should one of them still be on its way (`_as_last_written`)."""
	said = cart.get(READ) or {}
	if not isinstance(said, dict):
		_refuse_the_shape()
	sends = [clean_send(name) for name in (*(one[SEND] for one in _tries_of(said)), cart.get(SEND)) if name]
	# Each of them is asked, whatever the one before it answered
	written = [already_written(send, cart.get("pos_profile")) for send in sends]
	order = order_of_the_send(cart)
	# A cart with a key of its own (a takeaway) says nothing of its earlier sends: the draft that key took does
	if not any(written) and not (cart.get("draft_key") and order and frappe.db.exists("Sales Invoice", order)):
		return {"written": False}
	return {"written": True, **({"name": order} if order else {})}


def purge_old_sends() -> None:
	"""Daily: the traces of the sends of a fortnight ago. No pad sends by itself an order that old."""
	limit = frappe.utils.add_days(frappe.utils.now_datetime(), -SENDS_KEPT_DAYS)
	old = frappe.get_all(
		"Offline Invoice Sync",
		filters={"offline_id": ["like", "%:s%"], "status": "Synced", "creation": ["<", limit]},
		fields=["name", "offline_id"],
		order_by="creation asc",
		limit_page_length=5000,
	)
	names = [row.name for row in old if A_SEND.match(row.offline_id)]
	if names:
		frappe.db.delete("Offline Invoice Sync", {"name": ["in", names]})
