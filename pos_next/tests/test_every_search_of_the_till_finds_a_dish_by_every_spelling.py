# //// Neoffice — added file (no upstream equivalent).
"""Every place of the till that looks for an article finds the same ones, and the best first (asked on 25.12.2026).

The word of the complaint, typed on the way to « Rœsti »: « roe » answered ten articles, none of them a rösti. It was also searched as « ro », which the croûtes, the aromas and
the zero sugars hold, and the ten first by name were kept. The scene has more croûtes than a list shows and three ways of writing the dish.

Each search is played as whoever makes it: the cashier's own at the till, the manager's where the card, the options, the menus, the offers, the articles and the stations are
edited. The suite builds everything it needs and rolls back.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role

from pos_next.api import items, product_management, promotions, supplies
from pos_next.api import restaurant as till
from pos_next.tests.test_service_families import a_group, an_item
from pos_next.tests.test_the_menus_are_edited_at_the_till import MenuEditCase
from pos_next.tests.test_till_writes_need_the_till import CASHIER_ROLE, OTHER_TILL, TILL, _till_fixture, _user

MANAGER = "every-search-manager@yopmail.com"
MARK = "ZQX"
CROUTES = [f"Croûte {number:02d} {MARK}" for number in range(1, 13)]
# In the order a list shows them
ROESTIS = [f"Roesti fromage {MARK}", f"Rœsti jambon {MARK}", f"Rösti nature {MARK}", f"Tranche de rœsti {MARK}"]


class EverySearch(MenuEditCase):
	def setUp(self):
		super().setUp()
		self.enterContext(patch.dict(frappe.conf, {"neoresto_active": 1}))
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, ["Blogger"], "System User")
		self.fx = _till_fixture()
		for name in [*CROUTES, *ROESTIS]:
			an_item(name, self.mains, self.company)
		frappe.db.set_value("Item", {"name": ["in", [*CROUTES, *ROESTIS]]}, "is_restaurant_supply", 1)

	def at_the_till(self, typed):
		with as_role("cashier", email=TILL):
			return [row["item_name"] for row in items.get_items(self.fx.profile, search_term=typed, limit=10)]

	def as_the_manager(self, search):
		with as_role("client_admin"):
			return [row["item_name"] for row in search()]

	def searches(self, typed):
		"""(who looks for an article, the names it is answered in order), one after the other."""
		profile, restaurant = self.fx.profile, self.restaurant
		yield "the till", self.at_the_till(typed)
		yield "the card", self.as_the_manager(lambda: till.search_items_for_card(json.dumps([typed]), profile))
		yield "the options", self.as_the_manager(lambda: till.search_items_for_options(typed))
		yield "the menus", self.as_the_manager(lambda: till.search_menu_dishes(typed, restaurant=restaurant))
		yield "the offers", self.as_the_manager(lambda: promotions.search_items(typed, limit=10))
		yield "the stations", self.as_the_manager(lambda: items.find_items(typed))


class TestEverySearchOfTheTill(EverySearch):
	def test_the_beginning_of_the_word_finds_the_dish_and_not_what_holds_two_of_its_letters(self):
		for who, names in self.searches("roe"):
			with self.subTest(who):
				self.assertEqual([name for name in names if MARK in name], ROESTIS)

	def test_the_word_typed_the_short_way_finds_the_dish(self):
		for who, names in self.searches("rosti"):
			with self.subTest(who):
				self.assertEqual([name for name in names if MARK in name], ROESTIS)

	def test_the_words_are_typed_in_any_order(self):
		for who, names in self.searches("jambon roe"):
			with self.subTest(who):
				self.assertEqual([name for name in names if MARK in name], [f"Rœsti jambon {MARK}"])

	def test_a_list_cut_short_keeps_the_best(self):
		# « ro » is held by all of them: the twelve croûtes, first by name, took the ten places of the list
		for who, names in self.searches(f"ro {MARK}"):
			with self.subTest(who):
				self.assertEqual(names[:3], ROESTIS[:3])

	def test_the_list_of_the_articles_and_the_one_of_the_supplies_hold_the_dish_alone(self):
		with as_role("client_admin"):
			products = {row["item_name"] for row in product_management.get_products(self.fx.profile, "roe")}
			bought = [row["item_name"] for row in supplies.get_supply_catalogue(search="roe")["rows"]]
		self.assertEqual({name for name in products if MARK in name}, set(ROESTIS))
		self.assertEqual([name for name in bought if MARK in name], ROESTIS)

	def test_a_word_nothing_holds_answers_an_empty_list(self):
		for who, names in self.searches(f"pizza{MARK}"):
			with self.subTest(who):
				self.assertEqual(names, [])
		with as_role("client_admin"):
			self.assertEqual(product_management.get_products(self.fx.profile, f"pizza{MARK}"), [])
			self.assertEqual(supplies.get_supply_catalogue(search=f"pizza{MARK}")["rows"], [])


class TestWhatASearchKeepsToItself(EverySearch):
	def test_a_page_of_the_card_opened_before_sends_the_spellings_it_worked_out(self):
		# The first is the word as typed, and the one that counts
		with as_role("client_admin"):
			rows = till.search_items_for_card(json.dumps(["roe", "ro", "rœ"]), self.fx.profile)
		self.assertEqual([row["item_name"] for row in rows if MARK in row["item_name"]], ROESTIS)

	def test_an_article_that_is_off_or_not_for_sale_is_on_no_card_and_in_no_menu(self):
		frappe.db.set_value("Item", ROESTIS[0], "disabled", 1)
		frappe.db.set_value("Item", ROESTIS[1], "is_sales_item", 0)
		searches = dict(self.searches("roe"))
		for who in ("the card", "the menus"):
			with self.subTest(who):
				self.assertEqual([name for name in searches[who] if MARK in name], ROESTIS[2:])
		self.assertNotIn(ROESTIS[0], searches["the offers"])
		self.assertNotIn(ROESTIS[0], searches["the stations"])

	def test_the_name_of_the_group_finds_the_dishes_of_a_menu_after_those_named_so(self):
		plate = an_item(f"Assiette ME Plats {MARK}", self.mains, self.company)
		names = self.as_the_manager(lambda: till.search_menu_dishes(f"ME Plats {MARK}", restaurant=self.restaurant))
		self.assertEqual(names[0], plate)
		self.assertTrue(set(CROUTES) <= set(names))

	def test_a_visitor_is_refused_whether_there_is_such_an_article_or_not(self):
		for typed in ("roe", f"pizza{MARK}", "r"):
			with self.subTest(typed), as_role("Guest"), self.assertRaises(frappe.PermissionError):
				items.find_items(typed)

	def test_an_article_a_person_may_not_see_is_not_named_to_her(self):
		_user(MANAGER, ["Restaurant Manager"], "System User")
		frappe.get_doc({"doctype": "User Permission", "user": MANAGER, "allow": "Item", "for_value": ROESTIS[1]}).insert(
			ignore_permissions=True
		)
		self.cached_users.append(MANAGER)
		frappe.set_user(MANAGER)
		self.addCleanup(frappe.set_user, "Administrator")
		self.assertEqual([row["item_name"] for row in items.find_items("roe")], [ROESTIS[1]])

	def test_a_group_of_articles_is_found_the_same_way(self):
		for name in (f"Croûtes {MARK}", f"Nos rœstis {MARK}", f"Rœstis {MARK}"):
			a_group(name, self.root)
		with as_role("client_admin"):
			names = [row["name"] for row in items.find_item_groups("roe")]
		self.assertEqual([name for name in names if MARK in name], [f"Rœstis {MARK}", f"Nos rœstis {MARK}"])

	def test_one_letter_asks_nothing_of_the_pickers(self):
		with as_role("client_admin"):
			self.assertEqual(items.find_items("r"), [])
			self.assertEqual(items.find_items(None), [])
