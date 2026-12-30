# //// Neoffice — added file (no upstream equivalent). The restaurant module's backend, because
# //// upstream POSNext is a retail POS with no table service: floor plan (areas, tables, walls,
# //// doors, background image), table state and its binding to the draft invoice, restaurant
# //// cards / menus with time-based availability, product option groups (modifiers),
# //// preparation stations with the KDS and runner workflow, takeaway, and tips
# //// (458d81a9 2026-03-20 "feat: remove BrainWise branding, add restaurant mode, and code
# //// formatting" — the same commit that removed upstream's `BrainWise Branding` doctype, its
# //// API and its monitor tasks — then ~90 commits to 2026-04-24; c26ac28b 2026-04-24 stops
# //// item creation in the root item group).
import functools
import math

# //// Neoffice — the dishes of each group, counted in Python
from collections import Counter

import frappe
from frappe import _
from frappe.utils import cint, cstr, flt

from pos_next import article_search
from pos_next.realtime_events import emit_dish_updated_event  # //// Neoffice — see `update_item_badges`
from pos_next.restaurant import beepers as beepers_module

# //// Neoffice — `kitchen_alerts` joined the import: the popup and the sound a till sets for the kitchen and the runner (NeoResto lot 1, Daniel, 01.11)
# //// Neoffice — so did `call_seen`: the call of the next course the screens of a station took up, carried by each reading of the orders (Daniel, 01.11)
# //// Neoffice — and `paid_orders`: the orders paid while a dish is still at the kitchen (neoffice-maintenance#2163)
# //// Neoffice — and `figures`: the overview of the restaurant's space is told when the service changes what it counts (neoffice-maintenance#2163)
# //// Neoffice — and `covers`: the number of people seated at a table, and the portions of each course its order holds (NeoResto lot 1, covers)
# //// Neoffice — and `notes`: the several open orders (.0, .1, .2) a table may hold, one per party (NeoResto lot 1, notes)
# //// Neoffice — and `menu_edit`: the menus edited at the till, and the weekday of the dishes of a menu (13.12.2026)
# //// Neoffice — and `kitchen_receipt`: whether a kitchen screen has displayed what the till sent (15.12.2026)
# //// Neoffice — and `removal`: how a table and a room leave the floor plan (asked on 23.12.2026)
# //// Neoffice — and `served_on_the_spot`: what is typed at the counter and its station does not see (asked on 25.12.2026)
from pos_next.restaurant import (
	call_seen,
	devices,
	dish_ready,
	direct_service,
	figures,
	guests_left,
	item_prices,
	item_texts,
	item_units,
	kitchen_alerts,
	kitchen_receipt,
	menu_edit,
	open_orders,
	paid_orders,
	permissions,
	removal,
	room_code,
	scope,
	served_on_the_spot,
	service_families,
	tickets,
)
# //// Neoffice — and `seat_layout`, aliased: the editor's argument of that name would hide the module (asked on 20.12.2026: the seats of a table, where they stand)
from pos_next.restaurant import seat_layout as seat_layouts
from pos_next.restaurant import covers as covers_module
from pos_next.restaurant import flows, routing  # //// Neoffice — the one rule that says where a dish goes, by the flow its order takes (22.12.2026)
from pos_next.restaurant import station_steps  # //// Neoffice — the steps of a station, and the one whose tickets leave in one tap (24.12.2026)
from pos_next.restaurant import dish_way  # //// Neoffice — where a dish is in the chain of its stations, and how it goes on to the next (25.12.2026)
from pos_next.restaurant import notes as notes_module
from pos_next.restaurant import settings as restaurant_config
from pos_next.restaurant.text import plain_text
from pos_next.system_records import refuse_a_change_of_the_article  # //// Neoffice — see `update_item_details`


def get_station_for_item(item_code):
	"""Look up which preparation station an item belongs to."""
	result = frappe.db.get_value(
		"Preparation Station Item",
		{"item": item_code, "parenttype": "Preparation Station"},
		["parent"],
	)
	return result or None


def expire_codes_of_emptied_tables(tables, spare_live_codes=False):
	"""Expire the QR codes of tables that have just been emptied: a table that is emptied holds no code.

	A code left active after its party has gone lets that party, or anyone who kept a photo of it, order onto the next
	party's table, and the next QR press would show it again. Freeing a table by hand always expired its codes
	(`update_table_status`, `mark_table_available`); the reset of the floor, the cancel of an invoice and the floor read
	that empties an Occupied table with no order do through this one function.

	`tables` are the names of the tables just emptied. A table that still holds an open order (a draft invoice linked to
	it) is not empty: its codes serve that order and stay. Of the other tables, every active code expires.

	`spare_live_codes` is for the paths that empty a table on the strength of one invoice or of the floor's state: the
	floor read (`get_tables`) and the cancel of an invoice. A QR press seats a table without any order, so the floor read
	empties it at once, and the code the press has just placed is waiting for its first order: expiring it there would
	kill it before the first guest could use it; the cancel of an old invoice of the table must not kill the code of the
	party now seated either, while they have no draft yet. A live code stays: one that has served no order yet, or whose
	order is a draft that is still open. A code whose order is gone (the cancelled invoice it served) expires with the
	table. The reset of the floor spares nothing: it wipes the floor.

	A database error is never swallowed on the way (see `_expire_code`).
	"""
	tables = list(dict.fromkeys(name for name in tables or [] if name))
	if not tables:
		return

	holding_an_order = set(
		frappe.get_all(
			"Sales Invoice",
			filters={"docstatus": 0, "restaurant_table": ["in", tables]},
			pluck="restaurant_table",
		)
	)
	tables = [name for name in tables if name not in holding_an_order]
	if not tables:
		return

	codes = frappe.get_all(
		"Guest Order Token",
		filters={"table": ["in", tables], "status": "Active"},
		fields=["name", "invoice"],
	)
	for code in codes:
		if spare_live_codes and _code_is_live(code.invoice):
			continue
		_expire_code(code.name)


def _code_is_live(invoice):
	"""Whether a code has served no order yet, or serves an order that is a draft still open."""
	return not invoice or frappe.db.get_value("Sales Invoice", invoice, "docstatus") == 0


def _expire_code(name):
	try:
		frappe.get_doc("Guest Order Token", name).expire()
	except (frappe.ValidationError, frappe.DoesNotExistError) as e:
		# Force it through the database when the ORM refuses (an old token that does not validate, one gone since it was
		# listed): a table that is emptied must lose its code, and the cancel of an invoice must not fail because of it.
		# A database error is NOT caught, a deadlock or a timeout included: InnoDB rolls the whole transaction back when
		# it picks this request as the victim, and going on would commit what is left of a cancel that is partly undone
		frappe.db.set_value("Guest Order Token", name, "status", "Expired")
		frappe.log_error("Token expire fallback", f"Token {name}: {e!s}")


def on_invoice_update(doc, method):
	"""Update table status based on invoice status."""
	# //// Neoffice — a table of direct service (a bar, a counter) is never seated nor cleaned: its status stays as it is (the product owner, 08.11.2026)
	if doc.get("restaurant_table") and not direct_service.is_direct(doc.restaurant_table):
		# //// Neoffice — a table holds several notes (NeoResto lot 1, notes): paying or cancelling one leaves the table Occupied while another note of it is open,
		# //// and only the last one to leave frees it. A table with one note (every table, until a second note is opened) behaves exactly as before.
		another_note_is_open = doc.docstatus != 0 and notes_module.another_note_is_open(doc.restaurant_table, doc.get("name"))
		if doc.docstatus == 0 or another_note_is_open:
			frappe.db.set_value("Restaurant Table", doc.restaurant_table, "status", "Occupied")
		elif doc.docstatus == 1:
			# //// Neoffice — and a bill settled while dishes or drinks are still to serve leaves the table Occupied (the product owner, 08.11.2026: paying emptied a table whose plates had not been delivered);
			# //// it goes to Cleaning when the last one is delivered (paid_orders.release_when_served)
			frappe.db.set_value(
				"Restaurant Table", doc.restaurant_table, "status", paid_orders.status_after_payment(doc.restaurant_table, doc.get("name"))
			)
		elif doc.docstatus == 2:
			frappe.db.set_value("Restaurant Table", doc.restaurant_table, "status", "Empty")
			# The party of the invoice is gone with it, and so is the QR code that served it: not the code of the party now
			# seated at the table, whose order is another's or is yet to come (see the helper)
			expire_codes_of_emptied_tables([doc.restaurant_table], spare_live_codes=True)
	# //// Neoffice — the overview of the space counts the tables with guests and what the tills took: a sale of a till or an order of a table moves both (#2163)
	if doc.get("restaurant_table") or doc.get("is_pos"):
		figures.figures_changed()


@frappe.whitelist()
def get_tables(restaurant=None):
	"""Fetch the restaurant's areas, tables, floor plan stations, and active order summaries.

	The restaurant is the one named, else the till's own. Every row says which restaurant it is of, and each
	table the label of its room (`area_name`) beside the room's name.
	"""
	# //// Neoffice — it is called from the till, tips panel and runner screen, run by desk accounts, so a
	# //// desk account is required, that may read the restaurant whose floor it is: the one rule of the floor, which
	# //// the QR button of a table asks as well (permissions.require_floor_access).
	# Or the kitchen's or the runner's tablet, its own restaurant only (pos_next.restaurant.devices)
	device = devices.screen_device(devices.KITCHEN, devices.RUNNER)
	if device:
		restaurant, _station = devices.cut_to_device(device, restaurant)
	restaurant = restaurant or scope.current_restaurant()
	if not device:
		permissions.require_floor_access(restaurant)
	of_the_restaurant = scope.restaurant_or_filters(restaurant)
	areas = scope.stamp(
		frappe.get_all(
			"Restaurant Area",
			# //// Neoffice — what was taken off the floor plan is not offered any more (asked on 23.12.2026, restaurant/removal.py)
			filters=removal.on_the_plan("Restaurant Area"),
			or_filters=of_the_restaurant,
			fields=[*room_code.area_fields(), "description", "sort_order", "floor_plan_walls", "floor_plan_bg"],
			order_by="sort_order asc, area_name asc",
		),
		restaurant,
	)
	# The short code of each room, typed or made from its name (NeoResto lot 1, task 38b): the chip of a ticket
	for area in areas:
		area["area_code"] = room_code.room_code(area.get("short_code"), area.area_name)
	tables = scope.stamp(
		frappe.get_all(
			"Restaurant Table",
			filters=removal.on_the_plan(),
			or_filters=of_the_restaurant,
			# //// Neoffice — and whether the table is one of direct service (a bar, a counter): the till comes back to it after every ticket (the product owner, 08.11.2026)
			# //// Neoffice — and its last write, which says since when a table waits to be cleaned (« Guests left? », pos_next.restaurant.guests_left)
			fields=["name", "table_name", "area", "capacity", "status", "pos_x", "pos_y", "width", "height", "shape", "modified", *direct_service.fields(), *seat_layouts.fields()],
		),
		restaurant,
	)
	# //// Neoffice — a table that waits to be cleaned for the restaurant's minutes is marked « Guests left? »: Cleaning comes by itself at the last delivery, guests gone or not (the product owner, 08.11.2026)
	guests_left.stamp(tables, guests_left.reminder_minutes(restaurant))
	area_labels = {area.name: area.area_name for area in areas}
	area_codes = {area.name: area.area_code for area in areas}
	for table in tables:
		table["area_name"] = area_labels.get(table.area) or table.area
		table["area_code"] = area_codes.get(table.area) or ""
		# //// Neoffice — where the seats stand around the table: nothing stored, or a site not migrated yet, is « Automatic » (asked on 20.12.2026)
		table["seat_layout"] = seat_layouts.of(table.get("seat_layout"))

	# Fetch stations that should appear on floor plan
	stations = []
	if frappe.db.has_column("Preparation Station", "show_on_floor_plan"):
		stations = scope.stamp(
			frappe.get_all(
				"Preparation Station",
				filters={"is_active": 1, "show_on_floor_plan": 1},
				or_filters=of_the_restaurant,
				# //// Neoffice — `paper_only`: the floor plan draws no chip for a station that works on paper alone (NeoResto lot 1, Daniel, 02.11.2026)
				fields=["name", "station_name", "station_type", "color", "area", "pos_x", "pos_y", "width", "height", *_paper_only_field(), *_screen_opening_fields()],
			),
			restaurant,
		)

	# Fetch active order summaries for occupied tables
	occupied_names = [t.name for t in tables if t.status == "Occupied"]
	order_map = {}
	# The total of an open order is the takings of a table: told to whoever may read the sales invoices, as the day's
	# takings of the restaurant's overview are (restaurant/neoresto.overview_figures), and to no role that reads the floor
	# without them (a restaurant manager, a till manager). The list of tables then says the rest without it.
	tell_totals = frappe.has_permission("Sales Invoice", "read")
	if occupied_names:
		orders = frappe.get_all(
			"Sales Invoice",
			filters={"docstatus": 0, "restaurant_table": ["in", occupied_names]},
			# The total of the open order: the list of tables says it under each table (NeoResto lot 1, task 26)
			# //// Neoffice — and the rank and the name of its note: a table may hold several open orders (NeoResto lot 1, notes)
			fields=["name", "restaurant_table", "owner", "creation", "modified", "kds_status", "grand_total", *notes_module.order_fields()],
			order_by="modified desc"
		)
		# The ticket number of each order (NeoResto lot 1, task 38b): what the floor plan and the list of tables read aloud
		tickets.stamp(orders, restaurant)
		# //// Neoffice — the number of people seated at each table, from the same one read (NeoResto lot 1, covers): the floor plan and the list of tables show it
		covers_module.stamp(orders)
		# //// Neoffice — the number of lines of every open order, in ONE read (it was one count per table)
		lines = notes_module.count_lines(order.name for order in orders)
		# //// Neoffice — a table holds one open order per note (NeoResto lot 1, notes): its tile SUMS them (total, lines, covers) and lists the names of the
		# //// parties for the search. The tile of a table with one note is what it always was. The note opened first says since when and by whom the table is
		# //// seated, the note of the lowest rank says the ticket number the list reads aloud, and the kitchen state is the one that most needs a look.
		by_table = {}
		for order in orders:
			by_table.setdefault(order.restaurant_table, []).append(order)
		# //// Neoffice — what the kitchen's states say of each table, read once for all the open orders: all served, and since when nothing moved, for the
		# //// « cash in? » reminder (the product owner, 08.11.2026; pos_next.restaurant.open_orders)
		cash_in_minutes = open_orders.reminder_minutes(restaurant)
		line_states = open_orders.line_states([order.name for order in orders], covers_module.tip_item_of(restaurant))
		# //// Neoffice — the orders sent and not displayed by any kitchen screen yet, read once for all the open orders (the kitchen's receipt, 15.12.2026)
		unseen = kitchen_receipt.unseen_since_of_orders([order.name for order in orders], restaurant)
		unseen_after = kitchen_receipt.unseen_after(restaurant)
		for tbl, table_orders in by_table.items():
			by_rank = sorted(table_orders, key=lambda order: notes_module.effective_rank(order.get(notes_module.FIELD)))
			first_opened = min(table_orders, key=lambda order: order.creation)
			lowest = by_rank[0]
			# Get user initials from full name
			full_name = frappe.db.get_value("User", first_opened.owner, "full_name") or first_opened.owner
			initials = "".join([p[0].upper() for p in full_name.split() if p][:2])
			seated = [order.covers for order in table_orders if order.covers]
			order_map[tbl] = {
				"item_count": sum(lines.get(order.name, 0) for order in table_orders),
				"opened_at": str(first_opened.creation),
				"opened_by": initials,
				"kds_status": notes_module.kds_status_of_table(order.kds_status for order in table_orders),
				"ticket_no": lowest.ticket_no,
				"ticket_digits": lowest.ticket_digits,
				# //// Neoffice — the people seated at the table (int, None when nobody said how many): the sum of its notes' covers
				"covers": sum(seated) or None,
				# //// Neoffice — how many open notes the table holds and the names of its parties, in rank order (NeoResto lot 1, notes)
				"notes_count": len(table_orders),
				"note_names": [
					order.get(notes_module.NAME_FIELD) for order in by_rank if order.get(notes_module.NAME_FIELD)
				],
				# //// Neoffice — `served`, `idle_minutes` and `to_cash_in`: everything on the table is served, for how long nothing has moved, and whether the table is marked « cash in? »
				**open_orders.summary_of_table(table_orders, line_states, cash_in_minutes),
			}
			# //// Neoffice — since when the oldest line of the table has been sent and displayed by no kitchen screen (None: nothing waits), and after how many
			# //// seconds the till says so: the waiter is told « not received » where he sees the table (the kitchen's receipt, 15.12.2026)
			unseen_since = [unseen[order.name] for order in table_orders if order.name in unseen]
			order_map[tbl]["kitchen_unseen_since"] = min(unseen_since) if unseen_since else None
			order_map[tbl]["kitchen_unseen_after"] = unseen_after
			if tell_totals:
				order_map[tbl]["grand_total"] = sum(flt(order.grand_total) for order in table_orders)

	# //// Neoffice — a table paid with dishes still to serve is Occupied with no open draft: its tile says what is left to serve and it is no orphan (the product owner, 08.11.2026)
	waiting_to_be_served = [name for name in occupied_names if name not in order_map]
	if waiting_to_be_served:
		order_map.update(_tiles_of_paid_tables(waiting_to_be_served, restaurant, tell_totals))

	# Auto-fix orphaned "Occupied" tables with no active draft
	orphaned = [t.name for t in tables if t.status == "Occupied" and t.name not in order_map]
	if orphaned:
		for tname in orphaned:
			frappe.db.set_value("Restaurant Table", tname, "status", "Empty")
		# A table that is emptied holds no QR code, except the one a QR press has just placed (see the helper)
		expire_codes_of_emptied_tables(orphaned, spare_live_codes=True)
		# Refresh table statuses after fix
		for table in tables:
			if table.name in orphaned:
				table["status"] = "Empty"

	for table in tables:
		table["order_summary"] = order_map.get(table.name)

	# Count items waiting to be sent to kitchen per table
	has_item_kds = frappe.db.has_column("Sales Invoice Item", "kds_status")
	if has_item_kds:
		waiting_counts = frappe.db.sql("""
			SELECT si.restaurant_table, COUNT(*) as waiting_count
			FROM `tabSales Invoice Item` sii
			JOIN `tabSales Invoice` si ON sii.parent = si.name
			WHERE si.docstatus = 0
				AND si.restaurant_table IS NOT NULL
				AND sii.kds_status = 'Waiting'
			GROUP BY si.restaurant_table
		""", as_dict=True)
		waiting_map = {r.restaurant_table: r.waiting_count for r in waiting_counts}
		for table in tables:
			table["waiting_items_count"] = waiting_map.get(table["name"], 0)

	_count_qr_lines_to_accept(tables, has_item_kds)

	return {"areas": areas, "tables": tables, "stations": stations}


def _count_qr_lines_to_accept(tables, has_item_kds):
	"""Say on each table how many lines of a guest's QR order wait for the waiter to accept them (`qr_waiting_count`).

	The list of tables puts such a table near the top, « QR · N items to accept » (NeoResto lot 1, task 26). A guest's
	order, where the restaurant has its QR orders approved, puts its lines on hold (`kds_status` Waiting) in a kitchen
	batch of their own (`submit_guest_order`). A line the till holds back is on hold too, but in no batch: the till
	numbers a batch only when it sends lines to the kitchen. And once the till has saved the table, its lines are written
	again without their batches: the waiter opened the table, saw the guest's lines and kept them on hold, they are his.
	"""
	for table in tables:
		table["qr_waiting_count"] = 0
	names = [table["name"] for table in tables]
	if not names or not has_item_kds or not frappe.db.has_column("Sales Invoice Item", "kds_batch"):
		return
	counts = frappe.db.sql(
		"""
		SELECT si.restaurant_table, COUNT(*) AS qr_count
		FROM `tabSales Invoice Item` sii
		JOIN `tabSales Invoice` si ON sii.parent = si.name
		WHERE si.docstatus = 0
			AND si.restaurant_table IN %(tables)s
			AND sii.kds_status = 'Waiting'
			AND IFNULL(sii.kds_batch, 0) > 0
		GROUP BY si.restaurant_table
		""",
		{"tables": tuple(names)},
		as_dict=True,
	)
	by_table = {row.restaurant_table: row.qr_count for row in counts}
	for table in tables:
		table["qr_waiting_count"] = by_table.get(table["name"], 0)


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def update_table_status(table_name: str | None, status):
	"""Update the status of a specific table."""
	# A table's status is the service's: whoever may write a table (a cashier) sets it, from a desk account. It is the
	# right the till is told of (`set_table_status`), so that the till and the server cannot drift apart
	permissions.require_right("set_table_status")

	if not frappe.db.exists("Restaurant Table", table_name):
		frappe.throw(_("Table {0} not found").format(table_name))

	frappe.db.set_value("Restaurant Table", table_name, "status", status)
	# //// Neoffice — the overview of the space counts the tables with guests (#2163)
	figures.figures_changed()

	# Expire guest order tokens when table is set to Empty
	if status == "Empty":
		# //// Neoffice — idem _put_table_back (27.12.2026)
		paid_orders.the_party_has_left([table_name])
		from pos_next.pos_next.doctype.guest_order_token.guest_order_token import GuestOrderToken
		GuestOrderToken.expire_tokens_for_table(table_name)

	frappe.publish_realtime("table_update")
	return {"status": "success"}


# //// Neoffice — added function (no upstream equivalent). The number of people seated at a table, changed from the table's header (NeoResto lot 1, covers). The number lives on the
# //// table's open order (`restaurant_covers`) and is written by the till's save when the order is validated; this is the way to change it on an order that already exists, without
# //// saving the whole cart. POST only, a write of the waiter's till: the rule of `call_next_course` (the order's till, the order's restaurant, the caller's own till), not a tablet's.
@frappe.whitelist(methods=["POST"])
def set_table_covers(invoice, covers):
	"""Set how many people are seated at the table of an open order (0 or nothing: nobody has said), and tell the screens.

	`covers` is a whole number from 0 to 99 (a number or the text of one, the web sends text); 0, nothing or an empty text clears it.
	Answers `{"covers": n}` with the number stored (None when none). The order's own modification time is left alone, as the other
	restaurant fields are: counting the people is no change of the order the kitchen should read as new.

	Refused: whoever may not work at the order's till, a restaurant that is not the caller's (a till of another restaurant, a user kept
	to another restaurant), an invoice that is submitted or sits at no table (a takeaway or a counter sale), and a number that is not a whole
	number from 0 to 99.
	"""
	from pos_next.api.cash_entry import require_document_till

	require_document_till("Sales Invoice", invoice)
	# A body that is not a name (a JSON list or dict would be read by the query as a filter) names no invoice
	if not isinstance(invoice, str):
		frappe.throw(_("Sales Invoice {0} not found").format(invoice), frappe.DoesNotExistError)
	order = frappe.db.get_value("Sales Invoice", invoice, ["name", "docstatus", "restaurant_table"], as_dict=True)
	if not order:
		frappe.throw(_("Sales Invoice {0} not found").format(invoice), frappe.DoesNotExistError)
	if order.docstatus != 0 or not order.restaurant_table:
		frappe.throw(_("Only the open order of a table has people seated"))

	restaurant = scope.restaurant_of_record("Restaurant Table", order.restaurant_table)
	permissions.require_restaurant(restaurant)
	# The caller's own till, when he has one open, is that of this restaurant
	profile = scope.current_profile()
	if profile and scope.current_restaurant(profile) != restaurant:
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	number = covers_module.clean_covers(covers)
	if not covers_module.has_covers_column():
		frappe.throw(_("The number of people cannot be saved yet: this site has to be updated first"))

	# A save of the till locks the lines of the order before it reads the order, and writes it back whole: waiting for that lock means
	# this number is written after the save, not lost under it (the same lock `call_next_course` takes)
	service_families.stored_lines(order.name, lock=True)
	# An Int column is NOT NULL: none is stored as 0 and read back as None (``covers.read`)
	frappe.db.set_value("Sales Invoice", order.name, covers_module.FIELD, number or 0, update_modified=False)
	frappe.db.commit()
	frappe.publish_realtime("kds_update")
	frappe.publish_realtime("table_update")
	return {"covers": number}


# //// Neoffice — added function (no upstream equivalent). The beepers of the caller's restaurant (NeoResto, beepers layer 1): whether it uses them, how many it owns,
# //// and which are in a guest's hand (`taken`, number to order) or free (`free`). What the till's beeper window offers; read only.
@frappe.whitelist()
def get_beepers(pos_profile: str | None = None):
	"""The beepers of the restaurant the caller works for: `{"enabled", "count", "taken": {number: order}, "free": [numbers]}`.

	A restaurant that does not use beepers answers `enabled: False` and nothing else of use (no numbers). Refused: whoever may not see the
	floor of the restaurant (the rule of the floor plan: a visitor, a portal account, a user kept to another restaurant).
	"""
	restaurant = scope.current_restaurant(pos_profile if isinstance(pos_profile, str) else None)
	permissions.require_floor_access(restaurant)
	settings = restaurant_config.get_restaurant_settings(restaurant)
	if not beepers_module.enabled(settings):
		return {"enabled": False, "count": 0, "taken": {}, "free": []}
	held = beepers_module.taken(restaurant)
	return {
		"enabled": True,
		"count": beepers_module.count(settings),
		"taken": {str(number): order for number, order in held.items()},
		"free": beepers_module.free(restaurant, settings),
	}


# //// Neoffice — added function (no upstream equivalent). The beeper handed to the guest of an open order, changed from the header (NeoResto, beepers layer 1). The number lives on the open
# //// order (`restaurant_beeper`) and is written by the till's save when the order is validated; this is the way to change it on an order that exists, without saving the whole cart.
# //// POST only, a write of the waiter's till: the rule of `set_table_covers` (the order's till, the order's restaurant, the caller's own till), but a counter order is an order too.
@frappe.whitelist(methods=["POST"])
def set_order_beeper(invoice, beeper):
	"""Give the open order the number of the beeper handed to the guest (0 or nothing: the beeper came back), and tell the screens.

	`beeper` is a whole number from 0 to 99 (a number or the text of one); 0, nothing or an empty text takes the beeper away.
	Answers `{"beeper": n}` with the number stored (None when none). The order's own modification time is left alone.

	Refused: whoever may not work at the order's till, a restaurant that is not the caller's, an invoice that is submitted, a restaurant
	that uses no beepers, a number the restaurant does not own, and a number another open order of the restaurant holds.
	"""
	from pos_next.api.cash_entry import require_document_till

	require_document_till("Sales Invoice", invoice)
	# A body that is not a name (a JSON list or dict would be read by the query as a filter) names no invoice
	if not isinstance(invoice, str):
		frappe.throw(_("Sales Invoice {0} not found").format(invoice), frappe.DoesNotExistError)
	order = frappe.db.get_value("Sales Invoice", invoice, ["name", "docstatus", "pos_profile"], as_dict=True)
	if not order:
		frappe.throw(_("Sales Invoice {0} not found").format(invoice), frappe.DoesNotExistError)
	if order.docstatus != 0:
		frappe.throw(_("Only an open order has a beeper"))

	restaurant = restaurant_config.restaurant_for_profile(order.pos_profile)
	permissions.require_restaurant(restaurant)
	# The caller's own till, when he has one open, is that of this restaurant
	profile = scope.current_profile()
	if profile and scope.current_restaurant(profile) != restaurant:
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	number = beepers_module.clean(beeper)
	if not beepers_module.has_column():
		frappe.throw(_("The beeper cannot be saved yet: this site has to be updated first"))
	beepers_module.ensure_free(restaurant, number, order.name)

	# A save of the till locks the lines of the order before it reads the order, and writes it back whole: waiting for that lock means
	# this number is written after the save, not lost under it (the same lock `set_table_covers` takes)
	service_families.stored_lines(order.name, lock=True)
	# An Int column is NOT NULL: none is stored as 0 and read back as None (`beepers.read`)
	frappe.db.set_value("Sales Invoice", order.name, beepers_module.FIELD, number or 0, update_modified=False)
	frappe.db.commit()
	frappe.publish_realtime("kds_update")
	frappe.publish_realtime("table_update")
	return {"beeper": number}


# //// Neoffice — added function (no upstream equivalent). The name of the party of a note, changed from the table's header (NeoResto lot 1, notes). A table may hold several open
# //// orders, one per party (.0, .1, .2), and a party may be given a name (« Dupont », « les deux couples ») shown beside its rank and searched on the floor plan. The name lives on the
# //// note's draft (`restaurant_note_name`) and is written by the till's save when the order is validated; this is the way to name or rename a note that already exists, without saving the
# //// whole cart. POST only, a write of the waiter's till: the rule of `set_table_covers`.
@frappe.whitelist(methods=["POST"])
def set_table_note_name(invoice, note_name):
	"""Name the party of an open note of a table (nothing or an empty text clears the name), and tell the screens.

	`note_name` is a text of at most 60 characters (longer is cut, its tags removed, its white space collapsed); nothing, an empty text, or white space alone
	clears it. Answers `{"note_name": <the name stored, None when none>}`. The order's own modification time is left alone: naming a party is no change of the
	order the kitchen should read as new.

	Refused: whoever may not work at the order's till, a restaurant that is not the caller's (a till of another restaurant, a user kept to another restaurant),
	an invoice that is submitted or sits at no table (a takeaway or a counter sale: only an open note has a party), and a name that is not a text.
	"""
	from pos_next.api.cash_entry import require_document_till

	require_document_till("Sales Invoice", invoice)
	# A body that is not a name (a JSON list or dict would be read by the query as a filter) names no invoice
	if not isinstance(invoice, str):
		frappe.throw(_("Sales Invoice {0} not found").format(invoice), frappe.DoesNotExistError)
	order = frappe.db.get_value("Sales Invoice", invoice, ["name", "docstatus", "restaurant_table"], as_dict=True)
	if not order:
		frappe.throw(_("Sales Invoice {0} not found").format(invoice), frappe.DoesNotExistError)
	if order.docstatus != 0 or not order.restaurant_table:
		frappe.throw(_("Only the open order of a table has a party to name"))

	restaurant = scope.restaurant_of_record("Restaurant Table", order.restaurant_table)
	permissions.require_restaurant(restaurant)
	# The caller's own till, when he has one open, is that of this restaurant
	profile = scope.current_profile()
	if profile and scope.current_restaurant(profile) != restaurant:
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	name = notes_module.clean_name(note_name)
	if not notes_module.has_columns():
		frappe.throw(_("The name of the party cannot be saved yet: this site has to be updated first"))

	# A save of the till locks the lines of the order before it reads the order, and writes it back whole: waiting for that lock means
	# this name is written after the save, not lost under it (the same lock `set_table_covers` takes)
	service_families.stored_lines(order.name, lock=True)
	# An empty name is stored '' and read back as None
	frappe.db.set_value("Sales Invoice", order.name, notes_module.NAME_FIELD, name or "", update_modified=False)
	frappe.db.commit()
	frappe.publish_realtime("kds_update")
	frappe.publish_realtime("table_update")
	return {"note_name": name}


