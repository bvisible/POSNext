# //// Neoffice — added file (no upstream equivalent).
"""Another dish for a guest of a menu (14.12.2026, layer 3b of the gastro menus).

A menu says what it proposes when a guest wants another dish than those of its courses: refused (the default), free, or at the difference of the
card prices. The till needs that answer and the price of each dish. The suite pins:

- a menu says « Not allowed » until it is told otherwise;
- what is written is read back, by the editor and by the till;
- a value that is none of the three is refused and nothing is written;
- a screen that says nothing of it leaves what the menu says;
- each dish read by the till carries its price, and each dish of a card says whether it has variants.

The suite builds everything it needs and rolls back.
"""

import frappe
from frappe.tests.roles import as_role
from frappe.utils import flt

from pos_next.api import restaurant as till
from pos_next.tests.test_the_menus_are_edited_at_the_till import NEW_MENU, MenuEditCase


class TestAGuestMayWantAnotherDish(MenuEditCase):
	def open_menu(self, **values):
		menu = self.menu(**values)
		# Every dish every day, so that the till reads them whatever the weekday the suite runs on
		for course in menu["courses"]:
			for dish in course["items"]:
				dish["days"] = []
		return menu

	def read_at_the_till(self):
		with as_role("client_admin"):
			return {menu["menu_name"]: menu for menu in till.get_active_menus(restaurant=self.restaurant)}[
				NEW_MENU
			]

	def test_a_menu_refuses_it_until_it_is_told_otherwise(self):
		self.assertEqual(self.save(self.open_menu())["menu"]["dish_change"], "Not allowed")
		self.assertEqual(self.read_at_the_till()["dish_change"], "Not allowed")

	def test_what_the_menu_says_is_written_and_read_back(self):
		for answer in ("Free", "At the difference", "Not allowed"):
			name = frappe.db.get_value("Restaurant Menu", {"menu_name": NEW_MENU})
			values = {"name": name} if name else {}
			saved = self.save(self.open_menu(dish_change=answer, **values))["menu"]
			self.assertEqual(saved["dish_change"], answer)
			self.assertEqual(self.read_at_the_till()["dish_change"], answer)

	def test_a_screen_that_says_nothing_of_it_leaves_it(self):
		name = self.save(self.open_menu(dish_change="Free"))["name"]
		saved = self.save(self.open_menu(name=name))["menu"]
		self.assertEqual(saved["dish_change"], "Free")

	def test_an_answer_that_is_none_of_the_three_is_refused_and_writes_nothing(self):
		before = self.count()
		self.refused("another dish", self.open_menu(dish_change="Half price"))
		self.assertEqual(self.count(), before)

	def test_the_till_reads_the_price_of_each_dish(self):
		frappe.db.set_value("Item", self.salad, "standard_rate", 12.5)
		self.save(self.open_menu())
		dishes = {
			dish["item"]: dish for course in self.read_at_the_till()["courses"] for dish in course["items"]
		}
		self.assertEqual(dishes[self.salad]["price"], 12.5)
		self.assertEqual(
			dishes[self.soup]["price"], flt(frappe.db.get_value("Item", self.soup, "standard_rate"), 2)
		)

	def test_the_till_is_told_which_dish_of_a_card_has_variants(self):
		# A template cannot be sold as it is: the till must not offer it in place of a dish of a menu
		card = self.a_card()
		frappe.db.set_value("Item", self.roast, "has_variants", 1)
		rows = till._card_with_items(frappe._dict(name=card))["items"]
		self.assertEqual([row.has_variants for row in rows if row.item_type == "Item"], [1])
