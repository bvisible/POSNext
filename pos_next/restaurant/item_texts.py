# //// Neoffice — added file (no upstream equivalent).
"""The texts of an item, kept in one place: the item (asked on 19.12.2026).

A dish has one name and up to three descriptions, and every screen that shows or changes one reads and writes the ITEM, never a copy of it:

- the name (`item_name`): the copies that exist (the dish of a menu's course, the dish of an option group) follow it when it changes;
- the description (`description`): the line under the dish on the till's card, the card editor and the printed card;
- the short and the long description of the web shop (`custom_short_description`, `custom_long_description`), on the sites that have them.

A description that only repeated the name (the ERP fills it in when it is empty) follows the name when the name changes, so that a renamed dish
does not print its old name under its new one.
"""

import html
import re

import frappe
from frappe import _

from pos_next.restaurant.text import plain_text

SHORT = "custom_short_description"
LONG = "custom_long_description"
LENGTH = 5000


def webshop_fields() -> list[str]:
	"""The web shop's text fields this site has on its items (none where the shop is not installed)."""
	meta = frappe.get_meta("Item")
	return [field for field in (SHORT, LONG) if meta.has_field(field)]


def _text_of(value) -> str:
	"""A Text Editor field as lines of text: its paragraphs and breaks kept as line breaks, its tags removed."""
	if not value:
		return ""
	spaced = re.sub(r"(?i)<br\s*/?>|</div>|</li>", "\n", str(value))
	spaced = re.sub(r"(?i)</p>", "\n\n", spaced)
	lines = [line.strip() for line in plain_text(spaced).split("\n")]
	return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def _paragraphs(text: str) -> str:
	"""Text as the HTML of a Text Editor field: a blank line starts a paragraph, a line break stays one."""
	blocks = [block.strip() for block in re.split(r"\n\s*\n", text.strip()) if block.strip()]
	return "".join("<p>" + html.escape(block).replace("\n", "<br>") + "</p>" for block in blocks)


def read(item) -> dict:
	"""The texts of an item as the screens edit them: plain text, and whether the site has the web shop's two."""
	fields = webshop_fields()
	return {
		"description": plain_text(item.get("description")),
		"has_webshop_texts": bool(fields),
		"short_description": _text_of(item.get(SHORT)) if SHORT in fields else "",
		"long_description": _text_of(item.get(LONG)) if LONG in fields else "",
	}


def given(description=None, short_description=None, long_description=None) -> bool:
	"""Whether a call names any text to write."""
	return any(text is not None for text in (description, short_description, long_description))


def apply(item, description=None, short_description=None, long_description=None) -> None:
	"""Write the texts named (and only those) on an item that is about to be saved; the others are left as they are."""
	if description is not None:
		item.description = str(description)
	for field, text in ((SHORT, short_description), (LONG, long_description)):
		if text is None:
			continue
		if field not in webshop_fields():
			frappe.throw(_("This site has no web shop text on its items."))
		text = str(text).strip()
		if len(text) > LENGTH:
			frappe.throw(_("A text of an item cannot be longer than {0} characters.").format(LENGTH))
		item.set(field, _paragraphs(text) if field == LONG else text)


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