# //// Neoffice — added function (no upstream equivalent). Paying a part of a table's ticket (NeoResto lot 1, asked on 20.12.2026): the lines the waiter ticked move to a note of their own
# //// (or back to the one they came from), dishes already sent to the kitchen included, which the till's save never moves. POST only, a write of the waiter's till: the rule of
# //// `set_table_note_name`. The work is pos_next.restaurant.note_split.
@frappe.whitelist(methods=["POST"])
def move_lines_to_note(invoice, picks, to_note=None):
	"""Move lines of a table's open note to another note of the table, the kitchen's state of each going with it.

	`picks` is a list of `{"pos": position of the line on the ticket (from 1), "item_code": its item, "qty": how many units}`; `to_note` is the rank of
	the open note they join, nothing for a new one. Answers `{"invoice", "note", "from_note", "deleted"}` (see `note_split.move_lines`).

	Refused: whoever may not work at the order's till, a restaurant that is not the caller's, an invoice that is submitted, sits at no table or already holds
	a payment, a ticket that no longer matches the lines asked for, a ticket with a discount on the whole, and a move of everything to a new note.
	"""
	from pos_next.api.cash_entry import require_document_till
	from pos_next.restaurant import note_split

	require_document_till("Sales Invoice", invoice)
	# A body that is not a name (a JSON list or dict would be read by the query as a filter) names no invoice
	if not isinstance(invoice, str):
		frappe.throw(_("Sales Invoice {0} not found").format(invoice), frappe.DoesNotExistError)
	order = frappe.db.get_value("Sales Invoice", invoice, ["name", "docstatus", "restaurant_table"], as_dict=True)
	if not order:
		frappe.throw(_("Sales Invoice {0} not found").format(invoice), frappe.DoesNotExistError)
	if order.docstatus != 0 or not order.restaurant_table:
		frappe.throw(_("Only the open order of a table can be cut"))

	restaurant = scope.restaurant_of_record("Restaurant Table", order.restaurant_table)
	permissions.require_restaurant(restaurant)
	# The caller's own till, when he has one open, is that of this restaurant
	profile = scope.current_profile()
	if profile and scope.current_restaurant(profile) != restaurant:
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	result = note_split.move_lines(order.name, picks, to_note)
	frappe.db.commit()
	frappe.publish_realtime("kds_update")
	frappe.publish_realtime("table_update")
	return result


@frappe.whitelist()
def get_table_payment_summary(table_name: str):
	"""Get payment summary for a Paid/Cleaning table (for the server dialog)."""
	# //// Neoffice — its caller is the till (POSSale), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	# //// Neoffice — `change_amount` too: what was handed back is not what the restaurant collected (neoffice-maintenance#2163)
	# //// Neoffice — and the rank and the name of the note the summary is of: a table holds one order per note, and the dialog says which was paid (NeoResto lot 1, notes)
	invoice_fields = ["name", "grand_total", "paid_amount", "change_amount", "creation", *notes_module.order_fields()]
	# Priority 1: draft invoice linked directly to the table
	invoice = frappe.get_all(
		"Sales Invoice",
		filters={"docstatus": ("in", (0, 1)), "restaurant_table": table_name},
		fields=invoice_fields,
		order_by="creation desc",
		limit=1,
	)
	# Priority 2: invoice from guest token (table link on invoice may be NULL)
	if not invoice:
		token_invoice = frappe.db.get_value(
			"Guest Order Token",
			{"table": table_name, "status": ("in", ("Active", "Expired"))},
			"invoice",
			order_by="creation desc",
		)
		if token_invoice and frappe.db.exists("Sales Invoice", token_invoice):
			invoice = [frappe.db.get_value("Sales Invoice", token_invoice, invoice_fields, as_dict=True)]
	if not invoice:
		return {
			"invoice": None,
			"payments": [],
			"items": [],
			"grand_total": 0,
			"paid_amount": 0,
			"change_amount": 0,
			"collected_amount": 0,
			# //// Neoffice — the table has no order, so no note (NeoResto lot 1, notes)
			"note": 1,
			"note_name": None,
		}

	inv = invoice[0]
	payments = frappe.get_all(
		"Sales Invoice Payment",
		filters={"parent": inv.name},
		fields=["mode_of_payment", "amount", "creation"],
		order_by="idx asc",
	)
	items = frappe.get_all(
		"Sales Invoice Item",
		filters={"parent": inv.name},
		# //// Neoffice — the item code, to tell the tip's line from the dishes (below); and where the kitchen stands on the line, so that the table of a bill paid before the plates are out
		# //// shows what is still to come and what is on the table (the product owner, 08.11.2026: « on doit voir la table, ce qui est en cours »)
		fields=[
			"item_code",
			"item_name",
			"qty",
			"amount",
			*(["kds_status"] if frappe.db.has_column("Sales Invoice Item", "kds_status") else []),
			# the station, to leave out the state of a line of a station that works on paper alone (nobody marks it on a screen)
			*(["preparation_station"] if frappe.db.has_column("Sales Invoice Item", "preparation_station") else []),
		],
	)
	tips = frappe.get_all(
		"Restaurant Tip",
		filters={"sales_invoice": inv.name},
		fields=["amount", "payment_method"],
	)
	tip_total = sum(flt(t.amount) for t in tips)

	# //// Neoffice — what the dialog adds up must be what the drawer holds (neoffice-maintenance#2163: paid 100 for 88, the
	# //// dialog said « Total collected CHF 100.00 » with 12 handed back). The invoice's `paid_amount` is what was TENDERED:
	# //// the change is taken off it, and the tip is already in it (the till and the guest's payment both charge it, on the
	# //// tip's line where the restaurant has a tip item), so it is not added a second time. The tip's line is no dish of the
	# //// order: it leaves the list and the order's total, and shows as the tip (as get_table_order shows a table).
	tip_item_code = restaurant_config.get_restaurant_settings().get("tip_item")
	tip_line = sum(flt(item.amount) for item in items if tip_item_code and item.item_code == tip_item_code)
	items = [item for item in items if not (tip_item_code and item.item_code == tip_item_code)]

	return {
		"invoice": inv.name,
		"grand_total": flt(inv.grand_total) - tip_line,
		"paid_amount": flt(inv.paid_amount),
		"change_amount": flt(inv.change_amount),
		"collected_amount": flt(inv.paid_amount) - flt(inv.change_amount),
		"payments": payments,
		"items": items,
		"tip_total": tip_total,
		"payment_count": len(payments),
		# //// Neoffice — the note this summary is of: the dialog of a table with several notes says which party paid (NeoResto lot 1, notes)
		"note": notes_module.effective_rank(inv.get(notes_module.FIELD)),
		"note_name": inv.get(notes_module.NAME_FIELD) or None,
	}


# //// Neoffice — added function (no upstream equivalent). The tile of a table whose bill is paid and whose dishes are not all delivered (the product owner, 08.11.2026).
def _tiles_of_paid_tables(tables, restaurant, tell_totals):
	"""`{table: summary}` for Occupied tables with no open draft that still have paid dishes to serve, in the shape of an open order's summary.

	`item_count` is the number of lines still to serve, and `paid` tells the till the bill is settled: the tile says so and a tap opens the table's
	payment instead of a new order. Nothing when no table has a dish left.
	"""
	left = paid_orders.lines_to_serve_by_order(tables)
	if not left:
		return {}
	orders = frappe.get_all(
		"Sales Invoice",
		filters={"name": ["in", list(left)]},
		fields=["name", "restaurant_table", "owner", "creation", "kds_status", "grand_total", *notes_module.order_fields()],
		order_by="creation asc",
	)
	tickets.stamp(orders, restaurant)
	covers_module.stamp(orders)
	by_table = {}
	for order in orders:
		by_table.setdefault(order.restaurant_table, []).append(order)
	tiles = {}
	for table, table_orders in by_table.items():
		first = table_orders[0]
		full_name = frappe.db.get_value("User", first.owner, "full_name") or first.owner
		seated = [order.covers for order in table_orders if order.covers]
		tiles[table] = {
			"item_count": sum(left.get(order.name, 0) for order in table_orders),
			"opened_at": str(first.creation),
			"opened_by": "".join([part[0].upper() for part in full_name.split() if part][:2]),
			"kds_status": notes_module.kds_status_of_table(order.kds_status for order in table_orders),
			"ticket_no": first.ticket_no,
			"ticket_digits": first.ticket_digits,
			"covers": sum(seated) or None,
			"notes_count": 0,
			"note_names": [],
			"paid": True,
		}
		if tell_totals:
			tiles[table]["grand_total"] = sum(flt(order.grand_total) for order in table_orders)
	return tiles


@frappe.whitelist()
# //// Neoffice — added function (no upstream equivalent). The open orders of the restaurant, for the closing of a shift (the product owner, 08.11.2026: « quand on clôture le
# //// restaurant, toutes les tables doivent être fermées »). A name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_open_orders(pos_profile: str | None = None, restaurant: str | None = None):
	"""The restaurant's open orders (table drafts and takeaway orders), oldest first, each with what it holds and since when it has not moved.

	The closing of a shift shows them: a table left open at closing is a guest still there, a table the waiter forgot, or a guest gone without paying. Each answer
	carries its total, the money already posted on it (`holds_money`), whether a dish was delivered (`consumed`: a debt to settle, never one to delete), whether
	everything is `served`, and the minutes since it last moved. Nothing is changed by the call.
	"""
	from pos_next.api.cash_entry import require_till_user

	require_till_user(pos_profile)
	if not isinstance(restaurant, str | None):
		frappe.throw(_("Restaurant not found"))
	restaurant = restaurant or scope.current_restaurant(pos_profile)
	permissions.require_not_kept_out(restaurant)

	takeaway = ["is_takeaway"] if frappe.db.has_column("Sales Invoice", "is_takeaway") else []
	rows = frappe.get_all(
		"Sales Invoice",
		filters={"docstatus": 0},
		or_filters=[["restaurant_table", "is", "set"], *([["is_takeaway", "=", 1]] if takeaway else [])],
		fields=[
			"name",
			"restaurant_table",
			"owner",
			"creation",
			"modified",
			"grand_total",
			"paid_amount",
			"pos_profile",
			*takeaway,
			*notes_module.order_fields(),
		],
		limit_page_length=0,
	)
	rows = scope.keep_orders_of(rows, restaurant)
	# //// Neoffice — the total it is settled at, the offers of the house taken off (settlement.open_order; 26.12.2026)
	from pos_next.restaurant import settlement

	settlement.say_what_they_cost(rows, restaurant)
	table_names = {row.restaurant_table for row in rows if row.restaurant_table}
	labels = {}
	if table_names:
		labels = dict(
			frappe.get_all("Restaurant Table", filters={"name": ["in", list(table_names)]}, fields=["name", "table_name"], as_list=True)
		)
	owners = {}
	for user in {row.owner for row in rows}:
		owners[user] = frappe.db.get_value("User", user, "full_name") or user
	count_by_table = {}
	for row in rows:
		if row.restaurant_table:
			count_by_table[row.restaurant_table] = count_by_table.get(row.restaurant_table, 0) + 1
	for row in rows:
		table = row.restaurant_table
		row["owner_name"] = owners.get(row.owner)
		if table:
			row["table_label"] = notes_module.table_label(
				labels.get(table) or table,
				row.get(notes_module.FIELD),
				row.get(notes_module.NAME_FIELD),
				count_by_table.get(table),
			)
		else:
			row["table_label"] = _("Takeaway")
	answers = open_orders.open_orders(rows, covers_module.tip_item_of(restaurant), user=frappe.session.user)
	# //// Neoffice — what the caller may do with each order when the service closes (settlement.settle), read once for the whole list
	pos_profile = pos_profile or scope.current_profile()
	caps = settlement.capabilities(pos_profile, restaurant)
	for answer in answers:
		answer["issues"] = settlement.issues_for(
			{"paid_amount": answer["paid_amount"]}, {"consumed": answer["consumed"]}, pos_profile, restaurant, caps
		)
	return {"orders": answers}


@frappe.whitelist(methods=["POST"])
# //// Neoffice — added function (no upstream equivalent). Settle an open order when the service closes (the product owner, 08.11.2026): cashed late, on a
# //// customer's tab, offered, written off as a customer's loss, or cancelled. See pos_next.restaurant.settlement. A name is a text: a list from a JSON body
# //// would be read as a filter (maintenance#2296).
def settle_open_order(
	invoice: str | None,
	issue: str | None,
	reason: str | None = None,
	customer: str | None = None,
	complaint_filed: int | str | None = 0,
	authorization_token: str | None = None,
):
	"""Settle one open order of the restaurant with one of five issues; answers the issue, the submitted invoice and the journal row."""
	from pos_next.api.cash_entry import require_document_till
	from pos_next.restaurant import settlement

	require_document_till("Sales Invoice", invoice)
	return settlement.settle(invoice, issue, reason, customer, complaint_filed, authorization_token)


@frappe.whitelist()
# //// Neoffice — added function (no upstream equivalent). What closing the service of the restaurant would meet (the product owner, 08.11.2026: « quand on clôture le restaurant,
# //// toutes les tables sont fermées »): the open orders with their stage, and what the closing would do by itself. Reads, changes nothing. A name is a text: a list from a JSON
# //// body would be read as a filter (maintenance#2296).
def get_service_closing(pos_profile: str | None = None, restaurant: str | None = None):
	"""The open orders the service meets when it closes, each with its stage, and what the closing does by itself (empty tables removed, tables freed, dishes delivered)."""
	from pos_next.api.cash_entry import require_till_user
	from pos_next.restaurant import service_closing

	# Closing the restaurant is the floor's manager's, at a till of the restaurant (`service_closing.require_closer` asks it again)
	require_till_user(pos_profile)
	permissions.require_right("manage_floor")
	return service_closing.survey(pos_profile, restaurant)


@frappe.whitelist(methods=["POST"])
# //// Neoffice — added function (no upstream equivalent). Close the service of the restaurant (the product owner, 08.11.2026): « is the room empty? », then nothing left open. See
# //// pos_next.restaurant.service_closing. POST only, a write that commits. A name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def close_service(pos_profile: str | None = None, restaurant: str | None = None, room_empty: int | str | None = 0):
	"""Close the service of the restaurant: refused unless the room is empty and every order but the empty tables has been settled."""
	from pos_next.api.cash_entry import require_till_user
	from pos_next.restaurant import service_closing

	# Closing the restaurant is the floor's manager's, at a till of the restaurant (`service_closing.require_closer` asks it again)
	require_till_user(pos_profile)
	permissions.require_right("manage_floor")
	return service_closing.close(pos_profile, restaurant, room_empty)


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def mark_table_available(table_name: str | None):
	"""Mark a Cleaning table as Empty and expire its guest tokens."""
	permissions.require_right("set_table_status")

	if not frappe.db.exists("Restaurant Table", table_name):
		frappe.throw(_("Table {0} not found").format(table_name))

	current_status = frappe.db.get_value("Restaurant Table", table_name, "status")
	# //// Neoffice — a paid table kept Occupied for dishes still to serve may be freed by hand (the party left before the last plate): it holds no open note
	kept_for_dishes = current_status == "Occupied" and not notes_module.another_note_is_open(table_name)
	if current_status not in ("Cleaning", "Paid") and not kept_for_dishes:
		# The table is named to the waiter by its label, never by its name
		label = frappe.db.get_value("Restaurant Table", table_name, "table_name") or table_name
		frappe.throw(_("Table {0} is not in Paid or Cleaning status").format(label))

	_put_table_back(table_name)

	frappe.publish_realtime("table_update")
	return {"status": "success"}


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def keep_table_for_guests(table_name: str | None):
	"""The guests of a table to clean have not left: it stays in Cleaning and the « Guests left? » question starts its wait again (the product owner, 08.11.2026)."""
	permissions.require_right("set_table_status")

	if not frappe.db.exists("Restaurant Table", table_name):
		frappe.throw(_("Table {0} not found").format(table_name))

	guests_left.keep_seated(table_name)

	frappe.publish_realtime("table_update")
	return {"status": "success"}


# //// Neoffice — added function (no upstream equivalent). An order moves to another table (asked on 20.12.2026: « ils se déplacent sur une autre table […] ça devient un deuxième
# //// ticket sur la table […] tu dois aviser la cuisine »): the draft takes the new table, as the first note of a free table or the next note (« T7.1 ») of a table that holds
# //// one, never merged. The table left is freed when it holds no other open note, the table reached is seated, the codes of the guests follow the order, and the kitchen's
# //// cards and the floor plan are told. What is refused: whoever may not work at the order's till, an order that is paid or sits at no table, a table of another restaurant,
# //// the table it is on, and a table that is being cleaned.
@frappe.whitelist(methods=["POST"])
def move_order_to_table(invoice: str | None, table: str | None):
	"""Move the open order of a table to another table of the same restaurant. Answers `{"invoice", "table", "note", "label"}`."""
	from pos_next.api.cash_entry import require_document_till

	if not isinstance(invoice, str) or not isinstance(table, str):
		frappe.throw(_("Choose the order and the table it moves to"))
	require_document_till("Sales Invoice", invoice)
	order = frappe.db.get_value("Sales Invoice", invoice, ["name", "docstatus", "restaurant_table"], as_dict=True)
	if not order:
		frappe.throw(_("Sales Invoice {0} not found").format(invoice), frappe.DoesNotExistError)
	if order.docstatus != 0 or not order.restaurant_table:
		frappe.throw(_("Only the open order of a table can move to another table"))
	# //// Neoffice — nor to a table that left the floor plan, which another till may still show (23.12.2026)
	if not removal.is_on_the_plan("Restaurant Table", table):
		frappe.throw(_("Table {0} not found").format(table), frappe.DoesNotExistError)
	if table == order.restaurant_table:
		frappe.throw(_("The order is already at this table"))

	restaurant = scope.restaurant_of_record("Restaurant Table", order.restaurant_table)
	permissions.require_restaurant(restaurant)
	profile = scope.current_profile()
	if profile and scope.current_restaurant(profile) != restaurant:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	if scope.restaurant_of_record("Restaurant Table", table) != restaurant:
		frappe.throw(_("This table belongs to another restaurant"), frappe.PermissionError)

	# Both tables are locked in a fixed order: two moves that cross each other wait for one another instead of deadlocking
	for name in sorted({order.restaurant_table, table}):
		notes_module.lock_table(name)
	status = frappe.db.get_value("Restaurant Table", table, "status")
	if status in ("Cleaning", "Paid") and not notes_module.another_note_is_open(table):
		frappe.throw(_("Table {0} is being cleaned").format(frappe.db.get_value("Restaurant Table", table, "table_name") or table))

	source = order.restaurant_table
	rank = None
	if notes_module.has_columns():
		taken = [rank for _name, rank in notes_module.ranks_of_open_notes([table]).get(table, [])]
		rank = notes_module.next_free_rank(taken)
		if rank is None:
			frappe.throw(_("This table already holds the most groups it can"))
	values = {"restaurant_table": table}
	if rank is not None:
		values[notes_module.FIELD] = rank
	# The order's own modification time is left alone: the kitchen reads the move from the table, not as an order changed
	frappe.db.set_value("Sales Invoice", order.name, values, update_modified=False)
	# A guest who orders from the QR code of this order keeps ordering on it from the new table
	for code in frappe.get_all("Guest Order Token", filters={"invoice": order.name, "status": "Active"}, pluck="name"):
		frappe.db.set_value("Guest Order Token", code, "table", table, update_modified=False)

	frappe.db.set_value("Restaurant Table", table, "status", "Occupied")
	if not notes_module.another_note_is_open(source):
		_put_table_back(source)
	figures.figures_changed()
	frappe.db.commit()
	frappe.publish_realtime("kds_update")
	frappe.publish_realtime("table_update")
	party = frappe.db.get_value("Sales Invoice", order.name, notes_module.NAME_FIELD) if notes_module.has_columns() else None
	label = notes_module.table_label(
		frappe.db.get_value("Restaurant Table", table, "table_name") or table,
		rank,
		party,
		len(notes_module.ranks_of_open_notes([table]).get(table, [])),
	)
	return {"invoice": order.name, "table": table, "note": rank, "label": label}


def _put_table_back(table_name):
	"""Put a table that has been cleaned back to Empty, ready for the next guests.

	What the floor plan does for one table (`mark_table_available`) and for a whole room (`free_cleaning_tables`): the
	status goes back to Empty, the guest order tokens of the table expire, and the draft invoices that still name it are
	unlinked so that the next order starts fresh. Whoever calls it has checked who may, and tells the other tills.
	"""
	# //// Neoffice — a table that holds an open note is not empty (NeoResto lot 1, notes): a party may have been seated since the table was marked for cleaning (or a note was
	# //// opened as the last one was paid), and unlinking its order below would make it vanish from the floor with its dishes at the kitchen. It is put back to Occupied instead.
	if notes_module.another_note_is_open(table_name):
		frappe.db.set_value("Restaurant Table", table_name, "status", "Occupied")
		return False

	frappe.db.set_value("Restaurant Table", table_name, "status", "Empty")
	# //// Neoffice — what the party before left unticked keeps the table no more (27.12.2026)
	paid_orders.the_party_has_left([table_name])
	# //// Neoffice — the overview of the space counts the tables with guests (#2163)
	figures.figures_changed()

	# Expire guest order tokens
	from pos_next.pos_next.doctype.guest_order_token.guest_order_token import GuestOrderToken
	GuestOrderToken.expire_tokens_for_table(table_name)

	# Unlink draft invoices from this table so next order starts fresh
	draft_invoices = frappe.get_all(
		"Sales Invoice",
		filters={"docstatus": 0, "restaurant_table": table_name},
		pluck="name",
	)
	for inv_name in draft_invoices:
		frappe.db.set_value("Sales Invoice", inv_name, "restaurant_table", None, update_modified=False)
	return True


# //// Neoffice — added function (no upstream equivalent). A table's order cancelled as a whole (NeoResto lot 1, Daniel, 03.11.2026): the waiter took off the LAST dish
# //// that had left for the kitchen and answered « Back »'s question with « cancel », and an invoice with no line cannot be saved, so there is no order left to tell the kitchen
# //// by. The draft is deleted instead, which tells the kitchen's printers on its own (the void hook, `kitchen_events.void_on_trash`: the dishes it had are cancelled on paper), and the
# //// table is free again unless another order still names it. What is refused: a sale already submitted, an order that holds money (a guest paid from his phone: the money is on the
# //// order, deleting it here would lose it), and an invoice that is no restaurant order (this is no way to delete any draft of the site).
@frappe.whitelist(methods=["POST"])
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def cancel_table_order(invoice: str | None):
	"""Cancel a table's (or a takeaway's) draft order as a whole: delete it, tell the kitchen, free the table."""
	from pos_next.api.cash_entry import require_document_till

	require_document_till("Sales Invoice", invoice)
	if not isinstance(invoice, str) or not frappe.db.exists("Sales Invoice", invoice):
		frappe.throw(_("Invoice {0} does not exist").format(invoice))

	takeaway = ["is_takeaway"] if frappe.db.has_column("Sales Invoice", "is_takeaway") else []
	order = frappe.db.get_value(
		"Sales Invoice",
		invoice,
		["docstatus", "restaurant_table", "paid_amount", "pos_profile", *takeaway],
		as_dict=True,
	)
	if order.docstatus != 0:
		frappe.throw(_("Cannot delete submitted invoice {0}").format(invoice))
	if not (order.restaurant_table or cint(order.get("is_takeaway"))):
		frappe.throw(_("Invoice {0} is not a restaurant order").format(invoice))
	# //// Neoffice — the order's restaurant, as `set_table_covers` and `call_next_course` ask it: the till's
	# //// gate reads the POS Profile alone, and the delete below runs with permissions off, so a waiter kept
	# //// to one restaurant deleted another's open order (maintenance#2296). A takeaway order is the
	# //// restaurant's of the till that took it.
	permissions.require_restaurant(
		scope.restaurant_of_record("Restaurant Table", order.restaurant_table)
		if order.restaurant_table
		else scope.current_restaurant(order.pos_profile)
	)
	if flt(order.paid_amount) > 0:
		frappe.throw(_("This order already holds a payment: it cannot be cancelled here"))

	# The till's own checks are made above: the deletion is the till's to make, whatever the waiter's right on the doctype
	frappe.delete_doc("Sales Invoice", invoice, force=1, ignore_permissions=True)
	table = order.restaurant_table
	if table and not frappe.db.exists("Sales Invoice", {"docstatus": 0, "restaurant_table": table}):
		_put_table_back(table)

	frappe.db.commit()
	frappe.publish_realtime("kds_update")
	frappe.publish_realtime("table_update")
	return {"status": "success"}


@frappe.whitelist()
def free_cleaning_tables(area, restaurant=None):
	"""Free every table of a room that is being cleaned: Cleaning goes back to Empty, in one call for the whole room.

	The « Free the tables being cleaned » item of the floor plan's menu (product owner, 30.10.2026): once the room has been
	cleaned the waiter frees its tables at once, without opening each of them and without a confirmation. Each table is put
	back as `mark_table_available` puts one back; the room's other tables, and every table of another room, are left as they
	are. Answers how many tables were freed and which, so that the till shows them free without asking again.

	The room must be one of the restaurant named, else of the till's own: a room of another restaurant is refused.
	"""
	# The rule of a table's own status change (`update_table_status`, `mark_table_available`), and the right the till shows
	# this item by: whoever may set the status of a table, a cashier included, from a desk account
	permissions.require_right("set_table_status")

	restaurant = restaurant or scope.current_restaurant()
	permissions.require_restaurant(restaurant)
	# A room is named by its name: anything else (a dict from a JSON body, which frappe.db.exists would read as filters)
	# is no room
	# //// Neoffice — the type is checked on a statement of its own, so that the check of the web methods sees the filter is a name (NeoResto lot 1, notes); the answer is the same
	if not isinstance(area, str):
		frappe.throw(_("Area not found"))
	if not area or not frappe.db.exists("Restaurant Area", area):
		frappe.throw(_("Area not found"))
	if scope.restaurant_of_record("Restaurant Area", area) != restaurant:
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	freed = []
	for table_name in frappe.get_all(
		"Restaurant Table",
		filters={"area": area, "status": "Cleaning"},
		pluck="name",
		order_by="table_name asc",
	):
		# Another till may have seated the table since it was listed: it is freed only if it is still being cleaned
		if frappe.db.get_value("Restaurant Table", table_name, "status", for_update=True) != "Cleaning":
			continue
		# //// Neoffice — a table that holds an open note was seated again: it is not freed (see _put_table_back)
		if _put_table_back(table_name):
			freed.append(table_name)

	if freed:
		frappe.publish_realtime("table_update")
	return {"status": "success", "freed": len(freed), "tables": freed}


# //// Neoffice — POST only: a write that commits, and a GET is not checked against CSRF, so a link followed
# //// from another site wrote with the session of whoever opened it. The till posts (frappe-ui's `call` and
# //// `createResource`) (maintenance#2296).
@frappe.whitelist(methods=["POST"])
def reset_all_tables(restaurant=None):
	"""Reset the restaurant's occupied tables to Empty, clear their draft invoices and expire their QR codes.

	The restaurant is the one named, else the till's own; the other restaurants' tables and orders stay as they are.
	"""
	# It empties the whole floor and unlinks its orders: the floor plan's right, more than a table's status
	permissions.require_right("manage_floor")
	permissions.require("Restaurant Table", "write")

	restaurant = restaurant or scope.current_restaurant()
	tables = frappe.get_all("Restaurant Table", or_filters=scope.restaurant_or_filters(restaurant), pluck="name")
	if tables:
		# Clear restaurant_table and kds_status on the draft invoices linked to the restaurant's tables
		frappe.db.sql("""
			UPDATE `tabSales Invoice`
			SET restaurant_table = NULL, kds_status = NULL
			WHERE docstatus = 0 AND restaurant_table IN %(tables)s
		""", {"tables": tuple(tables)})

		# Reset the restaurant's occupied tables to Empty
		frappe.db.sql(
			"UPDATE `tabRestaurant Table` SET status='Empty' WHERE status='Occupied' AND name IN %(tables)s",
			{"tables": tuple(tables)},
		)
		# The floor is wiped: no table that is Empty now holds a QR code, those of the service that is over included
		emptied = frappe.get_all("Restaurant Table", filters={"name": ["in", tables], "status": "Empty"}, pluck="name")
		expire_codes_of_emptied_tables(emptied)
		# //// Neoffice — nor waits for a dish of a party that is gone (27.12.2026)
		paid_orders.the_party_has_left(emptied)
	frappe.db.commit()
	frappe.publish_realtime("kds_update")
	frappe.publish_realtime("table_update")
	return {"status": "success"}

# The statuses a dish goes through, in the order it goes through them
_KDS_RANK = {"Pending": 0, "Preparing": 1, "Ready": 2, "Delivered": 3}


# A dish sent to the kitchen and not delivered yet: the dishes the status of an order is about
_KDS_LIVE = ("Pending", "Preparing", "Ready")


def _order_status_of(dish_statuses, uncalled=None):
	"""The status an order shows when its dishes are at these statuses: the rule of the kitchen screen.

	It is the rule of `kitchenStatusOf` (POS/src/utils/kitchenBands.js), written once more on the server so that the status the
	order is given and the one the screen works out can never disagree; both are tested against one table of examples
	(pos_next/tests/kitchen_status_cases.json). Only the dishes that are at the kitchen and not delivered count (Pending,
	Preparing, Ready): a dish held back (Waiting) is not on the ticket to cook and keeps nobody waiting, and a delivered dish is
	finished business.

	- Pending: none of those dishes is begun (a second round, whose first dishes are delivered and whose new dishes are only
	  sent, is Pending)
	- Preparing: one is Preparing or Ready, and not all of them are Ready
	- Ready: every one of them is Ready
	- Delivered: none is left and one was delivered (a dish with no status says nothing)
	- Pending for what says nothing at all: no dish, or dishes with no status

	`uncalled` (one flag per dish, in the same order) marks the dishes that left AHEAD of their course and are not called yet (the service
	rhythm, NeoResto lot 1): they are at the kitchen, which may start and finish them, but they are not what the order is waiting for. While
	some other dish is live the order follows the others alone; when only such dishes are live it is Pending until one is begun and Preparing
	after that, never Ready: nothing waits at the pass for a course nobody called.
	"""
	statuses = [status or "" for status in dish_statuses]
	live = [status for status in statuses if status in _KDS_LIVE]
	if uncalled and any(uncalled):
		called = [
			status
			for status, ahead in zip(statuses, uncalled, strict=False)
			if status in _KDS_LIVE and not ahead
		]
		if called:
			live = called
		elif live:
			return "Preparing" if any(status in ("Preparing", "Ready") for status in live) else "Pending"
	if not live:
		return "Delivered" if "Delivered" in statuses else "Pending"
	if not any(status in ("Preparing", "Ready") for status in live):
		return "Pending"
	return "Ready" if all(status == "Ready" for status in live) else "Preparing"


# //// Neoffice — added function (no upstream equivalent). A delivery must never fail because the table could not be released: it is logged.
def _release_the_table_when_served(invoice_name):
	try:
		paid_orders.release_when_served(invoice_name)
	except Exception:
		frappe.log_error("Releasing a served table failed", f"order={invoice_name}: {frappe.get_traceback()}")


