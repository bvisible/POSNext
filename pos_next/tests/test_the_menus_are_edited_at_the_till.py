# //// Neoffice — added file (no upstream equivalent).
"""The menus (formulas at a fixed price) edited at the till, and the days of the week of each dish (13.12.2026).

A restaurant manager changes a menu from the till: its price, its dates, on or off, its courses and their dishes, and for each dish the days
of the week it is offered (a menu of the day set up once for the whole week). The suite pins:

- the days (« 1,3,5 », Monday = 1): what is read from the document, what is stored, seven days being every day;
- the save: a new menu and an existing one, courses and days written as sent, and read back as the editor reads them;
- what the save refuses and writes nothing for: no name, a price of zero, a bad or reversed date, a menu on with no course, a course with
  no dish or twice, a dish twice or not for sale or unknown, a name already taken, a menu of another restaurant;
- who may: a manager, never the cashier of the till;
- the till's menus: only the dishes of today, a menu none of whose dishes is for today is not sold today, a dish with no days is always there;
- the search of the dish a manager adds, and that Nora's composing of a menu leaves the days of its dishes alone;
- a menu leaves a card from its own window, with the heading it leaves empty; one that is off has no button on the till's card; and it is removed for good
  when it was never sold, else put away (asked on 24.12.2026: « désactiver le menu, voir peut-être le supprimer »).

The suite builds everything it needs and rolls back.
"""

from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase

from pos_next.api import restaurant as till
from pos_next.pos_next.doctype.restaurant.restaurant import Restaurant
from pos_next.restaurant import menu_edit, menu_plan
from pos_next.restaurant.settings import default_restaurant
from pos_next.tests.test_service_families import a_group, an_item, the_root

ROOT = "_Test ME Food"
MAINS = "_Test ME Plats"
SOUP = "_Test ME Soupe du lundi"
SALAD = "_Test ME Salade du mardi"
ROAST = "_Test ME Roti tous les jours"
CAKE = "_Test ME Gateau"
MENU = "_Test ME Menu du jour"
NEW_MENU = "_Test ME Menu de la semaine"
SECOND_MENU = "_Test ME Menu du soir"
MONDAY, TUESDAY, SUNDAY = 1, 2, 7


