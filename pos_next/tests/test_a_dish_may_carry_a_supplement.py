# //// Neoffice — added file (no upstream equivalent).
"""The supplement of a dish of a menu of the card (13.12.2026, layer 3 of the gastro menus).

A dish of a course the guest chooses from may cost more than the menu: « Filet de bœuf +15 ». The supplement is the extra money a guest
pays when he takes that dish. The suite pins:

- what is written and read back, to the cent (none is zero);
- that the till reads it with the dish (it adds it to the guest's total);
- what the save refuses and writes nothing for: a negative or not-a-number supplement, one that no price can be, and one on a dish
  served to everyone (it belongs in the price of the menu, nobody chooses it).

The suite builds everything it needs and rolls back.
"""

import frappe
from frappe.tests.roles import as_role

from pos_next.api import restaurant as till
from pos_next.tests.test_the_menus_are_edited_at_the_till import NEW_MENU, MenuEditCase


class TestTheSupplementOfADish(MenuEditCase):
	def menu_with(self, soup=None, salad=None, roast=None):
		menu = self.menu()
		starter, main = menu["courses"]
		starter["items"][0]["supplement"] = soup
		starter["items"][1]["supplement"] = salad
		main["items"][0]["supplement"] = roast
		# A starter to choose from is the course where a supplement means something; both dishes are offered every day, so that the till
		# reads them whatever the weekday the suite runs on
		starter["choose"] = 1
		for dish in starter["items"]:
			dish["days"] = []
		return menu

	def dishes(self, saved):
		return {dish["item"]: dish for course in saved["courses"] for dish in course["items"]}

	def test_a_dish_with_no_supplement_has_none(self):
		saved = self.save(self.menu())["menu"]
		for dish in self.dishes(saved).values():
			self.assertEqual(dish["supplement"], 0)

	def test_a_supplement_is_written_and_read_back_to_the_cent(self):
		saved = self.save(self.menu_with(soup=0, salad=12.5))["menu"]
		self.assertEqual(self.dishes(saved)[self.salad]["supplement"], 12.5)
		self.assertEqual(self.dishes(saved)[self.soup]["supplement"], 0)
		read = {menu["menu_name"]: menu for menu in self.read()["menus"]}[NEW_MENU]
		self.assertEqual(self.dishes(read)[self.salad]["supplement"], 12.5)

	def test_a_supplement_is_kept_to_the_cent(self):
		# Not half a cent: which way a tie goes is the site's « Rounding Method » (the setup wizard of the CI's site sets one, others
		# have none), and the amount follows it like every amount of the site
		saved = self.save(self.menu_with(salad="12.346"))["menu"]
		self.assertEqual(self.dishes(saved)[self.salad]["supplement"], 12.35)

	def test_a_supplement_written_as_text_is_taken_and_none_is_zero(self):
		saved = self.save(self.menu_with(soup="", salad="8"))["menu"]
		self.assertEqual(self.dishes(saved)[self.soup]["supplement"], 0)
		self.assertEqual(self.dishes(saved)[self.salad]["supplement"], 8)

	def test_the_till_reads_the_supplement_with_the_dish(self):
		self.save(self.menu_with(salad=9))
		with as_role("client_admin"):
			menus = {menu["menu_name"]: menu for menu in till.get_active_menus(restaurant=self.restaurant)}
		dishes = {dish["item"]: dish for course in menus[NEW_MENU]["courses"] for dish in course["items"]}
		self.assertEqual(dishes[self.salad]["supplement"], 9)
		self.assertEqual(dishes[self.soup]["supplement"], 0)

	def test_rewriting_a_menu_without_the_supplement_takes_it_away(self):
		name = self.save(self.menu_with(salad=9))["name"]
		saved = self.save(self.menu(name=name))["menu"]
		self.assertEqual(self.dishes(saved)[self.salad]["supplement"], 0)


class TestWhatTheSaveRefusesForASupplement(MenuEditCase):
	def with_supplement(self, value, on="salad"):
		menu = self.menu()
		dish = {"soup": menu["courses"][0]["items"][0], "salad": menu["courses"][0]["items"][1]}[on]
		dish["supplement"] = value
		return menu

	def test_a_negative_supplement_is_refused(self):
		self.refused("supplement", self.with_supplement(-1))

	def test_a_supplement_that_is_no_number_is_refused(self):
		for value in ("much", "nan", "inf", [1]):
			self.refused("supplement", self.with_supplement(value))

	def test_a_supplement_no_price_can_be_is_refused(self):
		self.refused("supplement", self.with_supplement(100001))

	def test_a_dish_served_to_everyone_has_no_supplement(self):
		# The roast is alone in its course: nobody chooses it, so its extra belongs in the price of the menu
		menu = self.menu()
		menu["courses"][1]["items"][0]["supplement"] = 5
		self.refused("supplement", menu)

	def test_nothing_is_written_when_a_supplement_is_refused(self):
		before = self.count()
		self.refused("supplement", self.with_supplement(-3))
		self.assertEqual(self.count(), before)
		self.assertFalse(frappe.db.exists("Restaurant Menu", {"menu_name": NEW_MENU}))