def _follow_the_dishes(invoice_name):
	"""Give the order the status ALL its dishes give it, whichever way a dish just moved (forward, or back by an undo).

	The order used to be raised to Ready when every dish was, and never lowered: a delivery taken back left the order
	Delivered, which the kitchen screen reads first, so the ticket stayed gone. The write keeps the order's `modified`, the
	time its ticket counts from: a dish that moves is no new action on the whole ticket, as it was not before.
	"""
	# //// Neoffice — the dishes sent ahead and not called yet do not make the order Ready (see `_order_status_of`)
	ahead_fields = _ahead_fields()
	# //// Neoffice — as they are now: a plain read answers as they were when the request began, and two stations that say « ready » at the same moment each saw the
	# //// other's dish still at the stove, so that the order never became ready, nor served (25.12.2026)
	dishes = _dishes_to_move(invoice_name)
	status = _order_status_of(
		[dish.kds_status for dish in dishes],
		[_is_uncalled(dish) for dish in dishes] if ahead_fields else None,
	)
	if frappe.db.get_value("Sales Invoice", invoice_name, "kds_status", for_update=True) != status:
		frappe.db.set_value("Sales Invoice", invoice_name, "kds_status", status, update_modified=False)
	# //// Neoffice — the last dish of a paid table delivered: the table goes to Cleaning (it was kept Occupied for it)
	_release_the_table_when_served(invoice_name)


# A quantity of a dish counts to this many decimals: a line can be 1.5 kg
_QTY_PRECISION = 3


def _units_at_the_pass(status, qty, ready_qty, delivered_qty):
	"""How many units of a line wait AT THE PASS: the units the runner carries (kitchen test of 01.11, a line marked ready in part).

	A line of six dishes can be marked ready for four. It carries two cumulative counters, `kds_ready_qty` (units cooked so far)
	and `kds_delivered_qty` (units delivered so far), and this rule says how many units wait at the pass. It is the rule of
	`unitsAtThePass` (POS/src/utils/kitchenRunner.js), written once more on the server so that what the runner is told to carry
	and what the kitchen's screen counts as sent can never disagree; both are tested against one table of examples
	(pos_next/tests/kitchen_pass_cases.json).

	- Delivered: none
	- Ready: the quantity, less what was delivered (a line saved before the counters existed has them at 0: all of it waits)
	- Pending or Preparing, a line cooked in part: what was cooked, less what was delivered
	- no status, Waiting, a status the kitchen does not know: none
	Never below 0, never above the line's quantity.
	"""
	qty = flt(qty, _QTY_PRECISION)
	delivered = min(flt(delivered_qty, _QTY_PRECISION), qty)
	if status == "Ready":
		units = qty - delivered
	elif status in ("Pending", "Preparing"):
		units = min(flt(ready_qty, _QTY_PRECISION), qty) - delivered
	else:
		units = 0
	return max(0.0, flt(units, _QTY_PRECISION))


def _units_left_to_cook(status, qty, ready_qty):
	"""How many units of a line the kitchen still has to cook: what was not cooked, for a line that is at the stove."""
	if status not in ("Pending", "Preparing"):
		return 0.0
	qty = flt(qty, _QTY_PRECISION)
	return max(0.0, flt(qty - min(flt(ready_qty, _QTY_PRECISION), qty), _QTY_PRECISION))


# //// Neoffice — the two fields of the service rhythm a line carries, where the site has them (a site not migrated yet has not)
def _ahead_fields():
	return [
		column
		for column in ("kds_ahead", "kds_called_at")
		if frappe.db.has_column("Sales Invoice Item", column)
	]


def _is_uncalled(dish):
	"""Whether a line left ahead of its course and the room has not called it (see `service_families.is_uncalled`)."""
	return bool(cint(dish.get("kds_ahead"))) and not dish.get("kds_called_at")


def _has_unit_counters():
	"""Whether the site has the two counters of a line (a site that did not run `bench migrate` since they came has not)."""
	return frappe.db.has_column("Sales Invoice Item", "kds_ready_qty") and frappe.db.has_column(
		"Sales Invoice Item", "kds_delivered_qty"
	)


def _counters_after(dish, status):
	"""The counters (cooked, delivered) a line carries once its status is written whole, as `(ready_qty, delivered_qty)`.

	`dish` is the line as it is now (`kds_status`, `qty`, `kds_ready_qty`, `kds_delivered_qty`). A move up takes every unit with
	it (Ready: all cooked; Delivered: all cooked and delivered). A move back takes the units at the pass with it: a line
	called back to preparation is cooked again for the units not delivered, a delivered line taken back to Ready waits whole at
	the pass again, and one taken back to preparation is cooked again from the start. The units already delivered stay delivered
	when a line only goes back to being cooked. A status the kitchen does not set leaves the counters alone.
	"""
	was = dish.get("kds_status") or ""
	qty = flt(dish.get("qty"), _QTY_PRECISION)
	ready = min(flt(dish.get("kds_ready_qty"), _QTY_PRECISION), qty)
	delivered = min(flt(dish.get("kds_delivered_qty"), _QTY_PRECISION), qty)
	if status == "Delivered":
		return qty, qty
	if status == "Ready":
		return qty, (0.0 if was == "Delivered" else delivered)
	if status in ("Pending", "Preparing"):
		if was == "Delivered":
			return 0.0, 0.0
		if _units_at_the_pass(was, qty, ready, delivered) > 0:
			return delivered, delivered
		return ready, delivered
	return ready, delivered


def _write_dish(dish, status, ready_qty=None, delivered_qty=None, update_modified=True, step=None):
	"""Write the status of a line and, where the site has them, its counters (those given, else the ones the status gives)."""
	# //// Neoffice — and the step it reached at the station where it is (`step`, one of its flow's; 25.12.2026)
	values = dish_way.brought_to(dish, status, step)
	if _has_unit_counters():
		ready, delivered = _counters_after(dish, status)
		values["kds_ready_qty"] = ready if ready_qty is None else ready_qty
		values["kds_delivered_qty"] = delivered if delivered_qty is None else delivered_qty
	frappe.db.set_value("Sales Invoice Item", dish["name"], values, update_modified=update_modified)


def _dish_fields():
	"""The fields of a line the kitchen's moves read."""
	fields = ["name", "qty", "kds_status"]
	if _has_unit_counters():
		fields += ["kds_ready_qty", "kds_delivered_qty"]
	# //// Neoffice — whether a line left ahead and was called: the pass delivers no line the room has not called
	fields += _ahead_fields()
	# //// Neoffice — where the dish is in the chain of its stations, and what it said before it went on (25.12.2026)
	fields += ["preparation_station", *dish_way.fields()]
	if frappe.db.has_column("Sales Invoice Item", "kds_seen_at"):
		fields.append("kds_seen_at")
	return fields


# //// Neoffice — added function (no upstream equivalent). The kitchen's moves read the lines LOCKED (25.12.2026): two screens that press at once, or a press while the
# //// till saves the table, wait for each other, so that no dish goes on to the next station from what another press has already changed. The order is held first, as
# //// everywhere (`service_families.hold_the_order`).
def _dishes_to_move(invoice_name):
	"""The lines of an order, in the order of the sale, as the kitchen's moves read them: as they are NOW, whatever the request had read before."""
	service_families.hold_the_order(invoice_name)
	line = frappe.qb.DocType("Sales Invoice Item")
	return (
		frappe.qb.from_(line)
		.select(*[line[field] for field in ("item_code", *_dish_fields())])
		.where((line.parent == invoice_name) & (line.parenttype == "Sales Invoice"))
		.orderby(line.idx)
		.for_update()
		.run(as_dict=True)
	)


# //// Neoffice — added function (no upstream equivalent). A station may hand its dishes on to another one, as its flow says (25.12.2026, asked on 21.12)
def _move_dish(dish, status, step, ways, hand_on=True, update_modified=True):
	"""Bring a line to a state of the station where it is; « Ready » or « Delivered » at a station that hands its dishes on sends it to the next one, to do again.

	Answers whether it went on. `hand_on` off: the dish is served, wherever it is.
	"""
	way = ways.at(dish)
	if hand_on and dish_way.goes_on(dish, status, way):
		values = dish_way.handed_on(dish, way["next"], ways.moment, ways.after(way["next"]))
		frappe.db.set_value("Sales Invoice Item", dish["name"], values, update_modified=update_modified)
		return True
	_write_dish(
		dish, status, update_modified=update_modified, step=step if step in dish_way.between(way["steps"]) else None
	)
	return False


def _advance_dishes(invoice_name, status, station=None, step=None, at=None):
	"""Move the dishes of an invoice (those of one station, when it is named) up to a status, never backward.

	A dish held back (Waiting) is not the cook's to advance: it is left as it is.
	"""
	# //// Neoffice — each dish moves at the station where it is NOW, along the steps its flow gives that station (25.12.2026): `at` says where the screen showed each
	# //// (`{line: station}`), and one that has gone on since, or that the screen had not shown yet, does not move. Answers whether one went on to another station.
	ways = dish_way.ways_of(invoice_name)
	# « Delivered » said of no station is the whole order served: its dishes are delivered wherever they are
	served = status == "Delivered" and not station and at is None
	# No screen shows the dishes of a station that works on paper, so none can name them: they go along with the whole ticket, as they always did
	on_paper = paper_only_stations() if at is not None and not station else ()
	went_on = False
	dishes = _dishes_to_move(invoice_name)
	# //// Neoffice — the till wrote the order again since the screen read it (a takeaway has new lines at each save): not one of the lines it shows is there any more. It is
	# //// said, never a success that moved nothing (as for one line, `update_item_kds_status`)
	if at and not any(dish.name in at for dish in dishes):
		frappe.throw(_("This line is no longer on the order. The screen reads the orders again."), frappe.DoesNotExistError)
	for dish in dishes:
		here = dish_way.station_of(dish)
		if station and here != station:
			continue
		if at is not None and here not in on_paper and (dish.name not in at or at[dish.name] != here):
			continue
		way = ways.at(dish)
		now_at = dish_way.position(dish_way.state_here(dish), dish_way.step_here(dish), way["steps"])
		# Skip Waiting items, only advance items forward, never backward
		if dish.kds_status not in ["", "Waiting"] and now_at < dish_way.position(status, step, way["steps"]):
			# The counters follow: a line cooked in part that the whole order makes ready is cooked in full
			went_on = _move_dish(dish, status, step, ways, hand_on=not served, update_modified=False) or went_on
	return went_on


# //// Neoffice — POST only, a write of the kitchen's screen (NeoResto lot 1, task 16, at its merge with task 23):
# //// a tablet's session holds no CSRF token, and a top-level GET (a link opened on it) carries its cookie; the
# //// kitchen card calls it by POST (frappe-ui `call`).
@frappe.whitelist(methods=["POST"])
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
# //// Neoffice — `step`: the step of the station the press reaches; `at`: where the screen showed each dish (25.12.2026, the chain of the stations)
def update_kds_status(invoice_name: str | None, status, station=None, step: str | None = None, at: str | dict | None = None):
	"""Update the KDS status of a sales invoice and of its dishes.

	Without a station, the order takes the status and so does every dish that is not already further along, as
	it always did. With a station (the kitchen screen is opened on one: a tablet at the bar, or the station
	chosen on the screen), only the dishes of that station move, and the order's own status follows its dishes:
	Ready only when every dish is Ready, Delivered when every dish is Delivered, Preparing as soon as one has
	been begun. An order is cooked at several stations: the Bar's "Ready" must not tell the runner that the
	Kitchen's plates are.

	The kitchen's tablet sets one of the kitchen's states (devices.KDS_STATES) on an open order of its restaurant
	(pos_next.restaurant.devices). A tablet of one station moves the dishes of its station only, named or not (another
	station is refused); a tablet of every station moves the whole order, or the station of its restaurant it names.

	Where the flow of the order hands the dishes of a station on to another one, « Ready » (or « Delivered », of a cook who
	carries them) sends them there, to do again: the order is ready with the last station's word (pos_next.restaurant.dish_way).
	"""
	at = dish_way.seen_where(at)
	device = devices.screen_device(devices.KITCHEN)
	if device:
		devices.require_order_of_device(device, invoice_name)
		devices.require_kds_state(status)
		_restaurant, station = devices.cut_to_device(device, None, station)
	elif not frappe.has_permission("Sales Invoice", "write"):
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	if not frappe.db.exists("Sales Invoice", invoice_name):
		frappe.throw(_("Invoice {0} not found").format(invoice_name))

	if station and not frappe.db.exists("Preparation Station", station):
		frappe.throw(_("Station {0} not found").format(station))

	has_dish_status = frappe.db.has_column("Sales Invoice Item", "kds_status")
	# //// Neoffice — the lines as they were, to tell the tills which ones this move made ready (pos_next.restaurant.dish_ready)
	before_the_move = dish_ready.statuses(invoice_name)
	# //// Neoffice — the lines move first (25.12.2026): one that went on to another station is not ready, and neither is its order
	went_on = has_dish_status and _advance_dishes(invoice_name, status, station, step, at)
	if has_dish_status and (station or at is not None or went_on):
		# //// Neoffice — read as they are now (see `_follow_the_dishes`)
		dish_statuses = [dish.kds_status for dish in _dishes_to_move(invoice_name)]
		frappe.db.set_value("Sales Invoice", invoice_name, "kds_status", _order_status_of(dish_statuses))
	else:
		frappe.db.set_value("Sales Invoice", invoice_name, "kds_status", status)

	# //// Neoffice — the whole order delivered from the pass: a paid table kept for it goes to Cleaning (see _follow_the_dishes)
	_release_the_table_when_served(invoice_name)
	frappe.db.commit()
	dish_ready.announce(invoice_name, before_the_move)
	frappe.publish_realtime("kds_update")
	frappe.publish_realtime("table_update")
	return {"status": "success"}

@frappe.whitelist()
def broadcast_cfd_update(payload):
	"""Broadcasts CFD payload to all clients using Frappe Realtime."""
	# //// Neoffice — nothing in the app calls it; it is one of the till's endpoints, so only the till's users
	# //// pass (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	if isinstance(payload, str):
		import json
		payload = json.loads(payload)
	frappe.publish_realtime("cfd_update", payload)
	return {"status": "success"}

# //// Neoffice — added functions (no upstream equivalent). The stations that work on paper alone (NeoResto lot 1, Daniel, 02.11.2026): their cooks read a
# //// ticket and talk to the room, so no kitchen screen shows their lines and the tables show nothing of their kitchen.
def _paper_only_field():
	"""The `paper_only` column of the stations, as a list to spread into a field list: empty until the migration has made it."""
	return ["paper_only"] if frappe.db.has_column("Preparation Station", "paper_only") else []


# //// Neoffice — `screen_opening` and `chip_blinks`: the floor plan opens a station's screen as a panel over the till or as a screen of its own, and its chip blinks while a ticket waits, as the station says (Daniel, 17.12.2026)
def _screen_opening_fields():
	"""The `screen_opening` and `chip_blinks` columns of the stations, as a list to spread into a field list: empty until the migration has made them."""
	return [name for name in ("screen_opening", "chip_blinks") if frappe.db.has_column("Preparation Station", name)]


def paper_only_stations():
	"""The names of the preparation stations that work on paper alone."""
	if not _paper_only_field():
		return set()
	return set(frappe.get_all("Preparation Station", filters={"paper_only": 1}, pluck="name"))


@frappe.whitelist()
def get_preparation_stations(restaurant=None, station=None):
	"""Fetch the active preparation stations of the restaurant (the till's own unless one is named).

	A kitchen screen opened on a station alone (a bookmark made before a site could hold several restaurants) names
	that station: the restaurant is then the station's, as for `get_kds_orders`.
	"""
	# Whoever reads the stations from a desk account (a cashier, a manager), and the restaurant they belong to
	# (per-restaurant user permissions); or the kitchen's tablet, its own restaurant and station only
	# (pos_next.restaurant.devices)
	device = devices.screen_device(devices.KITCHEN)
	if device:
		restaurant, station = devices.cut_to_device(device, restaurant, station)
	else:
		permissions.require("Preparation Station", "read")
	if not restaurant and station:
		restaurant = scope.restaurant_of_record("Preparation Station", station)
	restaurant = restaurant or scope.current_restaurant()
	if not device:
		permissions.require_restaurant(restaurant)
	filters = {"is_active": 1}
	if device and device.station:
		filters["name"] = device.station
	stations = scope.stamp(
		frappe.get_all(
			"Preparation Station",
			filters=filters,
			or_filters=scope.restaurant_or_filters(restaurant),
			# `use_runner`: the kitchen screen's last button follows it (task 38a-1): with a runner the cook stops at "Ready",
			# without one the cook delivers
			# //// Neoffice — `paper_only`: a station that works on paper alone has no screen, and the tables show nothing of its kitchen
			# //// (NeoResto lot 1, Daniel, 02.11.2026); the column is read only once the migration has made it
			fields=["name", "station_name", "station_type", "color", "use_runner", *_paper_only_field()],
			order_by="station_name",
		),
		restaurant,
	)
	# //// Neoffice — `steps`: the screen's buttons follow them too (24.12.2026). They were set and no screen read them: a station with none
	# //// between "to do" and "ready", as a bar, hands its ticket over in one tap (pos_next.restaurant.station_steps). Those of the default flow:
	# //// a ticket says those of the flow its own order takes (`get_kds_orders`, `ways`)
	_flows = flows.load(restaurant)
	for row in stations:
		row["steps"] = station_steps.of(row["name"], _flows)
	return stations

@frappe.whitelist()
def get_station_items_map(restaurant=None):
	"""Return a mapping of item_code -> station and item_group -> station for the restaurant's active stations."""
	# The till's service read: whoever reads the stations, from a desk account
	permissions.require("Preparation Station", "read")
	restaurant = restaurant or scope.current_restaurant()
	# //// Neoffice — see get_kds_orders (maintenance#2296)
	permissions.require_not_kept_out(restaurant)
	stations = frappe.get_all(
		"Preparation Station",
		filters={"is_active": 1},
		or_filters=scope.restaurant_or_filters(restaurant),
		fields=["name", "station_name", "color", *_paper_only_field()],
		# //// Neoffice — the oldest station first, as the routing rule (restaurant/routing.py) reads them (restaurant flow, layer 1)
		order_by="creation asc, name asc",
	)
	items_map = {}
	groups_map = {}
	# //// Neoffice — every station that prepares an item or a group: the till picks the one the flow of the order places first (22.12.2026)
	item_candidates = {}
	group_candidates = {}

	stations_info = {}
	for station in stations:
		stations_info[station.name] = station_info = {
			"station": station.name,
			"station_name": station.station_name,
			"color": station.color,
			# //// Neoffice — the cart shows no kitchen state on the lines of a station that works on paper alone (NeoResto lot 1, Daniel, 02.11.2026)
			"paper_only": station.get("paper_only") or 0,
		}

		# Individual items mapping
		items = frappe.get_all(
			"Preparation Station Item",
			filters={"parent": station.name},
			fields=["item"]
		)
		for item in items:
			item_ref = item.item
			item_candidates.setdefault(item_ref, []).append(station_info)
			items_map[item_ref] = station_info
			item_data = frappe.db.get_value("Item", item_ref, ["name", "item_code", "item_name"], as_dict=True)
			if not item_data:
				item_data = frappe.db.get_value("Item", {"item_name": item_ref}, ["name", "item_code", "item_name"], as_dict=True)
			if item_data:
				items_map[item_data.name] = station_info
				if item_data.item_code:
					items_map[item_data.item_code] = station_info
				if item_data.item_name:
					items_map[item_data.item_name] = station_info

		# Item groups mapping (first station wins if duplicate group)
		groups = frappe.get_all(
			"Preparation Station Item Group",
			filters={"parent": station.name},
			fields=["item_group"]
		)
		for group in groups:
			group_candidates.setdefault(group.item_group, []).append(station_info)
			if group.item_group not in groups_map:
				groups_map[group.item_group] = station_info

	return {
		"items": items_map,
		"groups": groups_map,
		"item_candidates": item_candidates,
		"group_candidates": group_candidates,
		# //// Neoffice — the flows of the restaurant and its stations in service, for the till's own copy of the rule (utils/stationRouting.js)
		"flows": flows.load(restaurant),
		"stations": stations_info,
	}


def _offered_fields():
	"""What the lines of a table's draft hand back to the till of their price: the list price and the discount their net rate comes from, and the flag
	of an offered row (« Offert », NeoResto lot 1, task 24) where the site has the field (pos_next.offered.ensure_offered_field)."""
	from pos_next.offered import FIELD

	# //// Neoffice — the discount too: the till took the net rate for the price of the dish, and an automatic offer came off it at each opening (25.12.2026)
	price = ["price_list_rate", "discount_percentage"]
	return [*price, FIELD] if frappe.db.has_column("Sales Invoice Item", FIELD) else price


def _notes_part(open_notes, note, note_name):
	"""The keys an answer about the order of a table gains with the notes (NeoResto lot 1, notes).

	`note` is the rank of the order the answer is about and `note_name` its party's name; `notes` the table's open notes (see `notes.read_open`), sorted by rank,
	and `next_note` the rank a new note would take (None when the table holds all 99)."""
	return {
		"note": note,
		"note_name": note_name,
		"notes": open_notes,
		# //// Neoffice — the save of an order joins the changes of several devices by the names of its rows (restaurant/shared_orders.py): said, so that a till served before the server
		# //// was restarted goes on saving as it did
		"joined_by_row": 1,
		"next_note": notes_module.next_free_rank(note_row["note"] for note_row in open_notes),
	}


# //// Neoffice — `note`: a table may hold several open orders, one per party (NeoResto lot 1, notes); the answer says which note it is and lists the table's open notes
@frappe.whitelist()
def get_table_order(table_name: str, note=None):
	"""Get the active invoice for a specific table (draft or recently submitted).

	`note` names the rank of the open order wanted (a whole number from 1 to 99); nothing is the note of the lowest rank. A rank no open order of the table has
	answers an EMPTY new order of that rank (`is_new`; nothing is created, a draft is made by the first save). The answer says which note it is (`note`,
	`note_name`) and lists the table's open notes (`notes`, see `notes.read_open`).
	"""
	# //// Neoffice — its caller is the till (POSSale, useInvoice), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	rank = notes_module.clean_rank(note)
	# //// Neoffice — `customer_name` too: the till names the table's customer by his name (neoffice-maintenance#2163)
	order_fields = ["name", "customer", "customer_name", "restaurant_table", "kds_status", "grand_total", "paid_amount"]
	# First try draft
	# //// Neoffice — the open note asked for, else the one of the lowest rank (the only draft of a table with one note), instead of the most recently changed
	open_notes = notes_module.read_open([table_name]).get(table_name, [])
	chosen = notes_module.lowest(open_notes) if rank is None else notes_module.of_rank(open_notes, rank)
	orders = []
	if chosen:
		orders = frappe.get_all(
			"Sales Invoice",
			filters={"name": chosen["name"]},
			fields=[*order_fields, *notes_module.order_fields()],
		)

	# If no draft, check for recently submitted (e.g. after guest payment)
	# //// Neoffice — only when no note was asked for: an order already paid is no note one can open
	if not orders and rank is None:
		orders = frappe.get_all(
			"Sales Invoice",
			filters={
				"docstatus": 1,
				"restaurant_table": table_name,
			},
			fields=[*order_fields, *notes_module.order_fields()],
			order_by="modified desc",
			limit=1
		)

	if not orders:
		if rank is None:
			return None
		# //// Neoffice — the note asked for has no open order yet: the till starts it empty, and its first save creates the draft
		return {
			"name": None,
			"customer": None,
			"customer_name": None,
			"restaurant_table": table_name,
			"kds_status": None,
			"grand_total": 0,
			"paid_amount": 0,
			"items": [],
			"tip_total": 0,
			"is_new": True,
			"covers": None,
			# //// Neoffice — a new order holds no beeper yet (NeoResto, beepers layer 1)
			"beeper": None,
			**_notes_part(open_notes, rank, None),
		}

	order = orders[0]
	# The ticket number of the order (NeoResto lot 1, task 38b): what the till's order screen reads; the name stays for its calls
	tickets.stamp([order], scope.restaurant_of_record("Restaurant Table", table_name))
	# //// Neoffice — the number of people seated at the table (NeoResto lot 1, covers): int, None when nobody said how many
	covers_module.stamp([order])
	# //// Neoffice — the beeper handed to the guest of this order (NeoResto, beepers layer 1): int, None when none
	beepers_module.stamp([order])
	# //// Neoffice — which note this is and the table's other open notes (NeoResto lot 1, notes)
	order["is_new"] = False
	order.update(
		_notes_part(open_notes, notes_module.effective_rank(order.get(notes_module.FIELD)), order.get(notes_module.NAME_FIELD) or None)
	)

	# Fetch items
	# stock_uom and conversion_factor: the unit the line is in and what it is worth in stock units (task 22)
	# //// Neoffice — `name`, the row of the line (see open_table)
	item_fields = ["name", "item_code", "item_name", "qty", "rate", "amount", "uom", "stock_uom", "conversion_factor", "image"]
	# An offered row (« Offert », NeoResto lot 1, task 24) comes back offered: its flag and its list price
	item_fields += _offered_fields()
	if frappe.db.has_column("Sales Invoice Item", "posa_special_instructions"):
		item_fields.append("posa_special_instructions")
	if frappe.db.has_column("Sales Invoice Item", "preparation_station"):
		item_fields.append("preparation_station")
	if frappe.db.has_column("Sales Invoice Item", "posa_item_modifiers"):
		item_fields.append("posa_item_modifiers")
	if frappe.db.has_column("Sales Invoice Item", "kds_status"):
		item_fields.append("kds_status")
	# //// Neoffice — the family each line was ordered under (NeoResto lot 1, service families): the till shows it on the line
	# //// and sends the next course by it. A site not migrated yet has no column and no family.
	if frappe.db.has_column("Sales Invoice Item", "service_family"):
		item_fields.append("service_family")
	# //// Neoffice — the lines of one guest's menu share a group, so that the note shows them as one line (gastro menus, layer 1)
	if frappe.db.has_column("Sales Invoice Item", "menu_group"):
		item_fields.append("menu_group")
	# //// Neoffice — and what the dish costs more than the menu (gastro menus, layer 3, 13.12.2026)
	if frappe.db.has_column("Sales Invoice Item", "menu_supplement"):
		item_fields.append("menu_supplement")
	# //// Neoffice — whether each line left ahead of its course and when the room called it (the service rhythm, NeoResto lot 1, Daniel, 01.11):
	# //// the till names the next course to call from them
	item_fields += _ahead_fields()

	all_items = frappe.get_all(
		"Sales Invoice Item",
		filters={"parent": order.name},
		fields=item_fields,
		# //// Neoffice — the lines in the order of the sale: a child's name is a hash, and a read with no order brought the dessert of a menu before its starter (tester, 13.12.2026)
		order_by="idx asc",
	)

	# Exclude TIP items from order display (the tip item of the till's restaurant)
	tip_item_code = restaurant_config.get_restaurant_settings().get("tip_item")
	tip_total = 0
	order_items = []
	for item in all_items:
		if tip_item_code and item.item_code == tip_item_code:
			tip_total += flt(item.amount)
		else:
			order_items.append(item)
	order["items"] = order_items
	order["tip_total"] = tip_total
	# Tip is a voluntary extra — never counted as payment toward the order
	order["paid_amount"] = flt(order.get("paid_amount", 0)) - tip_total

	# The item's other units, read together for the order: the till makes its lines of these rows (task 22)
	units = item_units.units_of([i.item_code for i in order["items"]])
	for item in order["items"]:
		item_units.stamp(item, units.get(item.item_code))

	# Enrich items with image from Item master
	# //// Neoffice — and whether each item is a stock item, read with the image (no read added): a "+" on a line read back used to make
	# //// a stock item of a service or a non-stock dish, which the stock validation then refused (neoffice-maintenance#2080).
	item_codes = list({i.item_code for i in order["items"] if i.get("item_code")})
	if item_codes:
		# //// Neoffice — `item_group` too, as open_table gives it (25.12.2026)
		item_rows = frappe.get_all(
			"Item", filters={"name": ["in", item_codes]}, fields=["name", "image", "is_stock_item", "item_group"]
		)
		images = {r.name: r.image for r in item_rows}
		stock_flags = {r.name: cint(r.is_stock_item) for r in item_rows}
		groups = {r.name: r.item_group for r in item_rows}
		for item in order["items"]:
			item["image"] = images.get(item.item_code) or ""
			item["is_stock_item"] = stock_flags.get(item.item_code, 1)
			item["item_group"] = groups.get(item.item_code) or ""

	return order


# //// Neoffice — added function (no upstream equivalent, 26.12.2026): what the lists of the kitchen and of the pass read of the tables, once for all their orders
def _tables_of(orders):
	"""`{table: its name, its label (`table_name`) and its room (`area`)}` for the tables of some orders."""
	names = {order.get("restaurant_table") for order in orders} - {None, ""}
	if not names:
		return {}
	rows = frappe.get_all(
		"Restaurant Table", filters={"name": ["in", list(names)]}, fields=["name", "table_name", "area"]
	)
	return {row.name: row for row in rows}


# //// Neoffice — added function (no upstream equivalent, 26.12.2026)
def _finder_of_stations(restaurant, loaded):
	"""The rule that finds the station of a dish (`routing.station_for`), for ONE reading of the flows `loaded`: a dish is looked for once per kind of order. One
	that no station prepares is looked for at every reading, on every order that holds it."""

	@functools.cache
	def found(item_code, till, area, takeaway):
		return routing.station_for(
			item_code, area, restaurant, till=till, takeaway=takeaway, loaded=loaded
		)

	return found


