# //// Neoffice — added file (no upstream equivalent). The menus the kitchen makes in a service (NeoResto, asked on 21.12.2026: « quand il
# //// ne reste plus beaucoup de menus, pouvoir en rajouter +1, +2, +3 depuis la fenêtre de choix du menu »).
"""How many of a menu the kitchen makes in a service, and how many are left.

A menu has a number to start from (`portions_per_service`, in its drawer; empty = any number). The kitchen can say another number
during the service (`set_made`), or add menus (`add`): what it says is the limit of THAT service, lunch or dinner of a day. Menus made
for another service limit nothing: the number to start from is the limit again.

What is left is the limit less the menus sold in the service, counted from the order lines: the lines of one guest's menu share a
`menu_group` made of the menu's name, the time and the guest (`<menu>:<stamp>:<guest>`), so a menu sold is one distinct group.
Nothing is decremented: an order that goes gives its menus back.
"""

import math

import frappe
from frappe import _
from frappe.utils import cint, get_datetime, now_datetime

DOCTYPE = "Restaurant Menu"
EVENT = "pos_menu_portions_updated"
# The hour at which lunch gives way to dinner. A service is a day and one of the two.
# //// to be a setting of the restaurant when a second split is asked for
SERVICE_SPLIT_HOUR = 16
LUNCH, DINNER = "L", "D"


def _has_columns() -> bool:
	return frappe.db.has_column(DOCTYPE, "portions_made")


def service_of(moment=None) -> tuple[str, str, str]:
	"""The service a moment belongs to: (key, first hour, last hour), the hours as « HH:MM:SS » for the order lines' posting time."""
	moment = get_datetime(moment) if moment else now_datetime()
	slot = LUNCH if moment.hour < SERVICE_SPLIT_HOUR else DINNER
	start, end = (
		("00:00:00", f"{SERVICE_SPLIT_HOUR - 1:02d}:59:59")
		if slot == LUNCH
		else (f"{SERVICE_SPLIT_HOUR:02d}:00:00", "23:59:59")
	)
	return f"{moment.date().isoformat()}:{slot}", start, end


def _sold(menu_names, exclude_invoice=None, moment=None) -> dict:
	"""{menu: number of menus} on the orders of the current service (drafts and sales, the cancelled and the returns out).

	`exclude_invoice` is the order on the till's screen: the till counts its own cart, so its saved lines are left out."""
	names = [name for name in dict.fromkeys(menu_names or []) if name]
	if not names or not frappe.db.has_column("Sales Invoice Item", "menu_group"):
		return {}
	key, start, end = service_of(moment)
	day = key.split(":")[0]
	answer = {}
	for name in names:
		# `like` wildcards in a menu's name are taken literally
		prefix = name.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + ":%"
		rows = frappe.db.sql(
			"""
			select distinct sii.menu_group
			from `tabSales Invoice Item` sii
			join `tabSales Invoice` si on si.name = sii.parent
			where si.docstatus < 2 and si.is_return = 0 and si.posting_date = %(day)s
				and time(si.posting_time) between %(start)s and %(end)s
				and sii.menu_group like %(prefix)s and si.name != %(exclude)s
			""",
			{"day": day, "start": start, "end": end, "prefix": prefix, "exclude": exclude_invoice or ""},
		)
		# A name that holds a colon of its own must not take the lines of another menu: the group is `<menu>:<stamp>:<guest>`
		answer[name] = {group for (group,) in rows if group.rsplit(":", 2)[0] == name}
	return {name: len(groups) for name, groups in answer.items()}


def ever_sold(menu_names) -> set:
	"""The menus of the list an order holds or held, whatever became of it: those the tickets name (asked on 24.12.2026)."""
	names = {name for name in menu_names or [] if name}
	if not names or not frappe.db.has_column("Sales Invoice Item", "menu_group"):
		return set()
	# One reading for all the menus: the name is what stands before the last two colons of the group
	rows = frappe.db.sql(
		"""
		select distinct left(menu_group, char_length(menu_group) - char_length(substring_index(menu_group, ':', -2)) - 1)
		from `tabSales Invoice Item` where menu_group like '%:%:%'
		"""
	)
	return names & {name for (name,) in rows}


def limit_of(row, moment=None):
	"""The number of menus of the current service, or None when nothing limits it."""
	key = service_of(moment)[0]
	if row.get("portions_service") == key and row.get("portions_made") is not None:
		return cint(row.get("portions_made"))
	start = cint(row.get("portions_per_service"))
	return start if start > 0 else None


def state(menu_names, exclude_invoice=None, moment=None) -> dict:
	"""{menu: {limit, sold, left}} of the menus that have a limit in the current service; the others are left out."""
	names = [name for name in dict.fromkeys(menu_names or []) if name]
	if not names or not _has_columns():
		return {}
	rows = frappe.get_all(
		DOCTYPE,
		filters={"name": ["in", names]},
		fields=["name", "portions_per_service", "portions_made", "portions_service"],
	)
	limits = {row.name: limit_of(row, moment) for row in rows}
	limits = {name: limit for name, limit in limits.items() if limit is not None}
	sold = _sold(list(limits), exclude_invoice, moment)
	return {
		name: {"limit": limit, "sold": sold.get(name, 0), "left": limit - sold.get(name, 0)}
		for name, limit in limits.items()
	}


MOST_MENUS = 9999


def _whole(value, minimum) -> int:
	"""A whole number from `minimum` to MOST_MENUS: « nan », « inf », a huge number or a fraction get the same French refusal, never a 500."""
	try:
		number = float(value)
	except (TypeError, ValueError):
		number = -1
	if not math.isfinite(number) or number != int(number) or number < minimum or number > MOST_MENUS:
		frappe.throw(_("The menus are counted in whole numbers"))
	return int(number)


def set_made(menu, made) -> dict:
	"""The kitchen says how many menus it makes in this service (0 or more)."""
	if not _has_columns():
		frappe.throw(_("The menus cannot be counted yet: the site is not up to date"))
	if not frappe.db.exists(DOCTYPE, menu):
		frappe.throw(_("This menu does not exist"))
	frappe.db.set_value(
		DOCTYPE,
		menu,
		{"portions_made": _whole(made, 0), "portions_service": service_of()[0]},
		update_modified=False,
	)
	publish([menu])
	return state([menu]).get(menu) or {}


def add(menu, quantity) -> dict:
	"""The kitchen can make `quantity` more menus: added to the limit of this service, whatever the limit is (a menu with no limit
	takes the number as its limit, which is how the service starts)."""
	number = _whole(quantity, 1)
	if not _has_columns():
		frappe.throw(_("The menus cannot be counted yet: the site is not up to date"))
	row = frappe.db.get_value(
		DOCTYPE, menu, ["portions_per_service", "portions_made", "portions_service"], as_dict=True
	)
	if not row:
		frappe.throw(_("This menu does not exist"))
	key = service_of()[0]
	if row.portions_service == key:
		# One statement, so that two tills adding at once both count
		frappe.db.sql(
			"update `tabRestaurant Menu` set portions_made = portions_made + %s where name = %s",
			(number, menu),
		)
	else:
		base = cint(row.portions_per_service)
		frappe.db.set_value(
			DOCTYPE, menu, {"portions_made": base + number, "portions_service": key}, update_modified=False
		)
	publish([menu])
	return state([menu]).get(menu) or {}


def publish(menu_names):
	"""Tell the tills which menus' numbers changed."""
	frappe.publish_realtime(EVENT, {"menus": list(menu_names)}, after_commit=True)
