# //// Neoffice — added file (no upstream equivalent).
"""The texts of a dish are the item's, wherever they are read or changed (asked on 19.12.2026).

A text changed in one screen did not reach the others: the menu of a course kept the old name of a renamed dish, the description the ERP had
filled in with the old name stayed under the new one, and the web shop's short and long descriptions could not be changed from the till at all.
The suite pins:

- a dish renamed is renamed in the menus that list it and in the option groups that carry it, and the menu editor reads the new name;
- a description that only repeated the old name follows it; a description somebody wrote, or one changed in the same save, is left alone;
- the card editor's panel reads and writes the three texts of the item (the web shop's two only on a site that has them), and a site without
  them refuses a text it cannot keep;
- the product management screen reads the same texts, and writes them as it is told.

The suite builds everything it needs and rolls back.
"""

from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role

from pos_next.api import product_management
from pos_next.api import restaurant as till
from pos_next.restaurant import item_texts
from pos_next.restaurant.text import plain_text
from pos_next.tests.test_the_menus_are_edited_at_the_till import SOUP, MenuEditCase

RENAMED = "_Test ME Potage renamed"


class TestTheTextsOfAnItem(MenuEditCase):
	def setUp(self):
		super().setUp()
		# The panel's save commits, which no rollback takes back: the data of the test would stay in the site and the next test's setUp would meet it
		commit = patch.object(frappe.db, "commit")
		commit.start()
		self.addCleanup(commit.stop)

	def description_of(self, item):
		"""What the item holds as its description, as text (the editor of the desk wraps what it saves in tags)."""
		return plain_text(frappe.db.get_value("Item", item, "description"))

	def rename(self, item, name, **more):
		with as_role("client_admin"):
			doc = frappe.get_doc("Item", item)
			doc.item_name = name
			doc.update(more)
			doc.save()

	def course_names(self, menu):
		return sorted(frappe.get_all("Restaurant Menu Course", filters={"parent": menu}, pluck="item_name"))

	def test_a_dish_renamed_is_renamed_in_the_menu_that_lists_it(self):
		menu = self.save()["name"]

		self.rename(self.soup, RENAMED)

		self.assertIn(RENAMED, self.course_names(menu))
		self.assertNotIn(SOUP, self.course_names(menu))
		editor = next(m for m in self.read()["menus"] if m["name"] == menu)
		dishes = [dish["item_name"] for course in editor["courses"] for dish in course["items"]]
		self.assertIn(RENAMED, dishes)

	def test_a_dish_renamed_is_renamed_in_the_option_group_that_carries_it(self):
		group = frappe.get_doc(
			{
				"doctype": "Product Option Group",
				"group_name": "_Test ME Group",
				"selection_type": "Single",
				"applicable_items": [{"item": self.soup}],
			}
		).insert(ignore_permissions=True)

		self.rename(self.soup, RENAMED)

		self.assertEqual(
			frappe.get_all("Product Option Group Item", filters={"parent": group.name}, pluck="item_name"),
			[RENAMED],
		)

	def test_a_description_that_only_repeated_the_name_follows_it(self):
		frappe.db.set_value("Item", self.soup, "description", SOUP)

		self.rename(self.soup, RENAMED)

		self.assertEqual(self.description_of(self.soup), RENAMED)

	def test_a_description_somebody_wrote_is_left_alone(self):
		frappe.db.set_value("Item", self.soup, "description", "A hearty soup of the day")

		self.rename(self.soup, RENAMED)

		self.assertEqual(self.description_of(self.soup), "A hearty soup of the day")

	def test_a_description_changed_in_the_same_save_is_left_alone(self):
		frappe.db.set_value("Item", self.soup, "description", SOUP)

		self.rename(self.soup, RENAMED, description="Made this morning")

		self.assertEqual(self.description_of(self.soup), "Made this morning")

	def test_the_panel_reads_the_description_of_the_item(self):
		frappe.db.set_value("Item", self.soup, "description", "<div><p>Fish &amp; chips</p></div>")

		with as_role("client_admin"):
			data = till.get_item_edit_data(self.soup)

		self.assertEqual(data["description"], "Fish & chips")

	def test_the_panel_writes_the_description_and_leaves_the_rest(self):
		frappe.db.set_value("Item", self.soup, "custom_color", "#EF4444")

		with as_role("client_admin"):
			till.update_item_details(self.soup, description="Made this morning")

		self.assertEqual(self.description_of(self.soup), "Made this morning")
		self.assertEqual(frappe.db.get_value("Item", self.soup, "custom_color"), "#EF4444")

	def test_a_site_without_the_web_shop_texts_says_so_and_refuses_them(self):
		with patch.object(item_texts, "webshop_fields", return_value=[]):
			with as_role("client_admin"):
				self.assertFalse(till.get_item_edit_data(self.soup)["has_webshop_texts"])
				with self.assertRaises(frappe.ValidationError):
					till.update_item_details(self.soup, short_description="Soup")

	def test_the_panel_reads_and_writes_the_short_and_the_long_description(self):
		if not item_texts.webshop_fields():
			self.skipTest("The site has no web shop texts on its items")

		with as_role("client_admin"):
			till.update_item_details(
				self.soup,
				short_description="Soup of the day",
				long_description="First line\nSecond line\n\nA new paragraph",
			)
			data = till.get_item_edit_data(self.soup)

		self.assertTrue(data["has_webshop_texts"])
		self.assertEqual(data["short_description"], "Soup of the day")
		self.assertEqual(data["long_description"], "First line\nSecond line\n\nA new paragraph")
		stored = frappe.db.get_value("Item", self.soup, "custom_long_description")
		self.assertIn("<p>First line<br>Second line</p><p>A new paragraph</p>", stored)

	def test_a_text_written_is_escaped_and_a_text_too_long_is_refused(self):
		if not item_texts.webshop_fields():
			self.skipTest("The site has no web shop texts on its items")

		with as_role("client_admin"):
			till.update_item_details(self.soup, long_description="<script>alert(1)</script> 5 < 6")
			self.assertEqual(
				till.get_item_edit_data(self.soup)["long_description"], "<script>alert(1)</script> 5 < 6"
			)
			with self.assertRaises(frappe.ValidationError):
				till.update_item_details(self.soup, short_description="x" * (item_texts.LENGTH + 1))

		self.assertNotIn("<script>", frappe.db.get_value("Item", self.soup, "custom_long_description"))

	def test_the_product_screen_reads_the_texts_of_the_item(self):
		frappe.db.set_value("Item", self.soup, "description", "Made this morning")

		with as_role("client_admin"):
			texts = product_management.get_product_texts(self.soup)

		self.assertEqual(texts["description"], "Made this morning")
		self.assertIn("has_webshop_texts", texts)

	def test_the_product_screen_refuses_the_texts_to_a_user_who_may_not_read_the_item(self):
		with as_role("Guest"):
			with self.assertRaises(frappe.PermissionError):
				product_management.get_product_texts(self.soup)