@frappe.whitelist()
def get_kds_orders(station=None, restaurant=None, include_delivered=0):
	"""Fetch the pending and preparing orders of one restaurant for the KDS.

	The restaurant is the one named, else the one of the station asked for (a kitchen screen opened on a station has
	no till of its own), else the till's. Each order says the label of its table (`table_display_name`) and
	the room of that table (`area`, "" for a takeaway order), and each line the label of its station
	(`station_name`).
	"""
	# //// Neoffice — it is called from the kitchen display and floor plan, run by desk accounts, so a desk
	# //// account is required (cash_entry.require_system_user).
	from pos_next.api.cash_entry import require_system_user

	# Or the kitchen's tablet: the orders of its restaurant, at its station (pos_next.restaurant.devices)
	device = devices.screen_device(devices.KITCHEN)
	if device:
		restaurant, station = devices.cut_to_device(device, restaurant, station)
	else:
		require_system_user()
	if not restaurant and station:
		restaurant = scope.restaurant_of_record("Preparation Station", station)
	restaurant = restaurant or scope.current_restaurant()
	# //// Neoffice — the orders are read with `frappe.get_all`: a user kept to one restaurant named another
	# //// and read its kitchen (maintenance#2296). Any desk account still reads it: a kitchen's account needs
	# //// no till (the sweep's _desk_calls).
	if not device:
		permissions.require_not_kept_out(restaurant)
	# Only fetch submitted invoices or drafts depending on how POS Next saves KDS orders.
	# Assuming here we fetch draft invoices that have a table and are not delivered.
	# We remove the database-level filter on restaurant_table to prevent MariaDB NULL issues
	# We also remove the kds_status filter from SQL because if the user did not run bench migrate,
	# the column might be completely missing and throw an error, or if it was added but has no default
	# value it might fail. We handle the filtering safely in Python.
	order_fields = ["name", "customer", "restaurant_table", "kds_status", "creation", "modified",
				"is_takeaway", "takeaway_number", "pos_profile"]
	raw_orders = frappe.get_all(
		"Sales Invoice",
		filters={
			"docstatus": 0, # Drafts
		},
		fields=order_fields
	)
	# //// Neoffice — and the orders already paid whose dishes are still at the kitchen: settling the bill while a plate
	# //// cooked made its ticket vanish from this screen, undelivered (neoffice-maintenance#2163, restaurant.paid_orders)
	raw_orders += paid_orders.paid_orders_at_the_kitchen(order_fields)
	# //// Neoffice — « Show completed »: the orders that went through the kitchen and left, within the hours of a service, only when the screen
	# //// asks (20.12.2026: the button had nothing to show, the server dropped every order whose dishes were all delivered)
	include_delivered = cint(include_delivered)
	if include_delivered:
		_known = {o.get("name") for o in raw_orders}
		raw_orders += [o for o in paid_orders.delivered_orders(order_fields) if o.get("name") not in _known]

	# Filter purely in Python - include orders with table OR takeaway orders, of this restaurant
	orders = [o for o in raw_orders if o.get("restaurant_table") or o.get("is_takeaway")]
	orders = scope.keep_orders_of(orders, restaurant)
	# The ticket number of each order (NeoResto lot 1, task 38b): what the kitchen's card reads aloud, never the invoice's name
	tickets.stamp(orders, restaurant)
	# //// Neoffice — the beeper handed to the guest, read on the card: the kitchen calls that number when the order leaves (NeoResto beepers, layer 1)
	beepers_module.stamp(orders)
	tables = _tables_of(orders)
	area_codes = room_code.codes_of_areas(table.get("area") for table in tables.values())
	for order in orders:
		table = tables.get(order.get("restaurant_table")) or {}
		order["table_display_name"] = table.get("table_name") or order.get("restaurant_table")
		# The room of the table (the link, as the runner's orders carry it in `area`): the kitchen screen
		# filters its tickets by room as the runner does. A takeaway order sits at no table, so it is of no
		# room (""), and the screen shows it under "all rooms" only.
		order["area"] = table.get("area") or ""
		# The code of that room, which the ticket's header opens with (NeoResto lot 1, task 38b); a takeaway order has EMP
		order["area_code"] = (
			room_code.TAKEAWAY_CODE
			if not order["area"] and order.get("is_takeaway")
			else area_codes.get(order["area"], "")
		)

	# Fallback safety: Check if the custom field actually exists in the DB to prevent 500 errors
	# if the user hasn't run `bench migrate` yet.
	has_instructions_field = frappe.db.has_column("Sales Invoice Item", "posa_special_instructions")
	has_kds_status_field = frappe.db.has_column("Sales Invoice Item", "kds_status")
	# //// Neoffice — `name`, the line's id: the kitchen's screen moves a line by it (maintenance#2075), and the station resolved below is
	# //// written on the line by it (without it the write named no line)
	item_fields = ["name", "item_code", "item_name", "qty", "description", "preparation_station"]

	if has_instructions_field:
		item_fields.append("posa_special_instructions")

	if has_kds_status_field:
		item_fields.append("kds_status")

	if frappe.db.has_column("Sales Invoice Item", "posa_item_modifiers"):
		item_fields.append("posa_item_modifiers")

	if frappe.db.has_column("Sales Invoice Item", "kds_batch"):
		item_fields.append("kds_batch")

	# //// Neoffice — when each line left for the kitchen: the ticket's timer counts from the course that is at the kitchen (Daniel, 01.11)
	if frappe.db.has_column("Sales Invoice Item", "kds_sent_at"):
		item_fields.append("kds_sent_at")

	# //// Neoffice — whether each line left ahead of its course and when the room called it: the kitchen counts a line from its call and shows
	# //// the lines not called as « ahead » (the service rhythm, NeoResto lot 1, Daniel, 01.11)
	item_fields += _ahead_fields()

	# //// Neoffice — the family each line was stored with: the ticket draws its dishes in sections by family (Daniel, 01.11)
	if frappe.db.has_column("Sales Invoice Item", "service_family"):
		item_fields.append("service_family")
	# //// Neoffice — the lines of one guest's menu share a group, so that the note shows them as one line (gastro menus, layer 1)
	if frappe.db.has_column("Sales Invoice Item", "menu_group"):
		item_fields.append("menu_group")
	# //// Neoffice — and what the dish costs more than the menu (gastro menus, layer 3, 13.12.2026)
	if frappe.db.has_column("Sales Invoice Item", "menu_supplement"):
		item_fields.append("menu_supplement")

	# //// Neoffice — the units cooked and delivered of each line (kitchen test of 01.11, a line marked ready in part)
	has_unit_counters = _has_unit_counters()
	if has_unit_counters:
		item_fields += ["kds_ready_qty", "kds_delivered_qty"]
	# //// Neoffice — where each dish is in the chain of its stations (25.12.2026, pos_next.restaurant.dish_way)
	item_fields += dish_way.fields()

	# Build station maps for resolving items without explicit preparation_station
	_all_stations = frappe.get_all(
		"Preparation Station",
		filters={"is_active": 1},
		or_filters=scope.restaurant_or_filters(restaurant),
		# //// Neoffice — `use_runner`: the last word of a station the flow of the order does not hold
		fields=["name", "station_name", "color", "use_runner"],
	)
	_station_labels = {_st.name: _st.station_name for _st in _all_stations}
	# //// Neoffice — the flows say, for the orders each takes, the steps of a station and where its dishes go on to: read once for the call (25.12.2026)
	_flows = flows.load(restaurant)
	# //// Neoffice — what was served on the spot at a counter is nobody's to prepare (25.12.2026)
	_served_there = served_on_the_spot.told_by(_flows)
	_in_service = {_st.name for _st in _all_stations}
	_runner = {_st.name: cint(_st.use_runner) for _st in _all_stations}

	# //// Neoffice — the lines of a station that works on paper alone are on no kitchen screen (NeoResto lot 1, Daniel, 02.11.2026)
	paper = paper_only_stations()
	# //// Neoffice — the lines of all the orders in one read, and the station of a dish that has none looked for once per flow: read order by order, a list of a
	# //// hundred tickets cost hundreds of questions at every change, on every screen (26.12.2026)
	_lines = open_orders.lines_by_order([order.name for order in orders], item_fields)
	_station_for = _finder_of_stations(restaurant, _flows)
	for order in orders:
		items = _lines[order.name]

		# //// Neoffice — it is given no station below, and no ticket names it: an order of nothing else is on no screen (25.12.2026)
		_to_prepare = [item for item in items if not _served_there(item)]
		_nothing_left = bool(items) and not _to_prepare
		items = _to_prepare

		# Resolve and persist preparation_station for items that don't have one
		# //// Neoffice — through the one routing rule: the flow the order takes, by its till, the room of its table, on site or takeaway (22.12.2026)
		_where = {
			"till": order.get("pos_profile"),
			"area": order["area"] or None,
			"takeaway": bool(order.get("is_takeaway")),
		}
		for item in items:
			if not item.get("preparation_station"):
				resolved_station = _station_for(item.item_code, **_where)
				if resolved_station:
					item["preparation_station"] = resolved_station
					# Persist to DB so counts and filters work everywhere
					frappe.db.set_value("Sales Invoice Item", item.name, "preparation_station", resolved_station, update_modified=False)

		# //// Neoffice — each line at the station where it is NOW, in the state that station gives it (25.12.2026); at a station it has left it is done, and says where
		# //// it went. The screen of a station keeps those only: the dishes that are there and those that went on from there.
		_ways = dish_way.Ways(flows.choose(_flows, **_where), _in_service, _flows, paper)
		drawn, _way_at = [], {}
		for item in items:
			here = dish_way.drawn_at(item, station)
			if here and here["preparation_station"] and not here["went_to"]:
				_way_at.setdefault(here["preparation_station"], _ways.at(item))
			item.pop(dish_way.PASSED, None)
			if here:
				item.update(here)
				drawn.append(item)
		items = drawn

		# The label of each line's station, beside its name
		_names = {i.get("preparation_station") for i in items} - {None, ""}
		_way_at = {name: _way_at.get(name) or _ways.of(name) for name in sorted(_names)}
		_named = _names | {i.get("went_to") for i in items} | {way["next"] for way in _way_at.values()}
		_unknown = _named - set(_station_labels) - {None, ""}
		_station_labels.update(scope.labels_of("Preparation Station", "station_name", _unknown))
		for item in items:
			if item.get("preparation_station"):
				item["station_name"] = _station_labels.get(item.preparation_station) or item.preparation_station
			if item.get("went_to"):
				item["went_to_name"] = _station_labels.get(item.went_to) or item.went_to
		# //// Neoffice — `ways`: what the buttons of the ticket say and do, for the flow this order takes (the same kitchen may have a pass inside and none on the terrace)
		order["ways"] = {
			name: {
				"steps": way["steps"],
				"use_runner": cint(bool(way["next"]) or way["ready"] != flows.TILL) if way["ready"] or way["next"] else _runner.get(name, 1),
				"next": way["next"],
				"next_label": _station_labels.get(way["next"]) or way["next"],
			}
			for name, way in _way_at.items()
		}

		# //// Neoffice — an order whose every line belongs to such a station has nothing to show: it leaves the list (see below)
		if paper:
			kept = [i for i in items if i.get("preparation_station") not in paper]
			order["paper_only_order"] = bool(items) and not kept
			items = kept
		# //// Neoffice — see `_nothing_left` above (25.12.2026)
		if _nothing_left:
			order["paper_only_order"] = True

		# A line saved before the counters existed has none: it counts as 0 (nothing cooked, nothing delivered)
		if has_unit_counters:
			for item in items:
				item["kds_ready_qty"] = flt(item.get("kds_ready_qty"), _QTY_PRECISION)
				item["kds_delivered_qty"] = flt(item.get("kds_delivered_qty"), _QTY_PRECISION)

		order["items"] = items

	# //// Neoffice — an order with nothing but paper-only lines is not a ticket of any screen
	orders = [o for o in orders if not o.pop("paper_only_order", False)]

	# Remove orders with no items after station filtering
	if station:
		orders = [o for o in orders if o.get("items")]

	# Remove orders where ALL items are Delivered (nothing left to prepare)
	# Also remove orders where ALL items are Waiting (no active items yet)
	if has_kds_status_field:
		filtered = []
		for order in orders:
			items = order.get("items", [])
			has_active = any(i.get("kds_status") not in ["Delivered", "Waiting", ""] for i in items)
			# //// Neoffice — a finished order stays when the screen asked for the finished ones
			_finished = bool(items) and all(i.get("kds_status") == "Delivered" for i in items)
			if has_active or not items or (include_delivered and _finished):
				filtered.append(order)
			# Mark complete if all items are Ready or Delivered
			all_ready = all(i.get("kds_status") in ["Ready", "Delivered"] for i in items)
			if all_ready and items:
				order["order_complete"] = True
		orders = filtered

	# //// Neoffice — every line says its family and the color of its category (Daniel, 01.11: « séparer entrée, plat, dessert » and a
	# //// pastel background for the categories). One read of the items and of the group tree for ALL the lines of the call.
	group_maps = service_families.stamp_lines(item for order in orders for item in order.get("items", []))

	# //// Neoffice — the people seated at each table and the portions of each course its WHOLE order holds, not only the station's lines: the ticket reads « Mains 2/3 »
	# //// (NeoResto lot 1, covers). One read of the covers and one of the lines for all the orders of the call; the group tree read above is handed on, not read again.
	covers_module.stamp(orders)
	covers_module.stamp_family_counts(orders, covers_module.tip_item_of(restaurant), group_maps)

	# //// Neoffice — a table may hold several notes, each its own ticket (NeoResto lot 1, notes): every order says its rank and its party's name, and how many open notes its table
	# //// has, so that its card reads « Table 5.2 » (`table_label`) and the card of a table with one note is unchanged. One read for all the orders of the call.
	notes_module.stamp(orders)

	# //// Neoffice — the call of the next course that the screens of this station took up (`call_seen`): a ticket stops blinking on every tablet that shows the same thing (Daniel, 01.11)
	call_seen.stamp(orders, station)

	return orders


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_tips(
	from_date: str | None = None,
	to_date: str | None = None,
	server: str | None = None,
	table: str | None = None,
	restaurant=None,
):
	"""Fetch the Restaurant Tip records of one restaurant (the till's own unless one is named), with optional filters."""
	# //// Neoffice — its caller is the till (TipsPanel), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	# And whoever may read the tips (the till's `view_tips`)
	permissions.require_right("view_tips")
	restaurant = restaurant or scope.current_restaurant()
	permissions.require_restaurant(restaurant)
	filters = {}
	if from_date:
		filters["tip_date"] = (">=", from_date)
	if to_date:
		if "tip_date" in filters:
			filters["tip_date"] = ("between", [from_date, to_date])
		else:
			filters["tip_date"] = ("<=", to_date)
	if server:
		filters["server"] = server
	if table:
		filters["restaurant_table"] = table

	tips = frappe.get_all(
		"Restaurant Tip",
		filters=filters,
		or_filters=scope.restaurant_or_filters(restaurant),
		fields=["name", "tip_date", "sales_invoice", "restaurant_table",
				"server", "amount", "payment_method", "status", "creation"],
		order_by="creation desc",
		limit=200,
	)
	scope.stamp(tips, restaurant)

	# Enrich with server full names and table display names
	for tip in tips:
		if tip.server:
			tip["server_name"] = frappe.db.get_value("User", tip.server, "full_name") or tip.server
		if tip.restaurant_table:
			tip["table_name"] = frappe.db.get_value("Restaurant Table", tip.restaurant_table, "table_name") or tip.restaurant_table

	total = sum(flt(t.amount) for t in tips)

	return {"tips": tips, "total": total, "count": len(tips)}


# //// Neoffice — POST only, a write of the kitchen's and the runner's screens (NeoResto lot 1, task 16,
# //// fix round 2): a tablet's session holds no CSRF token, and a top-level GET (a link opened on it)
# //// carries its cookie; the screens and the till call it by POST (frappe-ui `call`).
@frappe.whitelist(methods=["POST"])
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
# //// Neoffice — `row`: one line by its own id (maintenance#2075), see the docstring.
# //// Neoffice — `step` and `station`: the step the press reaches, and the station the screen speaks for (25.12.2026, the chain of the stations)
def update_item_kds_status(
	invoice_name: str | None, item_code: str | None, status, qty=None, restore=None, row: str | None = None,
	step: str | None = None, station: str | None = None,
):
	"""Update the KDS status of a specific item in a sales invoice.

	The kitchen's tablet sets one of the kitchen's states (devices.KDS_STATES) on an open order of its restaurant, and a
	tablet of one station on the lines of its station only (pos_next.restaurant.devices).

	`qty` (only with the status Ready) marks that many units of the dish ready, not the whole line: a line of six can be ready for
	four. The units are added to what was cooked, line by line in the order of the order's lines when the dish is on several, and a
	line is Ready only once every unit is cooked; until then it is Preparing, and the kitchen keeps what is left to cook. A quantity
	that covers what is left to cook (or none at all) is the whole line, as it always was.

	`restore` is the way a move is taken back exactly (the toast of the screens, five seconds after): the counters the line had,
	`{"ready_qty": 4, "delivered_qty": 0}`, written beside the status, within the line's quantity.

	`row` names ONE line of the order by its id (the Sales Invoice Item's name), and only that line moves: two lines of the same dish
	(another round, another course, another batch) have a state each. Without it, every line of the dish moves, as it always did.

	`station` names the station the screen speaks for: a dish that has gone on to the next one since does not move again (a press made twice, or kept through a
	cut), and taking the move back brings it back from there, unless that station has begun it (pos_next.restaurant.dish_way).
	"""
	device = devices.screen_device(devices.KITCHEN)
	if device:
		devices.require_order_of_device(device, invoice_name)
		devices.require_kds_state(status)
		# //// Neoffice — a tablet of one station speaks for it, whether it says so or not
		_restaurant, station = devices.cut_to_device(device, None, station)
	elif not frappe.has_permission("Sales Invoice", "write"):
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	if qty is not None:
		if status != "Ready":
			frappe.throw(_("A quantity can be given only when marking a dish ready"))
		if restore is not None:
			frappe.throw(_("A quantity and a restore cannot be given together"))
		qty = _positive_quantity(qty)
	if restore is not None:
		restore = _counters_to_restore(restore)

	# //// Neoffice — one line by its id when the screen names it (maintenance#2075): by its dish alone, two lines of one dish shared one
	# //// state. The dish, when named too, must be the line's. The lines are read locked (`_dishes_to_move`).
	items = [
		dish
		for dish in _dishes_to_move(invoice_name)
		if (not row or dish.name == row) and (dish.item_code == item_code or (row and not item_code))
	]
	# //// Neoffice — a tablet of one station moves what is there, and may take back what has just left it
	if device and device.station:
		items = [dish for dish in items if dish_way.drawn_at(dish, device.station)]
	if device and not items:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	# //// Neoffice — a line named that the order no longer has (the till saved the table again since the screen read it: its lines are
	# //// new) is said, never a success that moved nothing (maintenance#2075): the screen puts its look back and reads the orders again
	if row and not items:
		frappe.throw(_("This line is no longer on the order. The screen reads the orders again."), frappe.DoesNotExistError)

	# //// Neoffice — the lines as they were, to tell the tills which ones this move made ready (pos_next.restaurant.dish_ready)
	before_the_move = dish_ready.statuses(invoice_name) if restore is None else None
	# //// Neoffice — each line moves along the way its flow gives the station where it is; one that left the station the screen speaks for does not (25.12.2026)
	ways = dish_way.ways_of(invoice_name)
	there = [item for item in items if not station or dish_way.station_of(item) == station]
	if restore is not None:
		for item in items:
			_take_back(item, status, restore, station, ways)
	elif qty is not None and _has_unit_counters():
		_mark_units_ready(there, qty, ways)
	else:
		for item in there:
			_press_line(item, status, step, ways)

	# //// Neoffice — the order follows ALL its dishes, forward and back: it was only raised to Ready when every dish was, so a
	# //// delivery taken back left it Delivered and the ticket off the kitchen screen (NeoResto lot 1, task 38b, rulings 78, 79).
	_follow_the_dishes(invoice_name)

	# //// Neoffice — a restaurant with no runner: the tills are told which dishes are ready (pos_next.restaurant.dish_ready)
	dish_ready.announce(invoice_name, before_the_move)
	frappe.publish_realtime("kds_update")
	return {"status": "success"}


def _positive_quantity(qty):
	"""A quantity asked for, as a number above zero: anything else is refused before a line is touched."""
	try:
		number = flt(float(qty), _QTY_PRECISION)
	except (TypeError, ValueError):
		number = 0
	if number <= 0:
		frappe.throw(_("The quantity must be a number above zero"))
	return number


def _counters_to_restore(restore):
	"""The counters an undo writes back, from the JSON (or the dict) the screen sends: each a number, none below zero."""
	import json

	if isinstance(restore, str):
		try:
			restore = json.loads(restore)
		except ValueError:
			restore = None
	if not isinstance(restore, dict):
		frappe.throw(_("The counters to restore are not understood"))
	# //// Neoffice — and the step the line had (25.12.2026)
	counters = {"step": restore.get("step") if isinstance(restore.get("step"), str) else None}
	for key in ("ready_qty", "delivered_qty"):
		if restore.get(key) is None:
			counters[key] = None
			continue
		try:
			counters[key] = max(0.0, flt(float(restore[key]), _QTY_PRECISION))
		except (TypeError, ValueError):
			frappe.throw(_("The counters to restore are not understood"))
	return counters


# //// Neoffice — added functions (no upstream equivalent). The press on one line, and the same press taken back, where a dish goes from station to station (25.12.2026).
def _press_line(dish, status, step, ways):
	"""One line brought to a state of the station where it is, forward or back (a dish the kitchen takes up again)."""
	state, way = dish_way.state_here(dish), ways.at(dish)
	if status == "Preparing" and state == "Preparing":
		# The step it has already reached stays: a press never goes back along the steps, only a move taken back does
		reached = dish_way.step_here(dish)
		if dish_way.position(status, step, way["steps"]) <= dish_way.position(state, reached, way["steps"]):
			step = reached
	elif status == "Preparing" and state in ("Ready", "Delivered") and not step:
		# Called back to the stove: it is at the last step before « ready » again
		step = (dish_way.between(way["steps"]) or [None])[-1]
	_move_dish(dish, status, step, ways)


def _take_back(dish, status, restore, station, ways):
	"""Take back a move, as the toast of the screens does within its five seconds: the state, the step and the counters the line had there.

	A dish that had gone on to the next station comes back as it was; one that station has begun stays, and the screen is told. `station`: the one the screen speaks
	for, none from a page opened before the stations could be chained.
	"""
	here = dish_way.station_of(dish)
	back = dish_way.taken_back(dish, station)
	if station and station != here and any(one["station"] == station for one in dish_way.passed(dish)):
		if not back:
			name = frappe.db.get_value("Preparation Station", here, "station_name") or here
			frappe.throw(_("{0} has already begun this dish: it stays there.").format(name))
	elif not station and back and dish_way.state_here(back) == status:
		# An older page does not say its station: the state it wants back is the one the dish had before it went on
		pass
	else:
		ready, delivered = restore["ready_qty"], restore["delivered_qty"]
		room = flt(dish.qty, _QTY_PRECISION)
		_write_dish(
			dish,
			status,
			ready_qty=None if ready is None else min(ready, room),
			delivered_qty=None if delivered is None else min(delivered, room),
			step=restore["step"] if restore["step"] in dish_way.between(ways.of(here)["steps"]) else None,
		)
		return
	frappe.db.set_value("Sales Invoice Item", dish["name"], back)


# //// Neoffice — `ways`: a line filled at a station that hands its dishes on goes on; a part of one does not (25.12.2026)
def _mark_units_ready(dishes, qty, ways):
	"""Mark `qty` units of the lines of one dish ready, in the order of the lines; the whole lines when `qty` covers what is left.

	A line already Ready, delivered or held back has nothing left to cook and is passed over. The line the units end in is
	Preparing (cooked in part), the lines they fill are Ready.
	"""
	to_cook = [(dish, _units_left_to_cook(dish.kds_status, dish.qty, dish.get("kds_ready_qty"))) for dish in dishes]
	if qty >= flt(sum(left for _dish, left in to_cook), _QTY_PRECISION):
		# What is left to cook is covered: the whole lines are ready, as when no quantity is given
		for dish in dishes:
			_move_dish(dish, "Ready", None, ways)
		return
	remaining = qty
	for dish, left in to_cook:
		if remaining <= 0:
			break
		if left <= 0:
			continue
		units = min(remaining, left)
		remaining = flt(remaining - units, _QTY_PRECISION)
		cooked = flt(min(flt(dish.get("kds_ready_qty"), _QTY_PRECISION), flt(dish.qty, _QTY_PRECISION)) + units, _QTY_PRECISION)
		whole = cooked >= flt(dish.qty, _QTY_PRECISION)
		# //// Neoffice — the plates of one line stay together from station to station: the next one could not tell which of them have arrived
		way = ways.at(dish)
		if way["next"]:
			if not whole:
				name = frappe.db.get_value("Preparation Station", way["next"], "station_name") or way["next"]
				frappe.throw(_("The whole dish goes on to {0}: mark all of it ready.").format(name))
			_move_dish(dish, "Ready", None, ways)
			continue
		_write_dish(
			dish,
			"Ready" if whole else "Preparing",
			ready_qty=flt(dish.qty, _QTY_PRECISION) if whole else cooked,
			delivered_qty=min(flt(dish.get("kds_delivered_qty"), _QTY_PRECISION), flt(dish.qty, _QTY_PRECISION)),
			# //// Neoffice — cooked in part, it stays at the step it had reached
			step=dish_way.step_here(dish),
		)


# //// Neoffice — POST only: a write that commits, and a GET is not checked against CSRF, so a link followed
# //// from another site wrote with the session of whoever opened it. The till posts (frappe-ui's `call` and
# //// `createResource`) (maintenance#2296).
@frappe.whitelist(methods=["POST"])
def save_table_positions(positions: str | list):
	"""Save table positions from the floor plan editor."""
	import json

	# Moving tables is laying out the floor: a cashier writes a table's status, never its place
	permissions.require_right("manage_floor")
	permissions.require("Restaurant Table", "write")
	if isinstance(positions, str):
		positions = json.loads(positions)

	if not isinstance(positions, list):
		frappe.throw(_("Invalid positions data"))

	for pos in positions:
		table_name = pos.get("name")
		# //// Neoffice — a name is a text: a list would be a filter of `exists` and `set_value`
		# //// (maintenance#2296)
		if not isinstance(table_name, str) or not frappe.db.exists("Restaurant Table", table_name):
			continue
		frappe.db.set_value("Restaurant Table", table_name, {
			"pos_x": int(pos.get("pos_x") or 0),
			"pos_y": int(pos.get("pos_y") or 0),
			"width": int(pos.get("width") or 100),
			"height": int(pos.get("height") or 100),
		})

	frappe.db.commit()
	return {"status": "success"}

# //// Neoffice — POST only: a write that commits, and a GET is not checked against CSRF, so a link followed
# //// from another site wrote with the session of whoever opened it. The till posts (frappe-ui's `call` and
# //// `createResource`) (maintenance#2296).
@frappe.whitelist(methods=["POST"])
def save_station_positions(positions: str | list):
	"""Save station positions from the floor plan editor."""
	import json

	permissions.require("Preparation Station", "write")
	if isinstance(positions, str):
		positions = json.loads(positions)

	if not isinstance(positions, list):
		frappe.throw(_("Invalid positions data"))

	for pos in positions:
		station_name = pos.get("name")
		# //// Neoffice — a name is a text: a list would be a filter of `exists` and `set_value`
		# //// (maintenance#2296)
		if not isinstance(station_name, str) or not frappe.db.exists("Preparation Station", station_name):
			continue
		frappe.db.set_value("Preparation Station", station_name, {
			"pos_x": int(pos.get("pos_x") or 0),
			"pos_y": int(pos.get("pos_y") or 0),
			"width": int(pos.get("width") or 120),
			"height": int(pos.get("height") or 60),
		})

	frappe.db.commit()
	return {"status": "success"}

# //// Neoffice — POST only: a write that commits, and a GET is not checked against CSRF, so a link followed
# //// from another site wrote with the session of whoever opened it. The till posts (frappe-ui's `call` and
# //// `createResource`) (maintenance#2296).
@frappe.whitelist(methods=["POST"])
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def save_floor_plan_walls(area: str | None, walls_data):
	"""Save floor plan wall/door/window data for a restaurant area."""
	import json

	permissions.require("Restaurant Area", "write", area)
	if not frappe.db.exists("Restaurant Area", area):
		frappe.throw(_("Area not found"))
	if isinstance(walls_data, str):
		walls_data = json.loads(walls_data)
	frappe.db.set_value("Restaurant Area", area, "floor_plan_walls", json.dumps(walls_data))
	frappe.db.commit()
	return {"status": "success"}

# //// Neoffice — POST only: a write that commits, and a GET is not checked against CSRF, so a link followed
# //// from another site wrote with the session of whoever opened it. The till posts (frappe-ui's `call` and
# //// `createResource`) (maintenance#2296).
@frappe.whitelist(methods=["POST"])
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def save_floor_plan_bg(area: str | None, file_url=None):
	"""Save or clear the floor plan background image for a restaurant area."""
	permissions.require("Restaurant Area", "write", area)
	if not frappe.db.exists("Restaurant Area", area):
		frappe.throw(_("Area not found"))
	frappe.db.set_value("Restaurant Area", area, "floor_plan_bg", file_url or "")
	frappe.db.commit()
	return {"status": "success"}

# //// Neoffice — added functions (no upstream equivalent). The Check of direct service, written by the floor plan's editor (the product owner, 08.11.2026).
def _direct_service_column():
	return direct_service.has_column()


def _as_a_check(value):
	"""The 0 or 1 a payload means: 1, true, "1" and "true" are yes, anything else is no."""
	return 1 if value in (1, True, "1", "true", "True") else 0


def _seats(capacity):
	"""The seats of a table as a whole number of at least 1; anything else is refused.

	A table used to take what it was given: a number of seats below 1 was stored, and one that was no number at all
	became 0 (`cint`) or failed on a bare `int()`.
	"""
	seats = None
	# A boolean is a number to Python and not to the person who typed it
	if not isinstance(capacity, bool):
		try:
			seats = float(capacity)
		except (TypeError, ValueError, OverflowError):
			pass
	if seats is None or not math.isfinite(seats) or seats < 1 or seats != int(seats):
		frappe.throw(_("Capacity must be a whole number of at least 1"))
	return int(seats)


@frappe.whitelist()
def create_table(table_name, area, capacity=4, shape="Square", pos_x=0, pos_y=0, direct_service=None, seat_layout=None):
	"""Create a new restaurant table, in the restaurant of its room."""
	permissions.require("Restaurant Table", "create")

	doc = frappe.get_doc({
		"doctype": "Restaurant Table",
		"table_name": table_name,
		"area": area,
		"capacity": _seats(capacity),
		"shape": shape,
		"pos_x": int(pos_x),
		"pos_y": int(pos_y),
		"width": 100,
		"height": 100,
		"status": "Empty"
	})
	# //// Neoffice — a table of direct service (a bar, a counter), where the ticket is typed and paid in one go (the product owner, 08.11.2026)
	if direct_service not in (None, "") and _direct_service_column():
		doc.direct_service = _as_a_check(direct_service)
	# //// Neoffice — where the seats stand around the table; nothing sent is « Automatic », a choice that is none of the four is refused (asked on 20.12.2026)
	if seat_layout not in (None, "") and seat_layouts.has_column():
		doc.seat_layout = seat_layouts.checked(seat_layout)
	doc.insert()
	return doc.as_dict()


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def update_table(name: str | None, table_name=None, capacity=None, shape=None, direct_service=None, seat_layout=None):
	"""Edit a restaurant table in place: its label, its seats or its shape. What is not passed stays as it is.

	The table is the same record afterwards (the orders, the reservations and the guest tokens link to it by name), and
	its label only has to be unique within its restaurant: the doctype checks it, as it does on every save. Answers the
	table as the floor plan reads it.
	"""
	# Laying out the floor is for whoever may manage it: a cashier writes a table's status, never its label or its seats
	permissions.require_right("manage_floor")
	permissions.require("Restaurant Table", "write", name)
	if not frappe.db.exists("Restaurant Table", name):
		frappe.throw(_("Table {0} not found").format(name))

	doc = frappe.get_doc("Restaurant Table", name)
	if table_name is not None:
		doc.table_name = table_name
	# The dialog's empty field arrives as an empty string: no number is no change
	if capacity not in (None, ""):
		doc.capacity = _seats(capacity)
	if shape:
		doc.shape = shape
	# //// Neoffice — whether the table is one of direct service (a bar, a counter): nothing sent is no change (the product owner, 08.11.2026)
	if direct_service not in (None, "") and _direct_service_column():
		doc.direct_service = _as_a_check(direct_service)
	# //// Neoffice — where the seats stand around the table: nothing sent is no change; a choice that is none of the four is refused before anything is saved (asked on 20.12.2026)
	if seat_layout not in (None, "") and seat_layouts.has_column():
		doc.seat_layout = seat_layouts.checked(seat_layout)
	doc.save()
	answer = {
		"name": doc.name,
		"table_name": doc.table_name,
		"area": doc.area,
		"area_name": frappe.db.get_value("Restaurant Area", doc.area, "area_name") or doc.area,
		# The room's code, as the floor plan reads the table (NeoResto lot 1, task 38b)
		"area_code": room_code.codes_of_areas([doc.area]).get(doc.area) or "",
		"restaurant": doc.restaurant,
		"capacity": doc.capacity,
		"status": doc.status,
		"pos_x": doc.pos_x,
		"pos_y": doc.pos_y,
		"width": doc.width,
		"height": doc.height,
		"shape": doc.shape,
		# //// Neoffice — see above: the floor plan reads it back as it reads the other fields of the table
		"direct_service": 1 if doc.get("direct_service") else 0,
		# //// Neoffice — see above: where the seats stand, as get_tables says it
		"seat_layout": seat_layouts.of(doc.get("seat_layout")),
		"modified": doc.modified,
	}
	# //// Neoffice — and since when it waits to be cleaned, « Guests left? » included, stamped as get_tables stamps it: the till puts this
	# //// answer in place of the table, which lost its pastille after an edit (the nightly Tests of 09.11.2026, neoffice-maintenance#1266)
	guests_left.stamp([answer], guests_left.reminder_minutes(doc.restaurant))
	return answer


