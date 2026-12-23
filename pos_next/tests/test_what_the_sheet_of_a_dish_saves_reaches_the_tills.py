# //// Neoffice — added file (no upstream equivalent).
"""What is chosen on the sheet of a dish is written, read back by every screen, and told to the tills (asked on 23.12.2026: « quand on a le choix de la couleur ou des options, qu'il soit bien enregistré »).

The colour and the options are saved by whoever manages the restaurant's cards, then read by the three calls the screens use: the sheet, the list of the card editor, the till.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role

from pos_next.api import product_management
from pos_next.api import restaurant as till
from pos_next.tests.test_an_article_is_changed_in_one_place import ArticleCase

RED, GREEN = "#EF4444", "#6BAF6B"
TOLD = "pos_card_updated"


class SheetCase(ArticleCase):
	def setUp(self):
		super().setUp()
		self.dish, self.group = self.roast, self.mains
		self.card = self.a_card()

	def an_option_group(self, name, **more):
		return (
			frappe.get_doc(
				{
					"doctype": "Product Option Group",
					"group_name": name,
					"selection_type": "Single",
					"options": [{"option_name": "Yes", "price_adjustment": 1}],
					**more,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def change(self, **data):
		with as_role("client_admin"):
			till.update_item_details(self.dish, **data)

	def sheet(self):
		with as_role("client_admin"):
			return till.get_item_edit_data(self.dish)

	def told(self, act):
		"""The events the tills hear while `act` runs."""
		with patch.object(frappe, "publish_realtime") as publish:
			act()
		return [call.kwargs.get("event") or call.args[0] for call in publish.call_args_list]


class TestTheColourOfADish(SheetCase):
	def test_it_is_read_back_by_the_sheet_by_the_list_of_the_editor_and_by_the_till(self):
		for colour in (RED, GREEN, RED):
			self.change(color=colour)

			self.assertEqual(frappe.db.get_value("Item", self.dish, "custom_color"), colour)
			self.assertEqual(self.sheet()["custom_color"], colour)
			with as_role("client_admin"):
				self.assertEqual(till.get_card_items_extra(self.card)[self.dish]["custom_color"], colour)

	def test_it_stays_when_something_else_is_saved_after_it(self):
		self.change(color=RED)
		self.change(option_groups=json.dumps([self.an_option_group("_Test SD Bread")]))
		with as_role("client_admin"):
			till.update_item_badges(self.dish, badges="[]", spice_level=2)
		self.save_article(
			item_code=self.dish, item_name="_Test SD Soup", item_group=self.group, stock_uom="Nos", price=9
		)

		self.assertEqual(self.sheet()["custom_color"], RED)
		self.assertEqual(self.sheet()["spice_level"], 2)

	def test_the_tills_are_told_at_once(self):
		self.assertIn(TOLD, self.told(lambda: self.change(color=RED)))

	def test_so_are_they_of_the_spice_and_of_the_article_itself(self):
		def spice():
			with as_role("client_admin"):
				till.update_item_badges(self.dish, badges="[]", spice_level=3)

		self.assertIn(TOLD, self.told(spice))
		self.assertIn(
			TOLD,
			self.told(
				lambda: self.save_article(
					item_code=self.dish,
					item_name="_Test SD Soup",
					item_group=self.group,
					stock_uom="Nos",
					price=9,
				)
			),
		)

	def test_an_article_that_is_on_no_card_tells_them_nothing(self):
		self.assertNotIn(TOLD, self.told(lambda: self.a_new_article()))


class TestTheOptionsOfADish(SheetCase):
	def setUp(self):
		super().setUp()
		self.bread = self.an_option_group("_Test SD Bread")
		self.sauce = self.an_option_group("_Test SD Sauce")

	def linked(self):
		return {name for name in self.sheet()["linked_option_groups"] if name in (self.bread, self.sauce)}

	def test_those_chosen_are_read_back_by_the_sheet_and_by_the_till(self):
		self.change(option_groups=json.dumps([self.bread]))
		self.assertEqual(self.linked(), {self.bread})

		self.change(option_groups=json.dumps([self.sauce, self.bread]))
		self.assertEqual(self.linked(), {self.bread, self.sauce})

		self.change(option_groups=json.dumps([self.sauce]))
		self.assertEqual(self.linked(), {self.sauce})
		with as_role("client_admin"):
			offered = {
				group["name"]: group["applicable_items"] for group in till.get_all_product_option_groups()
			}
		self.assertIn(self.dish, offered[self.sauce])
		self.assertNotIn(self.dish, offered[self.bread])

	def test_the_sheet_says_which_ones_its_item_group_gives_it(self):
		cooking = self.an_option_group(
			"_Test SD Cooking", applicable_item_groups=[{"item_group": self.group}]
		)

		data = self.sheet()

		self.assertIn(cooking, data["group_option_groups"])
		self.assertNotIn(self.bread, data["group_option_groups"])
		self.assertNotIn(cooking, data["linked_option_groups"])

	def test_the_tills_are_told_when_a_group_is_changed_or_deleted(self):
		def change():
			doc = frappe.get_doc("Product Option Group", self.bread)
			doc.required = 1
			doc.save(ignore_permissions=True)

		self.assertIn(TOLD, self.told(change))
		self.assertIn(
			TOLD,
			self.told(lambda: frappe.delete_doc("Product Option Group", self.sauce, ignore_permissions=True)),
		)
