# //// Neoffice — added file (no upstream equivalent).
"""The name and the description of a dish are the item's, wherever they are read or changed (asked on 19.12.2026).

A text changed in one screen did not reach the others: the menu of a course kept the old name of a renamed dish, the description the ERP had
filled in with the old name stayed under the new one, and the product screen could not change the description at all.
The suite pins:

- a dish renamed is renamed in the menus that list it and in the option groups that carry it, and the menu editor reads the new name;
- a description that only repeated the old name follows it; a description somebody wrote, or one changed in the same save, is left alone;
- the card editor's panel reads and writes the description of the item;
- the product management screen reads the same description, and writes it as it is told;
- a price changed there, or in the dish panel of the card editor, reaches the buttons of the cards that followed the old one, and leaves a button with a price of its own;
- the web shop's own descriptions are the shop's: neither screen reads or writes them.

The suite builds everything it needs and rolls back.
"""

from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.utils import flt

from pos_next.api import product_management
from pos_next.api import restaurant as till
from pos_next.restaurant import item_prices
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

	def test_the_product_screen_reads_the_texts_of_the_item(self):
		frappe.db.set_value("Item", self.soup, "description", "Made this morning")

		with as_role("client_admin"):
			texts = product_management.get_product_texts(self.soup)

		self.assertEqual(texts, {"description": "Made this morning"})

	def test_the_panel_renames_the_dish_and_the_menu_and_the_description_follow(self):
		menu = self.save()["name"]
		frappe.db.set_value("Item", self.soup, "description", SOUP)

		with as_role("client_admin"):
			till.update_item_details(self.soup, item_name=RENAMED)

		self.assertEqual(frappe.db.get_value("Item", self.soup, "item_name"), RENAMED)
		self.assertIn(RENAMED, self.course_names(menu))
		self.assertEqual(self.description_of(self.soup), RENAMED)

	def test_a_name_made_of_spaces_is_refused_and_a_save_without_a_name_keeps_it(self):
		with as_role("client_admin"):
			with self.assertRaises(frappe.ValidationError):
				till.update_item_details(self.soup, item_name="   ")
			till.update_item_details(self.soup, description="Made this morning")

		self.assertEqual(frappe.db.get_value("Item", self.soup, "item_name"), SOUP)

	def test_the_panel_refuses_a_new_name_to_a_user_who_may_not_edit_items(self):
		with as_role("cashier"):
			with self.assertRaises(frappe.PermissionError):
				till.update_item_details(self.soup, item_name=RENAMED)

		self.assertEqual(frappe.db.get_value("Item", self.soup, "item_name"), SOUP)

	def price_of_the_button(self, card, item):
		return flt(frappe.db.get_value("Restaurant Card Item", {"parent": card, "item": item}, "price"))

	def test_a_price_changed_on_the_product_screen_reaches_the_buttons_that_followed_it(self):
		card = self.a_card()
		frappe.db.set_value("Restaurant Card Item", {"parent": card, "item": self.roast}, "price", 20)
		other = self.a_card(name="_Test ME Evening card")
		frappe.db.set_value("Restaurant Card Item", {"parent": other, "item": self.roast}, "price", 26)

		followed = item_prices.follow(self.roast, [20, 18], 22)

		self.assertEqual(followed, 1)
		self.assertEqual(self.price_of_the_button(card, self.roast), 22)
		self.assertEqual(frappe.db.get_value("Item", self.roast, "standard_rate"), 22)

	def test_a_button_with_a_price_of_its_own_keeps_it(self):
		card = self.a_card()
		frappe.db.set_value("Restaurant Card Item", {"parent": card, "item": self.roast}, "price", 26)

		followed = item_prices.follow(self.roast, [20, 18], 22)

		self.assertEqual(followed, 0)
		self.assertEqual(self.price_of_the_button(card, self.roast), 26)

	def test_a_price_that_did_not_change_writes_no_button(self):
		card = self.a_card()
		frappe.db.set_value("Restaurant Card Item", {"parent": card, "item": self.roast}, "price", 20)

		self.assertEqual(item_prices.follow(self.roast, [22, 22], 22), 0)
		self.assertEqual(self.price_of_the_button(card, self.roast), 20)

	def test_the_panel_changes_the_item_price_by_the_same_rule_as_the_product_screen(self):
		card = self.a_card()
		frappe.db.set_value("Restaurant Card Item", {"parent": card, "item": self.roast}, "price", 20)
		frappe.db.set_value("Item", self.roast, "standard_rate", 20)
		other = self.a_card(name="_Test ME Evening card")
		frappe.db.set_value("Restaurant Card Item", {"parent": other, "item": self.roast}, "price", 26)

		with as_role("client_admin"):
			answer = till.update_item_price(self.roast, 22, scope="global", card_name=card)

		self.assertEqual(answer["cards_updated"], 1)
		self.assertEqual(self.price_of_the_button(card, self.roast), 22)
		self.assertEqual(self.price_of_the_button(other, self.roast), 26)
		self.assertEqual(frappe.db.get_value("Item", self.roast, "standard_rate"), 22)

	def test_the_panel_that_left_the_cards_alone_follows_the_same_rule_now(self):
		card = self.a_card()
		frappe.db.set_value("Restaurant Card Item", {"parent": card, "item": self.roast}, "price", 20)
		frappe.db.set_value("Item", self.roast, "standard_rate", 20)

		with as_role("client_admin"):
			till.update_item_price(self.roast, 22, scope="global_only", card_name=card)

		self.assertEqual(self.price_of_the_button(card, self.roast), 22)

	def test_the_web_shop_descriptions_are_not_the_tills(self):
		with as_role("client_admin"):
			data = till.get_item_edit_data(self.soup)
			texts = product_management.get_product_texts(self.soup)
			with self.assertRaises(TypeError):
				till.update_item_details(self.soup, short_description="Soup")

		for answer in (data, texts):
			self.assertNotIn("short_description", answer)
			self.assertNotIn("long_description", answer)

	def test_the_product_screen_refuses_the_texts_to_a_user_who_may_not_read_the_item(self):
		with as_role("Guest"):
			with self.assertRaises(frappe.PermissionError):
				product_management.get_product_texts(self.soup)