@frappe.whitelist()
# //// Neoffice — what a table served keeps it from being deleted: it leaves the plan instead (asked on 23.12.2026, restaurant/removal.py). Its name is checked by permissions.require
def delete_table(name):
	"""Take a table off the floor plan: `outcome` is `deleted`, or `removed` when tickets name it and its record stays (removal.py)."""
	# //// Neoffice — its caller is the till (FloorPlanEditor), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	# And whoever may delete a table (the floor plan's managers, not a cashier), deleted as that user
	permissions.require("Restaurant Table", "delete", name)
	outcome = removal.remove_table(name)
	frappe.publish_realtime("table_update", after_commit=True)
	return {"status": "success", "outcome": outcome}


@frappe.whitelist()
def create_station(station_name, station_type="Kitchen", color="#F97316", area=None, pos_x=0, pos_y=0, restaurant=None):
	"""Create a new preparation station, in the restaurant named, else the one of its room, else the till's."""
	permissions.require("Preparation Station", "create")

	if not restaurant and area:
		restaurant = scope.restaurant_of_record("Restaurant Area", area)
	doc = frappe.get_doc({
		"doctype": "Preparation Station",
		"restaurant": restaurant or scope.current_restaurant(),
		"station_name": station_name,
		"station_type": station_type,
		"color": color,
		"is_active": 1,
		"show_on_floor_plan": 1,
		"area": area,
		"pos_x": int(pos_x),
		"pos_y": int(pos_y),
		"width": 120,
		"height": 60,
	})
	doc.insert()
	return doc.as_dict()


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_station_details(name: str | None):
	"""Get full preparation station details including items and item groups."""
	permissions.require("Preparation Station", "read", name)
	doc = frappe.get_doc("Preparation Station", name)
	return {
		"name": doc.name,
		"station_name": doc.station_name,
		"station_type": doc.station_type,
		"color": doc.color,
		"is_active": doc.is_active,
		"workflow": doc.workflow or "",
		"use_runner": doc.use_runner,
		"items": [
			{
				"item": r.item,
				"item_name": r.item_name,
				"prep_time": r.prep_time or 0,
				"priority": r.priority or "Normal",
				# The workflow the dish has of its own, set in the desk (none: it follows its station's). The till
				# sends the rows back as it got them, so the workflow has to travel with them
				"workflow": r.workflow or "",
			}
			for r in doc.get("items", [])
		],
		"item_groups": [
			{"item_group": r.item_group, "prep_time": r.prep_time or 0, "priority": r.priority or "Normal"}
			for r in doc.get("item_groups", [])
		],
	}


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def update_station(name: str | None, station_name=None, station_type=None, color=None, workflow=None,
                   is_active=None, items=None, item_groups=None):
	"""Update an existing preparation station."""
	# //// Neoffice — its caller is the till (FloorPlanEditor), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	# And whoever may write a station (not a cashier), saved as that user
	permissions.require("Preparation Station", "write", name)
	import json

	from frappe.utils import cint

	doc = frappe.get_doc("Preparation Station", name)
	if station_name is not None:
		doc.station_name = station_name
	if station_type is not None:
		doc.station_type = station_type
	if color is not None:
		doc.color = color
	if workflow is not None and hasattr(doc, "workflow"):
		doc.workflow = workflow or None
	if is_active is not None:
		doc.is_active = cint(is_active)

	# Update items child table
	if items is not None:
		if isinstance(items, str):
			items = json.loads(items)
		# The rows are written again, so each dish's own workflow is carried over: the one its row names (an empty
		# one clears it), else the one the dish has now (a caller that does not know about workflows leaves them)
		workflows = {existing.item: existing.workflow for existing in doc.get("items", [])}
		doc.items = []
		for row in items:
			item_workflow = row["workflow"] if "workflow" in row else workflows.get(row.get("item"))
			doc.append("items", {
				"item": row.get("item"),
				"prep_time": cint(row.get("prep_time", 0)),
				"priority": row.get("priority", "Normal"),
				"workflow": item_workflow or None,
			})

	# Update item_groups child table
	if item_groups is not None:
		if isinstance(item_groups, str):
			item_groups = json.loads(item_groups)
		doc.item_groups = []
		for row in item_groups:
			doc.append("item_groups", {
				"item_group": row.get("item_group"),
				"prep_time": cint(row.get("prep_time", 0)),
				"priority": row.get("priority", "Normal"),
			})

	doc.save()
	return doc.as_dict()


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def delete_station(name: str | None):
	"""Delete a preparation station."""
	# //// Neoffice — its caller is the till (FloorPlanEditor), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	# And whoever may delete a station (not a cashier), deleted as that user
	permissions.require("Preparation Station", "delete", name)
	# //// Neoffice — a station whose dishes the tickets name cannot be deleted: whoever asks is told what to do instead, not the name of an invoice (23.12.2026)
	# //// One that another till has just deleted is gone, which is what was asked
	if not frappe.db.exists("Preparation Station", name):
		return {"status": "success"}
	station = frappe.get_doc("Preparation Station", name)
	# //// Every station is in a service flow, which lets it go: only what is left after that says it was used (24.12.2026). A refusal puts the flows back
	frappe.db.savepoint("station_leaves_its_flows")
	flows.let_go(name)
	# //// Neoffice — nor one that took over the dishes of another station, which no link names (25.12.2026)
	if removal.is_named_elsewhere(station) or dish_way.went_through(name):
		frappe.db.rollback(save_point="station_leaves_its_flows")
		removal.refuse_a_station_that_worked(station)
	frappe.delete_doc("Preparation Station", name)
	return {"status": "success"}


# //// Neoffice — `note`: a table may hold several open orders, one per party (NeoResto lot 1, notes); the answer says which note it is and lists the table's open notes
@frappe.whitelist()
def open_table(table_name: str, pos_profile, customer=None, note=None):
	"""Open a table by creating a draft Sales Invoice linked to it.
	Returns the existing draft if one already exists for this table.

	`note` names the rank of the open order wanted (a whole number from 1 to 99); nothing is the note of the lowest rank. A rank no open order of the table
	has answers an EMPTY new order of that rank (`is_new`; nothing is created, the first save makes the draft). The answer says which note it is (`note`,
	`note_name`) and lists the table's open notes (`notes`, see `notes.read_open`).
	"""
	# The till named is one the caller works at (lot 0's rule for a till's endpoint), and he makes invoices there
	from pos_next.api.cash_entry import require_till_access

	require_till_access(pos_profile)
	if not frappe.has_permission("Sales Invoice", "create"):
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	# //// Neoffice — a table that left the floor plan opens no order, which nobody would see: another till may show it until its next reading (23.12.2026)
	if not removal.is_on_the_plan("Restaurant Table", table_name):
		frappe.throw(_("Table {0} not found").format(table_name))

	# Check for existing draft first
	# //// Neoffice — the open note asked for, else the one of the lowest rank (the only draft of a table with one note), instead of the most recently changed (NeoResto lot 1, notes)
	rank = notes_module.clean_rank(note)
	open_notes = notes_module.read_open([table_name]).get(table_name, [])
	chosen = notes_module.lowest(open_notes) if rank is None else notes_module.of_rank(open_notes, rank)
	if chosen:
		opened = the_order_as_opened(chosen["name"], table_name, open_notes, pos_profile)
		if opened:
			return opened

	# No existing draft — return empty result, the draft will be created when the cashier first validates the order
	# Table is NOT marked Occupied until an invoice exists (prevents orphaned tables)
	return {
		"name": None,
		"items": [],
		"customer": None,
		"kds_status": None,
		"is_new": True,
		# //// Neoffice — nobody is seated yet: the same shape as a draft that comes back (NeoResto lot 1, covers)
		"covers": None,
		# //// Neoffice — and no beeper handed yet (NeoResto, beepers layer 1)
		"beeper": None,
		# //// Neoffice — the note this empty order will be: the one asked for, else the first of a table that has none (NeoResto lot 1, notes)
		**_notes_part(open_notes, rank or 1, None),
	}


# //// Neoffice — taken out of `open_table` (24.12.2026): the till also keeps every open order on its device, in this very shape (restaurant/orders_for_a_cut.py)
def the_order_as_opened(order_name: str, table_name: str, open_notes: list, pos_profile: str) -> dict | None:
	"""The open order `order_name` of a table as `open_table` answers it, or None when there is no such order. `open_notes` are the table's (`notes.read_open`)."""
	# //// Neoffice — `customer_name` too: the till names the table's customer by his name, not by his record's
	# //// name, which is a code on a site that numbers its customers (neoffice-maintenance#2163)
	existing = frappe.get_all(
		"Sales Invoice",
		filters={"name": order_name},
		# //// Neoffice — `restaurant_covers` too: the people seated at the table come back with its draft (NeoResto lot 1, covers)
		fields=[
			"name",
			"customer",
			"customer_name",
			"kds_status",
			"paid_amount",
			*tickets.order_fields(),
			*covers_module.order_fields(),
			# //// Neoffice — and the beeper handed to the guest (NeoResto, beepers layer 1)
			*beepers_module.order_fields(),
			*notes_module.order_fields(),
		],
	)
	if existing:
		# Draft already exists — return it
		order = existing[0]
		# //// Neoffice — `name`, the row of the line: the next save names it, so that what another device changed meanwhile is joined, not wiped (restaurant/shared_orders.py)
		draft_fields = ["name", "item_code", "item_name", "qty", "rate", "uom", "stock_uom", "conversion_factor",
			"posa_special_instructions", "preparation_station",
			"posa_item_modifiers", "kds_status"]
		# //// Neoffice — the family each line was ordered under (NeoResto lot 1, service families): the till names the next course
		# //// from it (« Commander la suite · Desserts »). The draft came back without it, so a table opened on another till, or on a
		# //// pad, or after a reload, had lines with no course and never offered the next one (Daniel, 01.11). `get_table_order` has
		# //// always sent it. A site not migrated yet has no column and no family.
		if frappe.db.has_column("Sales Invoice Item", "service_family"):
			draft_fields.append("service_family")
		# //// Neoffice — and the group of the lines of one guest's menu (gastro menus, layer 1): a table reopened shows the menu as one line again
		if frappe.db.has_column("Sales Invoice Item", "menu_group"):
			draft_fields.append("menu_group")
		# //// Neoffice — and what the dish costs more than the menu (gastro menus, layer 3, 13.12.2026)
		if frappe.db.has_column("Sales Invoice Item", "menu_supplement"):
			draft_fields.append("menu_supplement")
		# //// Neoffice — whether each line left ahead of its course and when the room called it (the service rhythm): the till names the next course
		# //// to call from them, and a table reopened must give them back as it gives the family
		draft_fields += _ahead_fields()
		items = frappe.get_all(
			"Sales Invoice Item",
			filters={"parent": order.name},
			fields=[*draft_fields, *_offered_fields()],
			# //// Neoffice — the lines in the order of the sale (see get_table_order): a table opened again must not shuffle a guest's menu
			order_by="idx asc",
		)

		# Exclude TIP items (same filter as get_table_order), the tip item being the profile's restaurant's
		tip_item_code = restaurant_config.get_restaurant_settings_for_profile(pos_profile).get("tip_item")
		tip_total = 0
		order_items = []
		for item in items:
			if tip_item_code and item.item_code == tip_item_code:
				tip_total += flt(item.rate) * flt(item.qty)
			else:
				order_items.append(item)

		# The item's other units, read together for the order (task 22)
		units = item_units.units_of([item.item_code for item in order_items])
		for item in order_items:
			item_units.stamp(item, units.get(item.item_code))

		# Enrich with images, all the items of the order in one read (it was one read per line)
		# //// Neoffice — and whether each item is a stock item, read with the image (neoffice-maintenance#2080): the till's "+" and its stock validation need it.
		images = {}
		stock_flags = {}
		if order_items:
			item_rows = frappe.get_all(
				"Item",
				filters={"name": ["in", [item.item_code for item in order_items]]},
				# //// Neoffice — `item_group`: the station of a unit added at the till, the options given to a whole group and the offers of a cut go by it (25.12.2026)
				fields=["name", "image", "is_stock_item", "item_group"],
			)
			images = {row.name: row.image for row in item_rows}
			stock_flags = {row.name: cint(row.is_stock_item) for row in item_rows}
			groups = {row.name: row.item_group for row in item_rows}
		for item in order_items:
			item["image"] = images.get(item.item_code) or ""
			item["is_stock_item"] = stock_flags.get(item.item_code, 1)
			item["item_group"] = groups.get(item.item_code) or ""

		return {
			"name": order.name,
			"items": order_items,
			"customer": order.customer,
			# //// Neoffice — see the read above (neoffice-maintenance#2163)
			"customer_name": order.customer_name,
			"kds_status": order.kds_status,
			"paid_amount": flt(order.paid_amount) - tip_total,
			"tip_total": tip_total,
			"is_new": False,
			# The ticket number of the order (NeoResto lot 1, task 38b); the name stays for the till's calls
			**tickets.told(
				order.get("posa_ticket_no"), tickets.ticket_settings(scope.restaurant_of_record("Restaurant Table", table_name)).digits
			),
			# //// Neoffice — the people seated at the table: int, None when nobody said how many (NeoResto lot 1, covers)
			"covers": cint(order.get(covers_module.FIELD)) or None,
			# //// Neoffice — the beeper handed to the guest: int, None when none (NeoResto, beepers layer 1)
			"beeper": cint(order.get(beepers_module.FIELD)) or None,
			# //// Neoffice — which note this is and the table's other open notes (NeoResto lot 1, notes)
			**_notes_part(
				open_notes, notes_module.effective_rank(order.get(notes_module.FIELD)), order.get(notes_module.NAME_FIELD) or None
			),
		}
	return None


# //// Neoffice — added function (no upstream equivalent, 24.12.2026).
@frappe.whitelist()
def get_orders_for_a_cut(pos_profile, known=None):
	"""The open orders of the tables, for the till to keep on its device: a table opens without the network (see `orders_for_a_cut.changed_since`).

	Whoever may open a table at this till may read them."""
	from pos_next.api.cash_entry import require_till_access
	from pos_next.restaurant import orders_for_a_cut

	require_till_access(pos_profile)
	if not frappe.has_permission("Sales Invoice", "create"):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	return orders_for_a_cut.changed_since(pos_profile, known)


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def save_product_option_group(
	name: str | None,
	group_name=None,
	selection_type=None,
	required=None,
	options=None,
	applicable_items=None,
	applicable_item_groups=None,
	ask_when_ordering=None,
):
	"""Save a product option group."""
	# //// Neoffice — its caller is the till (ProductOptionsEditor), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	doctype, option_dt, item_dt = _resolve_option_doctypes()
	# And whoever may write an option group (not a cashier), saved as that user
	permissions.require(doctype, "write", name)

	# //// Neoffice — the record is named by its `group_name`: Frappe put the old name back at the save, without a word, and the till told « Options saved ». A name
	# //// misspelt could not be corrected (asked on 25.12.2026)
	if group_name is not None:
		said = _name_of_an_option_group(doctype, group_name, name)
		if said != name:
			name = frappe.rename_doc(doctype, name, said, force=True, show_alert=False, rebuild_search=False)

	doc = frappe.get_doc(doctype, name)
	# //// Neoffice — what the window sends is written the same way in a group that exists and in a new one (25.12.2026)
	_write_option_group(doc, selection_type, required, options, applicable_items, applicable_item_groups, ask_when_ordering)
	doc.save()
	return {"status": "success", "name": doc.name}


# //// Neoffice — added function (no upstream equivalent, 25.12.2026): the body of `save_product_option_group`, which the making of a group shares since.
def _write_option_group(doc, selection_type, required, options, applicable_items, applicable_item_groups, ask_when_ordering):
	"""Put on an option group what the till says of it: what it does not say (None) stays as it is. The lists come as JSON, or as lists."""
	options, applicable_items, applicable_item_groups = map(frappe.parse_json, (options, applicable_items, applicable_item_groups))
	if selection_type is not None:
		doc.selection_type = selection_type
	if required is not None:
		doc.required = int(required)
	# //// Neoffice — whether the till offers the group as soon as the dish is ordered, or leaves it to the pencil of the line (asked on 23.12.2026)
	if ask_when_ordering is not None:
		doc.ask_when_ordering = cint(ask_when_ordering)
	if options is not None:
		doc.options = []
		for o in options:
			if o.get("option_name"):
				doc.append("options", {
					"option_name": o["option_name"],
					"price_adjustment": o.get("price_adjustment") or 0,
					"quantity_value": o.get("quantity_value") or 0,
					"is_default": o.get("is_default") or 0,
				})
	if applicable_items is not None and hasattr(doc, "applicable_items"):
		doc.applicable_items = []
		for item_code in applicable_items:
			doc.append("applicable_items", {"item": item_code})
	if applicable_item_groups is not None and hasattr(doc, "applicable_item_groups"):
		doc.applicable_item_groups = []
		for ig in applicable_item_groups:
			doc.append("applicable_item_groups", {"item_group": ig})


# //// Neoffice — added function (no upstream equivalent, 25.12.2026).
def _name_of_an_option_group(doctype, said, record=None):
	"""The name said for an option group, when it may be one: not blank, and no other group's.

	The database reads « Oeuf », « œuf » and « Œuf » alike: any of the three is the name of the group that has one of them, which itself (`record`) may go from one to another.
	"""
	said = cstr(said).strip()
	if not said:
		frappe.throw(_("An option group needs a name."))
	other = frappe.db.get_value(doctype, {"name": said})
	if other and other != record:
		frappe.throw(_("An option group is already called {0}.").format(other))
	return said


@frappe.whitelist()
# //// Neoffice — made at once with its options and its dishes, as the window shows it (asked on 25.12.2026): it was made with a name alone, then opened to be filled in
def create_product_option_group(
	group_name,
	selection_type=None,
	required=None,
	options=None,
	applicable_items=None,
	applicable_item_groups=None,
	ask_when_ordering=None,
):
	"""Create a new product option group."""
	# //// Neoffice — its caller is the till (ProductOptionsEditor), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	doctype = _resolve_option_doctypes()[0]
	# And whoever may create an option group (not a cashier), made as that user
	permissions.require(doctype, "create")
	doc = frappe.get_doc({
		"doctype": doctype,
		# //// Neoffice — a name another group has was refused by the database, in its own words (25.12.2026)
		"group_name": _name_of_an_option_group(doctype, group_name),
		"selection_type": "Single",
		"required": 0,
	})
	# //// Neoffice — see the arguments above (25.12.2026)
	_write_option_group(doc, selection_type, required, options, applicable_items, applicable_item_groups, ask_when_ordering)
	doc.insert()
	return doc.as_dict()


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def delete_product_option_group(name: str | None):
	"""Delete a product option group."""
	# //// Neoffice — its caller is the till (ProductOptionsEditor), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	doctype = _resolve_option_doctypes()[0]
	# And whoever may delete an option group (not a cashier), deleted as that user
	permissions.require(doctype, "delete", name)
	frappe.delete_doc(doctype, name)
	return {"status": "success"}


@frappe.whitelist()
def search_items_for_options(query=""):
	"""Search items by name or code for product option group assignment."""
	# The option groups editor's: whoever manages the option groups (it lists every item of the catalogue)
	permissions.require_right("manage_options")
	if not query or len(query) < 2:
		return []
	# //// Neoffice — in every way the word is written, the best first (« roe » and « rosti » find « Rœsti »; pos_next/article_search.py, asked on 18.12.2026 and 25.12.2026)
	# //// Neoffice — among the articles for sale, each with its group of articles, under which the window lists it (25.12.2026)
	return article_search.best(query, ("item_name", "name"), ("item_name", "item_group"), _dishes_for_sale_filters(), read=frappe.get_all)


# //// Neoffice — added function (no upstream equivalent, 25.12.2026).
@frappe.whitelist()
def get_option_dishes():
	"""The dishes one gives an option group to in the window of the options (see `pos_next/restaurant/option_dishes.py`): `[{name, item_name, item_group}]`."""
	from pos_next.restaurant import option_dishes

	# As the search above: whoever manages the option groups
	permissions.require_right("manage_options")
	return option_dishes.dishes(_resolve_option_doctypes()[2], _dishes_for_sale_filters())


def _resolve_option_doctypes():
	"""Detect whether to use new (Product Option) or old (Item Modifier) DocType names."""
	try:
		frappe.get_all("Product Option Group", limit=0)
		return "Product Option Group", "Product Option", "Product Option Group Item"
	except Exception:
		return "Item Modifier Group", "Item Modifier Option", "Item Modifier Group Item"


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_product_options(item_code: str | None):
	"""Get all product option groups applicable to an item."""
	doctype, option_dt, item_dt = _resolve_option_doctypes()
	permissions.require(doctype, "read")
	item_group_dt = "Product Option Group Item Group"

	fields = ["name", "group_name", "selection_type", "required", "max_selections"]
	if frappe.db.has_column(doctype, "apply_to_all_items"):
		fields.append("apply_to_all_items")
	# //// Neoffice — the code may be updated before the site is migrated: a group that does not say is offered when ordering (asked on 23.12.2026)
	if frappe.db.has_column(doctype, "ask_when_ordering"):
		fields.append("ask_when_ordering")

	all_groups = frappe.get_all(doctype, fields=fields)

	result = []
	for group in all_groups:
		applicable = group.get("apply_to_all_items")
		if not applicable:
			# Check by item group
			if frappe.db.exists("DocType", item_group_dt):
				item_group = frappe.db.get_value("Item", item_code, "item_group")
				if item_group:
					applicable = frappe.db.exists(item_group_dt, {"parent": group.name, "item_group": item_group})
			# Check by individual item
			if not applicable:
				applicable = frappe.db.exists(item_dt, {"parent": group.name, "item": item_code})

		if applicable:
			options = frappe.get_all(
				option_dt,
				filters={"parent": group.name},
				fields=["option_name", "price_adjustment", "is_default"],
				order_by="idx"
			)
			group["options"] = options
			result.append(group)

	return result

# Backward compatibility
get_item_modifiers = get_product_options

@frappe.whitelist()
def get_all_product_option_groups():
	"""Get all product option groups with their options and applicable items for frontend caching."""
	doctype, option_dt, item_dt = _resolve_option_doctypes()
	permissions.require(doctype, "read")

	fields = ["name", "group_name", "selection_type", "required", "max_selections"]
	if frappe.db.has_column(doctype, "apply_to_all_items"):
		fields.append("apply_to_all_items")
	# //// Neoffice — the code may be updated before the site is migrated: a group that does not say is offered when ordering (asked on 23.12.2026)
	if frappe.db.has_column(doctype, "ask_when_ordering"):
		fields.append("ask_when_ordering")

	groups = frappe.get_all(doctype, fields=fields)

	for group in groups:
		option_fields = ["option_name", "price_adjustment", "is_default"]
		if frappe.db.has_column(option_dt, "quantity_value"):
			option_fields.append("quantity_value")
		group["options"] = frappe.get_all(
			option_dt,
			filters={"parent": group.name},
			fields=option_fields,
			order_by="idx"
		)
		if not group.get("apply_to_all_items"):
			group["applicable_items"] = [
				r.item for r in frappe.get_all(
					item_dt, filters={"parent": group.name}, fields=["item"]
				)
			]
		else:
			group["applicable_items"] = []

		# Fetch applicable item groups
		group["applicable_item_groups"] = []
		if frappe.db.exists("DocType", "Product Option Group Item Group"):
			group["applicable_item_groups"] = [
				r.item_group for r in frappe.get_all(
					"Product Option Group Item Group",
					filters={"parent": group.name},
					fields=["item_group"]
				)
			]

	# //// Neoffice — the dishes by the name they have now: the code of a dish is often its first name, and the window that sets the options wrote it (asked on 25.12.2026)
	codes = sorted({code for group in groups for code in group["applicable_items"] if code})
	names = dict(frappe.get_all("Item", filters={"name": ["in", codes]}, fields=["name", "item_name"], order_by="name", as_list=True)) if codes else {}
	for group in groups:
		group["applicable_item_names"] = {code: names[code] for code in group["applicable_items"] if names.get(code)}

	return groups

# Backward compatibility
get_all_modifier_groups = get_all_product_option_groups


# //// Neoffice — POST only: a write that commits, and a GET is not checked against CSRF, so a link followed
# //// from another site wrote with the session of whoever opened it. The till posts (frappe-ui's `call` and
# //// `createResource`) (maintenance#2296).
@frappe.whitelist(methods=["POST"])
def reorder_areas(order):
	"""Update area sort order."""
	import json
	permissions.require("Restaurant Area", "write")
	if isinstance(order, str):
		order = json.loads(order)

	for idx, area_name in enumerate(order):
		if frappe.db.exists("Restaurant Area", area_name):
			frappe.db.set_value("Restaurant Area", area_name, "sort_order", idx)

	frappe.db.commit()
	return {"status": "success"}

@frappe.whitelist()
def create_area(area_name, restaurant=None):
	"""Create a new restaurant area, in the restaurant named (the till's own by default)."""
	permissions.require("Restaurant Area", "create")
	doc = frappe.get_doc({
		"doctype": "Restaurant Area",
		"restaurant": restaurant or scope.current_restaurant(),
		"area_name": area_name,
	})
	doc.insert()
	return doc.as_dict()

@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def rename_area(name: str | None, new_name, short_code=None):
	"""Rename a restaurant area: change its label. Its name stays what it is, which is what the records link to.

	With `short_code` it also sets the room's short code (at most 6 characters, the chip of a kitchen ticket); an empty
	one gives the code back to the room's name (Salle 1 is S01). Without it the code is left as it is.
	"""
	permissions.require("Restaurant Area", "write", name)
	doc = frappe.get_doc("Restaurant Area", name)
	doc.area_name = new_name
	# //// Neoffice — the room's short code is edited with its name, from the floor plan's room dialog (NeoResto lot 1, task 38b)
	if short_code is not None:
		doc.short_code = short_code
	doc.save()
	return {"status": "success"}

@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def delete_area(name: str | None, with_tables=0):
	"""Take a room off the floor plan. Its tables leave with it when `with_tables` says so; a room that has some stays otherwise.

	`outcome` is `deleted`, or `removed` when the history names the room or one of its tables, whose records stay (removal.py);
	`tables` is how many tables left with it.
	"""
	permissions.require("Restaurant Area", "delete", name)

	if cint(with_tables):
		permissions.require("Restaurant Table", "delete")
	else:
		tables_count = frappe.db.count("Restaurant Table", {"area": name, **removal.on_the_plan()})
		if tables_count > 0:
			frappe.throw(_("Cannot delete area with {0} tables assigned").format(tables_count))

	outcome, tables = removal.remove_room(name)
	frappe.publish_realtime("table_update", after_commit=True)
	return {"status": "success", "outcome": outcome, "tables": tables}


@frappe.whitelist()
def get_restaurant_cards(restaurant=None, selectable_only=0):
	"""The cards of one restaurant (the till's own unless one is named), as the card editor and the settings lists them.

	Every card of the restaurant, the inactive ones and the permanent card included. With `selectable_only`, the
	active cards that are not the permanent one: what a menu or a takeaway lane can be set to. A card that names no
	restaurant is the default restaurant's, like everywhere else (`scope.restaurant_or_filters`).
	"""
	from frappe.utils import cint

	# Whoever reads the cards (a cashier, a manager), from a desk account
	permissions.require("Restaurant Card", "read")
	restaurant = restaurant or scope.current_restaurant()
	return scope.stamp(
		frappe.get_list(
			"Restaurant Card",
			filters={"is_active": 1, "is_permanent": 0} if cint(selectable_only) else {},
			or_filters=scope.restaurant_or_filters(restaurant),
			fields=["name", "card_name", "is_active", "is_permanent"],
			order_by="is_active desc, card_name asc",
			limit_page_length=0,
		),
		restaurant,
	)


# The length of the card name field, which is also the name of the card
CARD_NAME_LENGTH = 140


def _free_card_name(base, restaurant):
	"""The first free name for a new card of a restaurant: `base`, else `base - <restaurant>`, else that and a number.

	A card is named by its card name, which is unique on the whole site: what one restaurant took is not free for
	another.
	"""
	label = frappe.db.get_value("Restaurant", restaurant, "restaurant_name") if restaurant else None
	stems = [base] + ([f"{base} - {label}"] if label else [])
	for stem in stems:
		if not frappe.db.exists("Restaurant Card", stem[:CARD_NAME_LENGTH]):
			return stem[:CARD_NAME_LENGTH]
	number = 2
	while True:
		suffix = f" {number}"
		name = stems[-1][: CARD_NAME_LENGTH - len(suffix)] + suffix
		if not frappe.db.exists("Restaurant Card", name):
			return name
		number += 1


@frappe.whitelist()
def get_or_create_permanent_card(restaurant=None):
	"""The card of the permanent items of a restaurant (the till's own unless one is named), made when it has none.

	Every restaurant has its own, and its name is free: "Permanent items", else "Permanent items - <restaurant>"
	when another restaurant already took the first (see `_free_card_name`). Asked again, it answers the same card.
	Whoever reads the cards gets it; only whoever may create a card makes it.
	"""
	permissions.require("Restaurant Card", "read")
	restaurant = restaurant or scope.current_restaurant()
	existing = frappe.get_all(
		"Restaurant Card",
		filters={"is_permanent": 1},
		or_filters=scope.restaurant_or_filters(restaurant),
		pluck="name",
		order_by="creation asc",
		limit=1,
	)
	if existing:
		return {"name": existing[0], "created": False}
	# Inserted as the user: whoever may not create a card cannot make this one either
	permissions.require("Restaurant Card", "create")
	doc = frappe.get_doc(
		{
			"doctype": "Restaurant Card",
			"restaurant": restaurant,
			"card_name": _free_card_name(_("Permanent items"), restaurant),
			"is_active": 1,
			"is_permanent": 1,
		}
	)
	doc.insert()
	return {"name": doc.name, "created": True}


# ─── Which cards the opening hours show ──────────────────────────────────────

# The days of the week as the opening hours name them (the options of the Select), whatever the language of the process
WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
# What the till reads of a card: the card editor's other fields stay on the card
CARD_FIELDS = ["name", "card_name", "description", "image", "available_from", "available_to", "is_permanent"]


# //// Neoffice — the group a card opens on (`default_category`, asked on 18.12.2026) is read once the migration has made its
# column: a till served before its database is migrated must still list its cards.
def _card_fields():
	"""CARD_FIELDS, with the group the card opens on (`default_category`) once the migration has made its column."""
	if frappe.db.has_column("Restaurant Card", "default_category"):
		return [*CARD_FIELDS, "default_category"]
	return CARD_FIELDS


def _hours_now():
	"""The day and the time of day the opening hours are read against, as a date and a time.

	One reading for every card function (`frappe.utils.nowdate` and `nowtime`, looked up at each call), so that they
	agree with one another and a test sets the clock in one place.
	"""
	from frappe.utils import get_time, getdate, nowdate, nowtime

	return getdate(nowdate()), get_time(nowtime())


