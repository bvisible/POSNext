# //// Neoffice — added file (no upstream equivalent). The windows of a restaurant's first steps (`public/js/restaurant_setup.js`,
# //// asked on 16.12.2026): tables, who prepares, the families of the menu, a trial order, the opening hours. Every write is checked as
# //// the till's own endpoints check it; nothing here widens what a user may do.
"""The first steps of a restaurant, written by the windows of the desk."""

import json
import math
import re

import frappe
from frappe import _
from frappe.utils import cint, now_datetime

from pos_next.restaurant import permissions, scope, setup_steps
from pos_next.restaurant.mode import require_neoresto
from pos_next.restaurant.setup_steps import TRIAL_DONE

TRIAL_KEY = "neoresto_trial_order"
TRIAL_ITEM_PREFIX = "NEORESTO-TRIAL"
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
	"""The restaurant the window works on: the one named, else the till's (the only one, most often)."""
	require_neoresto()
	found = restaurant if isinstance(restaurant, str) and restaurant else scope.current_restaurant()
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


def _records(doctype, restaurant, fields, **kwargs):
	return frappe.get_all(
		doctype, or_filters=scope.restaurant_or_filters(restaurant), fields=fields, **kwargs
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
	areas = _records(
		"Restaurant Area", restaurant, ["name", "area_name"], order_by="sort_order asc, creation asc"
	)
	tables = _records("Restaurant Table", restaurant, ["name", "table_name", "area"])
	for area in areas:
		area["tables"] = sum(1 for table in tables if table.area == area.name)
	stations = _records(
		"Preparation Station",
		restaurant,
		["name", "station_name", "station_type", "paper_only", "workflow"],
		order_by="creation asc",
	)
	for station in stations:
		station["steps"] = _steps_of(station.pop("workflow", None))
	pos_profile = _till(restaurant)
	printers = []
	if (
		pos_profile
		and "cloudprnt" in frappe.get_installed_apps()
		and frappe.has_permission("Sales Invoice", "create")
	):
		printers = frappe.call("cloudprnt.till.get_till_printing", pos_profile=pos_profile)["printers"]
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
		"trial": setup_steps._trial_done(),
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
		name = " ".join(str((room or {}).get("name") or "").split())[:100]
		if not name:
			continue
		rows = []
		for row in room.get("rows") or []:
			count = max(0, min(cint(row.get("count")), MAX_TABLES))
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
	orders go: a screen, a ticket, both, or none (no station)."""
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
		if not name or output == "none":
			continue
		kind = wanted.get("type") if wanted.get("type") in STATION_TYPES else "Other"
		station = existing.get(name.lower())
		if station:
			permissions.require("Preparation Station", "write", station)
			doc = frappe.get_doc("Preparation Station", station)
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
def tablet_code(station, restaurant=None):
	"""The QR code that opens a tablet as the screen of a station, and how long it is good for."""
	from pos_next.api.restaurant_devices import create_pairing_code
	from pos_next.restaurant.menu_qr import qr_image

	restaurant = _restaurant(restaurant)
	code = create_pairing_code("Kitchen", station=station, restaurant=restaurant)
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
		# the window names a station by its document, one of this restaurant's
		station = wanted.get("station") if wanted.get("station") in own else None
		if station:
			permissions.require("Preparation Station", "write", station)
			card_plan._link_to_station(station, group_name, manifest)
		made.append({"name": group_name, "station": station})
	return {"families": made, "linked": len(manifest["station_links"])}


# ─── The trial order ─────────────────────────────────────────────────────────


def _station_of_group(stations):
	"""`{item group: station}` of the stations given."""
	rows = frappe.get_all(
		"Preparation Station Item Group",
		filters={"parent": ["in", stations or [""]]},
		fields=["parent", "item_group"],
	)
	return {row.item_group: row.parent for row in rows}


def _trial_item(station, label, index):
	"""An article of the station to send, else one made for the trial and removed with it."""
	groups = [group for group, held in _station_of_group([station.name]).items() if held == station.name]
	if groups:
		item = frappe.get_all(
			"Item",
			filters={"item_group": ["in", groups], "disabled": 0, "is_sales_item": 1, "has_variants": 0},
			fields=["name", "item_name"],
			limit=1,
		)
		if item:
			return item[0].name, False
	from pos_next.restaurant import card_plan

	code = f"{TRIAL_ITEM_PREFIX}-{index}"
	if not frappe.db.exists("Item", code):
		frappe.get_doc(
			{
				"doctype": "Item",
				"item_code": code,
				"item_name": label,
				"item_group": groups[0] if groups else card_plan._root_group(None, []),
				"stock_uom": frappe.db.get_single_value("Stock Settings", "stock_uom") or "Nos",
				"is_stock_item": 0,
				"is_sales_item": 1,
			}
		).insert(ignore_permissions=True)
	return code, True


@frappe.whitelist(methods=["POST"])
def send_trial_order(restaurant=None):
	"""Ring one dish of each station on the first table, as the kitchen would receive it from the till: a draft order, removed by
	`finish_trial`. It sends no money anywhere."""
	from pos_next.api import restaurant as restaurant_api
	from pos_next.api.kitchen_events import kitchen_send

	restaurant = _restaurant(restaurant)
	permissions.require("Sales Invoice", "create")
	pos_profile = _till(restaurant)
	if not pos_profile:
		frappe.throw(_("Set up your till first: an order is rung on it."))
	stations = _records(
		"Preparation Station", restaurant, ["name", "station_name", "station_type"], filters={"is_active": 1}
	)
	if not stations:
		frappe.throw(_("Choose who prepares first."))
	tables = _records("Restaurant Table", restaurant, ["name", "table_name", "status"])
	free = sorted(
		(t for t in tables if t.status == "Empty"),
		key=lambda t: (_number(t.table_name) or 10**9, t.table_name),
	)
	if not free:
		frappe.throw(_("Create your tables first, or free one."))
	_discard_trial()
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
			"items": [],
		}
	)
	lines = []
	for index, station in enumerate(stations[:3], start=1):
		label = _("Trial drink") if station.station_type == "Bar" else _("Trial dish")
		code, _made = _trial_item(station, label, index)
		order.append(
			"items",
			{
				"item_code": code,
				"qty": 1,
				"rate": 0,
				"preparation_station": station.name,
				"kds_status": "Pending",
				"kds_batch": 1,
				"kds_sent_at": now_datetime(),
			},
		)
		lines.append(
			{"station": station.station_name, "item": frappe.db.get_value("Item", code, "item_name")}
		)
	order.flags.ignore_permissions = True
	order.insert()
	frappe.defaults.set_global_default(TRIAL_KEY, order.name)
	restaurant_api._follow_the_dishes(order.name)
	kitchen_send(order.name, 1)
	frappe.publish_realtime("table_update")
	return {"order": order.name, "table": table.table_name, "lines": lines}


@frappe.whitelist()
def trial_status(restaurant=None):
	"""Whether a kitchen screen has displayed the trial order."""
	_restaurant(restaurant)
	name = frappe.defaults.get_global_default(TRIAL_KEY)
	if not name or not frappe.db.exists("Sales Invoice", {"name": name, "docstatus": 0}):
		return {"order": None, "seen": False}
	from pos_next.restaurant import kitchen_receipt

	seen = kitchen_receipt.available() and frappe.db.exists(
		"Sales Invoice Item", {"parent": name, kitchen_receipt.FIELD: ["is", "set"]}
	)
	return {"order": name, "seen": bool(seen)}


def _discard_trial():
	"""Remove the trial order and the articles made for it. Only the order this module made, and only while it is a draft."""
	name = frappe.defaults.get_global_default(TRIAL_KEY)
	if name and frappe.db.exists("Sales Invoice", {"name": name, "docstatus": 0}):
		table = frappe.db.get_value("Sales Invoice", name, "restaurant_table")
		# a station with a printer queues tickets that name the order: they go first, or the order cannot be deleted
		if frappe.db.table_exists("CloudPRNT Print Queue"):
			for job in frappe.get_all(
				"CloudPRNT Print Queue",
				filters={"reference_doctype": "Sales Invoice", "reference_name": name},
				pluck="name",
			):
				frappe.delete_doc("CloudPRNT Print Queue", job, ignore_permissions=True)
		frappe.delete_doc("Sales Invoice", name, ignore_permissions=True)
		if table and not frappe.db.exists("Sales Invoice", {"restaurant_table": table, "docstatus": 0}):
			frappe.db.set_value("Restaurant Table", table, "status", "Empty")
	frappe.defaults.set_global_default(TRIAL_KEY, None)
	for code in frappe.get_all("Item", filters={"name": ["like", f"{TRIAL_ITEM_PREFIX}-%"]}, pluck="name"):
		if not frappe.db.exists("Sales Invoice Item", {"item_code": code}):
			frappe.delete_doc("Item", code, ignore_permissions=True)


@frappe.whitelist(methods=["POST"])
def finish_trial(restaurant=None, done=1):
	"""Remove the trial order; with `done`, the step is over."""
	_restaurant(restaurant)
	permissions.require("Sales Invoice", "create")
	_discard_trial()
	if cint(done):
		frappe.defaults.set_global_default(TRIAL_DONE, 1)
		frappe.cache().delete_keys("nmh:")
	frappe.publish_realtime("table_update")
	return {"ok": True}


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
