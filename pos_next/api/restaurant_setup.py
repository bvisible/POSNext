# //// Neoffice — added file (no upstream equivalent). The windows of a restaurant's first steps (`public/js/restaurant_setup.js`,
# //// asked on 16.12.2026): tables, who prepares, the families of the menu, a trial order, the opening hours. Every write is checked as
# //// the till's own endpoints check it; nothing here widens what a user may do.
"""The first steps of a restaurant, written by the windows of the desk."""

import json
import math
import re

import frappe
from frappe import _
from frappe.utils import cint, now_datetime, time_diff_in_seconds

from pos_next.restaurant import permissions, removal, scope, setup_steps
from pos_next.restaurant.mode import require_neoresto
from pos_next.restaurant.setup_steps import TRIAL_DONE, TRIAL_KEY, stored, trial_key

TRIAL_ITEM_PREFIX = "NEORESTO-TRIAL"
# The trial order has names of its own: it takes no number of the invoices, and leaves no gap in them when it is erased
TRIAL_NAME_PREFIX = "RESTO-TRIAL-"
# A trial order nobody closed (the browser gone, the network lost) is erased after this long
TRIAL_KEPT = 30 * 60
MAX_TABLES = 200
PER_ROW = 6
SPACING = 140
MARGIN = 40
DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
STATION_TYPES = ("Kitchen", "Bar", "Other")
OUTPUTS = ("screen", "paper", "both", "none")
COLORS = {"Kitchen": "#F97316", "Bar": "#3B82F6", "Other": "#8B5CF6"}
DEFAULT_STEPS = ("Pending", "Preparing", "Ready")
STEP_COLORS = {"Pending": "#EAB308", "Preparing": "#3B82F6", "Ready": "#22C55E"}


def _list(value) -> list:
	if isinstance(value, str):
		value = json.loads(value or "[]")
	if not isinstance(value, list):
		frappe.throw(_("A list was expected."))
	return value


def _restaurant(restaurant=None) -> str:
	"""The restaurant the window works on: the one named, else the one of the first steps (the only one, most often)."""
	require_neoresto()
	found = restaurant if isinstance(restaurant, str) and restaurant else setup_steps.current()
	if not found or not frappe.db.exists("Restaurant", found):
		frappe.throw(_("Describe your restaurant first."))
	permissions.require("Restaurant", "read", found)
	return found


def _till(restaurant) -> str | None:
	"""The POS Profile of the restaurant's till."""
	names = frappe.get_all(
		"POS Settings", filters={"restaurant": restaurant, "enabled": 1}, pluck="pos_profile"
	)
	for name in names:
		if name and frappe.db.exists("POS Profile", {"name": name, "disabled": 0}):
			return name
	return None


def _records(doctype, restaurant, fields, filters=None, **kwargs):
	# What was taken off the floor plan is not there: a new room of the same name is a new room (removal.py, 23.12.2026)
	return frappe.get_all(
		doctype,
		filters={**(filters or {}), **removal.on_the_plan(doctype)},
		or_filters=scope.restaurant_or_filters(restaurant),
		fields=fields,
		**kwargs,
	)


def _number(label) -> int:
	"""The number a table carries, at the end of its name: « 5 », « Table 5 », « T5 ». A name without one counts for 0."""
	found = re.search(r"\d+$", str(label or "").strip())
	return int(found.group()) if found else 0


# ─── What is there ───────────────────────────────────────────────────────────


