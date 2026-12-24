# //// Neoffice — added file (no upstream equivalent). A menu at a fixed price used to reach the till by a "Menu" row of a card. Since
# //// 22.12.2026 it is its restaurant's own: the till shows it on a tab beside the cards, and it prints on a sheet of its own.
"""Take the menus off the cards, and leave each of them sold exactly when it was sold before.

The row of a card said two things the menu now says by itself, so they are written on the menu before the row goes:

- whether it is sold: a menu that stood on no active card was not offered at the till, and is switched off (a comment says why). A
  restaurant with no active card sold every menu that was on, and keeps doing so;
- when it is sold: a menu that stood only on cards the opening hours assign to slots takes the days and the hours of those slots; one that
  has days or hours of its own was sold where both agreed, and keeps to that (`both`).

Then the rows go, with the headings that held nothing else (« Menus »). It runs once: run again, it would switch off the menus made since.
"""

from collections import defaultdict

import frappe
from frappe import _
from frappe.utils import cint, get_time

from pos_next.restaurant import scope
from pos_next.restaurant.menu_edit import hour_text, parse_days
from pos_next.restaurant.settings import get_restaurant_settings

WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")


def execute():
	if not frappe.db.has_column("Restaurant Card Item", "menu"):
		return
	rows = frappe.db.sql(
		"""SELECT name, parent, menu, disabled FROM `tabRestaurant Card Item`
		WHERE item_type = 'Menu' AND parenttype = 'Restaurant Card'""",
		as_dict=True,
	)

	cards = {
		card.name: card
		for card in frappe.get_all(
			"Restaurant Card", fields=["name", "is_active", "is_permanent", "restaurant", "default_category"]
		)
	}
	holding = defaultdict(set)
	for row in rows:
		card = cards.get(row.parent)
		if row.menu and card and cint(card.is_active) and not cint(row.disabled):
			holding[row.menu].add(card.name)

	restaurants_with_cards = {
		card.restaurant or scope.default_restaurant() for card in cards.values() if cint(card.is_active)
	}
	for menu in frappe.get_all(
		"Restaurant Menu",
		filters={"is_active": 1},
		fields=["name", "restaurant", "served_days", "served_from", "served_to"],
	):
		restaurant = menu.restaurant or scope.default_restaurant()
		if holding[menu.name]:
			_keep_its_hours(menu, restaurant, [cards[name] for name in holding[menu.name]])
		elif restaurant in restaurants_with_cards:
			frappe.db.set_value("Restaurant Menu", menu.name, "is_active", 0, update_modified=False)
			frappe.get_doc("Restaurant Menu", menu.name).add_comment(
				"Info",
				_(
					"Switched off: this menu stood on no active card, so the till did not offer it. Switch it on to sell it."
				),
			)

	for name in {row.parent for row in rows}:
		_take_off(name, cards.get(name))


def _keep_its_hours(menu, restaurant, cards):
	"""Write on a menu the days and hours of the slots of its cards, when they were what kept it off the till."""
	slots = [
		slot
		for slot in get_restaurant_settings(restaurant).get("opening_hours") or []
		if slot.get("restaurant_card") and slot.get("from_time") and slot.get("to_time")
	]
	scheduled = {slot.get("restaurant_card") for slot in slots}
	if any(cint(card.is_permanent) or card.name not in scheduled for card in cards):
		return
	names = {card.name for card in cards}
	values = both(menu, hours_of([slot for slot in slots if slot.get("restaurant_card") in names]))
	frappe.db.set_value("Restaurant Menu", menu.name, values, update_modified=False)