def _cards_of_the_hours(restaurant=None, settings=None):
	"""Which cards the restaurant's opening hours show at this moment.

	The hours assign cards to service slots. A card they name is shown while one of its slots runs, both ends of the
	slot included, and not between two slots nor after the last: the afternoon between a lunch and an evening service
	has no card of its own (product owner, 31.10.2026). What a cashier still needs of a card the hours have hidden, he
	fetches by hand (`get_other_cards`, `open_card_outside_hours`). A card they name nowhere is shown at every hour, and
	hours that assign no card at all filter nothing.

	A slot is read on its own weekday: one that ends before it starts (22:00 to 02:00) matches from its start to the end
	of that day and from the start of that day to its end, as the opening hours always did. A slot with no start or no
	end is left out, a zero Time (midnight) being falsy.

	Answers `filtering` (whether the hours filter cards at all), `scheduled` (the cards they name), `shown` (those of
	them that are shown now) and `today` (the day the dates of the cards are checked against).
	"""
	from frappe.utils import get_time

	settings = settings if settings is not None else restaurant_config.get_restaurant_settings(restaurant)
	hours = settings.get("opening_hours") or []
	today, now = _hours_now()
	schedule = frappe._dict(
		filtering=False,
		scheduled={row.get("restaurant_card") for row in hours if row.get("restaurant_card")},
		shown=set(),
		today=today,
	)
	if not schedule.scheduled:
		return schedule

	schedule.filtering = True
	weekday = WEEKDAYS[today.weekday()]
	for slot in hours:
		if not slot.get("restaurant_card") or slot.get("day_of_week") != weekday:
			continue
		if not slot.get("from_time") or not slot.get("to_time"):
			continue
		start, end = get_time(str(slot.get("from_time"))), get_time(str(slot.get("to_time")))
		if (start <= now <= end) if start <= end else (now >= start or now <= end):
			schedule.shown.add(slot.get("restaurant_card"))
	return schedule


def _hidden_by_the_hours(card_name, schedule):
	"""Whether the opening hours keep a card off the till right now (the permanent card is never asked about)."""
	return schedule.filtering and card_name in schedule.scheduled and card_name not in schedule.shown


def _card_is_in_its_dates(card, today):
	"""Whether a card is available on that day: not before its first day, not after its last."""
	from frappe.utils import getdate

	if card.get("available_from") and getdate(card.get("available_from")) > today:
		return False
	if card.get("available_to") and getdate(card.get("available_to")) < today:
		return False
	return True


def _sub_category_field():
	"""The `is_subcategory` column of the card rows, as a list to spread into a field list: empty until the migration has made it."""
	return ["is_subcategory"] if frappe.db.has_column("Restaurant Card Item", "is_subcategory") else []


# //// Neoffice — the colour of a heading (asked on 20.12.2026): the column is read once the migration has made it, as `is_subcategory` is
def _heading_color_field():
	"""The `color` column of the card rows, as a list to spread into a field list: empty until the migration has made it."""
	return ["color"] if frappe.db.has_column("Restaurant Card Item", "color") else []


def _card_with_items(card):
	"""A card of the till's list with its items, as the till sells from them (the disabled ones left out)."""
	return _cards_with_items([card])[0]


def _cards_with_items(cards):
	"""The cards of the till's list with their items, as the till sells from them (the disabled ones left out).

	The dishes of all the cards are read together with their units, two queries for the call (not one per card, not one per
	dish): the cart line made from an entry has to carry its unit and the item's other units, as a line made from the grid
	does (task 22). The cards are changed in place and returned.
	"""
	shown = []
	for card in cards:
		items = frappe.get_all(
			"Restaurant Card Item",
			filters={"parent": card.name},
			# //// Neoffice — a heading may be a sub-category: a second level under the category above it
			fields=["item_type", "label", "item", "price", "sort_order", "disabled", *_sub_category_field(), *_heading_color_field()],
			order_by="sort_order asc, idx asc",
		)
		shown.append((card, items))

	item_codes = [ci.item for _card, items in shown for ci in items if ci.item_type == "Item" and ci.item]
	item_rows = {}
	if item_codes:
		item_rows = {
			row.name: row
			for row in frappe.get_all(
				"Item",
				filters={"name": ["in", item_codes]},
				fields=[
					"name",
					"item_name",
					"image",
					"custom_color",
					"item_group",
					"standard_rate",
					"is_stock_item",
					"stock_uom",
					# //// Neoffice — a template is not offered in place of a dish of a menu: it cannot be sold as it is (14.12.2026)
					"has_variants",
				],
			)
		}
	units = item_units.units_of(item_codes, {name: row.stock_uom for name, row in item_rows.items()})
	# //// Neoffice — the price of a dish is the one of the till's price list, else its standard rate (a dish made by the card step has the first only; asked on 20.12.2026)
	rates = item_prices.selling_rates(item_codes)
	# //// Neoffice — the colour of each dish's item group (its own, else the nearest up the tree), read once for the call: the till's and the phone's tiles take it
	# //// when the dish has no colour of its own (neoffice-maintenance#2163 follow-up; product owner, 03.11.2026: « des couleurs par famille, pour retrouver vite un produit »)
	colors = service_families.group_colors() if item_rows else {}

	for card, items in shown:
		for ci in items:
			if ci.item_type == "Item" and ci.item:
				item_data = item_rows.get(ci.item)
				if item_data:
					ci["item_name"] = item_data.item_name
					ci["image"] = item_data.image
					ci["custom_color"] = item_data.custom_color
					ci["item_group"] = item_data.item_group
					ci["service_color"] = colors.get(item_data.item_group, "")
					ci["default_price"] = rates.get(ci.item, 0)
					ci["is_stock_item"] = item_data.is_stock_item
					ci["has_variants"] = item_data.has_variants
					ci["stock_uom"] = units[ci.item]["stock_uom"]
					ci["item_uoms"] = units[ci.item]["item_uoms"]

		# Filter out disabled items
		card["items"] = [ci for ci in items if not ci.get("disabled")]
	return cards


@frappe.whitelist()
def get_active_cards(restaurant=None):
	"""Fetch the active cards of one restaurant, filtered by date and by the opening hours.
	The restaurant is the one named, else the till's own: its cards, and its opening hours.
	A card the opening hours assign to a time slot is shown during its slots only; a card they assign to no slot is
	shown at every hour. The dates of a card apply throughout. Permanent cards bypass all date/time filters and appear
	at the end. The cards the hours hide are the ones the « ⋯ » of the till offers (`get_other_cards`)."""
	permissions.require("Restaurant Card", "read")
	restaurant = restaurant or scope.current_restaurant()
	# //// Neoffice — see get_kds_orders (maintenance#2296)
	permissions.require_not_kept_out(restaurant)
	cards = scope.stamp(
		frappe.get_all(
			"Restaurant Card",
			filters={"is_active": 1},
			or_filters=scope.restaurant_or_filters(restaurant),
			fields=_card_fields(),
		),
		restaurant,
	)

	# Until 20.10.2026 the slot filter applied to every card as soon as one slot named a card: a card the schedule
	# names nowhere (every card just created in the card editor) never showed at the till (maintenance#1754).
	schedule = _cards_of_the_hours(restaurant)

	result_normal = []
	result_permanent = []
	# The cards shown; their entries are read together after the loop
	shown = []

	for card in cards:
		is_permanent = card.get("is_permanent")

		# Permanent cards bypass all date/time filters
		if not is_permanent:
			if not _card_is_in_its_dates(card, schedule.today):
				continue
			if _hidden_by_the_hours(card.name, schedule):
				continue

		shown.append(card)

		if is_permanent:
			result_permanent.append(card)
		else:
			result_normal.append(card)

	# //// Neoffice — the items of all the cards shown are read together (see _cards_with_items), not one card at a time.
	_cards_with_items(shown)

	# Permanent cards at the end
	return result_normal + result_permanent


def _cards_outside_hours(restaurant, schedule):
	"""The active cards of a restaurant that its opening hours keep off the till right now, in the order of their names.

	Those the hours name and do not show, within their dates. A card they name nowhere and the permanent card are
	always shown; an inactive card, or one outside its dates, is no card to fetch.
	"""
	hidden = sorted(schedule.scheduled - schedule.shown) if schedule.filtering else []
	if not hidden:
		return []
	cards = frappe.get_all(
		"Restaurant Card",
		filters={"name": ["in", hidden], "is_active": 1, "is_permanent": 0},
		or_filters=scope.restaurant_or_filters(restaurant),
		fields=_card_fields(),
		order_by="card_name asc",
	)
	return [card for card in cards if _card_is_in_its_dates(card, schedule.today)]


@frappe.whitelist()
def get_other_cards(restaurant=None):
	"""The restaurant's other cards, the ones its opening hours keep off the till right now: what the « ⋯ » of the card
	row offers (NeoResto lot 1, task 25). The restaurant is the one named, else the till's own.

	Only the active cards of that restaurant, within their dates, that the hours name and do not show: never an inactive
	card, a card outside its dates, the permanent card, a card the hours name nowhere, or another restaurant's card.
	What each card holds is not sent; the till asks for it when a card is picked (`open_card_outside_hours`).
	"""
	permissions.require("Restaurant Card", "read")
	restaurant = restaurant or scope.current_restaurant()
	# A user kept to another restaurant by a user permission reads none of this one's
	permissions.require_restaurant(restaurant)
	cards = _cards_outside_hours(restaurant, _cards_of_the_hours(restaurant))
	return scope.stamp(
		[{field: card[field] for field in ("name", "card_name", "description", "image")} for card in cards],
		restaurant,
	)


def check_card_can_be_opened(card_name, restaurant=None):
	"""A card of the restaurant's that a till may fetch, as the till lists it (without its items), else a refusal.

	Whoever may sell at a till, for a card of the restaurant of that till (the one named, else the user's own): a caller
	that is not a desk account with a till, a user kept to another restaurant by a user permission and a card of another
	restaurant are refused (PermissionError), a card that does not exist is reported so (DoesNotExistError), and a card
	that is inactive or outside its dates is no card to fetch (ValidationError). Whether the hours show the card
	at this moment is not asked: the caller decides what that changes.
	"""
	from pos_next.api.cash_entry import require_till_user

	# Before anything is looked up: a visitor and a portal account learn nothing, not even which cards exist
	require_till_user()
	permissions.require("Restaurant Card", "read")
	restaurant = restaurant or scope.current_restaurant()
	permissions.require_restaurant(restaurant)
	# By its name, and the record's own rules (a user permission on its restaurant)
	permissions.require("Restaurant Card", "read", card_name)
	row = (
		frappe.db.get_value("Restaurant Card", card_name, [*_card_fields(), "is_active"], as_dict=True)
		if card_name
		else None
	)
	if not row:
		frappe.throw(_("{0} {1} not found").format(_("Restaurant Card"), card_name), frappe.DoesNotExistError)
	if scope.restaurant_of_record("Restaurant Card", card_name) != restaurant:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	if not row.is_active or not _card_is_in_its_dates(row, _hours_now()[0]):
		frappe.throw(_("This card is not available"))
	card = frappe._dict({field: row[field] for field in _card_fields()})
	return scope.stamp([card], restaurant)[0]


@frappe.whitelist()
def open_card_outside_hours(card_name, restaurant=None, authorization_token=None):
	"""One card of the restaurant's with its items, for the till to open by hand (NeoResto lot 1, task 25).

	The answer is shaped as the cards of `get_active_cards`. A card the opening hours show is served as it is. A card
	they keep off the till right now is the one a cashier fetches from the « ⋯ » of the card row, and opening it goes
	through the authorization gate as « Open a card outside its hours »: opt-in, nothing is asked until a
	POS Authorization Rule names the action, and then `authorization_token` must carry a manager's grant, bound to
	the card and to the till of the caller's open shift (read here, never taken from the client).
	The grant is given back when the card cannot be read after it was spent.
	"""
	from pos_next.authorization import grants
	from pos_next.authorization.actions.card_hours import ACTION_OPEN_CARD_OUTSIDE_HOURS, open_card_context
	from pos_next.authorization.gate import enforce_context

	restaurant = restaurant or scope.current_restaurant()
	card = check_card_can_be_opened(card_name, restaurant)
	schedule = _cards_of_the_hours(restaurant)
	if not card.is_permanent and _hidden_by_the_hours(card.name, schedule):
		enforce_context(
			ACTION_OPEN_CARD_OUTSIDE_HOURS,
			open_card_context(card.name, scope.current_profile()),
			authorization_token,
			reference=card.name,
		)
	try:
		return _card_with_items(card)
	except Exception:
		grants.release(authorization_token, card.name)
		raise


@frappe.whitelist()
def get_active_menus(restaurant=None):
	"""Fetch the active menus of one restaurant (the till's own unless one is named) with their courses."""
	import json

	permissions.require("Restaurant Menu", "read")
	restaurant = restaurant or scope.current_restaurant()
	# //// Neoffice — see get_kds_orders (maintenance#2296)
	permissions.require_not_kept_out(restaurant)
	filters = {"is_active": 1}
	menus = scope.stamp(
		frappe.get_all(
			"Restaurant Menu",
			filters=filters,
			or_filters=scope.restaurant_or_filters(restaurant),
			# //// Neoffice — the kind of a menu (of the card or of the day) is read where the site has it (a site not migrated yet has no column: every menu is of the day)
			fields=menu_edit._menu_fields("name", "menu_name", "price", "description", "image", "available_from", "available_to"),
			# //// Neoffice — the order of the till's « Menus » tab: by name, the menus of the day before those of the card (below). A menu used to stand where its card row stood (22.12.2026)
			order_by="menu_name asc",
		),
		restaurant,
	)

	# //// Neoffice — a dish carries the days of the week it is offered (menu of the day set up for the week, asked 13.12.2026):
	# //// the till shows the dishes of today. A menu all of whose dishes are for other days is not sold today.
	shown = menu_edit.offered_today(menus)

	# The units of the items of all the menus shown, read together (two queries for the call, not one per menu): a line made
	# from a course item is in the unit of its item (task 22)
	units = item_units.units_of([course.get("item") for _menu, courses in shown for course in courses])
	# //// Neoffice — and the price of each dish alone: another dish may be had at the difference of the prices (layer 3b, 14.12.2026)
	codes = list({course.get("item") for _menu, courses in shown for course in courses if course.get("item")})
	# //// Neoffice — the price of the till's price list first, else the standard rate (a dish made by the card step has the first only; asked on 20.12.2026)
	prices = item_prices.selling_rates(codes)

	result = []
	for menu, courses in shown:
		# Group by course_name
		grouped = {}
		for course in courses:
			cn = course.get("course_name")
			if cn not in grouped:
				# //// Neoffice — the dishes a guest takes in the course (a menu of the card: two of four), one unless the menu says otherwise
				grouped[cn] = {
					"course_name": cn,
					"sort_order": course.get("sort_order", 0),
					"choose": max(1, cint(course.get("choose")) or 1),
					"items": [],
				}
			# //// Neoffice — what a guest pays more than the menu when he takes the dish (gastro menus, layer 3, 13.12.2026)
			entry = {
				"item": course.get("item"),
				"item_name": course.get("item_name"),
				"supplement": flt(course.get("supplement"), 2),
				"price": flt(prices.get(course.get("item")), 2),
			}
			grouped[cn]["items"].append(item_units.stamp(entry, units.get(entry["item"])))

		menu["courses"] = sorted(grouped.values(), key=lambda x: x["sort_order"])
		menu["is_card_menu"] = cint(menu.get("is_card_menu"))
		menu["dish_change"] = menu_edit.dish_change(menu)
		# //// Neoffice — when the menu is served and by how many guests at least (gastro menus, layer 2): the till shows the menu with its own clock
		menu.update(menu_edit.served(menu))
		menu.pop("served_days", None)
		result.append(menu)

	return sorted(result, key=lambda menu: menu["is_card_menu"])


# //// Neoffice — the menus edited at the till (13.12.2026): read with their courses and the days of each dish, written whole, and the
# //// articles a manager can put in a course. The rules live in pos_next/restaurant/menu_edit.py.
@frappe.whitelist()
def get_menus_to_edit(restaurant=None):
	"""Every menu of the restaurant (on or off) with its courses, the days of each dish, and today's weekday (a menu manager's)."""
	return menu_edit.read_for_edit(restaurant or scope.current_restaurant())


@frappe.whitelist(methods=["POST"])
def save_menu(menu, restaurant=None):
	"""Write a menu of the restaurant: a new one, or the one named (`name`), with all its courses as sent (a menu manager's)."""
	import json

	if isinstance(menu, str):
		try:
			menu = json.loads(menu)
		except ValueError:
			frappe.throw(_("Not permitted"), frappe.PermissionError)
	return menu_edit.save(menu, restaurant or scope.current_restaurant())


@frappe.whitelist(methods=["POST"])
def remove_menu(menu: str, restaurant=None):
	"""Take a menu of the restaurant away (a menu manager's): deleted when it was never sold, else switched off."""
	return menu_edit.remove(menu, restaurant or scope.current_restaurant())


@frappe.whitelist()
def search_menu_dishes(text=None, restaurant=None):
	"""The articles for sale whose name holds the text: what a manager may add to a course of a menu."""
	return menu_edit.find_dishes(text, restaurant or scope.current_restaurant())


@frappe.whitelist()
def get_restaurant_settings(restaurant=None):
	"""Return a restaurant's opening hours, current status and settings (the till's restaurant by default).

	The answer holds what the till's screens read, and nothing else: the settings dialog (hours, tips, QR and
	takeaway ordering), the restaurant store's flags, the card editor (hours) and the reservation dialog (default
	duration and channels). Whatever only the server uses — the reminder and no-show rules, online booking, the
	restaurant's e-mail — stays out. It answers whoever reads the restaurant from a desk account (a cashier, a manager),
	and only for a restaurant he may read: a portal account is refused, and per-restaurant user permissions apply. The
	runner's tablet and the kitchen's read whether their restaurant's runner step is on and the popup and the sound of
	the kitchen alerts, and nothing else (pos_next.restaurant.devices).
	"""
	# //// Neoffice — the kitchen's tablet reads its restaurant's alerts the way the runner's reads its runner switch (NeoResto lot 1, Daniel, 01.11): this call, cut to its own restaurant, and only the shape `screen_settings` gives
	device = devices.screen_device(devices.KITCHEN, devices.RUNNER)
	if device:
		restaurant, _station = devices.cut_to_device(device, restaurant)
		return devices.screen_settings(restaurant)
	permissions.require("Restaurant", "read")
	settings = restaurant_config.get_restaurant_settings(restaurant)
	if not settings:
		# No restaurant yet: nothing is set up, the restaurant features stay off
		return {"opening_hours": [], "is_open": True, "current_slot": None}
	permissions.require_restaurant(settings.name)

	hours = []
	for row in settings.opening_hours or []:
		hours.append({
			"day_of_week": row.day_of_week,
			"from_time": _format_time(row.from_time),
			"to_time": _format_time(row.to_time),
			"label": row.label,
			"restaurant_card": row.restaurant_card,
		})

	is_open, current_slot = _check_restaurant_open(hours)

	# Takeaway is a setting of the till (one POS Settings row per POS Profile), not of the restaurant: read the row of
	# the user's open till (maintenance#1981: get_single_value read a stray row of tabSingles, whatever the till says)
	till = scope.till_settings(scope.current_profile(), ["enable_takeaway", "takeaway_card"])

	return {
		# Which restaurant the settings on screen are: a save goes back to the same one (restaurant store)
		"restaurant": settings.name,
		"opening_hours": hours,
		"is_open": is_open,
		"current_slot": current_slot,
		"enable_runner": bool(settings.enable_runner),
		# //// Neoffice — how the courses reach the kitchen, the restaurant's choice (NeoResto lot 1, Daniel, 01.11: « Oui, les deux modes »)
		"service_rhythm": service_families.normalise_rhythm(settings.get("service_rhythm")),
		# //// Neoffice — what the till does when a dish of a composed menu is taken off, the restaurant's choice (14.12.2026); the price is kept unless it asks the waiter
		"menu_dish_removal": menu_edit.dish_removal(settings),
		# //// Neoffice — what a sold-out dish does at the till, the restaurant's choice (NeoResto lot 1, Daniel, 02.11: « c'est le patron qui décide si on grise ou pas »); on unless the restaurant switched it off
		"grey_out_sold_out": settings.get("grey_out_sold_out") in (None, 1, True, "1"),
		# //// Neoffice — whether the till asks how many people are seated the first time a table is opened, the restaurant's choice (NeoResto lot 1, covers); on unless it switched it off
		"ask_covers_on_open": covers_module.asks_on_open(settings),
		# //// Neoffice — whether the restaurant hands out beepers, and whether the till asks the number by itself or only from a button (none until it chose), and how many it owns (NeoResto, beepers layer 1)
		"beeper_mode": beepers_module.mode(settings),
		"beeper_count": beepers_module.count(settings),
		# //// Neoffice — the minutes after which a served, quiet table is marked « Cash in? » on the floor plan, the restaurant's choice (the product owner, 08.11.2026); 45 unless it says otherwise, 0 for never
		"remind_to_cash_in_minutes": open_orders.reminder_minutes(settings.name),
		# //// Neoffice — the minutes after which a table waiting to be cleaned is marked « Guests left? », the restaurant's choice (the product owner, 08.11.2026); 30 unless it says otherwise, 0 for never
		"ask_if_guests_left_minutes": guests_left.reminder_minutes(settings.name),
		"enable_takeaway": bool(till.enable_takeaway),
		"takeaway_card": till.takeaway_card or None,
		"enable_tips": bool(settings.enable_tips),
		"auto_detect_tip": bool(settings.auto_detect_tip),
		"tip_item": settings.tip_item,
		"tip_account": settings.tip_account,
		"enable_qr_ordering": bool(settings.enable_qr_ordering),
		"guest_menu": settings.guest_menu,
		# The entry that prints the QR of the public menu shows only where the restaurant switched it on
		"enable_public_menu": bool(settings.enable_public_menu),
		"qr_order_validation": settings.qr_order_validation or "Direct to Kitchen",
		"guest_account_mode": settings.guest_account_mode or "Not Proposed",
		"token_expiry_mode": settings.token_expiry_mode or "On Table Close",
		"token_expiry_days": settings.token_expiry_days,
		"enable_web_takeaway": bool(settings.enable_web_takeaway),
		"takeaway_menu": settings.takeaway_menu,
		# The reservation dialog reads these two
		"default_reservation_duration": settings.default_reservation_duration,
		"reservation_channels": settings.reservation_channels,
		# //// Neoffice — the popup and the sound of the kitchen alerts: the settings of the till this user works at, else of the restaurant's oldest (NeoResto lot 1, Daniel, 01.11)
		"kitchen_alerts": kitchen_alerts.kitchen_alert_settings(settings.name, scope.current_profile()),
	}


def _restaurant_to_save(restaurant=None):
	"""The Restaurant a settings save applies to: the one named, else the till's own.

	A site that saves its first restaurant settings from the till has no restaurant yet: it gets the default one, made
	as the user who saves, who must be allowed to create a restaurant. A site that has restaurants and none the save
	can name (the user's till is not a restaurant till, or every restaurant is disabled) gets no new one: a second
	restaurant named after the company would collide with the first, and settings belong to a restaurant chosen on
	purpose.
	"""
	name = restaurant or restaurant_config.get_restaurant_settings().get("name")
	if not name:
		if frappe.db.count("Restaurant"):
			frappe.throw(
				_(
					"These settings belong to a restaurant, and none is named: open the till of a restaurant, or name"
					" the restaurant of this till in its POS Settings"
				)
			)
		permissions.require("Restaurant", "create")
		name = restaurant_config.create_default_restaurant(ignore_permissions=False)
	if not name:
		frappe.throw(_("No restaurant is set up yet"))
	return frappe.get_doc("Restaurant", name)


def _save_settings(settings, restaurant, allowed):
	"""Write the fields `settings` names (among `allowed`) onto a restaurant and save it, as the user."""
	import json

	# The restaurant's settings are its managers' (the till's `manage_settings`), not a cashier's
	permissions.require("Restaurant", "write", restaurant)

	if isinstance(settings, str):
		settings = json.loads(settings)

	unknown = [field for field in settings if field not in allowed]
	if unknown:
		frappe.throw(_("Unknown restaurant setting: {0}").format(", ".join(unknown)))

	doc = _restaurant_to_save(restaurant)
	for field, value in settings.items():
		if field != "opening_hours":
			doc.set(field, value)
			continue
		doc.set("opening_hours", [])
		for row in value or []:
			doc.append("opening_hours", {
				"day_of_week": row.get("day_of_week"),
				"from_time": row.get("from_time"),
				"to_time": row.get("to_time"),
				"label": row.get("label"),
				"restaurant_card": row.get("restaurant_card"),
			})

	doc.save()
	return doc


@frappe.whitelist()
def save_restaurant_settings(settings, restaurant=None):
	"""Save a restaurant's settings from the POS frontend (the till's restaurant by default).

	`settings` maps field names to values, the opening hours being a list of rows; only the fields it names change.
	"""
	_save_settings(
		settings,
		restaurant,
		(*restaurant_config.SETTINGS_FIELDS, *restaurant_config.RESTAURANT_ONLY_SETTINGS, "opening_hours"),
	)
	return {"status": "success"}


@frappe.whitelist()
def save_tip_settings(settings, restaurant=None):
	"""Save a restaurant's tip settings and auto-create its TIP item/account if needed.

	`settings` carries `enable_tips` and/or `auto_detect_tip`.
	"""
	doc = _save_settings(settings, restaurant, ("enable_tips", "auto_detect_tip"))

	return {
		"status": "success",
		"tip_item": doc.tip_item,
		"tip_account": doc.tip_account,
	}


@frappe.whitelist()
def get_restaurant_status(restaurant=None):
	"""Lightweight endpoint returning restaurant open/closed status and card availability."""
	permissions.require("Restaurant", "read")

	# Get opening hours
	settings = restaurant_config.get_restaurant_settings(restaurant)
	hours = [
		{
			"day_of_week": r.day_of_week,
			"from_time": str(r.from_time) if r.from_time else None,
			"to_time": str(r.to_time) if r.to_time else None,
			"label": r.label,
		}
		for r in settings.opening_hours or []
	]

	# No restaurant, or no hours defined: the restaurant is considered always open, no warnings
	if not hours:
		return {"is_open": True, "current_slot": None, "has_active_cards": True, "warning": None}

	is_open, current_slot = _check_restaurant_open(hours)

	if not is_open:
		return {"is_open": False, "current_slot": None, "has_active_cards": False, "warning": None}

	# Check if there are active cards for the current time
	active_cards = get_active_cards(settings.name)
	has_active_cards = len(active_cards) > 0

	warning = None
	if not has_active_cards:
		slot_label = current_slot or ""
		warning = _("No active card for the current time slot{0}").format(
			" ({0})".format(slot_label) if slot_label else ""
		)

	return {
		"is_open": is_open,
		"current_slot": current_slot,
		"has_active_cards": has_active_cards,
		"warning": warning,
	}


def _format_time(val):
	"""Format a Frappe time value (timedelta or string) to HH:MM for HTML input compatibility."""
	if not val:
		return None
	import datetime
	if isinstance(val, datetime.timedelta):
		total_seconds = int(val.total_seconds())
		hours = total_seconds // 3600
		minutes = (total_seconds % 3600) // 60
		return f"{hours:02d}:{minutes:02d}"
	# String: ensure HH:MM format
	s = str(val)
	parts = s.split(":")
	if len(parts) >= 2:
		return f"{int(parts[0]):02d}:{int(parts[1]):02d}"
	return s


def _check_restaurant_open(hours):
	"""Check if the restaurant is currently open based on opening hours.
	Returns (is_open: bool, current_slot_label: str or None).
	"""
	import calendar

	from frappe.utils import get_time, getdate, nowdate, nowtime

	if not hours:
		return True, None

	today_name = calendar.day_name[getdate(nowdate()).weekday()]
	now = get_time(nowtime())

	day_slots = [h for h in hours if h.get("day_of_week") == today_name]

	if not day_slots:
		# No hours defined for today = closed
		return False, None

	for slot in day_slots:
		ft_str = slot.get("from_time")
		tt_str = slot.get("to_time")
		if not ft_str or not tt_str:
			continue

		ft = get_time(ft_str)
		tt = get_time(tt_str)

		if ft <= tt:
			# Normal range
			if ft <= now <= tt:
				return True, slot.get("label")
		else:
			# Midnight-spanning range
			if now >= ft or now <= tt:
				return True, slot.get("label")

	return False, None


# ─── Preparation Workflow System ─────────────────────────────────────────────

# Default workflow steps used when no Preparation Workflow is configured
DEFAULT_WORKFLOW_STEPS = [
	{"step_name": "Pending", "color": "#EAB308", "allow_edit": 1},
	{"step_name": "Preparing", "color": "#3B82F6", "allow_edit": 0},
	{"step_name": "Ready", "color": "#22C55E", "allow_edit": 0},
]


def _resolve_workflow(station_name=None, item_code=None):
	"""Resolve the applicable workflow steps for a station/item combination.

	Priority:
	1. Product-level workflow (via Preparation Workflow applicable_items)
	2. Per-item workflow override on Preparation Station Item
	3. Station-level workflow on Preparation Station
	4. Default Preparation Workflow (is_default=1)
	5. Hardcoded DEFAULT_WORKFLOW_STEPS constant
	"""
	# 1. Check if item has a workflow assigned via Preparation Workflow applicable_items
	if item_code and frappe.db.exists("DocType", "Preparation Workflow Item"):
		wf_with_item = frappe.db.sql("""
			SELECT parent FROM `tabPreparation Workflow Item`
			WHERE item = %s LIMIT 1
		""", item_code, as_dict=True)
		if wf_with_item:
			return _get_workflow_steps(wf_with_item[0].parent)

	if station_name:
		try:
			station = frappe.get_cached_doc("Preparation Station", station_name)
		except Exception:
			return DEFAULT_WORKFLOW_STEPS

		# Check per-item override
		if item_code and station.items:
			for item_row in station.items:
				if item_row.item == item_code and getattr(item_row, "workflow", None):
					return _get_workflow_steps(item_row.workflow)

		# Station-level workflow
		if getattr(station, "workflow", None):
			return _get_workflow_steps(station.workflow)

	# Default workflow
	default_wf = frappe.db.get_value("Preparation Workflow", {"is_default": 1}, "name")
	if default_wf:
		return _get_workflow_steps(default_wf)

	return DEFAULT_WORKFLOW_STEPS


def _get_workflow_steps(workflow_name):
	"""Fetch ordered steps from a Preparation Workflow document."""
	steps = frappe.get_all(
		"Preparation Workflow Step",
		filters={"parent": workflow_name, "parenttype": "Preparation Workflow"},
		fields=["step_name", "color", "allow_edit"],
		order_by="idx asc"
	)
	return steps or DEFAULT_WORKFLOW_STEPS


def _stations_using_workflows(names):
	"""The stations that name each of the workflows, as {workflow: [station names]}: a workflow one of them names cannot be deleted."""
	if not names:
		return {}
	used = {}
	for row in frappe.get_all(
		"Preparation Station",
		filters={"workflow": ["in", list(names)]},
		fields=["workflow", "name", "station_name"],
		order_by="station_name asc",
	):
		used.setdefault(row.workflow, []).append(row.station_name or row.name)
	return used