@frappe.whitelist()
def get_state(restaurant=None):
	"""What the windows show: the rooms and their tables, the stations, the printers of the site, the families, the hours."""
	restaurant = _restaurant(restaurant)
	permissions.require_right("manage_settings")
	areas = _records(
		"Restaurant Area", restaurant, ["name", "area_name"], order_by="sort_order asc, creation asc"
	)
	tables = _records("Restaurant Table", restaurant, ["name", "table_name", "area"])
	for area in areas:
		area["tables"] = sum(1 for table in tables if table.area == area.name)
	stations = _records(
		"Preparation Station",
		restaurant,
		["name", "station_name", "station_type", "paper_only", "workflow", "is_active"],
		order_by="creation asc",
	)
	for station in stations:
		station["steps"] = _steps_of(station.pop("workflow", None))
	pos_profile = _till(restaurant)
	printers, printer_of = [], {}
	if (
		pos_profile
		and "cloudprnt" in frappe.get_installed_apps()
		and frappe.has_permission("Sales Invoice", "create")
	):
		printing = frappe.call("cloudprnt.till.get_till_printing", pos_profile=pos_profile)
		printers = printing["printers"]
		printer_of = {row["station"]: row["printer"] for row in printing.get("stations") or []}
	for station in stations:
		station["printer"] = printer_of.get(station.name)
	return {
		"restaurant": restaurant,
		"restaurant_name": frappe.db.get_value("Restaurant", restaurant, "restaurant_name"),
		"pos_profile": pos_profile,
		"areas": areas,
		"tables": len(tables),
		"next_number": max((_number(table.table_name) for table in tables), default=0) + 1,
		"stations": stations,
		"printers": printers,
		"hours": _general_hours(restaurant),
		"menu": setup_steps._has_menu(restaurant),
		"trial": setup_steps._trial_done(restaurant),
	}


def _steps_of(workflow) -> list[str]:
	"""The steps a station's dishes go through: its workflow's, else the default workflow's, else the usual three."""
	workflow = workflow or frappe.db.get_value("Preparation Workflow", {"is_default": 1}, "name")
	steps = []
	if workflow:
		steps = frappe.get_all(
			"Preparation Workflow Step", filters={"parent": workflow}, pluck="step_name", order_by="idx asc"
		)
	return steps or list(DEFAULT_STEPS)


def _general_hours(restaurant) -> list[dict]:
	"""The opening hours that belong to no card: the restaurant's own."""
	rows = frappe.db.sql(
		"""SELECT day_of_week, from_time, to_time, label FROM `tabRestaurant Opening Hours`
		WHERE parent = %s AND parenttype = 'Restaurant' AND IFNULL(restaurant_card, '') = '' ORDER BY idx""",
		restaurant,
		as_dict=True,
	)
	for row in rows:
		for key in ("from_time", "to_time"):
			seconds = int(row[key].total_seconds())
			row[key] = f"{seconds // 3600:02d}:{seconds % 3600 // 60:02d}"
	return rows


# ─── Tables ──────────────────────────────────────────────────────────────────


def _read_rooms(rooms) -> list[dict]:
	"""`[{name, rows: [{count, seats, shape}]}]`, checked: at most `MAX_TABLES` tables in one go."""
	read, total = [], 0
	for room in _list(rooms):
		if not isinstance(room, dict) or not all(isinstance(row, dict) for row in room.get("rows") or []):
			frappe.throw(_("A list was expected."))
		name = " ".join(str(room.get("name") or "").split())[:100]
		if not name:
			continue
		rows = []
		for row in room.get("rows") or []:
			count = max(0, cint(row.get("count")))
			seats = max(1, min(cint(row.get("seats")) or 4, 50))
			shape = "Round" if row.get("shape") == "Round" else "Square"
			if count:
				rows.append({"count": count, "seats": seats, "shape": shape})
				total += count
		read.append({"name": name, "rows": rows})
	if total > MAX_TABLES:
		frappe.throw(_("At most {0} tables at once.").format(MAX_TABLES))
	if not read:
		frappe.throw(_("Name at least one room."))
	return read


