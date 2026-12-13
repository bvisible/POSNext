# //// Neoffice — added file (no upstream equivalent).
"""A menu of the card, and the dishes a guest takes in each of its courses (13.12.2026, layer 1 of the gastro menus).

The restaurant has two kinds of menus. The menu of the day is a choice in each course, set up for the week. The menu of the card
(a tradition menu, a hunting menu, a tasting menu) is sold at one price per guest; a course is served to everyone (one dish), or each
guest chooses one dish, or two of four. The suite pins:

- the kind of a menu: written as sent, read back, and off by default (a menu that exists since before is a menu of the day);
- the dishes to choose of a course: one unless said, never more than the course holds, never less than one, a whole number;
- what the till reads (`get_active_menus`): the kind of each menu and the dishes to choose of each course;
- that the printed « menu of the day » block is for the menus of the day: a menu of the card is not in it.

The suite builds everything it needs and rolls back.
"""

import frappe
from frappe.tests.roles import as_role

from pos_next.api import restaurant as till
from pos_next.restaurant import menu_edit
from pos_next.tests.test_the_menus_are_edited_at_the_till import (
	NEW_MENU,
	MenuEditCase,
)


class TestTheKindOfAMenu(MenuEditCase):
	def test_a_menu_is_a_menu_of_the_day_unless_it_says_otherwise(self):
		saved = self.save()["menu"]
		self.assertEqual(saved["is_card_menu"], 0)

	def test_a_menu_of_the_card_is_written_and_read_back(self):
		saved = self.save(self.menu(is_card_menu=1))["menu"]
		self.assertEqual(saved["is_card_menu"], 1)
		read = {menu["menu_name"]: menu for menu in self.read()["menus"]}
		self.assertEqual(read[NEW_MENU]["is_card_menu"], 1)

	def test_the_kind_can_be_changed_afterwards(self):
		name = self.save(self.menu(is_card_menu=1))["name"]
		self.save(self.menu(name=name, is_card_menu=0))
		self.assertEqual(frappe.db.get_value("Restaurant Menu", name, "is_card_menu"), 0)


class TestTheDishesToChoose(MenuEditCase):
	def a_course_of(self, dishes, choose=None, name="Starter"):
		course = {"course_name": name, "items": [{"item": dish} for dish in dishes]}
		if choose is not None:
			course["choose"] = choose
		return course

	def test_a_course_takes_one_dish_unless_it_says_otherwise(self):
		saved = self.save(self.menu(courses=[self.a_course_of([self.soup, self.salad])]))["menu"]
		self.assertEqual(saved["courses"][0]["choose"], 1)

	def test_a_course_can_take_two_of_its_dishes(self):
		courses = [self.a_course_of([self.soup, self.salad, self.roast], choose=2)]
		saved = self.save(self.menu(courses=courses))["menu"]
		self.assertEqual(saved["courses"][0]["choose"], 2)
		rows = frappe.get_all("Restaurant Menu Course", filters={"parent": saved["name"]}, pluck="choose")
		self.assertEqual(rows, [2, 2, 2], "every dish of the course carries it")

	def test_a_course_with_one_dish_is_served_to_everyone(self):
		saved = self.save(self.menu(courses=[self.a_course_of([self.cake], name="Dessert")]))["menu"]
		self.assertEqual(saved["courses"][0]["choose"], 1)

	def test_more_dishes_than_the_course_holds_is_refused(self):
		courses = [self.a_course_of([self.soup, self.salad], choose=3)]
		self.refused("at most 2", self.menu(courses=courses))
		courses = [self.a_course_of([self.cake], choose=2, name="Dessert")]
		self.refused("at most 1", self.menu(courses=courses))

	def test_less_than_one_or_not_a_number_is_refused(self):
		for bad in (0, -1, "x", 1.5):
			courses = [self.a_course_of([self.soup, self.salad], choose=bad)]
			with self.subTest(choose=bad):
				self.refused("dishes to choose", self.menu(courses=courses))

	def test_a_number_written_as_text_is_taken(self):
		courses = [self.a_course_of([self.soup, self.salad, self.roast], choose="2")]
		saved = self.save(self.menu(courses=courses))["menu"]
		self.assertEqual(saved["courses"][0]["choose"], 2)


class TestWhatTheTillReads(MenuEditCase):
	def reads(self):
		with as_role("client_admin"):
			return {menu["menu_name"]: menu for menu in till.get_active_menus(restaurant=self.restaurant)}

	def test_the_till_gets_the_kind_and_the_dishes_to_choose(self):
		courses = [
			{
				"course_name": "Starter",
				"choose": 2,
				"items": [{"item": self.soup}, {"item": self.salad}, {"item": self.roast}],
			},
			{"course_name": "Dessert", "items": [{"item": self.cake}]},
		]
		self.save(self.menu(is_card_menu=1, courses=courses))
		menu = self.reads()[NEW_MENU]
		self.assertEqual(menu["is_card_menu"], 1)
		self.assertEqual([course["choose"] for course in menu["courses"]], [2, 1])

	def test_a_menu_of_the_day_reads_as_it_always_did(self):
		self.save()
		menu = self.reads()[NEW_MENU]
		self.assertEqual(menu["is_card_menu"], 0)
		self.assertTrue(all(course["choose"] == 1 for course in menu["courses"]))


class TestThePrintedMenuOfTheDay(MenuEditCase):
	def test_a_menu_of_the_card_is_not_in_the_block_of_the_menu_of_the_day(self):
		self.save(self.menu(menu_name="_Test ME Menu du jour imprime", is_active=1))
		self.save(self.menu(is_card_menu=1))
		names = [menu["menu_name"] for menu in menu_edit.menus_of_the_day(self.restaurant)]
		self.assertIn("_Test ME Menu du jour imprime", names)
		self.assertNotIn(NEW_MENU, names)