def both(menu, card) -> dict:
	"""The days and hours a menu says and those of its card, together: it was on the till when the two agreed.

	Days (or hours) that never meet leave the menu's own: it was sold at no time, and what its owner wrote is the better guess."""
	own = parse_days(menu.get("served_days"))
	days = [day for day in own if day in (parse_days(card["served_days"]) or own)] if own else []
	values = {"served_days": ",".join(str(day) for day in days or own) if own else card["served_days"]}
	opens, closes = hour_text(menu.get("served_from")) or None, hour_text(menu.get("served_to")) or None
	starts = [hour for hour in (opens, card.get("served_from")) if hour]
	ends = [hour for hour in (closes, card.get("served_to")) if hour]
	# « 09:00 » before « 11:30 »: two hours written alike compare as they are. A night past midnight has no simple overlap: the menu's own then
	overlap = (max(starts, default=None), min(ends, default=None))
	pairs = ((opens, closes), (card.get("served_from"), card.get("served_to")), overlap)
	if (opens or closes) and any(start and end and start >= end for start, end in pairs):
		overlap = (opens, closes)
	return {**values, "served_from": overlap[0], "served_to": overlap[1]}


def hours_of(slots) -> dict:
	"""The days and the hours a menu takes from the slots its cards were shown in: {served_days, served_from, served_to}."""
	kept = [
		(
			WEEKDAYS.index(slot.get("day_of_week")) + 1,
			get_time(str(slot.get("from_time"))),
			get_time(str(slot.get("to_time"))),
		)
		for slot in slots
	]
	days = sorted({day for day, _start, _end in kept})
	values = {"served_days": "" if len(days) == 7 else ",".join(str(day) for day in days)}
	hours = {(start, end) for _day, start, end in kept}
	# One pair of hours is kept as it is. Several (a lunch and an evening) become the span that holds them all: a menu has one pair, and a
	# menu offered in the afternoon costs less than one missing at a service. A slot past midnight has no such span: no hours then
	if len(hours) == 1 or all(start < end for start, end in hours):
		values["served_from"] = min(start for start, _end in hours).strftime("%H:%M")
		values["served_to"] = (
			max(end for _start, end in hours) if len(hours) > 1 else next(iter(hours))[1]
		).strftime("%H:%M")
	return values


def what_goes(rows) -> tuple[list, list, list]:
	"""What leaves a card of these rows (in order) and what stays: (names to delete, rows left, headings that go)."""
	segments = [[None, []]]
	for row in rows:
		if row.item_type == "Category":
			segments.append([row, []])
		else:
			segments[-1][1].append(row)
	kept, gone, headings_gone = [], [], []
	for position, (head, held) in enumerate(segments):
		dishes = [row for row in held if row.item_type != "Menu"]
		gone += [row.name for row in held if row.item_type == "Menu"]
		following = segments[position + 1][0] if position + 1 < len(segments) else None
		has_subcategories = (
			head and following and cint(following.is_subcategory) and not cint(head.is_subcategory)
		)
		if head and held and not dishes and not has_subcategories:
			gone.append(head.name)
			headings_gone.append(head.label)
		elif head:
			kept.append(head)
		kept += dishes
	return gone, kept, headings_gone


def _take_off(card_name, card):
	"""Delete the "Menu" rows of a card and the headings that held nothing else, and number the rows left again."""
	rows = frappe.db.sql(
		"""SELECT name, item_type, label, is_subcategory FROM `tabRestaurant Card Item`
		WHERE parent = %s AND parenttype = 'Restaurant Card' ORDER BY sort_order, idx""",
		card_name,
		as_dict=True,
	)
	gone, kept, headings_gone = what_goes(rows)
	frappe.db.delete("Restaurant Card Item", {"name": ["in", gone]})
	for position, row in enumerate(kept, start=1):
		frappe.db.set_value(
			"Restaurant Card Item",
			row.name,
			{"idx": position, "sort_order": position * 10},
			update_modified=False,
		)
	# The till opened the card on a heading that is gone
	if card and card.default_category and card.default_category in headings_gone:
		if not any(row.item_type == "Category" and row.label == card.default_category for row in kept):
			frappe.db.set_value("Restaurant Card", card_name, "default_category", None, update_modified=False)
	frappe.clear_document_cache("Restaurant Card", card_name)