@frappe.whitelist(methods=["POST"])
def create_tables(rooms, restaurant=None):
	"""Create the rooms that do not exist yet and their tables, numbered in one series after the highest number, laid in rows on
	each room's plan. A room that exists keeps its tables."""
	restaurant = _restaurant(restaurant)
	permissions.require_right("manage_floor")
	permissions.require("Restaurant Table", "create")
	rooms = _read_rooms(rooms)
	areas = {
		area.area_name.strip().lower(): area.name
		for area in _records("Restaurant Area", restaurant, ["name", "area_name"])
	}
	number = max(
		(_number(t.table_name) for t in _records("Restaurant Table", restaurant, ["table_name"])), default=0
	)
	made = []
	for room in rooms:
		area = areas.get(room["name"].lower())
		if not area:
			permissions.require("Restaurant Area", "create")
			area = (
				frappe.get_doc(
					{"doctype": "Restaurant Area", "restaurant": restaurant, "area_name": room["name"]}
				)
				.insert()
				.name
			)
			areas[room["name"].lower()] = area
		place = frappe.db.count("Restaurant Table", {"area": area})
		numbers = []
		for row in room["rows"]:
			for _index in range(row["count"]):
				number += 1
				frappe.get_doc(
					{
						"doctype": "Restaurant Table",
						"table_name": str(number),
						"area": area,
						"capacity": row["seats"],
						"shape": row["shape"],
						"pos_x": MARGIN + (place % PER_ROW) * SPACING,
						"pos_y": MARGIN + math.floor(place / PER_ROW) * SPACING,
						"width": 100,
						"height": 100,
						"status": "Empty",
					}
				).insert()
				numbers.append(number)
				place += 1
		made.append({"name": room["name"], "area": area, "tables": len(numbers)})
	return {"created": sum(room["tables"] for room in made), "rooms": made}


# ─── Who prepares ────────────────────────────────────────────────────────────


def _workflow(station_name, steps) -> str | None:
	"""The workflow of a station whose dishes go through other steps than the usual three, else None."""
	steps = [step for step in steps or [] if step in DEFAULT_STEPS]
	if not steps or tuple(steps) == DEFAULT_STEPS:
		return None
	for name in frappe.get_all("Preparation Workflow", pluck="name"):
		held = frappe.get_all(
			"Preparation Workflow Step", filters={"parent": name}, pluck="step_name", order_by="idx asc"
		)
		if held == steps:
			return name
	permissions.require("Preparation Workflow", "create")
	title = station_name
	if frappe.db.exists("Preparation Workflow", title):
		title = f"{station_name} {len(steps)}"
	doc = frappe.get_doc(
		{
			"doctype": "Preparation Workflow",
			"workflow_name": title,
			"steps": [
				{"step_name": step, "color": STEP_COLORS[step], "allow_edit": 1 if index == 0 else 0}
				for index, step in enumerate(steps)
			],
		}
	)
	doc.insert()
	return doc.name


@frappe.whitelist(methods=["POST"])
def create_stations(stations, restaurant=None):
	"""Create (or take up) the preparation stations of `[{name, type, output, printer, steps}]`, `output` being where their
	orders go: a screen, a ticket, both, or none (no station, and an existing one is taken out of use)."""
	restaurant = _restaurant(restaurant)
	permissions.require("Preparation Station", "create")
	existing = {
		station.station_name.strip().lower(): station.name
		for station in _records("Preparation Station", restaurant, ["name", "station_name"])
	}
	made, printers, paper = [], {}, {}
	for wanted in _list(stations):
		name = " ".join(str(wanted.get("name") or "").split())[:100]
		output = wanted.get("output") if wanted.get("output") in OUTPUTS else "screen"
		if not name:
			continue
		kind = wanted.get("type") if wanted.get("type") in STATION_TYPES else "Other"
		station = existing.get(name.lower())
		if output == "none":
			if station and frappe.db.get_value("Preparation Station", station, "is_active"):
				permissions.require("Preparation Station", "write", station)
				doc = frappe.get_doc("Preparation Station", station)
				doc.is_active = 0
				doc.save()
			continue
		if station:
			permissions.require("Preparation Station", "write", station)
			doc = frappe.get_doc("Preparation Station", station)
			if not doc.is_active:
				doc.is_active = 1
				doc.save()
		else:
			doc = frappe.get_doc(
				{
					"doctype": "Preparation Station",
					"restaurant": restaurant,
					"station_name": name,
					"station_type": kind,
					"color": COLORS[kind],
					"is_active": 1,
					"show_on_floor_plan": 1,
				}
			).insert()
			existing[name.lower()] = doc.name
		workflow = _workflow(name, wanted.get("steps"))
		if workflow and doc.get("workflow") != workflow:
			doc.workflow = workflow
			doc.save()
		printer = wanted.get("printer") if isinstance(wanted.get("printer"), str) else None
		if output in ("paper", "both") and printer:
			printers[doc.name] = printer
			# A station that works on paper alone has no screen; one with both keeps its screen
			paper[doc.name] = 1 if output == "paper" else 0
		made.append(
			{
				"name": doc.name,
				"station_name": name,
				"output": output,
				"printer_missing": output != "screen" and not printer,
			}
		)
	if printers:
		pos_profile = _till(restaurant)
		if not pos_profile:
			frappe.throw(_("Set up your till first: its printers are chosen there."))
		frappe.call(
			"cloudprnt.till.set_till_printing", pos_profile=pos_profile, stations=printers, paper_only=paper
		)
	return {"stations": made}


