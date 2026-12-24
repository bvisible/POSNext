# //// Neoffice — added file (no upstream equivalent).
"""The reference of a dish follows its name when it was that name (asked on 23.12.2026).

A dish created with its name for a code kept that code once renamed: the cheese and ham rösti became a ham rösti, and its reference still said cheese.
The suite pins:

- a dish of a card whose code was its old name takes its new name for a code, wherever the code is linked (the card, a sale already made);
- a code that says something else, an article on no card and a site without NeoResto are left alone;
- nothing moves while a till is open: the dish waits for the last session to close, or for the night;
- a name another article already has for a code leaves the dish its own, and a rename that fails is logged and not tried for ever;
- the tills are told that references moved, so that they forget the articles they keep under the old ones, whoever moved them (the desk as well, 24.12.2026).

The suite builds everything it needs and rolls back.
"""

from unittest.mock import patch

import frappe
from frappe.model.rename_doc import rename_doc
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase

from pos_next.restaurant import item_references, mode

OLD = "_Test RF Rosti cheese ham"
NEW = "_Test RF Rosti ham"


class TestTheReferenceOfADish(FrappeTestCase):
	def setUp(self):
		for target in (patch.object(frappe.db, "commit"), patch.dict(frappe.conf, {mode.SITE_FLAG: 1})):
			target.start()
			self.addCleanup(target.stop)
		self.queued = []
		# Only this job is kept: the ERP queues its own when an item is saved or renamed
		enqueue = patch.object(frappe, "enqueue", lambda method, **kw: self.queued.append(method) if method is item_references.rename_waiting else None)
		enqueue.start()
		self.addCleanup(enqueue.stop)
		self.till_open(False)
		self.addCleanup(frappe.db.rollback)
		self.group = frappe.db.get_value("Item Group", {"is_group": 0})
		self.dish = self.item(OLD, OLD)
		self.card = frappe.get_doc(
			{"doctype": "Restaurant Card", "card_name": "_Test RF Card", "items": [{"item_type": "Item", "item": OLD}]}
		).insert(ignore_permissions=True)

	def till_open(self, state):
		still = patch.object(item_references, "a_till_is_open", lambda: state)
		still.start()
		self.addCleanup(still.stop)

	def item(self, code, name):
		doc = {"doctype": "Item", "item_code": code, "item_name": name, "item_group": self.group, "stock_uom": "Nos", "is_stock_item": 0}
		return frappe.get_doc(doc).insert(ignore_permissions=True).name

	def rename(self, code, name):
		with as_role("client_admin"):
			doc = frappe.get_doc("Item", code)
			doc.item_name = name
			doc.save()

	def test_the_code_takes_the_new_name_and_the_card_still_holds_the_dish(self):
		self.rename(OLD, NEW)
		self.assertEqual(self.queued, [item_references.rename_waiting])
		self.assertTrue(frappe.db.exists("Item", OLD))

		item_references.rename_waiting()

		self.assertFalse(frappe.db.exists("Item", OLD))
		self.assertEqual(frappe.db.get_value("Item", NEW, ["item_code", "item_name", item_references.WAITING]), (NEW, NEW, 0))
		self.assertEqual(frappe.get_all("Restaurant Card Item", filters={"parent": self.card.name}, pluck="item"), [NEW])

	def test_a_code_that_says_something_else_is_left_alone(self):
		coded = self.item("_TEST-RF-001", "_Test RF Soup")
		self.card.append("items", {"item_type": "Item", "item": coded})
		self.card.save(ignore_permissions=True)

		self.rename(coded, "_Test RF Broth")

		self.assertEqual(self.queued, [])
		self.assertFalse(frappe.db.get_value("Item", coded, item_references.WAITING))

	def test_an_article_on_no_card_and_a_site_without_neoresto_are_left_alone(self):
		self.rename(self.item("_Test RF Mug", "_Test RF Mug"), "_Test RF Cup")
		with patch.dict(frappe.conf, {mode.SITE_FLAG: 0}):
			self.rename(OLD, NEW)

		self.assertEqual(self.queued, [])

	def test_it_waits_while_a_till_is_open(self):
		self.till_open(True)
		self.rename(OLD, NEW)
		item_references.rename_waiting()
		self.assertTrue(frappe.db.exists("Item", OLD))
		self.assertTrue(frappe.db.get_value("Item", OLD, item_references.WAITING))

		self.till_open(False)
		item_references.after_a_session(None)
		self.assertIn(item_references.rename_waiting, self.queued)
		item_references.rename_waiting()
		self.assertTrue(frappe.db.exists("Item", NEW))

	def test_a_name_changed_twice_before_the_night_gives_the_last_one(self):
		self.rename(OLD, "_Test RF Something else")
		self.rename(OLD, NEW)

		item_references.rename_waiting()

		self.assertTrue(frappe.db.exists("Item", NEW))

	def test_a_code_already_taken_leaves_the_dish_its_own(self):
		self.item(NEW, "_Test RF Another")
		self.rename(OLD, NEW)

		item_references.rename_waiting()

		self.assertTrue(frappe.db.exists("Item", OLD))
		self.assertFalse(frappe.db.get_value("Item", OLD, item_references.WAITING))

	def test_a_rename_that_fails_is_logged_and_not_tried_for_ever(self):
		self.rename(OLD, NEW)
		with patch.object(item_references, "rename_doc", side_effect=ValueError("no")), patch.object(frappe.db, "rollback"), patch.object(
			item_references.frappe, "log_error"
		) as logged:
			item_references.rename_waiting()

		logged.assert_called_once()
		self.assertFalse(frappe.db.get_value("Item", OLD, item_references.WAITING))

	def test_the_tills_are_told_that_references_moved(self):
		self.rename(OLD, NEW)
		item_references.rename_waiting()

		settings = {}
		item_references.extend_bootstrap_settings(settings)
		self.assertTrue(settings["items_renamed_at"])

	def test_a_rename_made_in_the_erp_is_told_to_the_tills_too(self):
		"""Asked on 24.12.2026: two articles renamed on the desk while a till was open, which went on selling them under references that were gone."""
		told = []
		with patch.object(frappe, "publish_realtime", lambda event=None, message=None, **kw: told.append((event, message))):
			rename_doc("Item", OLD, NEW, ignore_permissions=True, show_alert=False)

		settings = {}
		item_references.extend_bootstrap_settings(settings)
		self.assertTrue(settings["items_renamed_at"])
		self.assertIn(("pos_card_updated", {"item": NEW}), told)

	def test_the_hooks_are_there(self):
		self.assertIn("pos_next.restaurant.item_references.after_a_session", frappe.get_hooks("doc_events")["POS Closing Shift"]["on_submit"])
		self.assertIn("pos_next.restaurant.item_references.rename_waiting", frappe.get_hooks("scheduler_events")["daily"])
		self.assertIn("pos_next.restaurant.item_references.extend_bootstrap_settings", frappe.get_hooks("pos_next_bootstrap_settings"))
