# //// Neoffice — added file (no upstream equivalent).
"""The menu of the day on the printed card (13.12.2026).

A menu set up for the whole week (each dish limited to some days) prints on each day's card with that day's dishes, when the card's
design asks for it (`show_daily_menu`). These tests pin what is sold today (its dates, its switch, the days of its dishes, the
restaurant), the option (off unless chosen, kept by a design), what the printed card carries and leaves out, and the PDF itself.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.api import menu_pdf
from pos_next.restaurant import menu_edit
from pos_next.tests.test_public_menu import PublicMenuFixtures

MONDAY, SUNDAY = 1, 7
TITLE = "Menu of the day"


class TheMenuOfTheDayCase(PublicMenuFixtures, FrappeTestCase):
	def setUp(self):
		super().setUp()
		self.soup = self.make_item("Soup of Monday")
		self.salad = self.make_item("Salad of Sunday")
		self.roast = self.make_item("Roast every day")
		self.card = self.a_card_with([{"item_type": "Item", "item": self.roast}])

	def put_on(self, card, menu_name):
		"""A "Menu" row of the card: the only way a menu reaches the till, and the printed card."""
		doc = frappe.get_doc("Restaurant Card", card)
		doc.append("items", {"item_type": "Menu", "menu": menu_name})
		doc.save(ignore_permissions=True)

	def a_menu(self, name="_Test Day Menu", on_card=True, **values):
		"""A menu of the restaurant, on the card of the test unless `on_card` is False: a soup on Mondays and a salad on Sundays as the
		starter, a roast every day as the main."""
		doc = frappe.get_doc(
			{
				"doctype": "Restaurant Menu",
				"restaurant": self.restaurant,
				"menu_name": name,
				"price": 24.5,
				"description": "Starter then main",
				"is_active": 1,
				"courses": [
					{"course_name": "Starter", "item": self.soup, "sort_order": 10, "days": str(MONDAY)},
					{"course_name": "Starter", "item": self.salad, "sort_order": 11, "days": str(SUNDAY)},
					{"course_name": "Main", "item": self.roast, "sort_order": 20, "days": ""},
				],
				**values,
			}
		)
		doc.insert(ignore_permissions=True)
		if on_card:
			self.put_on(self.card, doc.name)
		return doc

	def on(self, day):
		return patch.object(menu_edit, "weekday", return_value=day)

	def html(self, **design):
		data = menu_pdf.get_menu_preview_data(self.card)
		html, _design = menu_pdf._render_menu(menu_pdf._with_overrides(data, design), "modern")
		return html


class TestWhatIsSoldToday(TheMenuOfTheDayCase):
	def test_a_menu_carries_the_dishes_of_today_in_their_courses(self):
		self.a_menu()
		with self.on(MONDAY):
			menus = menu_edit.menus_of_the_day(self.restaurant)

		self.assertEqual(len(menus), 1)
		menu = menus[0]
		self.assertEqual((menu["menu_name"], menu["price"]), ("_Test Day Menu", 24.5))
		self.assertEqual(
			[(c["course_name"], [i["item_name"] for i in c["items"]]) for c in menu["courses"]],
			[("Starter", [self.soup]), ("Main", [self.roast])],
		)

	def test_another_day_has_another_dish(self):
		self.a_menu()
		with self.on(SUNDAY):
			menu = menu_edit.menus_of_the_day(self.restaurant)[0]
		self.assertEqual([i["item_name"] for i in menu["courses"][0]["items"]], [self.salad])

	def test_a_menu_none_of_whose_dishes_is_for_today_is_not_sold(self):
		menu = self.a_menu()
		for row in menu.courses:
			row.days = str(MONDAY)
		menu.save(ignore_permissions=True)
		with self.on(SUNDAY):
			self.assertEqual(menu_edit.menus_of_the_day(self.restaurant), [])

	def test_a_menu_that_is_off_or_out_of_its_dates_is_not_sold(self):
		self.a_menu("_Test Off Menu", is_active=0)
		self.a_menu("_Test Past Menu", available_to="2000-01-01")
		self.a_menu("_Test Future Menu", available_from="2999-01-01")
		with self.on(MONDAY):
			self.assertEqual(menu_edit.menus_of_the_day(self.restaurant), [])

	def test_the_menu_of_another_restaurant_is_not_sold_here(self):
		other = self.make_restaurant("Other Bistro")
		self.a_menu("_Test Other Menu", restaurant=other)
		with self.on(MONDAY):
			self.assertEqual(menu_edit.menus_of_the_day(self.restaurant), [])


class TestTheOptionAndTheCard(TheMenuOfTheDayCase):
	def test_the_design_has_the_option_and_it_is_off_unless_chosen(self):
		field = frappe.get_meta("Menu Design Template").get_field("show_daily_menu")

		self.assertEqual(field.fieldtype, "Check")
		self.assertEqual(int(field.default or 0), 0)
		self.assertIn("show_daily_menu", menu_pdf.DESIGN_CHECKS)

	def test_the_option_survives_what_a_design_may_carry(self):
		self.assertEqual(menu_pdf._parse_overrides(json.dumps({"show_daily_menu": 1}))["show_daily_menu"], 1)
		self.assertEqual(menu_pdf._safe_design({"show_daily_menu": 1}, "modern")["show_daily_menu"], 1)
		self.assertEqual(menu_pdf._safe_design({}, "modern")["show_daily_menu"], 0)

	def test_the_card_data_carries_the_menus_of_today(self):
		self.a_menu()
		with self.on(MONDAY):
			data = menu_pdf.get_menu_preview_data(self.card)
		self.assertEqual([m["menu_name"] for m in data["daily_menus"]], ["_Test Day Menu"])

	def test_asked_for_the_printed_card_carries_the_menu_with_the_dishes_of_today_only(self):
		self.a_menu()
		with self.on(MONDAY):
			html = self.html(show_daily_menu=1)

		self.assertIn('class="daily-menus"', html)
		self.assertIn(TITLE, html)
		self.assertIn("_Test Day Menu", html)
		self.assertIn("24.50", html)
		self.assertIn(self.soup, html)
		self.assertNotIn(self.salad, html)

	def test_a_dish_that_costs_more_says_so_and_a_dish_alone_that_day_does_not(self):
		menu = self.a_menu()
		menu.append("courses", {"course_name": "Main", "item": self.salad, "sort_order": 21, "days": "", "supplement": 3.5})
		menu.courses[0].supplement = 9
		menu.save(ignore_permissions=True)
		with self.on(MONDAY):
			html = self.html(show_daily_menu=1)

		self.assertIn("(+3.50", html)
		# The soup is the only starter of a Monday: what it says it costs more is not asked of anyone
		self.assertNotIn("(+9.00", html)

	def test_the_menu_is_printed_above_the_card(self):
		self.a_menu()
		with self.on(MONDAY):
			html = self.html(show_daily_menu=1)
		# The groups stand on sheets now, inside the page body: the menu of the day is over the first sheet's columns
		self.assertLess(html.index('class="daily-menus"'), html.index('class="sheet-columns"'))

	def test_not_asked_for_the_printed_card_has_no_menu_of_the_day(self):
		self.a_menu()
		with self.on(MONDAY):
			html = self.html()
		self.assertNotIn('class="daily-menus"', html)

	def test_asked_for_but_nothing_sold_today_the_card_has_no_block(self):
		with self.on(MONDAY):
			html = self.html(show_daily_menu=1)
		self.assertNotIn('class="daily-menus"', html)

	def test_what_a_menu_says_is_escaped_on_the_card(self):
		self.a_menu(description="Fish & Chips")
		with self.on(MONDAY):
			html = self.html(show_daily_menu=1, show_descriptions=1)
		self.assertIn("Fish &amp; Chips", html)
		self.assertNotIn("Fish & Chips", html)

	def test_several_cards_printed_as_one_carry_the_menus_of_each_and_none_twice(self):
		self.a_menu()
		second = self.make_card(
			self.restaurant, "Second", [{"item_type": "Item", "item": self.make_item("Other dish")}]
		)
		self.a_menu("_Test Second Menu", on_card=False)
		self.put_on(second, "_Test Second Menu")
		self.put_on(second, "_Test Day Menu")
		with self.on(MONDAY):
			combined = menu_pdf._combined([self.card, second], None)
		self.assertEqual(
			[m["menu_name"] for m in combined["daily_menus"]], ["_Test Day Menu", "_Test Second Menu"]
		)

	def test_a_menu_that_is_not_on_the_card_is_not_printed_on_it(self):
		self.a_menu("_Test Elsewhere Menu", on_card=False)
		with self.on(MONDAY):
			data = menu_pdf.get_menu_preview_data(self.card)
			html = self.html(show_daily_menu=1)
		self.assertEqual(data["daily_menus"], [])
		self.assertNotIn("_Test Elsewhere Menu", html)

	def test_the_pdf_of_the_card_is_made_with_the_menu(self):
		self.a_menu()
		frappe.local.response.clear()
		with self.on(MONDAY):
			menu_pdf.generate_menu_pdf(self.card, overrides=json.dumps({"show_daily_menu": 1}))

		self.assertTrue(frappe.local.response.filecontent.startswith(b"%PDF"))
