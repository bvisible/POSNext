# //// Neoffice — added file (no upstream equivalent). The menus (formulas at a fixed price) of a restaurant edited at the till: the
# //// price, the dates, on or off, the courses and their dishes, and the days of the week each dish is offered (a menu of the day set up
# //// once for the whole week). Asked on 13.12.2026 by the person at the till: « modifier le menu depuis la caisse », then « un menu par
# //// jour configuré pour la semaine ». Nora composes menus by talking (menu_plan.py); this is the same document, edited by hand.
"""The menus of a restaurant, read and written by the till's managers.

A `Restaurant Menu` is a name, a price, optional dates and its courses (« Entrée », « Plat », « Dessert »). Each course holds one dish
or several among which the guest chooses; each dish may carry the days of the week it is offered (`days`, « 1,2,3 » for Monday to
Wednesday; ISO numbering, Monday = 1; empty = every day). A menu whose dishes change from day to day is set up once and shows the
dishes of the day at the till (`get_active_menus`) and on the printed card.

A menu is of the day (a choice in each course, the dishes of the day) or of the card (`is_card_menu`: a tradition menu, a tasting menu,
sold at one price per guest). Each course says how many of its dishes a guest takes (`choose`, one unless said, never more than the course
holds): a course with one dish is served to everyone.

What it never does: write a menu of another restaurant, take a menu away (it is switched off: card rows and invoices still name it),
put a dish that is not for sale in a course, or give a menu a price of zero.
"""

import datetime
import itertools
import math
import re

import frappe
from frappe import _
from frappe.utils import cint, flt, getdate, today

from pos_next.restaurant import menu_plan, menu_portions, permissions, scope

DOCTYPE = "Restaurant Menu"
COURSE_DOCTYPE = "Restaurant Menu Course"
CARD = "Restaurant Card"
CARD_ROW = "Restaurant Card Item"
MOST_COURSES = 8
MOST_DISHES_IN_A_COURSE = 30
NAME_LENGTH = 140
# No menu costs more than this: a typed 99999999999999999999 is a slip, and the table could not keep it
MOST_PRICE = 100000
DESCRIPTION_LENGTH = 500
FOUND_AT_MOST = 15
WEEK = (1, 2, 3, 4, 5, 6, 7)
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_HOUR = re.compile(r"^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$")
MOST_GUESTS = 99
# What a menu says about when it is served, and the columns that hold it (a site not migrated yet has none).
# The two hours are text (« 19:00 »), not a Time field: Frappe fills every Time field of a new document with the hour of its creation,
# so a menu with no hours would be served only for the minute it was made in.
SERVED_COLUMNS = ("served_days", "served_from", "served_to", "min_guests", "portions_per_service")
# Whether a guest may have another dish than those of the menu, and what it costs (layer 3b): the till proposes, the waiter decides
NOT_ALLOWED = "Not allowed"
DISH_CHANGES = (NOT_ALLOWED, "Free", "At the difference")


def _menu_fields(*fields) -> list[str]:
	"""The fields of a menu to read; the kind and the days, hours and guests are left out on a site that has not migrated yet (it has
	no column: every menu is of the day, served every day at every hour to any number of guests)."""
	extra = ["is_card_menu", "dish_change", *SERVED_COLUMNS]
	return [*fields, *(field for field in extra if frappe.db.has_column(DOCTYPE, field))]


