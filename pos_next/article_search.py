# //// Neoffice — added file (no upstream equivalent). What a window of the till lists while the name of an article is typed (asked on 25.12.2026: « roe » listed ten
# //// articles, none of them a rösti, in the window that adds one to a card, « et la même chose dans la recherche d'articles : il faut que ça fonctionne un peu partout »).
"""The windows that pick an article (a card, the options of a dish, a menu, an offer, a station) each looked for it with a `LIKE` of their own, cut at ten or twenty by name, so
that what was typed could be pushed off the list by articles that only hold it in the middle of a word. They read a name the way every search does (`pos_next/spellings.py`), and
the list is cut once the best are first."""

import frappe
from frappe import _

from pos_next.spellings import condition, place

AT_A_TIME = 200


def order(title, code, search):
	"""The SQL that sorts what a search found, the best first, and its values: by the place the search has in the `title`, or half a step behind in the `code`."""
	by_title, titles = place(title, search)
	by_code, codes = place(code, search)
	return f"LEAST({by_title}, {by_code} + 0.5)", titles + codes


def names_holding(search, columns, doctype="Item"):
	"""The names of the records whose `columns` hold every word of a search between them, the best first (the first column is the title); None for a blank search, which holds
	nothing back.

	For a filter `name in …`: it asks nothing of the permissions, the list it is given to does."""
	held, values = condition("CONCAT_WS(' ', " + ", ".join(f"`{column}`" for column in columns) + ")", search)
	if not held:
		return None
	first, places = order(f"`{columns[0]}`", "`name`", search)
	return frappe.db.sql(
		f"SELECT `name` FROM `tab{doctype}` WHERE {held} ORDER BY {first}, `{columns[0]}`, `name`", values + places, pluck=True
	)


def best(search, columns, fields=(), filters=(), limit=10, read=None, doctype="Item"):
	"""The records whose `columns` hold a search, the best first and no more than `limit`, as `read` gives them: `frappe.get_list` unless told, which leaves out what the person
	signed in may not see. A search of one letter lists nothing."""
	if read is None and not (frappe.has_permission(doctype, "select") or frappe.has_permission(doctype, "read")):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	if len(str(search or "").strip()) < 2:
		return []
	names, found = names_holding(search, columns, doctype), []
	for at in range(0, len(names), AT_A_TIME):
		some = names[at : at + AT_A_TIME]
		rows = (read or frappe.get_list)(
			doctype, filters=[*filters, ["name", "in", some]], fields=["name", *fields], limit_page_length=0, order_by="name asc"
		)
		by_name = {row.name: row for row in rows}
		found += [by_name[name] for name in some if name in by_name]
		if len(found) >= limit:
			break
	return found[:limit]