@frappe.whitelist(methods=["POST"])
def tablet_code(station, restaurant=None, screen="Kitchen"):
	"""The QR code that opens a tablet as the screen of a station (`screen` Runner: the runner screen of that place),
	and how long it is good for."""
	from pos_next.api.restaurant_devices import create_pairing_code
	from pos_next.restaurant.menu_qr import qr_image

	restaurant = _restaurant(restaurant)
	# //// Neoffice — the runner screen of one place: a screen per place, not per person (21.12.2026)
	code = create_pairing_code(
		"Runner" if screen == "Runner" else "Kitchen", station=station, restaurant=restaurant
	)
	return {"image": qr_image(code["url"]), "url": code["url"], "expires_in": code["expires_in"]}


# ─── The families of the menu ────────────────────────────────────────────────


@frappe.whitelist(methods=["POST"])
def create_families(families, restaurant=None):
	"""Create the families of dishes (Item Groups) of `[{name, service_family, station}]` under the restaurant's group, and give
	each to its station. A family that exists is taken up as it is."""
	from pos_next.restaurant import card_plan

	restaurant = _restaurant(restaurant)
	# Who may set the cards up creates their families, as the menu import does (card_plan.apply)
	permissions.require_right("manage_cards")
	root = card_plan._root_group(None, [])
	own = {row.name for row in _records("Preparation Station", restaurant, ["name"])}
	manifest = {"station_links": []}
	made = []
	for wanted in _list(families):
		name = card_plan._name(wanted.get("name"))
		if not name:
			continue
		family = wanted.get("service_family")
		family = family if family in card_plan.SERVICE_FAMILIES else None
		group = card_plan._group(name)
		if not group:
			color = card_plan.PALETTE.get(card_plan.DEFAULT_COLOR.get(family))
			group_name = card_plan._make_group(name, root, 0, family, color)
		else:
			group_name = group.name
			if group_name == root or not frappe.db.get_value("Item Group", group_name, "parent_item_group"):
				frappe.throw(_("{0} holds the whole menu: name a family of dishes.").format(group_name))
		# the window names a station by its document, one of this restaurant's
		station = wanted.get("station") if wanted.get("station") in own else None
		if station:
			permissions.require("Preparation Station", "write", station)
			card_plan._link_to_station(station, group_name, manifest)
		made.append({"name": group_name, "station": station})
	return {"families": made, "linked": len(manifest["station_links"])}


# ─── The trial order ─────────────────────────────────────────────────────────


def _trial_item(label, index):
	"""An article made for the trial, without a price, removed with the order: the dishes of the menu are never rung."""
	from pos_next.restaurant import card_plan

	code = f"{TRIAL_ITEM_PREFIX}-{index}"
	if not frappe.db.exists("Item", code):
		frappe.get_doc(
			{
				"doctype": "Item",
				"item_code": code,
				"item_name": label,
				"item_group": card_plan._root_group(None, []),
				"stock_uom": frappe.db.get_single_value("Stock Settings", "stock_uom") or "Nos",
				"is_stock_item": 0,
				"is_sales_item": 1,
			}
		).insert(ignore_permissions=True)
	else:
		frappe.db.set_value("Item", code, "item_name", label)
	return code


def _one_at_a_time(restaurant):
	"""Two presses on the same button write one after the other: the row is held until the request is committed."""
	frappe.db.get_value("Restaurant", restaurant, "name", for_update=True)