class MenuEditCase(FrappeTestCase):
	def setUp(self):
		super().setUp()
		# Cleanups run last in, first out: this one is registered before the rollback so that it runs after it. A user whose permissions
		# a test changed keeps them in the cache once the rollback has taken them from the table, and the next test would act under them.
		self.cached_users = []
		self.addCleanup(lambda: [frappe.clear_cache(user=user) for user in self.cached_users])
		self.addCleanup(frappe.db.rollback)
		self.company = frappe.db.get_value("Company", {}, "name")
		if not self.company:
			self.skipTest("The site has no company")
		self.restaurant = default_restaurant() or self.a_restaurant("_Test ME Restaurant")
		self.root = a_group(ROOT, the_root(), is_group=1)
		self.mains = a_group(MAINS, self.root, family="Main")
		self.soup = an_item(SOUP, self.mains, self.company)
		self.salad = an_item(SALAD, self.mains, self.company)
		self.roast = an_item(ROAST, self.mains, self.company)
		self.cake = an_item(CAKE, self.mains, self.company)

	def a_restaurant(self, name, company=None):
		for method in ("_ensure_tip_account", "_ensure_tip_item"):
			patcher = patch.object(Restaurant, method)
			patcher.start()
			self.addCleanup(patcher.stop)
		doc = frappe.get_doc(
			{"doctype": "Restaurant", "restaurant_name": name, "company": company or self.company}
		)
		return doc.insert(ignore_permissions=True).name

	def menu(self, **more):
		"""A menu of the week as the editor sends it: a soup on Mondays, a salad on Tuesdays, a roast always, a cake with no choice."""
		return {
			"menu_name": NEW_MENU,
			"price": 24.5,
			"description": "Soup or salad, then the roast",
			"is_active": 1,
			"courses": [
				{
					"course_name": "Starter",
					"items": [
						{"item": self.soup, "days": [MONDAY]},
						{"item": self.salad, "days": [TUESDAY]},
					],
				},
				{"course_name": "Main", "items": [{"item": self.roast, "days": []}]},
			],
			**more,
		}

	def save(self, menu=None, restaurant=None, card=None):
		with as_role("client_admin"):
			return till.save_menu(menu or self.menu(), restaurant=restaurant or self.restaurant, card=card)

	def read(self, restaurant=None, card=None):
		with as_role("client_admin"):
			return till.get_menus_to_edit(restaurant=restaurant or self.restaurant, card=card)

	def a_card(self, restaurant=None, name="_Test ME Card"):
		"""A card with a heading and a dish, of the restaurant (the one of the test unless named)."""
		return (
			frappe.get_doc(
				{
					"doctype": "Restaurant Card",
					"restaurant": restaurant or self.restaurant,
					"card_name": name,
					"is_active": 1,
					"items": [
						{"item_type": "Category", "label": "Mains", "sort_order": 10},
						{"item_type": "Item", "item": self.roast, "sort_order": 20},
					],
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def menu_rows_of(self, card):
		return frappe.get_all(
			"Restaurant Card Item", filters={"parent": card, "item_type": "Menu"}, pluck="menu"
		)

	def count(self):
		return frappe.db.count("Restaurant Menu")

	def refused(self, message_part, menu, exception=frappe.ValidationError):
		before = self.count()
		with self.assertRaises(exception) as caught:
			self.save(menu)
		self.assertIn(message_part, str(caught.exception))
		self.assertEqual(self.count(), before, "a refused menu writes nothing")


class TestTheDaysOfTheWeek(FrappeTestCase):
	def test_days_are_read_from_what_the_document_stores(self):
		self.assertEqual(menu_edit.parse_days("1,3,5"), [1, 3, 5])
		self.assertEqual(menu_edit.parse_days(" 5 , 1 ;3"), [1, 3, 5])
		self.assertEqual(menu_edit.parse_days([7, 1]), [1, 7])

	def test_a_word_nobody_knows_is_no_day_and_every_day_when_nothing_is_left(self):
		self.assertEqual(menu_edit.parse_days("0,8,x,-1,2"), [2])
		self.assertEqual(menu_edit.parse_days("x,9"), [])
		self.assertEqual(menu_edit.parse_days(None), [])
		self.assertEqual(menu_edit.parse_days(""), [])

	def test_seven_days_are_every_day_and_are_stored_as_such(self):
		self.assertEqual(menu_edit.parse_days("1,2,3,4,5,6,7"), [])
		self.assertEqual(menu_edit.store_days([7, 6, 5, 4, 3, 2, 1]), "")
		self.assertEqual(menu_edit.store_days([5, 1, 1]), "1,5")

	def test_a_dish_runs_on_its_days_and_every_day_when_it_names_none(self):
		self.assertTrue(menu_edit.runs_on("", 4))
		self.assertTrue(menu_edit.runs_on(None, 4))
		self.assertTrue(menu_edit.runs_on("1,4", 4))
		self.assertFalse(menu_edit.runs_on("1,4", 5))

	def test_the_weekday_of_a_date_is_iso_monday_first(self):
		self.assertEqual(menu_edit.weekday("2026-12-14"), MONDAY)
		self.assertEqual(menu_edit.weekday("2026-12-13"), SUNDAY)


class TestSavingAMenu(MenuEditCase):
	def test_a_new_menu_is_written_with_its_courses_and_days(self):
		answer = self.save()
		self.assertTrue(answer["created"])
		doc = frappe.get_doc("Restaurant Menu", answer["name"])
		self.assertEqual((doc.menu_name, doc.price, doc.is_active), (NEW_MENU, 24.5, 1))
		self.assertEqual(doc.restaurant, self.restaurant)
		rows = [(row.course_name, row.item, row.days or "", row.sort_order) for row in doc.courses]
		self.assertEqual(
			rows,
			[
				("Starter", self.soup, "1", 10),
				("Starter", self.salad, "2", 11),
				("Main", self.roast, "", 20),
			],
		)

	def test_the_editor_reads_the_menu_back_as_it_was_written(self):
		name = self.save()["name"]
		menus = {menu["name"]: menu for menu in self.read()["menus"]}
		menu = menus[name]
		self.assertEqual([course["course_name"] for course in menu["courses"]], ["Starter", "Main"])
		starter = menu["courses"][0]["items"]
		self.assertEqual(
			[(dish["item"], dish["days"]) for dish in starter], [(self.soup, [1]), (self.salad, [2])]
		)
		self.assertEqual(menu["courses"][1]["items"][0]["days"], [])
		self.assertEqual(menu["price"], 24.5)

	def test_the_editor_reads_today_s_weekday_and_the_menus_that_are_off(self):
		off = self.save(self.menu(is_active=0))["name"]
		answer = self.read()
		self.assertIn(answer["today"], range(1, 8))
		self.assertEqual({menu["name"]: menu["is_active"] for menu in answer["menus"]}[off], 0)

	def test_an_existing_menu_is_rewritten_as_sent(self):
		name = self.save()["name"]
		edited = self.menu(name=name, price=26)
		edited["courses"] = [{"course_name": "Dessert", "items": [{"item": self.cake, "days": [5, 6]}]}]
		answer = self.save(edited)
		self.assertFalse(answer["created"])
		doc = frappe.get_doc("Restaurant Menu", name)
		self.assertEqual((doc.menu_name, doc.price), (NEW_MENU, 26))
		self.assertEqual(
			[(row.course_name, row.item, row.days) for row in doc.courses], [("Dessert", self.cake, "5,6")]
		)

	def test_a_menu_with_dates_keeps_them(self):
		name = self.save(self.menu(available_from="2026-12-14", available_to="2026-12-18"))["name"]
		doc = frappe.get_doc("Restaurant Menu", name)
		self.assertEqual((str(doc.available_from), str(doc.available_to)), ("2026-12-14", "2026-12-18"))

	def test_a_menu_that_is_off_may_have_no_course_yet(self):
		answer = self.save(self.menu(is_active=0, courses=[]))
		self.assertEqual(frappe.get_doc("Restaurant Menu", answer["name"]).courses, [])

	def test_the_save_takes_the_menu_as_the_till_sends_it_in_json(self):
		import json

		with as_role("client_admin"):
			answer = till.save_menu(json.dumps(self.menu()), restaurant=self.restaurant)
		self.assertTrue(answer["created"])


class TestWhatTheSaveRefuses(MenuEditCase):
	def test_no_name(self):
		self.refused("Name the menu", self.menu(menu_name="  "))

	def test_a_price_of_zero_or_less(self):
		self.refused("more than zero", self.menu(price=0))
		self.refused("more than zero", self.menu(price=-3))

	def test_a_date_that_is_not_a_date_and_dates_in_the_wrong_order(self):
		self.refused("2026-12-24", self.menu(available_from="24.12.2026"))
		self.refused("cannot end before", self.menu(available_from="2026-12-18", available_to="2026-12-14"))

	def test_a_menu_that_is_on_with_no_course(self):
		self.refused("before the menu is switched on", self.menu(courses=[]))

	def test_a_course_with_no_dish(self):
		self.refused("has no dish", self.menu(courses=[{"course_name": "Starter", "items": []}]))

	def test_a_course_without_a_name_and_a_course_twice(self):
		self.refused(
			"Name each course", self.menu(courses=[{"course_name": " ", "items": [{"item": self.soup}]}])
		)
		twice = [
			{"course_name": "Starter", "items": [{"item": self.soup}]},
			{"course_name": "starter", "items": [{"item": self.salad}]},
		]
		self.refused("there twice", self.menu(courses=twice))

	def test_more_courses_than_a_menu_holds(self):
		courses = [
			{"course_name": f"Course {n}", "items": [{"item": self.soup}]}
			for n in range(menu_edit.MOST_COURSES + 1)
		]
		self.refused("courses at most", self.menu(courses=courses))

	def test_a_dish_twice_in_a_course(self):
		twice = [{"course_name": "Starter", "items": [{"item": self.soup}, {"item": self.soup}]}]
		self.refused("there twice", self.menu(courses=twice))

	def test_an_article_that_is_not_for_sale_or_not_there(self):
		frappe.db.set_value("Item", self.cake, "disabled", 1)
		self.refused(
			"not for sale", self.menu(courses=[{"course_name": "Dessert", "items": [{"item": self.cake}]}])
		)
		self.refused(
			"does not exist",
			self.menu(courses=[{"course_name": "Dessert", "items": [{"item": "_Test ME nothing"}]}]),
			frappe.DoesNotExistError,
		)

	def test_a_name_another_menu_already_has(self):
		self.save()
		self.refused("already called", self.menu())

	def test_a_name_is_one_for_the_whole_site_whatever_the_restaurant(self):
		# The document is named by it: two restaurants cannot both have a « Menu du jour »
		other = self.a_restaurant("_Test ME Other restaurant")
		self.save()
		with self.assertRaises(frappe.ValidationError) as caught:
			self.save(self.menu(), restaurant=other)
		self.assertIn("already called", str(caught.exception))

	def test_a_menu_keeps_its_name(self):
		name = self.save()["name"]
		with self.assertRaises(frappe.ValidationError) as caught:
			self.save(self.menu(name=name, menu_name="_Test ME Another name"))
		self.assertIn("keeps its name", str(caught.exception))
		self.assertEqual(frappe.db.get_value("Restaurant Menu", name, "menu_name"), NEW_MENU)

	def test_a_menu_of_another_restaurant_is_not_written(self):
		other = self.a_restaurant("_Test ME Other restaurant")
		name = self.save(self.menu(), restaurant=other)["name"]
		with self.assertRaises(frappe.PermissionError):
			self.save(self.menu(name=name, price=99), restaurant=self.restaurant)
		self.assertNotEqual(frappe.db.get_value("Restaurant Menu", name, "price"), 99)

	def test_a_menu_that_is_gone(self):
		with self.assertRaises(frappe.DoesNotExistError):
			self.save(self.menu(name="_Test ME gone"))

	def test_what_is_no_menu(self):
		for nonsense in ("not json", None, 12):
			with self.subTest(nonsense), self.assertRaises(frappe.PermissionError), as_role("client_admin"):
				till.save_menu(nonsense, restaurant=self.restaurant)


class TestWhoMayEditMenus(MenuEditCase):
	def test_the_cashier_of_the_till_edits_nothing(self):
		with as_role("cashier"):
			with self.assertRaises(frappe.PermissionError):
				till.get_menus_to_edit(restaurant=self.restaurant)
			with self.assertRaises(frappe.PermissionError):
				till.save_menu(self.menu(), restaurant=self.restaurant)
			with self.assertRaises(frappe.PermissionError):
				till.search_menu_dishes("Soupe", restaurant=self.restaurant)

	def test_the_till_tells_a_manager_he_may_and_a_cashier_he_may_not(self):
		from pos_next.restaurant import permissions

		with as_role("client_admin"):
			self.assertTrue(permissions.rights_of_the_user()["manage_menus"])
		with as_role("cashier"):
			self.assertFalse(permissions.rights_of_the_user()["manage_menus"])


class TestTheMenusOfTheDay(MenuEditCase):
	def dishes(self, day):
		"""The dishes the till offers on a weekday, by course, for the menu of the suite."""
		with patch.object(menu_edit, "weekday", return_value=day), as_role("client_admin"):
			menus = till.get_active_menus(restaurant=self.restaurant)
		shown = [menu for menu in menus if menu["menu_name"] == NEW_MENU]
		if not shown:
			return None
		return {
			course["course_name"]: [dish["item"] for dish in course["items"]]
			for course in shown[0]["courses"]
		}

	def test_monday_offers_the_soup_and_tuesday_the_salad(self):
		self.save()
		self.assertEqual(self.dishes(MONDAY), {"Starter": [self.soup], "Main": [self.roast]})
		self.assertEqual(self.dishes(TUESDAY), {"Starter": [self.salad], "Main": [self.roast]})

	def test_a_course_with_no_dish_today_is_not_offered(self):
		self.save()
		self.assertEqual(self.dishes(3), {"Main": [self.roast]})

	def test_a_menu_none_of_whose_dishes_is_for_today_is_not_sold(self):
		menu = self.menu(
			courses=[{"course_name": "Starter", "items": [{"item": self.soup, "days": [MONDAY]}]}]
		)
		self.save(menu)
		self.assertIsNotNone(self.dishes(MONDAY))
		self.assertIsNone(self.dishes(TUESDAY))

	def test_a_dish_with_no_days_is_there_every_day(self):
		self.save()
		for day in range(1, 8):
			with self.subTest(day=day):
				self.assertIn(self.roast, self.dishes(day)["Main"])

	def test_a_menu_that_is_off_is_not_sold_whatever_the_day(self):
		self.save(self.menu(is_active=0))
		self.assertIsNone(self.dishes(MONDAY))


class TestSearchingADish(MenuEditCase):
	def find(self, text):
		with as_role("client_admin"):
			return till.search_menu_dishes(text, restaurant=self.restaurant)

	def test_the_articles_for_sale_whose_name_holds_the_text(self):
		found = {row["item"] for row in self.find("Soupe du lundi")}
		self.assertIn(self.soup, found)
		self.assertNotIn(self.salad, found)

	def test_the_name_of_the_group_finds_its_articles_too(self):
		# Typing « plat » finds the articles of the group « Plats », as the person at the till means it
		found = {row["item"] for row in self.find("ME Plat")}
		self.assertTrue({self.soup, self.salad, self.roast} <= found)

	def test_one_letter_asks_nothing(self):
		self.assertEqual(self.find("S"), [])
		self.assertEqual(self.find(None), [])

	def test_an_article_that_is_off_is_not_offered(self):
		frappe.db.set_value("Item", self.soup, "disabled", 1)
		self.assertNotIn(self.soup, {row["item"] for row in self.find("Soupe du lundi")})

	def test_an_article_that_is_not_for_sale_is_not_offered(self):
		frappe.db.set_value("Item", self.soup, "is_sales_item", 0)
		self.assertNotIn(self.soup, {row["item"] for row in self.find("Soupe du lundi")})

	def test_an_internal_article_is_not_offered_where_the_site_knows_them(self):
		if not frappe.get_meta("Item").has_field("is_internal_item"):
			self.skipTest("The site has no internal articles")
		frappe.db.set_value("Item", self.soup, "is_internal_item", 1)
		self.assertNotIn(self.soup, {row["item"] for row in self.find("Soupe du lundi")})

	def test_no_more_than_fifteen_answers(self):
		self.assertLessEqual(len(self.find("_Test ME")), menu_edit.FOUND_AT_MOST)


class TestPuttingAMenuOnACard(MenuEditCase):
	"""A menu reaches the till only by a "Menu" row of a card: a menu made at the till is put on the card being edited."""

	def test_a_menu_is_put_on_the_card_it_is_saved_for(self):
		card = self.a_card()
		answer = self.save(self.menu(on_card=1), card=card)
		self.assertEqual(self.menu_rows_of(card), [NEW_MENU])
		self.assertTrue(answer["menu"]["on_card"])

	def test_a_menu_is_put_nowhere_unless_asked(self):
		card = self.a_card()
		answer = self.save(self.menu(on_card=0), card=card)
		self.assertEqual(self.menu_rows_of(card), [])
		self.assertFalse(answer["menu"]["on_card"])
		# Ticked but no card named: nothing to put it on
		self.save(self.menu(menu_name=NEW_MENU + " B", on_card=1))
		self.assertEqual(self.menu_rows_of(card), [])

	def test_saving_again_does_not_put_it_there_twice(self):
		card = self.a_card()
		name = self.save(self.menu(on_card=1), card=card)["name"]
		self.save(self.menu(name=name, price=26, on_card=1), card=card)
		self.assertEqual(self.menu_rows_of(card), [NEW_MENU])

	def test_it_lands_under_a_heading_of_the_menus(self):
		card = self.a_card()
		self.save(self.menu(on_card=1), card=card)
		labels = frappe.get_all(
			"Restaurant Card Item",
			filters={"parent": card},
			fields=["item_type", "label", "menu"],
			order_by="sort_order asc",
		)
		kinds = [row.item_type for row in labels]
		self.assertIn("Menu", kinds)
		self.assertEqual(kinds.count("Category"), 2)

	def test_the_read_says_which_menus_the_card_holds(self):
		card = self.a_card()
		self.save(self.menu(on_card=1), card=card)
		self.save(self.menu(menu_name=NEW_MENU + " B", on_card=0), card=card)
		by_name = {menu["menu_name"]: menu for menu in self.read(card=card)["menus"]}
		self.assertTrue(by_name[NEW_MENU]["on_card"])
		self.assertFalse(by_name[NEW_MENU + " B"]["on_card"])
		# Without a card named, the menus say nothing of it
		self.assertNotIn("on_card", self.read()["menus"][0])

	def test_a_card_of_another_restaurant_is_refused_and_nothing_is_written(self):
		other = self.a_restaurant("_Test ME Other Restaurant")
		foreign = self.a_card(restaurant=other, name="_Test ME Foreign Card")
		with self.assertRaises(frappe.PermissionError):
			self.save(self.menu(on_card=1), card=foreign)
		self.assertFalse(frappe.db.exists("Restaurant Menu", NEW_MENU))
		self.assertEqual(self.menu_rows_of(foreign), [])

	def test_a_card_that_does_not_exist_is_refused(self):
		with self.assertRaises(frappe.PermissionError):
			self.save(self.menu(on_card=1), card="_Test ME No Such Card")
		self.assertFalse(frappe.db.exists("Restaurant Menu", NEW_MENU))
		with self.assertRaises(frappe.PermissionError):
			self.read(card="_Test ME No Such Card")

	def test_a_cashier_may_neither_save_nor_place(self):
		card = self.a_card()
		with as_role("cashier"), self.assertRaises(frappe.PermissionError):
			till.save_menu(self.menu(on_card=1), restaurant=self.restaurant, card=card)
		self.assertEqual(self.menu_rows_of(card), [])


class TestComposingByTalkingKeepsTheDays(MenuEditCase):
	def test_a_dish_added_by_talking_leaves_the_days_of_the_others(self):
		name = self.save()["name"]
		existing = menu_plan._existing_menu(NEW_MENU)
		self.assertEqual(existing["name"], name)
		checked = {
			"existing": existing,
			"menu": {
				"courses": [
					{
						"name": "Starter",
						"choices": [{"status": "matched", "item": self.cake, "said": "gateau"}],
					}
				]
			},
		}
		rows = menu_plan._courses_rows(checked, {})
		days = {(row["course_name"], row["item"]): row["days"] for row in rows}
		self.assertEqual(days[("Starter", self.soup)], "1")
		self.assertEqual(days[("Starter", self.salad)], "2")
		self.assertEqual(days[("Starter", self.cake)], "")
		self.assertEqual(days[("Main", self.roast)], "")


class TestWhatTheEditorAnswersWithARefusalNotAnError(MenuEditCase):
	"""What a tester sent the endpoints (13.12.2026): each of these was an HTTP 500 and an Error Log row; each is a 417 in words."""

	def test_a_price_that_is_no_number_or_that_the_table_cannot_keep(self):
		for price in ("nan", float("nan"), "inf", float("inf"), -float("inf"), 1e30, "99999999999999999999"):
			with self.subTest(price=price):
				self.refused("price", self.menu(price=price))

	def test_a_price_is_kept_to_the_cent_so_that_every_screen_shows_the_same(self):
		name = self.save(self.menu(price=5.555))["name"]
		kept = frappe.db.get_value("Restaurant Menu", name, "price")
		self.assertEqual(kept, round(kept, 2))
		self.assertEqual(kept, 5.56)

	def test_a_date_that_does_not_exist(self):
		for day in ("2026-13-45", "2026-02-30", "0000-00-00"):
			with self.subTest(day=day):
				self.refused("2026-12-24", self.menu(available_from=day))
				self.refused("2026-12-24", self.menu(available_to=day))

	def test_a_name_longer_than_the_table_keeps_is_refused_not_cut(self):
		self.refused("characters at most", self.menu(menu_name="M" * 141))
		self.refused(
			"characters at most",
			self.menu(courses=[{"course_name": "C" * 141, "items": [{"item": self.soup}]}]),
		)

	def test_courses_and_dishes_that_are_not_records(self):
		self.refused("course", self.menu(courses=["x"]))
		self.refused("course", self.menu(courses=[None]))
		self.refused("dishes", self.menu(courses=[{"course_name": "Main", "items": ["x"]}]))
		self.refused("dishes", self.menu(courses=[{"course_name": "Main", "items": "roast"}]))


class TestAManagerKeptToOneCompany(MenuEditCase):
	def test_he_reaches_no_restaurant_of_another_company(self):
		other_company = frappe.db.get_value("Company", {"name": ["!=", self.company]}, "name")
		if not other_company:
			self.skipTest("The site has one company only")
		mine = self.a_restaurant("_Test ME Own company restaurant")
		other = self.a_restaurant("_Test ME Other company restaurant", company=other_company)
		with as_role("client_admin"):
			user = frappe.session.user
			self.cached_users.append(user)
			frappe.get_doc(
				{
					"doctype": "User Permission",
					"user": user,
					"allow": "Company",
					"for_value": self.company,
					"apply_to_all_doctypes": 1,
				}
			).insert(ignore_permissions=True)
			frappe.clear_cache(user=user)
			# His own company's restaurant answers
			self.assertEqual(till.get_menus_to_edit(restaurant=mine)["menus"], [])
			self.assertIsInstance(till.search_menu_dishes("Soupe", restaurant=mine), list)
			# Another company's restaurant: refused, and nothing written
			before = self.count()
			with self.assertRaises(frappe.PermissionError):
				till.get_menus_to_edit(restaurant=other)
			with self.assertRaises(frappe.PermissionError):
				till.search_menu_dishes("Soupe", restaurant=other)
			with self.assertRaises(frappe.PermissionError):
				till.save_menu(self.menu(), restaurant=other)
			self.assertEqual(self.count(), before)


class TestTheHeadingOfTheMenusOnACard(MenuEditCase):
	def test_a_second_menu_goes_under_the_heading_the_first_one_made(self):
		card = self.a_card()
		self.save(self.menu(on_card=1), card=card)
		self.save(self.menu(menu_name=SECOND_MENU, on_card=1), card=card)
		headings = frappe.get_all(
			"Restaurant Card Item", filters={"parent": card, "item_type": "Category"}, pluck="label"
		)
		self.assertEqual([label for label in headings if "menu" in label.lower()], ["Menus"], headings)
		self.assertEqual(sorted(self.menu_rows_of(card)), sorted([NEW_MENU, SECOND_MENU]))


class TestTakingAMenuOffACard(MenuEditCase):
	def headings_of(self, card):
		return frappe.get_all(
			"Restaurant Card Item", filters={"parent": card, "item_type": "Category"}, pluck="label"
		)

	def test_the_box_unticked_takes_it_off_with_the_heading_it_leaves_empty(self):
		card = self.a_card()
		name = self.save(self.menu(on_card=1), card=card)["name"]

		answer = self.save(self.menu(name=name, on_card=0), card=card)

		self.assertEqual(self.menu_rows_of(card), [])
		self.assertFalse(answer["menu"]["on_card"])
		self.assertEqual(self.headings_of(card), ["Mains"])

	def test_the_heading_stays_while_it_holds_another_menu(self):
		card = self.a_card()
		name = self.save(self.menu(on_card=1), card=card)["name"]
		self.save(self.menu(menu_name=SECOND_MENU, on_card=1), card=card)

		self.save(self.menu(name=name, on_card=0), card=card)

		self.assertEqual(self.menu_rows_of(card), [SECOND_MENU])
		self.assertEqual(self.headings_of(card), ["Mains", "Menus"])

	def test_a_save_that_says_nothing_of_the_card_leaves_it_there(self):
		card = self.a_card()
		name = self.save(self.menu(on_card=1), card=card)["name"]

		self.save(self.menu(name=name, price=26), card=card)
		self.save(self.menu(name=name, on_card=0))

		self.assertEqual(self.menu_rows_of(card), [NEW_MENU])


class TestAMenuThatIsOffOnTheTillsCard(MenuEditCase):
	def rows_at_the_till(self, card):
		frappe.db.set_value("Restaurant Card", card, "is_permanent", 1)
		with as_role("client_admin"):
			cards = till.get_active_cards(self.restaurant)
		shown = next(one for one in cards if one["name"] == card)
		return [(row["item_type"], row.get("menu") or row.get("label")) for row in shown["items"]]

	def test_it_has_no_button_and_its_heading_goes_with_it(self):
		card = self.a_card()
		name = self.save(self.menu(on_card=1), card=card)["name"]
		self.assertIn(("Menu", NEW_MENU), self.rows_at_the_till(card))

		self.save(self.menu(name=name, on_card=1, is_active=0), card=card)

		shown = self.rows_at_the_till(card)
		self.assertNotIn(("Menu", NEW_MENU), shown)
		self.assertEqual([label for kind, label in shown if kind == "Category"], ["Mains"])
		# The card keeps its place for it: switched on again, it is back
		self.assertEqual(self.menu_rows_of(card), [NEW_MENU])
		self.save(self.menu(name=name, on_card=1, is_active=1), card=card)
		self.assertIn(("Menu", NEW_MENU), self.rows_at_the_till(card))

	def test_a_heading_that_was_already_empty_is_left_alone(self):
		card = self.a_card()
		doc = frappe.get_doc("Restaurant Card", card)
		doc.append("items", {"item_type": "Category", "label": "Soon", "sort_order": 30})
		doc.save(ignore_permissions=True)

		self.assertIn(("Category", "Soon"), self.rows_at_the_till(card))

	def test_the_tills_are_told_that_a_menu_changed(self):
		events = frappe.get_hooks("doc_events")["Restaurant Menu"]
		for event in ("on_update", "on_trash"):
			self.assertIn("pos_next.realtime_events.emit_card_updated_event", events[event])


class TestRemovingAMenu(MenuEditCase):
	def remove(self, name, restaurant=None, role="client_admin"):
		with as_role(role):
			return till.remove_menu(name, restaurant=restaurant or self.restaurant)

	def sell(self, name):
		"""A line of a guest's menu, as the till writes it (`<menu>:<stamp>:<guest>`)."""
		frappe.get_doc(
			{
				"doctype": "Sales Invoice Item",
				"parent": "_Test ME Invoice",
				"parenttype": "Sales Invoice",
				"parentfield": "items",
				"item_code": self.soup,
				"menu_group": f"{name}:1766570000000:1",
			}
		).db_insert()

	def test_one_never_sold_is_deleted_and_leaves_its_cards(self):
		card = self.a_card()
		name = self.save(self.menu(on_card=1), card=card)["name"]

		self.assertEqual(self.remove(name), {"name": name, "deleted": True, "menu": None})

		self.assertFalse(frappe.db.exists("Restaurant Menu", name))
		self.assertEqual(self.menu_rows_of(card), [])

	def test_one_already_sold_is_put_away_and_can_come_back(self):
		card = self.a_card()
		name = self.save(self.menu(on_card=1), card=card)["name"]
		self.sell(name)

		answer = self.remove(name)

		self.assertFalse(answer["deleted"])
		self.assertEqual(answer["menu"]["is_active"], 0)
		self.assertEqual(self.menu_rows_of(card), [])
		self.assertEqual(self.save(self.menu(name=name, on_card=1), card=card)["menu"]["is_active"], 1)
		self.assertEqual(self.menu_rows_of(card), [NEW_MENU])

	def test_the_window_knows_which_menus_were_sold(self):
		sold = self.save()["name"]
		self.save(self.menu(menu_name=SECOND_MENU))
		self.sell(sold)
		# A menu whose name begins like another's is not sold with it
		self.save(self.menu(menu_name=sold + " bis"))

		said = {menu["name"]: menu["sold"] for menu in self.read()["menus"]}

		self.assertEqual((said[sold], said[SECOND_MENU], said[sold + " bis"]), (True, False, False))

	def test_a_cashier_and_another_restaurant_remove_nothing(self):
		name = self.save()["name"]
		other = self.a_restaurant("_Test ME Other Restaurant")

		with self.assertRaises(frappe.PermissionError):
			self.remove(name, role="cashier")
		with self.assertRaises(frappe.PermissionError):
			self.remove(name, restaurant=other)
		with self.assertRaises(frappe.DoesNotExistError):
			self.remove("_Test ME No Such Menu")

		self.assertTrue(frappe.db.exists("Restaurant Menu", name))