@frappe.whitelist()
def get_preparation_workflows():
	"""Fetch all preparation workflows with their steps for the editor."""
	permissions.require("Preparation Workflow", "read")
	workflows = frappe.get_all(
		"Preparation Workflow",
		fields=["name", "workflow_name", "is_default"],
		order_by="is_default desc, workflow_name asc"
	)
	# The stations that name each workflow (the editor shows what uses it, and offers « Delete » only where nothing does)
	used = _stations_using_workflows([wf.name for wf in workflows])
	for wf in workflows:
		wf["stations"] = used.get(wf.name, [])
		wf["steps"] = frappe.get_all(
			"Preparation Workflow Step",
			filters={"parent": wf.name, "parenttype": "Preparation Workflow"},
			fields=["step_name", "color", "allow_edit"],
			order_by="idx asc"
		)
		wf["applicable_items"] = []
		if frappe.db.exists("DocType", "Preparation Workflow Item"):
			wf["applicable_items"] = [
				r.item for r in frappe.get_all(
					"Preparation Workflow Item",
					filters={"parent": wf.name},
					fields=["item"]
				)
			]
	return workflows


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def save_preparation_workflow(
	name: str | None,
	workflow_name=None,
	steps=None,
	is_default=None,
	applicable_items=None,
):
	"""Save a preparation workflow and its steps."""
	# //// Neoffice — its caller is the till (WorkflowEditor), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	# And whoever may write a workflow (not a cashier), saved as that user
	permissions.require("Preparation Workflow", "write", name)
	import json
	if isinstance(steps, str):
		steps = json.loads(steps)
	if isinstance(applicable_items, str):
		applicable_items = json.loads(applicable_items)

	doc = frappe.get_doc("Preparation Workflow", name)
	if workflow_name:
		doc.workflow_name = workflow_name
	if is_default is not None:
		if int(is_default):
			# Unset other defaults
			frappe.db.sql("UPDATE `tabPreparation Workflow` SET is_default=0 WHERE name != %s", name)
		doc.is_default = int(is_default)
	if steps is not None:
		doc.steps = []
		for i, s in enumerate(steps):
			if s.get("step_name"):
				doc.append("steps", {
					"step_name": s["step_name"],
					"color": s.get("color") or "#6B7280",
					"allow_edit": 1 if i == 0 else 0,
				})
	if applicable_items is not None and hasattr(doc, "applicable_items"):
		doc.applicable_items = []
		for item_code in applicable_items:
			doc.append("applicable_items", {"item": item_code})
	doc.save()
	return {"status": "success"}


@frappe.whitelist()
def create_preparation_workflow(workflow_name, steps=None):
	"""Create a new preparation workflow."""
	# //// Neoffice — its caller is the till (WorkflowEditor), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	# And whoever may create a workflow (not a cashier), made as that user
	permissions.require("Preparation Workflow", "create")
	import json
	if isinstance(steps, str):
		steps = json.loads(steps)
	if not steps:
		steps = [
			{"step_name": "Pending", "color": "#EAB308", "allow_edit": 1},
			{"step_name": "Preparing", "color": "#3B82F6", "allow_edit": 0},
			{"step_name": "Ready", "color": "#22C55E", "allow_edit": 0},
		]
	doc = frappe.get_doc({
		"doctype": "Preparation Workflow",
		"workflow_name": workflow_name,
		"steps": [{"step_name": s["step_name"], "color": s.get("color", "#6B7280"), "allow_edit": s.get("allow_edit", 0)} for s in steps]
	})
	doc.insert()
	return doc.as_dict()


@frappe.whitelist()
def delete_preparation_workflow(name: str):
	"""Delete a preparation workflow."""
	# //// Neoffice — its caller is the till (WorkflowEditor), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	# And whoever may delete a workflow (not a cashier), deleted as that user
	permissions.require("Preparation Workflow", "delete", name)
	# Say why a delete is refused, in the till's words: the link check alone answers « linked with Preparation Station » and the till
	# showed only « Failed to delete workflow »
	if frappe.db.get_value("Preparation Workflow", name, "is_default"):
		frappe.throw(_("The default workflow cannot be deleted: make another one the default first."))
	stations = _stations_using_workflows([name]).get(name)
	if stations:
		frappe.throw(
			_("This workflow is used by {0}: give them another workflow first.").format(", ".join(stations))
		)
	frappe.delete_doc("Preparation Workflow", name)
	return {"status": "success"}


@frappe.whitelist()
def get_station_workflows(restaurant=None):
	"""Fetch the active stations of the restaurant (the till's own unless one is named) with their resolved workflow steps."""
	# Whoever reads the stations from a desk account (a cashier, a manager; a kitchen tablet runs on a desk account
	# that holds a till role), and the restaurant they belong to (per-restaurant user permissions)
	permissions.require("Preparation Station", "read")
	restaurant = restaurant or scope.current_restaurant()
	permissions.require_restaurant(restaurant)
	stations = scope.stamp(
		frappe.get_all(
			"Preparation Station",
			filters={"is_active": 1},
			or_filters=scope.restaurant_or_filters(restaurant),
			fields=["name", "station_name", "color"],
			order_by="station_name",
		),
		restaurant,
	)

	# Safely check for workflow field
	has_workflow = frappe.db.has_column("Preparation Station", "workflow")

	for station in stations:
		if has_workflow:
			station["workflow"] = frappe.db.get_value("Preparation Station", station.name, "workflow")
		station["steps"] = _resolve_workflow(station_name=station.name)

		# Fetch per-item workflow overrides
		item_fields = ["item", "item_name"]
		if frappe.db.has_column("Preparation Station Item", "workflow"):
			item_fields.append("workflow")
		station["items"] = frappe.get_all(
			"Preparation Station Item",
			filters={"parent": station.name},
			fields=item_fields
		)

	return {
		"stations": stations,
		"default_steps": DEFAULT_WORKFLOW_STEPS
	}


@frappe.whitelist()
def get_next_step(station_name, current_step, item_code=None):
	"""Get the next workflow step for a given station/item and current step."""
	permissions.require("Preparation Workflow", "read")
	steps = _resolve_workflow(station_name, item_code)
	step_names = [s["step_name"] for s in steps]

	if current_step not in step_names:
		return steps[0] if steps else None

	current_idx = step_names.index(current_step)
	if current_idx + 1 < len(step_names):
		return steps[current_idx + 1]

	# At last step -> next is Delivered
	return {"step_name": "Delivered", "color": "#6B7280", "allow_edit": 0}


@frappe.whitelist()
def get_runner_orders(area: str | None = None, restaurant=None):
	"""Fetch orders with items ready for pickup (done at the last station of their way, not yet Delivered).

	Args:
		area: Optional area name to filter tables by area.
		restaurant: The restaurant whose orders are wanted (the till's own by default).
	Each order says the label of its table (`table_display_name`) and each line the label of its station
	(`station_name`).
	"""
	# //// Neoffice — it is called from the runner screen and floor plan, run by desk accounts, so a desk
	# //// account is required (cash_entry.require_system_user).
	from pos_next.api.cash_entry import require_system_user

	# Or the runner's tablet: the orders of its restaurant (pos_next.restaurant.devices)
	device = devices.screen_device(devices.RUNNER)
	if device:
		restaurant, _station = devices.cut_to_device(device, restaurant)
	else:
		require_system_user()
	restaurant = restaurant or scope.current_restaurant()
	# //// Neoffice — see get_kds_orders (maintenance#2296)
	if not device:
		permissions.require_not_kept_out(restaurant)
	# //// Neoffice — the takeaway flag and number go to the runner's card too: « Hand over » instead of « Deliver » (task 38b)
	order_fields = ["name", "customer", "restaurant_table", "kds_status", "creation", "modified",
				"is_takeaway", "takeaway_number"]
	raw_orders = frappe.get_all(
		"Sales Invoice",
		filters={"docstatus": 0},
		fields=order_fields
	)
	# //// Neoffice — a dish of a table already paid still has to be carried to it: the runner lists it until it is
	# //// delivered (neoffice-maintenance#2163, restaurant.paid_orders)
	raw_orders += paid_orders.paid_orders_at_the_kitchen(order_fields)

	orders = scope.keep_orders_of([o for o in raw_orders if o.get("restaurant_table")], restaurant)

	# Filter by area if specified
	if area:
		area_tables = set(frappe.get_all("Restaurant Table",
			filters={"area": area}, pluck="name"))
		orders = [o for o in orders if o.restaurant_table in area_tables]

	item_fields = ["name", "item_code", "item_name", "qty", "description"]
	has_instructions = frappe.db.has_column("Sales Invoice Item", "posa_special_instructions")
	has_item_kds = frappe.db.has_column("Sales Invoice Item", "kds_status")
	has_prep_station = frappe.db.has_column("Sales Invoice Item", "preparation_station")
	has_modifiers = frappe.db.has_column("Sales Invoice Item", "posa_item_modifiers")

	if has_instructions:
		item_fields.append("posa_special_instructions")
	if has_item_kds:
		item_fields.append("kds_status")
	if has_prep_station:
		item_fields.append("preparation_station")
	if has_modifiers:
		item_fields.append("posa_item_modifiers")
	# //// Neoffice — the family each line was stored with: the runner's card draws its dishes in sections by family (Daniel, 01.11)
	if frappe.db.has_column("Sales Invoice Item", "service_family"):
		item_fields.append("service_family")
	# //// Neoffice — the lines of one guest's menu share a group, so that the note shows them as one line (gastro menus, layer 1)
	if frappe.db.has_column("Sales Invoice Item", "menu_group"):
		item_fields.append("menu_group")
	# //// Neoffice — and what the dish costs more than the menu (gastro menus, layer 3, 13.12.2026)
	if frappe.db.has_column("Sales Invoice Item", "menu_supplement"):
		item_fields.append("menu_supplement")
	# //// Neoffice — the units cooked and delivered of each line: the runner carries the units at the pass, not always the whole line
	has_unit_counters = _has_unit_counters()
	if has_unit_counters:
		item_fields += ["kds_ready_qty", "kds_delivered_qty"]
	# //// Neoffice — when each line left for the kitchen (see get_kds_orders)
	if frappe.db.has_column("Sales Invoice Item", "kds_sent_at"):
		item_fields.append("kds_sent_at")
	# //// Neoffice — whether each line left ahead of its course and when it was called (see get_kds_orders): the runner counts from the call
	item_fields += _ahead_fields()
	# //// Neoffice — where each dish is in the chain of its stations: the runner takes it at the last one (25.12.2026)
	item_fields += dish_way.fields()

	# Build station map for enrichment (individual items + item groups)
	all_stations = frappe.get_all(
		"Preparation Station",
		filters={"is_active": 1},
		or_filters=scope.restaurant_or_filters(restaurant),
		fields=["name", "station_name", "color", "station_type"],
	)
	station_labels = {st.name: st.station_name for st in all_stations}
	# The type of each line's station (Kitchen, Bar, Other): the list of tables says « dishes ready » only when a dish is,
	# a line of a kitchen (NeoResto lot 1, task 26)
	station_types = {st.name: st.station_type for st in all_stations}

	# //// Neoffice — the flows say where a dish is prepared and on which pass the runner takes it (22.12.2026): read once for the call
	_flows = flows.load(restaurant)
	_in_service, _on_paper = set(station_labels), paper_only_stations()

	# //// Neoffice — what the loop asks of each order, read once for all of them (26.12.2026, see get_kds_orders)
	_names = [order.name for order in orders]
	_lines, _where_of = open_orders.lines_by_order(_names, item_fields), routing.where_of(_names)
	_tables = _tables_of(orders)
	_station_for = _finder_of_stations(restaurant, _flows)

	result = []
	for order in orders:
		_where = _where_of[order.name]
		_flow = flows.choose(_flows, **_where)
		items = _lines[order.name]

		ready_items = []
		for item in items:
			item_status = item.get("kds_status", "")
			if not item_status or item_status == "Delivered":
				continue
			# //// Neoffice — a line sent AHEAD of its course whose call has not come is not the runner's: the kitchen may have finished it, and it waits
			# //// for the room (NeoResto lot 1, the service rhythm, Daniel, 01.11: « Prêt d'avance », not offered to the runner until it is called)
			if _is_uncalled(item):
				continue

			# Resolve station (individual item > item group fallback)
			station_id = item.get("preparation_station") or ""
			# //// Neoffice — through the one routing rule: the flow the order takes (22.12.2026)
			if not station_id:
				station_id = _station_for(item.item_code, **_where) or ""
			# Persist resolved station to DB
			if station_id and not item.get("preparation_station"):
				frappe.db.set_value("Sales Invoice Item", item.name, "preparation_station", station_id, update_modified=False)
			# //// Neoffice — a dish that went on is carried from the station where it ended (25.12.2026)
			if dish_way.passed(item):
				item["preparation_station"] = station_id = dish_way.station_of(item)
			item.pop(dish_way.PASSED, None)

			# //// Neoffice — what the runner carries of the line (kitchen test of 01.11, a line marked ready in part): the units at the
			# //// pass. A line cooked in part (Pending or Preparing with units cooked) is the runner's for those units only; a line with
			# //// nothing at the pass is not listed. Its `qty` is the units to carry and `ordered_qty` the quantity of the line, so that
			# //// every count by quantity stays right and the card can say « 4 of 6 ».
			ordered_qty = flt(item.qty, _QTY_PRECISION)
			cooked_in_part = (
				has_unit_counters and item_status in ("Pending", "Preparing") and flt(item.get("kds_ready_qty")) > 0
			)
			if cooked_in_part:
				at_the_pass = _units_at_the_pass(
					item_status, ordered_qty, item.get("kds_ready_qty"), item.get("kds_delivered_qty")
				)
				listed = at_the_pass > 0
			elif item_status == "Ready":
				at_the_pass = _units_at_the_pass(
					item_status, ordered_qty, item.get("kds_ready_qty"), item.get("kds_delivered_qty")
				)
				listed = at_the_pass > 0
			else:
				# //// Neoffice — still to do, or at the stove: the runner is called when the station says « ready ». The steps a station had before its flow held them could end before it (25.12.2026)
				at_the_pass, listed = 0, False

			if listed:
				item["qty"] = at_the_pass
				item["ordered_qty"] = ordered_qty
				if has_unit_counters:
					item["kds_ready_qty"] = flt(item.get("kds_ready_qty"), _QTY_PRECISION)
					item["kds_delivered_qty"] = flt(item.get("kds_delivered_qty"), _QTY_PRECISION)
				# Enrich with station info
				# //// Neoffice — the station was resolved above for the table's area: the line shows THAT station, not the first
				# //// one that holds the item (restaurant flow, layer 1)
				if station_id:
					if not item.get("preparation_station"):
						item["preparation_station"] = station_id
					try:
						station_doc = frappe.get_cached_doc("Preparation Station", station_id)
						item["station_color"] = station_doc.color
						# //// Neoffice — where the runner picks the dish up: the pass it is put on in this flow, else its own station (a runner screen is one place's, 22.12.2026)
						item["pickup_place"] = flows.pickup_place(_flow, station_id, _in_service, _on_paper)
					except Exception:
						item["station_color"] = "#6B7280"
				else:
					item["station_color"] = "#6B7280"

				# The label of the station beside its name (a station of another restaurant is looked up once)
				shown_station = item.get("preparation_station") or station_id
				if shown_station:
					if shown_station not in station_labels:
						found = frappe.db.get_value(
							"Preparation Station", shown_station, ["station_name", "station_type"], as_dict=True
						) or {}
						station_labels[shown_station] = found.get("station_name") or shown_station
						station_types[shown_station] = found.get("station_type")
					item["station_name"] = station_labels[shown_station]
					item["station_type"] = station_types.get(shown_station)

				ready_items.append(item)

		if ready_items:
			table_info = _tables.get(order.restaurant_table) or {}
			order["items"] = ready_items
			order["table_display_name"] = table_info.get("table_name") or order.restaurant_table
			order["area"] = table_info.get("area") or ""
			result.append(order)

	# //// Neoffice — every line says its family and the color of its category, as the kitchen's list does: ONE read for all the lines (Daniel, 01.11)
	group_maps = service_families.stamp_lines(item for order in result for item in order["items"])

	# //// Neoffice — the people seated at each table and the portions of each course its WHOLE order holds, not only the dishes at the pass: the card reads « Mains 2/3 »
	# //// (NeoResto lot 1, covers). One read of the covers and one of the lines for all the orders of the call; the group tree read above is handed on, not read again.
	covers_module.stamp(result)
	covers_module.stamp_family_counts(result, covers_module.tip_item_of(restaurant), group_maps)
	# //// Neoffice — the rank and the party of the note each card is of, and how many open notes its table has (NeoResto lot 1, notes): see get_kds_orders
	notes_module.stamp(result)

	# What the runner's card reads aloud besides the table (NeoResto lot 1, task 38b): the ticket number and its digits, and the
	# code of the room, never the invoice's name (which stays in the row for the calls the screen makes)
	tickets.stamp(result, restaurant)
	# //// Neoffice — the beeper of the order, read on the pass's card (NeoResto beepers, layer 1)
	beepers_module.stamp(result)
	area_codes = room_code.codes_of_areas(order["area"] for order in result)
	for order in result:
		order["area_code"] = area_codes.get(order["area"], "")

	return result


def _deliver_dish(dish):
	"""Deliver a line: all of it, or only the units at the pass when it was cooked in part.

	A line that is Ready is Delivered, with every unit counted delivered. A line cooked in part (Pending or Preparing with
	units cooked, not all of them) keeps its status: the runner carries the units that were cooked, the kitchen keeps cooking the
	rest, and the delivered counter catches up with the cooked one. A line cooked in part with nothing at the pass (the cook
	called the units back since the runner's screen was drawn) is left as it is.
	"""
	if _has_unit_counters() and dish.kds_status in ("Pending", "Preparing"):
		qty = flt(dish.qty, _QTY_PRECISION)
		cooked = min(flt(dish.get("kds_ready_qty"), _QTY_PRECISION), qty)
		if 0 < cooked < qty:
			if _units_at_the_pass(dish.kds_status, qty, cooked, dish.get("kds_delivered_qty")) > 0:
				frappe.db.set_value("Sales Invoice Item", dish.name, "kds_delivered_qty", cooked)
			return
	_write_dish(dish, "Delivered")


# //// Neoffice — POST only, a write of the kitchen's and the runner's screens (NeoResto lot 1, task 16,
# //// fix round 2): a tablet's session holds no CSRF token, and a top-level GET (a link opened on it)
# //// carries its cookie; the screens and the till call it by POST (frappe-ui `call`).
@frappe.whitelist(methods=["POST"])
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def mark_items_delivered(invoice_name: str | None, item_names: str | list | None = None):
	"""Mark specific items (or all ready items) as Delivered (the runner's tablet: on an open order of its restaurant)."""
	import json

	device = devices.screen_device(devices.RUNNER)
	if device:
		devices.require_order_of_device(device, invoice_name)
	else:
		permissions.require("Sales Invoice", "write")

	if not frappe.db.exists("Sales Invoice", invoice_name):
		frappe.throw(_("Invoice {0} not found").format(invoice_name))

	has_item_kds = frappe.db.has_column("Sales Invoice Item", "kds_status")
	if not has_item_kds:
		frappe.db.set_value("Sales Invoice", invoice_name, "kds_status", "Delivered")
		frappe.publish_realtime("kds_update")
		return {"status": "success"}

	# //// Neoffice — the lines as they are now, held as for every move of the kitchen (`_dishes_to_move`, 25.12.2026)
	dishes = _dishes_to_move(invoice_name)
	if item_names:
		named = set(json.loads(item_names) if isinstance(item_names, str) else item_names)
		# Only lines of the invoice named: a line of another order is not delivered from this one
		if named - {dish.name for dish in dishes}:
			frappe.throw(_("Some lines are not lines of invoice {0}").format(invoice_name))
		dishes = [dish for dish in dishes if dish.name in named]
	else:
		# Every line that is not delivered yet
		dishes = [dish for dish in dishes if (dish.kds_status or "") != "Delivered"]
	# //// Neoffice — the pass delivers no line the room has not called: a line sent ahead is not at the pass until its course is called, whatever
	# //// state the kitchen put it in (NeoResto lot 1, the service rhythm, Daniel, 01.11)
	dishes = [dish for dish in dishes if not _is_uncalled(dish)]
	# //// Neoffice — a line cooked in part is delivered for the units at the pass only (kitchen test of 01.11): the rest is still to cook
	for dish in dishes:
		_deliver_dish(dish)

	# //// Neoffice — the order follows ALL its dishes, as when a dish is moved by the kitchen (task 38b): delivered when none is left to deliver
	_follow_the_dishes(invoice_name)

	frappe.publish_realtime("kds_update")
	return {"status": "success"}


# //// Neoffice — the room's call of a course, where the kitchen prepares ahead (NeoResto lot 1, the service rhythm, Daniel, 01.11: « Oui, les deux modes »):
# //// « Commander la suite » does not release anything in that rhythm, the course is already at the kitchen, marked ahead; it SIGNALS that the room wants it now.
# //// POST only, a write of the waiter's till.
@frappe.whitelist(methods=["POST"])
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def call_next_course(invoice: str | None, family=None, everything=0):
	"""The room calls the next course of a table: the kitchen is told to serve it now.

	Where the restaurant prepares ahead, a food line that the room's rhythm would have held back left with the rest at « Valider », marked
	`kds_ahead`. The kitchen may have started and finished it; it counts for nothing, no timer and no late colour, and the runner is not
	offered it, until the room calls its course. This stamps `kds_called_at` (the time of the call) on the lines of the NEXT course that is
	not called yet (the lowest in the order of the meal: starters, mains, desserts), or of `family` when the waiter names one, or of every
	such course when `everything` is set (« Tout commander »), and tells the screens. The kitchen's popup and sound go off from that moment,
	its timer starts from it, and a dish already finished waits for the runner at once.

	It is ONE transaction: the lines are locked, read and stamped together, so two waiters pressing at once call the course once (the second
	finds nothing left to call and answers `called` 0) and a save of the till, which locks the same lines, never loses a call.

	Refused: whoever may not work at the order's till, a restaurant that is not the caller's (a till of another restaurant, a user kept to
	another restaurant), a takeaway or a counter order (they have no courses), an order that is not a table's draft, and a restaurant whose
	rhythm is not `Prepared ahead` (the room releases a held course by its send instead).
	"""
	from pos_next.api.cash_entry import require_document_till

	require_document_till("Sales Invoice", invoice)
	order = isinstance(invoice, str) and frappe.db.get_value(
		"Sales Invoice",
		invoice,
		["name", "docstatus", "restaurant_table", "is_takeaway", "pos_profile"],
		as_dict=True,
	)
	if not order:
		frappe.throw(_("Sales Invoice {0} not found").format(invoice), frappe.DoesNotExistError)
	if order.docstatus != 0 or not order.restaurant_table or cint(order.is_takeaway):
		frappe.throw(_("Only an order at a table has courses to call"))

	restaurant = scope.restaurant_of_record("Restaurant Table", order.restaurant_table)
	permissions.require_restaurant(restaurant)
	# The caller's own till, when he has one open, is that of this restaurant
	profile = scope.current_profile()
	if profile and scope.current_restaurant(profile) != restaurant:
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	if service_families.rhythm_of_restaurant(restaurant) != service_families.PREPARED_AHEAD:
		frappe.throw(_("The courses of this restaurant are not prepared ahead: there is no course to call"))
	if family and family not in service_families.COURSES:
		frappe.throw(_("{0} is not a course").format(family))
	if not _ahead_fields():
		return {"status": "success", "called": 0, "family": "", "called_at": None}

	# The lines are locked, read and stamped in ONE transaction. A save of the till reads them FOR UPDATE too (service_families.stored_lines)
	# before it rewrites them, so the two never interleave
	lines = service_families.stored_lines(order.name, lock=True)
	waiting = [line for line in lines if service_families.is_uncalled(line)]
	if cint(everything):
		called = waiting
		course = ""
	elif family:
		called = [line for line in waiting if line.get("service_family") == family]
		course = family
	else:
		released = service_families.next_release(waiting, service_families.PREPARED_AHEAD)
		called = [waiting[index] for index in released["indexes"]]
		course = released["family"]
	if not called:
		return {"status": "success", "called": 0, "family": "", "called_at": None}

	now = frappe.utils.now_datetime()
	for line in called:
		frappe.db.set_value("Sales Invoice Item", line.name, "kds_called_at", now, update_modified=False)
	frappe.db.commit()
	frappe.publish_realtime("kds_update")
	frappe.publish_realtime("table_update")
	return {"status": "success", "called": len(called), "family": course, "called_at": str(now)}


@frappe.whitelist()
def get_takeaway_orders(restaurant=None):
	"""Fetch the active takeaway orders of one restaurant (draft invoices with is_takeaway=1).

	An order is the restaurant's of the till that took it; the till's own restaurant is the default."""
	# //// Neoffice — it is called from the takeaway screen and till, run by desk accounts, so a desk account
	# //// is required (cash_entry.require_system_user).
	from pos_next.api.cash_entry import require_system_user

	require_system_user()
	# //// Neoffice — see get_kds_orders; a name is a text (maintenance#2296)
	permissions.require_not_kept_out(restaurant or scope.current_restaurant())
	raw_orders = frappe.get_all(
		"Sales Invoice",
		filters={
			"docstatus": 0,
			"is_pos": 1,
			"is_takeaway": 1,
		},
		fields=["name", "customer_name", "grand_total", "kds_status",
				"takeaway_number", "creation", "modified", "pos_profile"],
		order_by="creation asc",
	)

	restaurant = restaurant or scope.current_restaurant()
	result = []
	kept = scope.keep_orders_of(raw_orders, restaurant)
	# The ticket number of each order (NeoResto lot 1, task 38b), beside the takeaway number it has had until now
	tickets.stamp(kept, restaurant)
	# //// Neoffice — the beeper of the order, read on the takeaway screen's card (NeoResto beepers, layer 1)
	beepers_module.stamp(kept)
	for order in kept:
		# A takeaway order sits in no room: its code is EMP (NeoResto lot 1, task 38b)
		order["area_code"] = room_code.TAKEAWAY_CODE
		items = frappe.get_all(
			"Sales Invoice Item",
			filters={"parent": order.name},
			fields=["item_code", "item_name", "qty", "rate", "amount",
					"kds_status", "preparation_station"],
		)
		order["items"] = items
		result.append(order)

	return result


@frappe.whitelist()
def get_next_takeaway_number():
	"""Generate the next takeaway number for today (T-001, T-002...)."""
	from frappe.utils import today

	# It counts the day's sales invoices: whoever reads them (every cashier), from a desk account
	permissions.require("Sales Invoice", "read")
	current_date = today()
	# One takeaway order counts once: its kitchen ticket (the draft the till validates) and its payment (the invoice the
	# till pays, which carries the order's flag and number for its takeaway VAT, NeoResto lot 1, task 11) share the
	# order's number. An order without a number (a web order) counts on its own.
	count = frappe.db.sql(
		"""
		SELECT COUNT(DISTINCT IFNULL(NULLIF(takeaway_number, ''), name))
		FROM `tabSales Invoice`
		WHERE is_takeaway = 1 AND creation >= %s
		""",
		(f"{current_date} 00:00:00",),
	)[0][0]
	return f"T-{(count + 1):03d}"


# //// Neoffice — POST only: a write that commits, and a GET is not checked against CSRF, so a link followed
# //// from another site wrote with the session of whoever opened it. The till posts (frappe-ui's `call` and
# //// `createResource`) (maintenance#2296).
@frappe.whitelist(methods=["POST"])
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def update_takeaway_status(invoice_name: str | None, status):
	"""Update the KDS status of a takeaway order."""
	# //// Neoffice — it is called from the takeaway screen, run by desk accounts, so a desk account is
	# //// required (cash_entry.require_system_user). It sets one of the statuses the kds_status field offers,
	# //// on a takeaway order still in draft: the orders get_takeaway_orders lists.
	from pos_next.api.cash_entry import require_system_user

	require_system_user()
	# A service gesture: whoever reads the preparation stations (a cashier, a manager), not any desk account
	permissions.require("Preparation Station", "read")
	statuses = (frappe.get_meta("Sales Invoice").get_options("kds_status") or "").split("\n")
	if not status or status not in statuses:
		frappe.throw(_("Invalid status: {0}").format(status))
	order = isinstance(invoice_name, str) and frappe.db.get_value(
		"Sales Invoice", invoice_name, ["docstatus", "is_pos", "is_takeaway"], as_dict=True
	)
	if not order:
		frappe.throw(_("Sales Invoice {0} not found").format(invoice_name), frappe.DoesNotExistError)
	if order.docstatus != 0 or not order.is_pos or not order.is_takeaway:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	frappe.db.set_value("Sales Invoice", invoice_name, "kds_status", status)
	frappe.db.commit()
	frappe.publish_realtime("kds_update")
	frappe.publish_realtime("takeaway_update")
	return {"status": "success"}


@frappe.whitelist()
def search_food_images(query, per_page=15, page=1):
	"""Search for food images via Pexels API. API key stored in site_config."""
	import requests

	# The card editor's (it spends the site's key with the provider): whoever manages the cards
	permissions.require_right("manage_cards")
	api_key = frappe.conf.get("pexels_api_key")
	if not api_key:
		frappe.throw(_("Pexels API key not configured"))

	try:
		response = requests.get(
			"https://api.pexels.com/v1/search",
			params={
				"query": query,
				"per_page": min(int(per_page), 30),
				"page": int(page),
			},
			headers={"Authorization": api_key},
			timeout=10,
		)
		response.raise_for_status()
	except Exception as e:
		frappe.log_error("Pexels API error", str(e))
		frappe.throw(_("Failed to search images"))

	data = response.json()
	photos = [
		{
			"id": photo["id"],
			"url": photo["src"]["medium"],
			"thumb": photo["src"]["tiny"],
			"photographer": photo["photographer"],
		}
		for photo in data.get("photos", [])
	]
	total = data.get("total_results", 0)
	current_page = int(page)
	return {
		"photos": photos,
		"has_more": current_page * int(per_page) < total,
		"page": current_page,
	}


# //// Neoffice — the images search_food_images offers are photos on Pexels, served from these hosts.
# //// download_food_image fetches only an https address on one of them, follows a redirect only to
# //// another such address, and keeps only a raster image no larger than FOOD_IMAGE_MAX_BYTES.
FOOD_IMAGE_HOSTS = ("images.pexels.com",)
FOOD_IMAGE_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif"}
FOOD_IMAGE_MAX_BYTES = 5 * 1024 * 1024
FOOD_IMAGE_MAX_REDIRECTS = 3
FOOD_IMAGE_TIMEOUT = (5, 10)  # seconds: connect, then each read


def _food_image_url_allowed(url):
	from urllib.parse import urlsplit

	try:
		parts = urlsplit(url) if isinstance(url, str) else None
		port = parts.port if parts else None
	except ValueError:
		return False
	return bool(
		parts
		and parts.scheme == "https"
		and (parts.hostname or "").lower() in FOOD_IMAGE_HOSTS
		and port in (None, 443)
		and not parts.username
		and not parts.password
	)