@frappe.whitelist(methods=["POST"])
def send_trial_order(restaurant=None):
	"""Ring one trial dish for each station on the first free table, as the kitchen would receive it from the till: a draft order
	of no amount, removed by `finish_trial`. Sent by who sets the restaurant up."""
	from pos_next.api import restaurant as restaurant_api
	from pos_next.api.guest_ordering import _as_the_system
	from pos_next.api.kitchen_events import kitchen_send

	restaurant = _restaurant(restaurant)
	permissions.require_right("manage_settings")
	pos_profile = _till(restaurant)
	if not pos_profile:
		frappe.throw(_("Set up your till first: an order is rung on it."))
	stations = _records(
		"Preparation Station", restaurant, ["name", "station_name", "station_type"], filters={"is_active": 1}
	)
	if not stations:
		frappe.throw(_("Choose who prepares first."))
	_one_at_a_time(restaurant)
	# the previous trial goes first: its table is free again
	_discard_trial(restaurant)
	tables = _records("Restaurant Table", restaurant, ["name", "table_name", "status"])
	free = sorted(
		(t for t in tables if t.status == "Empty"),
		key=lambda t: (_number(t.table_name) or 10**9, t.table_name),
	)
	if not free:
		frappe.throw(_("Create your tables first, or free one."))
	table = free[0]
	till = frappe.get_cached_doc("POS Profile", pos_profile)
	order = frappe.get_doc(
		{
			"doctype": "Sales Invoice",
			"is_pos": 1,
			"pos_profile": pos_profile,
			"company": till.company,
			"currency": till.currency or frappe.defaults.get_global_default("currency"),
			"customer": till.customer or frappe.db.get_single_value("Selling Settings", "customer"),
			"restaurant_table": table.name,
			"ignore_pricing_rule": 1,
			"items": [],
		}
	)
	lines = []
	for index, station in enumerate(stations[:3], start=1):
		label = _("Trial drink") if station.station_type == "Bar" else _("Trial dish")
		order.append(
			"items",
			{
				"item_code": _trial_item(label, index),
				"qty": 1,
				"rate": 0,
				"price_list_rate": 0,
				"preparation_station": station.name,
				"kds_status": "Pending",
				"kds_batch": 1,
				"kds_sent_at": now_datetime(),
			},
		)
		lines.append({"station": station.station_name, "item": label})
	order.flags.ignore_permissions = True
	# ERPNext asks whoever saves an invoice to be allowed to read the customer's account, whatever the document's flags say,
	# and who sets a restaurant up may have no right on the accounts: written as the system, as a guest's order is
	with _as_the_system():
		order.insert(set_name=TRIAL_NAME_PREFIX + frappe.generate_hash(length=8).upper())
		frappe.defaults.set_global_default(trial_key(TRIAL_KEY, restaurant), order.name)
		restaurant_api._follow_the_dishes(order.name)
		kitchen_send(order.name, 1)
	frappe.publish_realtime("table_update")
	return {"order": order.name, "table": table.table_name, "lines": lines}


@frappe.whitelist()
def trial_status(restaurant=None):
	"""Whether a kitchen screen has displayed the trial order."""
	restaurant = _restaurant(restaurant)
	permissions.require_right("manage_settings")
	name = stored(trial_key(TRIAL_KEY, restaurant))
	if not name or not frappe.db.exists("Sales Invoice", {"name": name, "docstatus": 0}):
		return {"order": None, "seen": False}
	from pos_next.restaurant import kitchen_receipt

	seen = kitchen_receipt.available() and frappe.db.exists(
		"Sales Invoice Item", {"parent": name, kitchen_receipt.FIELD: ["is", "set"]}
	)
	return {"order": name, "seen": bool(seen)}


