# //// Neoffice — added file (no upstream equivalent).
"""The reference of a dish follows its name when it was that name (asked on 23.12.2026).

An article made with its name for a code kept that code once renamed. The code is what every sale, card and menu links to, so it only moves while nothing is being sold: the dish is marked when it is
renamed, and its code moves when the last session closes, or at night. An article whose code says something else (a number, a supplier's code) never moves, nor one that is on no card.
"""

import frappe
from frappe.model.rename_doc import rename_doc

from pos_next.realtime_events import emit_dish_updated_event
from pos_next.restaurant.mode import neoresto_active

# The mark of a dish whose code is to take its name (a hidden field of the Item)
WAITING = "reference_follows_name"
# When a code last moved: a till that sees it change empties the articles it keeps in the browser (utils/renamedItems.js)
MOVED_AT = "pos_next_items_renamed_at"


def follow(doc, old_name) -> None:
	"""A dish was renamed (called by `item_texts.follow_the_name`): mark it when its code was its old name. Never refuses the save."""
	try:
		waiting = doc.get(WAITING) or (old_name or "").strip().lower() == doc.name.strip().lower()
		if not waiting or not neoresto_active() or doc.has_variants or doc.variant_of or not _can_wait():
			return
		if not frappe.db.exists("Restaurant Card Item", {"item": doc.name}):
			return
		frappe.db.set_value("Item", doc.name, WAITING, 1, update_modified=False)
		_queue()
	except Exception as error:
		frappe.log_error("The reference of a dish could not be marked", f"{doc.name}: {error}")


def after_a_session(doc, method=None) -> None:
	"""POS Closing Shift `on_submit`: the codes that waited may move. Never refuses the closing."""
	try:
		if _can_wait() and frappe.db.exists("Item", {WAITING: 1}):
			_queue()
	except Exception as error:
		frappe.log_error("The references that wait could not be queued", str(error))


def rename_waiting() -> None:
	"""Give the dishes that wait their name for a code, unless a till is open (also run each night)."""
	if not _can_wait():
		return
	# The oldest first: an article made under a name another one gave up takes it once that one has moved (24.12.2026)
	for code in frappe.get_all("Item", filters={WAITING: 1}, pluck="name", order_by="creation asc"):
		if a_till_is_open():
			return
		_rename(code)


def after_a_rename(doc, method=None, old=None, new=None, merge=False) -> None:
	"""Item `after_rename`, whoever renamed it (this module, or a person in the ERP): the tills forget the articles they keep, and read their cards again (asked on 24.12.2026)."""
	try:
		frappe.db.set_default(MOVED_AT, frappe.utils.now())
		emit_dish_updated_event(doc)
	except Exception as error:
		frappe.log_error("The tills could not be told that a reference moved", f"{doc.name}: {error}")


def a_till_is_open() -> bool:
	return bool(frappe.db.exists("POS Opening Shift", {"docstatus": 1, "status": "Open"}))


def extend_bootstrap_settings(settings: dict, pos_profile: str | None = None) -> None:
	"""Tell a till when a code last moved (registered on `pos_next_bootstrap_settings`)."""
	settings["items_renamed_at"] = frappe.db.get_default(MOVED_AT) or ""


def _can_wait() -> bool:
	"""Whether the site has the mark: not between an update of the code and its migration."""
	return frappe.db.has_column("Item", WAITING)


def _queue() -> None:
	frappe.enqueue(
		rename_waiting,
		queue="long",
		enqueue_after_commit=True,
		job_id="pos_next_rename_waiting_items",
		deduplicate=True,
	)


def _rename(code: str) -> None:
	name = (frappe.db.get_value("Item", code, "item_name") or "").strip()
	try:
		if name and not frappe.db.exists("Item", name):
			code = rename_doc("Item", code, name, ignore_permissions=True, show_alert=False)
	except Exception as error:
		frappe.db.rollback()
		frappe.log_error("The reference of a dish could not follow its name", f"{code} -> {name}: {error}")
	# Done, taken by another article, or refused: the dish waits no more, its next change of name marks it again
	frappe.db.set_value("Item", code, WAITING, 0, update_modified=False)
	frappe.db.commit()
