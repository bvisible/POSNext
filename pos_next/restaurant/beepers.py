# //// Neoffice — added file (no upstream equivalent). The beepers of a restaurant (NeoResto, layer 1): at the counter, or at a table that
# //// is served with one, the order takes the number of the beeper handed to the guest, so that the till knows which beeper is where.
# //// (Asked on 28.10.2026: « au comptoir, la commande prend le numéro du bipeur remis au client »; designed in NeoResto note 02, § I.)
"""The beepers of a restaurant order: which number was handed to the guest, and which numbers are free.

- The NUMBER lives on the order's draft Sales Invoice, in the hidden Custom Field `restaurant_beeper` (an Int). 0 or nothing stores 0 (an
  Int column is NOT NULL) and every read maps 0 back to `None`: an order without a beeper reads as `None`, never as 0. An order of a table
  may carry one as well, since a table can be served with a beeper.
- It is written by the till's save (`invoices._save_draft`, when the payload carries it) and by `restaurant.set_order_beeper` (the waiter
  changing it from the header), never by a payment: a submitted invoice keeps the number it had, and its beeper is free again.
- A beeper is in the guest's hand while the order is open, so a number is TAKEN by the draft orders of the restaurant that carry it, and
  free as soon as none does. The numbers a restaurant owns are 1 to `beeper_count` (20 by default).
- Three choices, the restaurant's own (`beeper_mode`, asked on 13.12.2026: « pas de bipeur, sur un bouton dans la commande, et toujours »):
  no beepers (the default: nothing is asked, nothing is shown, and its orders carry none), a beeper given from a button of the order's
  header only, or the number asked by itself whenever a table is opened (the waiter can still say « Later »).

Both the setting and the numbers are the restaurant's own (the `Restaurant` doctype), read for the restaurant of the order's till.
"""

import re

import frappe
from frappe import _
from frappe.utils import cint

from pos_next.restaurant import settings as restaurant_config

# The Custom Field of Sales Invoice that holds the number of the beeper
FIELD = "restaurant_beeper"
# The three choices of `Restaurant.beeper_mode` (the stored words are the options of the field, in English like the rest of the doctype)
NO_BEEPERS = "No beepers"
ON_A_BUTTON = "On a button"
WHEN_A_TABLE_IS_OPENED = "When a table is opened"
# The most beepers a restaurant can own: the server refuses a number above (the setting stops at the same number)
MAX_BEEPER = 99
# How many beepers a restaurant that never chose owns
DEFAULT_COUNT = 20
# A whole number written as text, the only text a number is read from (no decimal, no exponent, no other script's digits)
_WHOLE_NUMBER = re.compile(r"[+-]?[0-9]{1,6}")


def has_column() -> bool:
	"""Whether the site has the Custom Field of the beepers (the code can be updated before the site is migrated)."""
	return bool(frappe.db.has_column("Sales Invoice", FIELD))


def order_fields() -> list[str]:
	"""The Sales Invoice field to read with an order to know its beeper (none on a site not migrated yet)."""
	return [FIELD] if has_column() else []


def mode(settings) -> str:
	"""What the restaurant chose: `ON_A_BUTTON` or `WHEN_A_TABLE_IS_OPENED` only when it says so exactly, `NO_BEEPERS` for anything else (no
	value, a site not migrated yet, a word nobody knows). `settings` is a restaurant's settings (None: not used)."""
	value = settings.get("beeper_mode") if settings else None
	return value if value in (ON_A_BUTTON, WHEN_A_TABLE_IS_OPENED) else NO_BEEPERS


def enabled(settings) -> bool:
	"""Whether the restaurant uses beepers at all (a button, or asked at each opening): off until it chose."""
	return mode(settings) != NO_BEEPERS


def count(settings) -> int:
	"""How many beepers the restaurant owns (numbered 1 to that), `DEFAULT_COUNT` unless it said, never above `MAX_BEEPER`."""
	number = cint(settings.get("beeper_count")) if settings else 0
	return min(number, MAX_BEEPER) if number > 0 else DEFAULT_COUNT