def _fetch_food_image(url):
	"""The body and file extension of an image from the image search's provider; refused otherwise."""
	from urllib.parse import urljoin

	import requests

	response = None
	try:
		for _hop in range(FOOD_IMAGE_MAX_REDIRECTS + 1):
			if not _food_image_url_allowed(url):
				frappe.throw(_("Images can only be downloaded from the image search"))
			response = requests.get(
				url,
				timeout=FOOD_IMAGE_TIMEOUT,
				stream=True,
				allow_redirects=False,
				headers={"Accept": ", ".join(FOOD_IMAGE_TYPES)},
			)
			if not response.is_redirect:
				break
			url = urljoin(url, response.headers.get("Location") or "")
			response.close()
		else:
			frappe.throw(_("Failed to download image"))

		response.raise_for_status()
		content_type = (response.headers.get("Content-Type") or "").split(";")[0].strip().lower()
		extension = FOOD_IMAGE_TYPES.get(content_type)
		if not extension:
			frappe.throw(_("The address does not point to an image"))
		too_large = _("The image is larger than {0} MB").format(FOOD_IMAGE_MAX_BYTES // (1024 * 1024))
		declared = response.headers.get("Content-Length") or ""
		if declared.isdigit() and int(declared) > FOOD_IMAGE_MAX_BYTES:
			frappe.throw(too_large)
		body = bytearray()
		for chunk in response.iter_content(64 * 1024):
			body.extend(chunk)
			if len(body) > FOOD_IMAGE_MAX_BYTES:
				frappe.throw(too_large)
		return bytes(body), extension
	except requests.RequestException as e:
		frappe.log_error("Image download failed", str(e))
		frappe.throw(_("Failed to download image"))
	finally:
		if response is not None:
			response.close()


@frappe.whitelist()
def download_food_image(image_url, item_name):
	"""Download an external image and save it as a Frappe File."""
	# //// Neoffice — its caller is the till (ImageSearchDialog), so only the till's users pass
	# //// (cash_entry.require_till_user); the image comes from the image search's provider only
	# //// (_fetch_food_image).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	# And whoever manages the cards (the till's `manage_cards`), before anything is fetched; the file is the user's
	permissions.require_right("manage_cards")
	content, extension = _fetch_food_image(image_url)

	filename = f"{frappe.scrub(item_name)}.{extension}"
	file_doc = frappe.get_doc({
		"doctype": "File",
		"file_name": filename,
		"content": content,
		"is_private": 0,
	})
	file_doc.save()
	return file_doc.file_url


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def duplicate_card(card_name: str | None):
	"""Duplicate a restaurant card with all its items."""
	# //// Neoffice — its caller is the till (CardEditor), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	# And whoever may read the card and create one (not a cashier); the copy is made as that user
	permissions.require("Restaurant Card", "read", card_name)
	permissions.require("Restaurant Card", "create")
	original = frappe.get_doc("Restaurant Card", card_name)
	new_doc = frappe.copy_doc(original)
	new_doc.card_name = f"{original.card_name} (Copy)"
	new_doc.is_active = 0
	new_doc.insert()
	return new_doc.as_dict()


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_card_items_stock(card_name: str | None):
	"""Get stock quantities for stock-managed items in a card, grouped by warehouse."""
	# The card editor's: whoever manages the cards (it answers stock in every warehouse)
	permissions.require_right("manage_cards")
	permissions.require("Restaurant Card", "read", card_name)
	card = frappe.get_doc("Restaurant Card", card_name)
	result = {}
	for item in card.items:
		if item.item_type != "Item" or not item.item:
			continue
		is_stock_item = frappe.db.get_value("Item", item.item, "is_stock_item")
		if not is_stock_item:
			continue
		bins = frappe.get_all(
			"Bin",
			filters={"item_code": item.item},
			fields=["warehouse", "actual_qty"]
		)
		result[item.item] = [{"warehouse": b.warehouse, "qty": b.actual_qty} for b in bins]
	return result


# ─── Item Edit Panel APIs ────────────────────────────────────────────────────


# //// Neoffice — the card editor's « Add item » list (asked on 20.12.2026): the articles for sale whose name holds what is typed, however it is written, each with the price
# //// the till sells it at (its price list, else its standard rate): the list read the standard rate alone and showed « 0 » beside a dish that has a price.
@frappe.whitelist()
def search_items_for_card(forms: str | None = None, pos_profile: str | None = None):
	"""The articles a manager may put on a card whose name holds what is typed, the best first, with their price.

	`forms`: a JSON list whose first text is what is typed (a page opened before 25.12.2026 adds the other spellings it worked out)."""
	import json

	from pos_next.api.cash_entry import require_till_user

	require_till_user(pos_profile)
	permissions.require_right("manage_cards")
	permissions.require("Item", "read")
	try:
		words = json.loads(forms) if isinstance(forms, str) else (forms or [])
	except ValueError:
		words = []
	typed = next((word for word in words if isinstance(word, str)), "")
	filters = [["disabled", "=", 0], ["is_sales_item", "=", 1]]
	if frappe.get_meta("Item").has_field("is_internal_item"):
		filters.append(["is_internal_item", "!=", 1])
	found = article_search.best(typed, ("item_name",), ("item_name", "item_group"), filters)
	rates = item_prices.selling_rates([row.name for row in found], pos_profile)
	for row in found:
		row["standard_rate"] = rates.get(row.name, 0)
	return found


# //// Neoffice — the item groups of the ERP a heading of a card may start from (asked on 20.12.2026: « il faut proposer le max »). A heading of a card is a text of the card, with no link
# //// to the ERP; this lists the groups that hold articles for sale, each with how many (its own and those of the groups under it), the colour its dishes take and the group above it, so
# //// that the window of a new heading can start from one: its name, its colour, its articles.
@frappe.whitelist()
def get_card_families(pos_profile: str | None = None):
	"""The Item Groups that hold articles for sale, or have groups under them that do: `[{name, parent, own, total, color}]`.

	`own` counts the articles of the group itself, `total` those of its sub-groups as well; `color` is the one its dishes take (its own, else the nearest up the tree), `""` for none.
	The root of the tree is left out: it holds everything."""
	from pos_next.api.cash_entry import require_till_user

	require_till_user(pos_profile)
	permissions.require_right("manage_cards")
	permissions.require("Item", "read")
	permissions.require("Item Group", "read")
	# Counted here: Frappe 16 refuses a SQL function written as text in `fields`, and Frappe 15 refuses 16's form of it.
	groups = frappe.get_list("Item", filters=_dishes_for_sale_filters(), pluck="item_group", limit_page_length=0)
	own = Counter(group for group in groups if group)
	tree = _item_group_tree()
	total = {}
	for group, count in own.items():
		seen = set()
		while group and group not in seen:
			seen.add(group)
			total[group] = total.get(group, 0) + count
			group = tree.get(group)
	colors = service_families.group_colors() if total else {}
	return [
		{"name": group, "parent": tree.get(group) or "", "own": own.get(group, 0), "total": count, "color": colors.get(group, "")}
		for group, count in sorted(total.items())
		if tree.get(group)
	]


def _item_group_tree():
	"""`{group: its parent group}` of every Item Group (the root has none)."""
	return {row.name: row.parent_item_group or "" for row in frappe.get_list("Item Group", fields=["name", "parent_item_group"], limit_page_length=0)}


def _dishes_for_sale_filters():
	"""The filters of the articles a manager may put on a card: enabled, for sale, not a template, not an internal article."""
	filters = [["disabled", "=", 0], ["is_sales_item", "=", 1], ["has_variants", "=", 0]]
	if frappe.get_meta("Item").has_field("is_internal_item"):
		filters.append(["is_internal_item", "!=", 1])
	return filters


# //// Neoffice — the articles of one item group, to put them on the card under their heading in one go (asked on 20.12.2026), with the price the till sells them at, as the editor's search gives it:
# //// the group's own, and each sub-group under it with all the articles it holds (a card has two levels, so what lies deeper is folded into the sub-group).
@frappe.whitelist()
def get_family_items(item_group: str | None = None, pos_profile: str | None = None):
	"""The articles for sale of one Item Group: `{own: [...], children: [{name, color, items: [...]}]}`, each article `{name, item_name, item_group, standard_rate}`, by name, 600 at the most."""
	from pos_next.api.cash_entry import require_till_user

	require_till_user(pos_profile)
	permissions.require_right("manage_cards")
	permissions.require("Item", "read")
	permissions.require("Item Group", "read")
	if not item_group or not isinstance(item_group, str):
		return {"own": [], "children": []}
	tree = _item_group_tree()
	if item_group not in tree:
		return {"own": [], "children": []}

	def child_under(group):
		"""The sub-group of `item_group` that `group` sits in, `None` when it is not under it."""
		seen = set()
		while group and group not in seen:
			seen.add(group)
			if tree.get(group) == item_group:
				return group
			group = tree.get(group)
		return None

	under = [group for group in tree if group == item_group or child_under(group)]
	found = frappe.get_list(
		"Item",
		filters=[*_dishes_for_sale_filters(), ["item_group", "in", under]],
		fields=["name", "item_name", "item_group"],
		order_by="item_name asc",
		limit_page_length=600,
	)
	rates = item_prices.selling_rates([row.name for row in found], pos_profile)
	for row in found:
		row["standard_rate"] = rates.get(row.name, 0)
	own = [row for row in found if row.item_group == item_group]
	by_child = {}
	for row in found:
		if row.item_group != item_group:
			by_child.setdefault(child_under(row.item_group), []).append(row)
	colors = service_families.group_colors() if by_child else {}
	return {
		"own": own,
		"children": [{"name": child, "color": colors.get(child, ""), "items": by_child[child]} for child in sorted(by_child)],
	}


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_item_edit_data(item_code: str | None, pos_profile: str | None = None, card_name: str | None = None):
	"""Fetch all data needed for the item edit panel in CardEditor."""
	from frappe.utils import flt

	from pos_next.api.cash_entry import require_till_user

	# The card editor's: whoever manages the cards and reads the item, at the till whose price list it answers
	require_till_user(pos_profile)
	permissions.require_right("manage_cards")
	permissions.require("Item", "read", item_code)
	item = frappe.get_doc("Item", item_code)

	# Get price from price list
	price_list_rate = 0
	if pos_profile:
		profile = frappe.get_cached_doc("POS Profile", pos_profile)
		if profile.selling_price_list:
			# //// Neoffice — the dish's own line of the list, neither a carton's nor one customer's (30.12.2026)
			line = item_prices.price_lines({item_code: item.stock_uom}, profile.selling_price_list).get(item_code)
			price_list_rate = line.price_list_rate if line else 0

	# Get stock bins
	stock = []
	if item.is_stock_item:
		bins = frappe.get_all(
			"Bin",
			filters={"item_code": item_code},
			fields=["warehouse", "actual_qty"]
		)
		stock = [{"warehouse": b.warehouse, "qty": b.actual_qty} for b in bins]

	# Get badges
	badges = []
	spice_level = 0
	if hasattr(item, "custom_item_badges"):
		for row in item.custom_item_badges:
			try:
				badge_doc = frappe.get_cached_doc("Menu Badge", row.menu_badge)
				badges.append({
					"menu_badge": row.menu_badge,
					"badge_name": badge_doc.badge_name,
					"badge_type": badge_doc.badge_type,
					"icon": badge_doc.icon,
					"color": badge_doc.color,
				})
			except Exception:
				pass
	spice_level = int(item.get("custom_spice_level") or 0)

	# Get option groups linked to this item
	linked_groups = []
	all_groups = frappe.get_all(
		"Product Option Group",
		fields=["name", "group_name", "selection_type", "required"]
	)
	for g in all_groups:
		applicable_items = frappe.get_all(
			"Product Option Group Item",
			filters={"parent": g.name, "item": item_code},
			fields=["name"]
		)
		if applicable_items:
			linked_groups.append(g.name)

	# //// Neoffice — the item's description, plain text, read from the item itself
	texts = item_texts.read(item)

	# Check if has image search (stored in site_config.json)
	has_image_search = bool(frappe.conf.get("pexels_api_key"))

	return {
		"item_code": item.name,
		"item_name": item.item_name,
		**texts,
		"image": item.image or "",
		"custom_color": item.custom_color or "",
		# //// Neoffice — the colour the dish takes when it has none of its own: its item group's (its own, else the nearest up the tree), with the group's name, so that the
		# //// panel can say it and give it back (product owner, 03.11.2026: « reprendre celle de la catégorie, mais pouvoir la modifier par article »)
		"item_group": item.item_group,
		# //// Neoffice — shown on the sheet with the rest of the article (asked on 23.12.2026)
		"stock_uom": item.stock_uom,
		"service_color": service_families.color_of_group(item.item_group),
		"is_stock_item": item.is_stock_item,
		"standard_rate": flt(item.standard_rate),
		"price_list_rate": flt(price_list_rate),
		# //// Neoffice — whether the price typed on this card is the article's: a dish sold on one card has one price (asked on 30.12.2026)
		"price_is_the_articles": bool(card_name) and item_prices.is_the_articles(item_code, card_name),
		"stock": stock,
		"badges": badges,
		"spice_level": spice_level,
		"linked_option_groups": linked_groups,
		# //// Neoffice — the options the dish has through its item group: the till asks for them, and the sheet showed them as not chosen (asked on 23.12.2026)
		"group_option_groups": frappe.get_all(
			"Product Option Group Item Group",
			filters={"item_group": item.item_group, "parenttype": "Product Option Group"},
			pluck="parent",
			distinct=True,
		),
		"all_option_groups": [{"name": g.name, "group_name": g.group_name, "selection_type": g.selection_type, "required": g.required} for g in all_groups],
		"has_image_search": has_image_search,
	}


# //// Neoffice — POST only: a write that commits, and a GET is not checked against CSRF, so a link followed
# //// from another site wrote with the session of whoever opened it. The till posts (frappe-ui's `call` and
# //// `createResource`) (maintenance#2296).
@frappe.whitelist(methods=["POST"])
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def update_item_details(
	item_code: str | None,
	description=None,
	image=None,
	color=None,
	option_groups: str | list | None = None,
	badges=None,
	spice_level=None,
	item_name=None,
):
	"""Update an item from the card editor: only what is given changes.

	The item sheet (description, image, colour) is the ERP's Item: it is saved as the user, so whoever may not edit
	items in the ERP does not edit them from the till either. The badges and spice level are the card's data, the
	option groups the restaurant's (`manage_options`). Until 30.10.2026 the spice level defaulted to 0, so that every
	call that did not name it reset the dish to "not spicy".
	"""
	# //// Neoffice — its caller is the till (ItemEditPanel), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	# And whoever manages the cards (the till's `manage_cards`); each other right is checked before anything is written
	permissions.require_right("manage_cards")
	# //// Neoffice — the name and the description are the item's, written through `item_texts` like on the product screen (asked on 19.12.2026)
	sheet_changes = item_texts.given(description, item_name) or image is not None or color is not None
	if sheet_changes:
		permissions.require("Item", "write", item_code)
	if option_groups is not None:
		permissions.require("Product Option Group", "write")
	import json

	item = frappe.get_doc("Item", item_code)
	refuse_a_change_of_the_article(item)  # //// Neoffice — an article the site keeps for itself (asked on 26.12.2026)

	item_texts.apply(item, description, item_name)
	if image is not None:
		item.image = image
	if color is not None:
		item.custom_color = color

	if sheet_changes:
		_set_badges(item, badges, spice_level)
		item.save()
	elif badges is not None or spice_level is not None:
		_save_badges(item, badges, spice_level)

	# Update option groups
	if option_groups is not None:
		if isinstance(option_groups, str):
			option_groups = json.loads(option_groups)
		# Remove item from all groups first
		all_groups = frappe.get_all("Product Option Group", fields=["name"])
		for g in all_groups:
			group_doc = frappe.get_doc("Product Option Group", g.name)
			updated = False
			new_items = []
			for ai in group_doc.applicable_items:
				if ai.item != item_code:
					new_items.append(ai)
				else:
					updated = True
			if updated:
				group_doc.applicable_items = new_items
				group_doc.save()

		# Add item to selected groups
		for group_name in (option_groups or []):
			# //// Neoffice — a name is a text: a list would be a filter of `exists` (maintenance#2296)
			if isinstance(group_name, str) and frappe.db.exists("Product Option Group", group_name):
				group_doc = frappe.get_doc("Product Option Group", group_name)
				group_doc.append("applicable_items", {
					"item": item_code,
					"item_name": item.item_name,
				})
				group_doc.save()

	frappe.db.commit()
	return {"status": "ok"}


# //// Neoffice — POST only: a write that commits, and a GET is not checked against CSRF, so a link followed
# //// from another site wrote with the session of whoever opened it. The till posts (frappe-ui's `call` and
# //// `createResource`) (maintenance#2296).
@frappe.whitelist(methods=["POST"])
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def update_item_price(
	item_code: str | None,
	price,
	scope="local",
	card_name: str | None = None,
	pos_profile: str | None = None,
):
	"""Update item price locally (card only) or globally (price list + the buttons that followed it).

	scope = "local": the price of the dish on the given card. It is the article's too when no other card that is on sells the dish, for
	whoever may write the prices (asked on 30.12.2026: `item_prices.is_the_articles`); `article` says whether it was
	scope = "global": Update Item Price + Item.standard_rate, and every card button that still carried the old price
	(a button set to another price on purpose keeps it: `item_prices.follow`, the same rule as the product screen)
	scope = "global_only": what the panel sent before 19.12.2026 to leave the cards alone; it follows the same rule now
	"""
	# //// Neoffice — its caller is the till (ItemEditPanel), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user(pos_profile)
	# And whoever manages the cards (the till's `manage_cards`), whatever the scope
	permissions.require_right("manage_cards")
	from frappe.utils import flt

	price = flt(price)

	if scope == "local" and card_name:
		permissions.require("Restaurant Card", "write", card_name)
		card = frappe.get_doc("Restaurant Card", card_name)
		for ci in card.items:
			if ci.item == item_code and ci.item_type == "Item":
				ci.price = price
		card.save()
		article = item_prices.write_from_the_card(item_code, card_name, price, pos_profile)
		frappe.db.commit()
		return {"status": "ok", "scope": "local", "article": article}

	elif scope in ("global", "global_only"):
		# The item and the till's price list are the ERP's: their own rights, all checked before anything is written
		permissions.require("Item", "write", item_code)
		price_list = existing = None
		if pos_profile:
			price_list = frappe.get_cached_doc("POS Profile", pos_profile).selling_price_list
		if price_list:
			stock_uom = frappe.db.get_value("Item", item_code, "stock_uom")
			existing = item_prices.price_lines({item_code: stock_uom}, price_list).get(item_code)
			permissions.require("Item Price", "write" if existing else "create", existing and existing.name)

		# //// Neoffice — the price the item had, for the card buttons that copied it (asked on 19.12.2026: one rule for the
		# //// product screen and this panel; a button with a price of its own is never overwritten)
		rate_before = flt(existing.price_list_rate) if existing else 0
		standard_rate_before = flt(frappe.db.get_value("Item", item_code, "standard_rate"))

		# Update Item Price in selling price list
		# //// Neoffice — through its record: written straight to the table, the price reached neither the item list of the ERP nor its history (30.12.2026)
		cards_updated = item_prices.write(item_code, price_list, price) if price_list else 0

		# The item's standard rate, and the buttons that carried the old price (what the screen showed: the list price, else the rate)
		cards_updated += item_prices.follow(item_code, [rate_before, standard_rate_before], price)

		frappe.db.commit()
		return {"status": "ok", "scope": scope, "cards_updated": cards_updated}

	return {"status": "error", "message": "Invalid scope or missing card_name"}


# //// Neoffice — POST only: a write that commits, and a GET is not checked against CSRF, so a link followed
# //// from another site wrote with the session of whoever opened it. The till posts (frappe-ui's `call` and
# //// `createResource`) (maintenance#2296).
@frappe.whitelist(methods=["POST"])
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def update_item_active(item_code: str | None, disabled=0, scope="local", card_name: str | None = None):
	"""Enable or disable an item on one card or all cards.

	scope = "local": Only toggle disabled on the given card
	scope = "all": Toggle disabled on ALL cards that have this item
	"""
	# //// Neoffice — its caller is the till (ItemEditPanel), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	# And whoever manages the cards (the till's `manage_cards`), whatever the scope; a card is saved as that user
	permissions.require_right("manage_cards")
	from frappe.utils import cint

	disabled = cint(disabled)

	if scope == "local" and card_name:
		permissions.require("Restaurant Card", "write", card_name)
		card = frappe.get_doc("Restaurant Card", card_name)
		for ci in card.items:
			if ci.item == item_code and ci.item_type == "Item":
				ci.disabled = disabled
		card.save()
		frappe.db.commit()
		return {"status": "ok", "scope": "local"}

	elif scope == "all":
		# Toggle on all cards
		all_card_items = frappe.get_all(
			"Restaurant Card Item",
			filters={"item": item_code, "item_type": "Item"},
			fields=["parent", "name"]
		)
		for ci in all_card_items:
			frappe.db.set_value("Restaurant Card Item", ci.name, "disabled", disabled)
		frappe.db.commit()
		return {"status": "ok", "scope": "all", "cards_updated": len(all_card_items)}

	return {"status": "error", "message": "Invalid scope or missing card_name"}


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_card_items_extra(card_name: str | None, items: str | list | None = None):
	"""Return what the editor's list shows of each item of a card: description, badges, spice, and (NeoResto lot 1, product owner, 03.11.2026: « sans aucun clic, on ne voit pas
	grand-chose ») its name, picture, colour (its own, else its item group's), item group and global price.

	`items` names the articles the editor shows that the card does not hold yet: added, and not saved (asked on 23.12.2026)."""
	permissions.require("Restaurant Card", "read", card_name)
	card = frappe.get_doc("Restaurant Card", card_name)
	result = {}
	asked = frappe.parse_json(items) or []
	added = {code for code in asked if isinstance(code, str)} - {row.item for row in card.items} if isinstance(asked, list) else set()
	if added and frappe.has_permission("Item", "read"):
		rows = [frappe._dict(item_type="Item", item=code) for code in frappe.get_all("Item", filters={"name": ["in", sorted(added)]}, pluck="name")]
	else:
		rows = []
	colors = service_families.group_colors()
	# //// Neoffice — the price of a dish is the one of the till's price list, else its standard rate (asked on 20.12.2026: « il marque un prix à 0, mais il y a quand même le prix »)
	rates = item_prices.selling_rates([ci.item for ci in [*card.items, *rows] if ci.get("item")])

	for ci in [*card.items, *rows]:
		if ci.item_type != "Item" or not ci.item:
			continue

		try:
			item_doc = frappe.get_cached_doc("Item", ci.item)
		except Exception:
			continue

		# Clean description
		raw_desc = item_doc.get("description") or ""
		clean_desc = plain_text(raw_desc)

		# Get badges
		badges = []
		if hasattr(item_doc, "custom_item_badges"):
			for row in item_doc.custom_item_badges:
				try:
					badge_doc = frappe.get_cached_doc("Menu Badge", row.menu_badge)
					badges.append({
						"badge_name": badge_doc.badge_name,
						"color": badge_doc.color,
						"icon": badge_doc.icon,
					})
				except Exception:
					pass

		result[ci.item] = {
			"description": clean_desc,
			"badges": badges,
			"spice_level": int(item_doc.get("custom_spice_level") or 0),
			# //// Neoffice — what the list of the card editor shows without a click
			"item_name": item_doc.item_name,
			"image": item_doc.get("image") or "",
			"custom_color": item_doc.get("custom_color") or "",
			"service_color": colors.get(item_doc.item_group, ""),
			"item_group": item_doc.item_group,
			"default_price": rates.get(ci.item, 0),
		}

	return result


# ─── Menu Badges & Allergens ─────────────────────────────────────────────────


@frappe.whitelist()
def get_menu_badges():
	"""Return all active Menu Badges."""
	permissions.require("Menu Badge", "read")
	return frappe.get_all(
		"Menu Badge",
		filters={"is_active": 1},
		fields=["name", "badge_name", "badge_type", "icon", "color", "description"],
		order_by="badge_type asc, badge_name asc",
	)


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_item_badges(item_code: str | None):
	"""Return badges and spice level for a specific item."""
	permissions.require("Menu Badge", "read")
	permissions.require("Item", "read", item_code)
	item = frappe.get_doc("Item", item_code)
	badges = []
	if hasattr(item, "custom_item_badges"):
		for row in item.custom_item_badges:
			badge_doc = frappe.get_cached_doc("Menu Badge", row.menu_badge)
			badges.append({
				"menu_badge": row.menu_badge,
				"badge_name": badge_doc.badge_name,
				"badge_type": badge_doc.badge_type,
				"icon": badge_doc.icon,
				"color": badge_doc.color,
			})
	return {"badges": badges, "spice_level": int(item.get("custom_spice_level") or 0)}


# //// Neoffice — POST only: a write that commits, and a GET is not checked against CSRF, so a link followed
# //// from another site wrote with the session of whoever opened it. The till posts (frappe-ui's `call` and
# //// `createResource`) (maintenance#2296).
@frappe.whitelist(methods=["POST"])
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def update_item_badges(item_code: str | None, badges=None, spice_level=0):
	"""Update badges and spice level for an item. Called from POS CardEditor."""
	# //// Neoffice — its caller is the till (useBadges), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	# And whoever manages the cards (the till's `manage_cards`): the badges and the spice level of a dish are what its
	# card prints, the card's data, not the item sheet (_save_badges)
	permissions.require_right("manage_cards")
	# //// Neoffice — the tills are told, as a save of the item tells them: the badges are written without one (asked on 23.12.2026)
	item = frappe.get_doc("Item", item_code)
	_save_badges(item, badges, spice_level or 0)
	emit_dish_updated_event(item)
	frappe.db.commit()
	return {"status": "ok"}


def _set_badges(item, badges=None, spice_level=None):
	"""Put the badges and spice level given (None: unchanged) on an item document."""
	import json

	from frappe.utils import cint

	if badges is not None:
		if isinstance(badges, str):
			badges = json.loads(badges)
		if hasattr(item, "custom_item_badges"):
			item.custom_item_badges = []
		for badge_name in badges or []:
			item.append("custom_item_badges", {"menu_badge": badge_name})
	if spice_level is not None:
		item.custom_spice_level = max(0, min(3, cint(spice_level)))


def _save_badges(item, badges=None, spice_level=None):
	"""Save the badges and spice level of a dish, and nothing else of its item.

	They are the card's data (what the printed card and the guest's menu show), managed with the cards: whoever manages
	the cards sets them without the ERP's right on the item sheet. The item is loaded as it is stored and only these two
	fields change, so saving it without the user's Item rights writes nothing else.
	"""
	_set_badges(item, badges, spice_level)
	item.flags.ignore_permissions = True
	item.save()


# //// Neoffice — the icon of a badge is a file of the badges' folder (maintenance#2296). It was a free text
# //// joined to that folder and read whole, so an absolute path or `..` answered any file the server can
# //// read, base64-encoded in the preview of a card, the site's database password included. The name is
# //// checked as the public menu checks it (`public_menu.BADGE_ICON`, no separator), then the path it makes,
# //// resolved, must stand in the folder. Anything else draws no icon: the badge keeps its name.
def badge_icon_uri(icon):
	import base64
	import os

	from pos_next.api.public_menu import BADGE_ICON

	if not isinstance(icon, str) or not BADGE_ICON.fullmatch(icon):
		return ""
	folder = os.path.realpath(frappe.get_app_path("pos_next", "public", "icons", "badges", "png"))
	path = os.path.realpath(os.path.join(folder, icon.replace(".svg", ".png")))
	if os.path.dirname(path) != folder:
		return ""
	try:
		with open(path, "rb") as f:
			return f"data:image/png;base64,{base64.b64encode(f.read()).decode('ascii')}"
	except FileNotFoundError:
		return ""


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_card_items_with_badges(card_name: str | None):
	"""Return card items enriched with badge info for menu preview/PDF."""
	permissions.require("Restaurant Card", "read", card_name)
	card = frappe.get_doc("Restaurant Card", card_name)
	categories = []
	current_category = {"label": "", "menu_items": []}
	# //// Neoffice — a sub-category stands under the last category that is not one (product owner, 03.11.2026): the printed card draws its title one step smaller
	top_label = ""

	for card_item in card.items:
		if card_item.get("disabled"):
			continue

		if card_item.item_type == "Category":
			if current_category["menu_items"] or current_category["label"]:
				categories.append(current_category)
			if cint(card_item.get("is_subcategory")) and top_label:
				current_category = {"label": card_item.label or "", "parent": top_label, "menu_items": []}
			else:
				top_label = card_item.label or ""
				current_category = {"label": top_label, "menu_items": []}
			continue

		if card_item.item_type != "Item" or not card_item.item:
			continue

		item_doc = frappe.get_cached_doc("Item", card_item.item)
		badges = []
		if hasattr(item_doc, "custom_item_badges"):
			for row in item_doc.custom_item_badges:
				try:
					badge_doc = frappe.get_cached_doc("Menu Badge", row.menu_badge)
					# Encode PNG as base64 data URI for reliable rendering in PDF
					icon_data_uri = ""
					if badge_doc.icon:
						icon_data_uri = badge_icon_uri(badge_doc.icon)
					badges.append({
						"badge_name": badge_doc.badge_name,
						"badge_type": badge_doc.badge_type,
						"icon": badge_doc.icon,
						"color": badge_doc.color,
						"icon_uri": icon_data_uri,
					})
				except Exception:
					pass

		price = card_item.price or item_prices.selling_rates([card_item.item]).get(card_item.item) or 0
		price_text = card_item.get("custom_price_text") or ""

		item_data = {
			"item_code": card_item.item,
			# //// Neoffice — the article's name and description, never a copy the card kept (asked on 23.12.2026)
			**item_texts.for_guests(item_doc),
			"price": float(price),
			"price_text": price_text,
			"image": item_doc.get("image") or "",
			"badges": badges,
			"spice_level": int(item_doc.get("custom_spice_level") or 0),
			"product_options": [],
		}

		options = _get_item_product_options(card_item.item)
		if options:
			item_data["product_options"] = options

		current_category["menu_items"].append(item_data)

	if current_category["menu_items"]:
		categories.append(current_category)

	# Filter out empty categories (all items disabled); a category that has sub-categories only keeps its title
	# //// Neoffice — the title of a category whose dishes all stand under its sub-categories (« Drinks » over « Wines »)
	parents = {c["parent"] for c in categories if c.get("parent") and c["menu_items"]}
	categories = [c for c in categories if c["menu_items"] or c["label"] in parents]

	return {
		"card": {
			"card_name": card.card_name,
			"description": card.description or "",
			"image": card.image or "",
		},
		"categories": categories,
	}


def _get_item_product_options(item_code):
	"""Get product option groups applicable to an item."""
	group_names = _get_applicable_option_groups(item_code)
	if not group_names:
		return []

	groups = frappe.get_all(
		"Product Option Group",
		filters={"name": ("in", group_names)},
		fields=["name", "group_name", "selection_type"],
	)
	result = []
	for g in groups:
		options = frappe.get_all(
			"Product Option",
			filters={"parent": g.name},
			fields=["option_name", "price_adjustment"],
			order_by="idx asc",
		)
		opt_texts = [
			o.option_name + (f" (+{o.price_adjustment})" if o.price_adjustment else "")
			for o in options
		]
		result.append({"group_name": g.group_name, "options": opt_texts})
	return result


def _get_applicable_option_groups(item_code):
	"""Return list of Product Option Group names applicable to an item."""
	item_group = frappe.db.get_value("Item", item_code, "item_group")

	direct = frappe.get_all(
		"Product Option Group Item",
		filters={"item": item_code, "parenttype": "Product Option Group"},
		pluck="parent",
	)
	group_based = frappe.get_all(
		"Product Option Group Item Group",
		filters={"item_group": item_group, "parenttype": "Product Option Group"},
		pluck="parent",
	)
	return list(set(direct + group_based))