def _discard_trial(restaurant):
	"""Remove the restaurant's trial order and the articles made for it. Only the order this module made, and only while it is a
	draft. Its links are known, so the search for links through every doctype, many seconds on a busy site, is not made."""
	key = trial_key(TRIAL_KEY, restaurant)
	name = stored(key, for_update=True)
	if name and frappe.db.get_value("Sales Invoice", name, "docstatus", for_update=True) == 0:
		table = frappe.db.get_value("Sales Invoice", name, "restaurant_table")
		# a station with a printer queues tickets that name the order: they go with it
		if frappe.db.table_exists("CloudPRNT Print Queue"):
			for job in frappe.get_all(
				"CloudPRNT Print Queue",
				filters={"reference_doctype": "Sales Invoice", "reference_name": name},
				pluck="name",
			):
				frappe.delete_doc("CloudPRNT Print Queue", job, ignore_permissions=True, force=True)
		frappe.delete_doc("Sales Invoice", name, ignore_permissions=True, force=True)
		if table and not frappe.db.exists("Sales Invoice", {"restaurant_table": table, "docstatus": 0}):
			frappe.db.set_value("Restaurant Table", table, "status", "Empty")
	frappe.defaults.set_global_default(key, None)
	for code in frappe.get_all("Item", filters={"name": ["like", f"{TRIAL_ITEM_PREFIX}-%"]}, pluck="name"):
		if not frappe.db.exists("Sales Invoice Item", {"item_code": code}):
			frappe.delete_doc("Item", code, ignore_permissions=True, force=True)


@frappe.whitelist(methods=["POST"])
def finish_trial(restaurant=None, done=1):
	"""Remove the trial order; with `done`, the step is over."""
	restaurant = _restaurant(restaurant)
	permissions.require_right("manage_settings")
	_one_at_a_time(restaurant)
	_discard_trial(restaurant)
	if cint(done):
		frappe.defaults.set_global_default(trial_key(TRIAL_DONE, restaurant), 1)
		frappe.cache().delete_keys("nmh:")
	frappe.publish_realtime("table_update")
	return {"ok": True}


def erase_forgotten_trials():
	"""Scheduled: a trial order whose window was never closed does not keep its table."""
	for row in frappe.db.sql(
		"SELECT defkey, defvalue FROM `tabDefaultValue` WHERE parent = '__default' AND defkey LIKE %s",
		f"{TRIAL_KEY}:%",
		as_dict=True,
	):
		made = row.defvalue and frappe.db.get_value(
			"Sales Invoice", {"name": row.defvalue, "docstatus": 0}, "creation"
		)
		if made and time_diff_in_seconds(now_datetime(), made) < TRIAL_KEPT:
			continue
		if row.defvalue:
			_discard_trial(row.defkey.split(":", 1)[1])
			frappe.publish_realtime("table_update")


# ─── The opening hours ───────────────────────────────────────────────────────


def _clock(value) -> str | None:
	parts = str(value or "").split(":")
	if len(parts) < 2 or not parts[0].isdigit() or not parts[1].isdigit():
		return None
	hour, minute = int(parts[0]), int(parts[1])
	if hour > 23 or minute > 59:
		return None
	return f"{hour:02d}:{minute:02d}:00"


@frappe.whitelist(methods=["POST"])
def set_hours(services, restaurant=None):
	"""Write the restaurant's opening hours from `[{label, from, to, days}]`, one row for each day of each service. The hours of
	a card are not touched."""
	restaurant = _restaurant(restaurant)
	permissions.require_right("manage_settings")
	permissions.require("Restaurant", "write", restaurant)
	rows = []
	for service in _list(services):
		start, end = _clock(service.get("from")), _clock(service.get("to"))
		if not start or not end or start == end:
			frappe.throw(_("A service needs a start and an end."))
		label = " ".join(str(service.get("label") or "").split())[:60] or None
		for day in DAYS:
			if day in (service.get("days") or []):
				rows.append({"day_of_week": day, "from_time": start, "to_time": end, "label": label})
	if not rows:
		frappe.throw(_("Choose at least one day."))
	doc = frappe.get_doc("Restaurant", restaurant)
	kept = [row for row in doc.get("opening_hours") or [] if row.restaurant_card]
	doc.set("opening_hours", [])
	for row in kept:
		doc.append("opening_hours", row)
	for row in rows:
		doc.append("opening_hours", row)
	doc.save()
	return {"hours": _general_hours(restaurant)}
