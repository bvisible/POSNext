# //// Neoffice — added file (no upstream equivalent).
"""The texts of an item, kept in one place: the item (asked on 19.12.2026).

A dish has one name and one description, and every screen that shows or changes one reads and writes the ITEM, never a copy of it:

- the name (`item_name`): the copies that exist (the dish of a menu's course, the dish of an option group) follow it when it changes;
- the description (`description`): the line under the dish on the till's card, the card editor and the printed card.

The web shop's own descriptions (`custom_short_description`, `custom_long_description`) belong to the shop, not to the till: no screen of the
till reads or writes them.

A description that only repeated the name (the ERP fills it in when it is empty) follows the name when the name changes, so that a renamed dish
does not print its old name under its new one.
"""

import frappe
from frappe import _

from pos_next.restaurant.text import plain_text


def read(item) -> dict:
	"""The texts of an item as the screens edit them: plain text."""
	return {"description": plain_text(item.get("description"))}


def given(description=None, item_name=None) -> bool:
	"""Whether a call names a text to write."""
	return description is not None or item_name is not None


def apply(item, description=None, item_name=None) -> None:
	"""Write the texts named (and only those) on an item that is about to be saved; the others are left as they are."""
	if item_name is not None:
		name = str(item_name).strip()
		if not name:
			frappe.throw(_("The name of a dish cannot be empty."))
		item.item_name = name
	if description is not None:
		item.description = str(description)


def follow_the_name(doc, method=None) -> None:
	"""Item `on_update`: a dish renamed is renamed where it is copied, and its description follows when it only repeated the old name."""
	before = doc.get_doc_before_save()
	if not before or (before.item_name or "") == (doc.item_name or ""):
		return
	name = doc.item_name or ""
	try:
		for table in ("Restaurant Menu Course", "Product Option Group Item"):
			frappe.db.sql(f"update `tab{table}` set item_name = %s where item = %s", (name, doc.name))
	except Exception as error:
		# A copy that cannot follow (a site between an update of the code and its migration) must never refuse the save of the item
		frappe.log_error("The copies of an item's name were not renamed", f"{doc.name}: {error}")
	old = (before.item_name or "").strip().lower()
	if old and plain_text(before.description).lower() == old and plain_text(doc.description).lower() == old:
		frappe.db.set_value("Item", doc.name, "description", name, update_modified=False)
		doc.description = name