def _whole_number(value) -> int | None:
	"""The whole number a value means: an int, a float with no fraction, or a whole number written as text; None for anything else."""
	if isinstance(value, bool):
		return None
	if isinstance(value, int):
		return value
	if isinstance(value, float):
		return int(value) if value.is_integer() else None
	if isinstance(value, str) and _WHOLE_NUMBER.fullmatch(value.strip()):
		return int(value.strip())
	return None


def clean(value) -> int | None:
	"""The beeper number a payload or a call means: a whole number from 1 to `MAX_BEEPER`, or None for none.

	Nothing (None, an empty text) and 0 both mean none: no number is stored. Anything else that is not a whole number from 0 to
	`MAX_BEEPER` (-1, 100, "abc", 2.5, a list, True) is refused with a translated ValidationError, so that a till's slip never stores a
	number the kitchen would print.
	"""
	if value is None or (isinstance(value, str) and not value.strip()):
		return None
	number = _whole_number(value)
	if number is None or not 0 <= number <= MAX_BEEPER:
		frappe.throw(
			_("The number of a beeper must be a whole number from 1 to {0}").format(MAX_BEEPER),
			frappe.ValidationError,
		)
	return number or None


def taken(restaurant: str | None) -> dict[int, str]:
	"""The beepers in a guest's hand at a restaurant: `{number: order}` over the open (draft) orders of its tills that carry one."""
	if not has_column():
		return {}
	rows = frappe.get_all(
		"Sales Invoice",
		filters={"docstatus": 0, FIELD: [">", 0]},
		fields=["name", FIELD, "pos_profile"],
		order_by="creation asc",
	)
	restaurants: dict[str | None, str | None] = {}
	held: dict[int, str] = {}
	for row in rows:
		profile = row.get("pos_profile")
		if profile not in restaurants:
			restaurants[profile] = restaurant_config.restaurant_for_profile(profile)
		if restaurants[profile] == restaurant:
			held.setdefault(cint(row.get(FIELD)), row.name)
	return held


def free(restaurant: str | None, settings=None) -> list[int]:
	"""The numbers of a restaurant's beepers that are not in a guest's hand, in order."""
	settings = settings if settings is not None else restaurant_config.get_restaurant_settings(restaurant)
	held = taken(restaurant)
	return [number for number in range(1, count(settings) + 1) if number not in held]


def ensure_free(restaurant: str | None, number: int | None, order: str | None = None) -> None:
	"""Refuse a number that another open order of the restaurant holds, or that the restaurant does not own, or a restaurant that uses none.

	`order` is the order the number is for: it may keep the number it already has. None for no number: nothing to check.
	"""
	if not number:
		return
	settings = restaurant_config.get_restaurant_settings(restaurant)
	if not enabled(settings):
		frappe.throw(_("This restaurant does not use beepers"), frappe.ValidationError)
	if number > count(settings):
		frappe.throw(
			_("This restaurant has {0} beepers: number {1} does not exist").format(count(settings), number),
			frappe.ValidationError,
		)
	holder = taken(restaurant).get(number)
	if holder and holder != order:
		frappe.throw(_("Beeper {0} is already with another order").format(number), frappe.ValidationError)


def read(names) -> dict[str, int | None]:
	"""The beeper of each order named, in ONE read: `{order: number}`, None for an order with none.

	An empty answer on a site that has not the field yet (the code is updated before `bench migrate`)."""
	names = [name for name in dict.fromkeys(names or []) if name]
	if not names or not has_column():
		return {}
	rows = frappe.get_all(
		"Sales Invoice", filters={"name": ["in", names]}, fields=["name", FIELD], as_list=True
	)
	return {name: cint(number) or None for name, number in rows}


def stamp(rows: list) -> list:
	"""Tell each order row of a list (a dict with a `name`) its `beeper`, an int or None, one read for the whole list."""
	beepers = read(row.get("name") for row in rows)
	for row in rows:
		row["beeper"] = beepers.get(row.get("name"))
	return rows