def hour_text(value) -> str:
	"""« 19:00 » for an hour the table keeps (a time, a length since midnight, or text), « » for none."""
	if value in (None, ""):
		return ""
	if isinstance(value, datetime.timedelta):
		minutes = int(value.total_seconds() // 60) % (24 * 60)
	elif isinstance(value, datetime.time):
		minutes = value.hour * 60 + value.minute
	else:
		match = _HOUR.match(str(value).strip())
		if not match:
			return ""
		minutes = int(match.group(1)) * 60 + int(match.group(2))
	return f"{minutes // 60:02d}:{minutes % 60:02d}"


def dish_change(menu) -> str:
	"""What the menu says when a guest wants another dish; « Not allowed » when it says nothing (or something else)."""
	value = menu.get("dish_change")
	return value if value in DISH_CHANGES else NOT_ALLOWED


def served(menu) -> dict:
	"""When a menu is served, as the till and the editor read it: its days (ISO, Monday = 1, none = every day), the hour it starts
	and the hour it ends (« 19:00 », « » for none) and the fewest guests (0 = any number)."""
	return {
		"days": parse_days(menu.get("served_days")),
		"served_from": hour_text(menu.get("served_from")),
		"served_to": hour_text(menu.get("served_to")),
		"min_guests": cint(menu.get("min_guests")),
		# //// Neoffice — how many of the menu the kitchen makes in a service, to start from (0 = any number; 21.12.2026)
		"portions_per_service": cint(menu.get("portions_per_service")),
	}


def _course_fields(*fields) -> list[str]:
	# `choose` and `supplement` are read where the site has them (a site not migrated yet has neither: a guest takes one dish, none costs more)
	extra = [field for field in ("choose", "supplement") if frappe.db.has_column(COURSE_DOCTYPE, field)]
	return [*fields, *extra]


def weekday(day=None) -> int:
	"""The ISO number of a day of the week (Monday = 1): today's unless a date is given."""
	return getdate(day or today()).isoweekday()


def parse_days(value) -> list[int]:
	"""The days a dish is offered, from what the document stores (« 1,3,5 ») or a list; [] means every day."""
	if isinstance(value, list | tuple | set):
		parts = list(value)
	else:
		parts = str(value or "").replace(";", ",").split(",")
	found = set()
	for part in parts:
		try:
			number = int(str(part).strip())
		except ValueError:
			continue
		if number in WEEK:
			found.add(number)
	# Seven days is every day: the same thing, stored the same way
	return [] if len(found) == len(WEEK) else sorted(found)


def store_days(value) -> str:
	return ",".join(str(day) for day in parse_days(value))


def runs_on(value, day: int) -> bool:
	"""Whether a dish whose days are `value` is offered on the weekday `day`."""
	days = parse_days(value)
	return not days or day in days


def _grouped(rows) -> list[dict]:
	courses: dict[str, dict] = {}
	for row in rows:
		course = courses.setdefault(
			row["course_name"],
			{
				"course_name": row["course_name"],
				"sort_order": row.get("sort_order") or 0,
				"choose": max(1, cint(row.get("choose")) or 1),
				"items": [],
			},
		)
		course["items"].append(
			{
				"item": row["item"],
				"item_name": row.get("item_name"),
				"days": parse_days(row.get("days")),
				# What a guest pays more than the menu when he takes this dish
				"supplement": flt(row.get("supplement"), 2),
			}
		)
	return sorted(courses.values(), key=lambda course: course["sort_order"])


def offered_today(menus: list) -> list[tuple]:
	"""The menus sold today, each with the dishes of today: [(menu, course rows)].

	A menu outside its dates is left out; so is one whose dishes are all for other days of the week. A menu with no dish at all
	is kept (nothing says it is off). The course rows are those of the doctype (course_name, item, item_name, sort_order, days),
	in the order of the menu. Read by the till (the menu buttons) and by the printed card (the menu of the day)."""
	current_date = today()
	day = weekday()
	shown = []
	for menu in menus:
		if menu.get("available_from") and str(menu.get("available_from")) > current_date:
			continue
		if menu.get("available_to") and str(menu.get("available_to")) < current_date:
			continue
		courses = frappe.get_all(
			COURSE_DOCTYPE,
			filters={"parent": menu["name"], "parenttype": DOCTYPE},
			fields=_course_fields("course_name", "item", "item_name", "sort_order", "days"),
			order_by="sort_order, idx",
			limit_page_length=0,
		)
		offered = [course for course in courses if runs_on(course.get("days"), day)]
		if courses and not offered:
			continue
		shown.append((menu, offered))
	return shown


def menus_of_the_day(restaurant: str | None, cards: list[str] | None = None) -> list[dict]:
	"""The menus sold today as the printed card shows them: name, price, description, and each course with its dishes of today.

	With the cards being printed, only the menus those cards hold (a "Menu" row): a menu reaches the till by a card row, and the
	printed card follows the same rule, so « Sur la carte » means the same thing on paper. Without cards: every menu of the restaurant."""
	filters = {"is_active": 1}
	if frappe.db.has_column(DOCTYPE, "is_card_menu"):
		# A menu of the card has its own page on the printed card, never the block of the menu of the day
		filters["is_card_menu"] = 0
	if cards is not None:
		held = frappe.get_all(
			CARD_ROW,
			filters={"parent": ["in", list(cards) or [""]], "parenttype": CARD, "item_type": "Menu"},
			pluck="menu",
		)
		filters["name"] = ["in", [name for name in held if name] or [""]]
	menus = frappe.get_all(
		DOCTYPE,
		filters=filters,
		or_filters=scope.restaurant_or_filters(restaurant),
		fields=_menu_fields("name", "menu_name", "price", "description", "available_from", "available_to"),
		order_by="menu_name asc",
		limit_page_length=0,
	)
	# A menu served on certain days only is on the printed card on those days (the hours are the till's: a card is printed for the day)
	menus = [menu for menu in menus if runs_on(menu.get("served_days"), weekday())]
	return [
		{
			"menu_name": menu["menu_name"],
			"price": flt(menu["price"]),
			"description": menu.get("description") or "",
			"courses": [
				{
					"course_name": course["course_name"],
					# A dish a guest may choose says what it costs more, as the till charges it: a dish alone in its course costs nothing more
					"items": [
						{
							"item_name": dish["item_name"],
							"supplement": dish["supplement"] if len(course["items"]) > 1 else 0,
						}
						for dish in course["items"]
					],
				}
				for course in _grouped(rows)
			],
		}
		for menu, rows in offered_today(menus)
	]


def _course_rows(menu_names: list[str]) -> dict[str, list[dict]]:
	if not menu_names:
		return {}
	rows = frappe.get_all(
		COURSE_DOCTYPE,
		filters={"parent": ["in", menu_names], "parenttype": DOCTYPE},
		fields=_course_fields("parent", "course_name", "item", "item_name", "sort_order", "days"),
		order_by="sort_order, idx",
		limit_page_length=0,
	)
	by_menu: dict[str, list[dict]] = {}
	for row in rows:
		by_menu.setdefault(row["parent"], []).append(row)
	return by_menu


def _shape(menu, rows) -> dict:
	return {
		"name": menu["name"],
		"menu_name": menu["menu_name"],
		"price": flt(menu["price"]),
		"description": menu.get("description") or "",
		"is_active": cint(menu["is_active"]),
		"is_card_menu": cint(menu.get("is_card_menu")),
		"dish_change": dish_change(menu),
		**served(menu),
		"available_from": str(menu["available_from"]) if menu.get("available_from") else None,
		"available_to": str(menu["available_to"]) if menu.get("available_to") else None,
		"courses": _grouped(rows),
	}


def _card_of_the_restaurant(card: str | None, restaurant: str | None) -> str | None:
	"""The card a menu is put on, or None when none is named; a card of another restaurant, or one that does not exist, is refused."""
	if not card:
		return None
	if not frappe.db.exists(CARD, card) or scope.restaurant_of_record(CARD, card) != restaurant:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	return card


def _is_on_card(menu_name: str, card: str) -> bool:
	return bool(frappe.db.exists(CARD_ROW, {"parent": card, "item_type": "Menu", "menu": menu_name}))


def read_for_edit(restaurant: str | None, card: str | None = None) -> dict:
	"""Every menu of the restaurant, on or off, with its courses and the days of each dish; and the weekday of today.

	With the card being edited, each menu also says whether that card holds it (`on_card`): a menu reaches the till only by a
	"Menu" row of a card."""
	permissions.require(DOCTYPE, "write")
	permissions.require_not_kept_out(restaurant)
	# The rights on the restaurant itself, which the company's User Permission cuts: a manager kept to one company reaches no restaurant of another
	permissions.require_restaurant(restaurant)
	card = _card_of_the_restaurant(card, restaurant)
	menus = frappe.get_all(
		DOCTYPE,
		or_filters=scope.restaurant_or_filters(restaurant),
		fields=_menu_fields(
			"name", "menu_name", "price", "description", "is_active", "available_from", "available_to"
		),
		order_by="is_active desc, menu_name asc",
		limit_page_length=0,
	)
	rows = _course_rows([menu["name"] for menu in menus])
	shaped = [_shape(menu, rows.get(menu["name"], [])) for menu in menus]
	if card:
		for menu in shaped:
			menu["on_card"] = _is_on_card(menu["name"], card)
	# //// Neoffice — one that was sold is put away, never deleted: the window says which before it is asked (24.12.2026)
	sold = menu_portions.ever_sold([menu["name"] for menu in shaped])
	for menu in shaped:
		menu["sold"] = menu["name"] in sold
	return {"menus": shaped, "card": card, "today": weekday(), "most_courses": MOST_COURSES}


def _name(value) -> str:
	"""A name as the table keeps it: its words joined by one space. One that is too long is refused, not cut (two long names would
	be cut to the same name)."""
	name = " ".join(str(value or "").split())
	if len(name) > NAME_LENGTH:
		frappe.throw(_("A name is {0} characters at most.").format(NAME_LENGTH))
	return name


def _date(value, label):
	if value in (None, ""):
		return None
	text = str(value).strip()
	try:
		# The shape is not enough: 2026-13-45 and 2026-02-30 are written like a date and are none
		if not _DATE.match(text):
			raise ValueError(text)
		datetime.date.fromisoformat(text)
	except ValueError:
		frappe.throw(_("{0}: a date is written 2026-12-24.").format(label))
	return text


def _choose(value, course: str, dishes: int) -> int:
	"""How many dishes a guest takes in a course: one when not said, a whole number from one to the dishes the course holds."""
	if value in (None, ""):
		return 1
	try:
		number = float(value)
	except (TypeError, ValueError):
		number = None
	if number is None or not math.isfinite(number) or number != int(number) or number < 1:
		frappe.throw(_("The dishes to choose in {0} is a whole number, one or more.").format(course))
	number = int(number)
	if number > dishes:
		frappe.throw(
			_("A guest cannot take more dishes than {0} offers (at most {1}).").format(course, dishes)
		)
	return number


def _supplement(value, dish: str) -> float:
	"""What a dish costs more than the menu, to the cent: none (empty, zero) is zero; a negative amount, text, or an amount no price can be is refused."""
	if value in (None, ""):
		return 0.0
	try:
		number = float(value)
	except (TypeError, ValueError):
		number = math.nan
	if not math.isfinite(number) or number < 0:
		frappe.throw(_("The supplement of {0} is an amount of zero or more.").format(dish))
	if number > MOST_PRICE:
		frappe.throw(_("The supplement of {0} cannot be more than {1}.").format(dish, MOST_PRICE))
	return flt(number, 2)


def _checked_courses(courses) -> list[dict]:
	"""The courses of a menu as the till sent them, checked: a name each, at least a dish each, dishes that are for sale."""
	if not isinstance(courses, list):
		frappe.throw(_("The courses of a menu are a list."))
	if len(courses) > MOST_COURSES:
		frappe.throw(_("A menu has {0} courses at most.").format(MOST_COURSES))
	seen_courses, checked = set(), []
	for course in courses:
		if not isinstance(course, dict):
			frappe.throw(_("Each course of a menu is a record with its name and its dishes."))
		name = _name(course.get("course_name"))
		if not name:
			frappe.throw(_("Name each course of the menu."))
		if name.casefold() in seen_courses:
			frappe.throw(_("The course {0} is there twice.").format(name))
		seen_courses.add(name.casefold())
		dishes = course.get("items") or []
		if not isinstance(dishes, list) or not all(isinstance(dish, dict) for dish in dishes):
			frappe.throw(_("The dishes of {0} are a list of records.").format(name))
		if not dishes:
			frappe.throw(_("The course {0} has no dish.").format(name))
		if len(dishes) > MOST_DISHES_IN_A_COURSE:
			frappe.throw(_("A course has {0} dishes at most.").format(MOST_DISHES_IN_A_COURSE))
		choose = _choose(course.get("choose"), name, len(dishes))
		seen_dishes, rows = set(), []
		for dish in dishes:
			code = dish.get("item")
			if not code or not isinstance(code, str):
				frappe.throw(_("A dish of {0} has no article.").format(name))
			if code in seen_dishes:
				frappe.throw(
					_("The dish {0} is there twice in {1}.").format(dish.get("item_name") or code, name)
				)
			seen_dishes.add(code)
			sold = frappe.db.get_value("Item", code, ["disabled", "is_sales_item", "item_name"], as_dict=True)
			if not sold:
				frappe.throw(_("The article {0} does not exist.").format(code), frappe.DoesNotExistError)
			if sold.disabled or not sold.is_sales_item:
				frappe.throw(_("The article {0} is not for sale.").format(sold.item_name or code))
			supplement = _supplement(dish.get("supplement"), sold.item_name or code)
			if supplement and len(dishes) == 1:
				# Nobody chooses a dish served to everyone: what it costs more belongs in the price of the menu
				frappe.throw(
					_(
						"The dish {0} is served to everyone: its supplement belongs in the price of the menu."
					).format(sold.item_name or code)
				)
			rows.append(
				{
					"item": code,
					"item_name": sold.item_name,
					"days": store_days(dish.get("days")),
					"supplement": supplement,
				}
			)
		checked.append({"course_name": name, "choose": choose, "items": rows})
	return checked


def _hour(value, label: str) -> str:
	"""An hour of the day as « 19:00 » (what the editor sends; seconds are cut), « » for none; one nobody has is refused."""
	if value in (None, ""):
		return ""
	match = _HOUR.match(str(value).strip())
	if not match or int(match.group(1)) > 23 or int(match.group(2)) > 59:
		frappe.throw(_("{0} is not an hour of the day: write it like 19:00.").format(label))
	return hour_text(value)


def _per_service(value) -> int:
	"""The menus the kitchen makes in a service, to start from: 0 for any number, else a whole number up to 9999."""
	if value in (None, ""):
		return 0
	try:
		number = float(value)
	except (TypeError, ValueError):
		number = math.nan
	if not math.isfinite(number) or number != int(number) or number < 0 or number > 9999:
		frappe.throw(_("The menus per service is a whole number."))
	return int(number)


def _guests(value) -> int:
	"""The fewest guests of a menu: 0 for any number (one guest is no minimum), else two to 99; no other number is taken."""
	if value in (None, ""):
		return 0
	try:
		number = float(value)
	except (TypeError, ValueError):
		number = math.nan
	if not math.isfinite(number) or number != int(number) or number < 0:
		frappe.throw(_("The fewest guests is a whole number of guests."))
	if number > MOST_GUESTS:
		frappe.throw(_("A menu cannot ask for more than {0} guests.").format(MOST_GUESTS))
	return int(number) if number >= 2 else 0


def _dish_change(value) -> str:
	if value in (None, ""):
		return NOT_ALLOWED
	if value not in DISH_CHANGES:
		frappe.throw(_("Say whether another dish is refused, free, or at the difference."))
	return value


def _checked(menu: dict, restaurant: str | None) -> dict:
	name = _name(menu.get("menu_name"))
	if not name:
		frappe.throw(_("Name the menu."))
	price = flt(menu.get("price"))
	# `nan` and `inf` pass every comparison and break the insert; a price is kept to the cent, which is how every screen shows it
	if not math.isfinite(price) or flt(price, 2) <= 0:
		frappe.throw(_("The price of {0} must be more than zero.").format(name))
	if price > MOST_PRICE:
		frappe.throw(_("The price of {0} cannot be more than {1}.").format(name, MOST_PRICE))
	price = flt(price, 2)
	available_from = _date(menu.get("available_from"), _("From"))
	available_to = _date(menu.get("available_to"), _("Until"))
	if available_from and available_to and available_from > available_to:
		frappe.throw(_("The menu cannot end before it starts."))
	served_from = _hour(menu.get("served_from"), _("The start of the service"))
	served_to = _hour(menu.get("served_to"), _("The end of the service"))
	if served_from and served_from == served_to:
		frappe.throw(_("The service cannot start and end at the same hour."))
	courses = _checked_courses(menu.get("courses") or [])
	active = cint(menu.get("is_active"))
	if active and not courses:
		frappe.throw(_("Add a course with its dishes before the menu is switched on."))
	return {
		"menu_name": name,
		"price": price,
		"description": str(menu.get("description") or "").strip()[:DESCRIPTION_LENGTH],
		"is_active": 1 if active else 0,
		"is_card_menu": 1 if cint(menu.get("is_card_menu")) else 0,
		# Left alone when the screen says nothing of it (a till of before), refused when it says something else
		**({"dish_change": _dish_change(menu.get("dish_change"))} if "dish_change" in menu else {}),
		"served_days": store_days(menu.get("days")),
		"served_from": served_from or None,
		"served_to": served_to or None,
		"min_guests": _guests(menu.get("min_guests")),
		"portions_per_service": _per_service(menu.get("portions_per_service")),
		"available_from": available_from,
		"available_to": available_to,
		"courses": courses,
	}


def _rows(courses: list[dict]) -> list[dict]:
	rows = []
	for index, course in enumerate(courses, start=1):
		for position, dish in enumerate(course["items"]):
			rows.append(
				{
					"course_name": course["course_name"],
					"item": dish["item"],
					"item_name": dish["item_name"],
					"days": dish["days"],
					"supplement": dish["supplement"],
					"choose": course["choose"],
					"sort_order": index * 10 + position,
				}
			)
	return rows


def save(menu: dict, restaurant: str | None, card: str | None = None) -> dict:
	"""Write a menu: a new one (no `name`) or the one named, of this restaurant. All of its courses are as sent.

	With a card named and `on_card` set, the menu is also put on that card (a "Menu" row, the only way a menu reaches the till),
	by whoever may write the card; both are written or neither."""
	if not isinstance(menu, dict):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	name = menu.get("name")
	permissions.require(DOCTYPE, "write" if name else "create", name if name else None)
	permissions.require_not_kept_out(restaurant)
	permissions.require_restaurant(restaurant)
	card = _card_of_the_restaurant(card, restaurant)
	place = bool(card and cint(menu.get("on_card")))
	# //// Neoffice — the box unticked takes the menu off the card; a call that says nothing of the card leaves it (asked on 24.12.2026)
	take_off = bool(card and "on_card" in menu and not place and name and _is_on_card(name, card))
	if place or take_off:
		permissions.require(CARD, "write", card)
	checked = _checked(menu, restaurant)
	if name:
		if not frappe.db.exists(DOCTYPE, name):
			frappe.throw(_("The menu {0} does not exist.").format(name), frappe.DoesNotExistError)
		if scope.restaurant_of_record(DOCTYPE, name) != restaurant:
			frappe.throw(_("Not permitted"), frappe.PermissionError)
		doc = frappe.get_doc(DOCTYPE, name)
		# The name of a menu is its key (the document is named by it): it is not changed by a save
		if checked["menu_name"] != doc.menu_name:
			frappe.throw(_("A menu keeps its name: create another menu to use another name."))
	else:
		# The name is the key of the menu for the whole site, whatever the restaurant
		if frappe.db.exists(DOCTYPE, checked["menu_name"]):
			frappe.throw(_("A menu is already called {0}.").format(checked["menu_name"]))
		doc = frappe.new_doc(DOCTYPE)
		doc.restaurant = restaurant
	before_per_service = doc.get("portions_per_service")
	for field in (
		"menu_name",
		"price",
		"description",
		"is_active",
		"is_card_menu",
		"served_days",
		"served_from",
		"served_to",
		"min_guests",
		"portions_per_service",
		"available_from",
		"available_to",
	):
		doc.set(field, checked[field])
	# //// Neoffice — the number of the drawer is the number of the menu again: what the kitchen added or said during a service no longer
	# //// overrides it (tester, 21.12.2026: « drawer 20 » left the evening at 8)
	if cint(before_per_service) != cint(checked["portions_per_service"]) and frappe.db.has_column(
		"Restaurant Menu", "portions_made"
	):
		doc.set("portions_made", 0)
		doc.set("portions_service", "")
	# Only when the screen said it (see `_checked`): a till of before leaves what the menu says
	if "dish_change" in checked:
		doc.set("dish_change", checked["dish_change"])
	doc.set("courses", _rows(checked["courses"]))
	doc.insert() if doc.is_new() else doc.save()
	if place:
		# The same placing as the menus Nora composes: under the heading of the menus, made when there is none
		menu_plan._place_on_card(doc.name, card)
	elif take_off:
		menu_plan._take_off_card(doc.name, card)
	rows = _course_rows([doc.name])
	shaped = _shape(doc.as_dict(), rows.get(doc.name, []))
	if card:
		shaped["on_card"] = _is_on_card(doc.name, card)
	shaped["sold"] = bool(menu_portions.ever_sold([doc.name]))
	return {"name": doc.name, "created": not name, "menu": shaped}


# //// Neoffice — a menu nobody wants any more (asked on 24.12.2026: « désactiver le menu, voir peut-être le supprimer »).
def remove(name: str, restaurant: str | None) -> dict:
	"""Take a menu away: off every card, then deleted when it was never sold, else switched off and kept, the tickets name it."""
	permissions.require(DOCTYPE, "write", None)
	permissions.require_not_kept_out(restaurant)
	permissions.require_restaurant(restaurant)
	if not isinstance(name, str) or not frappe.db.exists(DOCTYPE, name):
		frappe.throw(_("The menu {0} does not exist.").format(name), frappe.DoesNotExistError)
	if scope.restaurant_of_record(DOCTYPE, name) != restaurant:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	sold = bool(menu_portions.ever_sold([name]))
	permissions.require(DOCTYPE, "write" if sold else "delete", name)
	cards = frappe.get_all(CARD_ROW, filters={"item_type": "Menu", "menu": name}, pluck="parent", distinct=True)
	for card in cards:
		permissions.require(CARD, "write", card)
	for card in cards:
		menu_plan._take_off_card(name, card)
	if not sold:
		frappe.delete_doc(DOCTYPE, name)
		return {"name": name, "deleted": True, "menu": None}
	doc = frappe.get_doc(DOCTYPE, name)
	doc.is_active = 0
	doc.save()
	shaped = _shape(doc.as_dict(), _course_rows([name]).get(name, []))
	return {"name": name, "deleted": False, "menu": {**shaped, "on_card": False, "sold": True}}


def without_menus_off(rows: list[dict]) -> list[dict]:
	"""The rows of a card as the till sells from them: a menu that is off has no button, nor the heading it leaves empty (asked on 24.12.2026).

	The till drew its button, which did nothing. The card keeps the row: switched on again, the menu is back at its place."""
	named = {row.menu for row in rows if row.item_type == "Menu" and row.menu}
	if not named:
		return rows
	off = set(frappe.get_all(DOCTYPE, filters={"name": ["in", list(named)], "is_active": 0}, pluck="name"))
	if not off:
		return rows
	kept = []
	for position, row in enumerate(rows):
		if row.item_type == "Menu" and row.menu in off:
			continue
		if row.item_type == "Category":
			own = list(itertools.takewhile(lambda below: below.item_type != "Category", rows[position + 1 :]))
			following = rows[position + 1 + len(own) :][:1]
			holds_a_sub_category = (
				bool(following)
				and cint(following[0].get("is_subcategory"))
				and not cint(row.get("is_subcategory"))
			)
			only_menus_off = own and all(below.item_type == "Menu" and below.menu in off for below in own)
			if only_menus_off and not holds_a_sub_category:
				continue
		kept.append(row)
	return kept


def find_dishes(text: str, restaurant: str | None) -> list[dict]:
	"""The articles for sale whose name or group holds `text`, for the dish a manager adds to a course (never an internal article)."""
	permissions.require(DOCTYPE, "write")
	permissions.require_not_kept_out(restaurant)
	permissions.require_restaurant(restaurant)
	text = " ".join(str(text or "").split())
	if len(text) < 2:
		return []
	filters = [["disabled", "=", 0], ["is_sales_item", "=", 1]]
	if frappe.get_meta("Item").has_field("is_internal_item"):
		# An internal article is hidden from the lists of whoever is not an administrator: `!= 1` also keeps the ones with no value
		filters.append(["is_internal_item", "!=", 1])
	found = frappe.get_all(
		"Item",
		filters=filters,
		# //// Neoffice — and the name of the group (18.12.2026, asked at the till: « plat » found nothing, the only article was named « Menu du jour » in the group « Plats »)
		or_filters=[
			["item_name", "like", f"%{text}%"],
			["name", "like", f"%{text}%"],
			["item_group", "like", f"%{text}%"],
		],
		fields=["name as item", "item_name", "item_group", "standard_rate"],
		order_by="item_name asc",
		limit_page_length=FOUND_AT_MOST,
	)
	# //// Neoffice — the price shown is the one of the till's price list, else the standard rate (a dish made by the card step has the first only; asked on 20.12.2026)
	from pos_next.restaurant import item_prices

	rates = item_prices.selling_rates([row["item"] for row in found])
	for row in found:
		row["standard_rate"] = rates.get(row["item"], 0)
	return found


# What the till does when a dish of a composed menu is taken off, the restaurant's choice (`Restaurant.menu_dish_removal`, asked on
# 14.12.2026: « ça doit pas être figé »). The stored words are the options of the field.
KEEP_THE_PRICE = "Keep the menu price"
ASK_THE_WAITER = "Ask the waiter"


def dish_removal(settings) -> str:
	"""The restaurant's choice: ask only when it chose to; a restaurant that never chose, or a site not migrated, keeps the price."""
	value = settings.get("menu_dish_removal") if settings else None
	return ASK_THE_WAITER if value == ASK_THE_WAITER else KEEP_THE_PRICE
