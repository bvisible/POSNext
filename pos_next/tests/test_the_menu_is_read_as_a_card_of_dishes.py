# //// Neoffice — added file (no upstream equivalent).
"""The menu read as a card of dishes, the recipe behind each dish, and the shopping list of a menu (22.12.2026).

A menu is shown as its services and the dishes of each; every dish says whether it has a recipe, how far that recipe is worked out, and what it
costs. The same screens write the recipe of a dish and put a menu on the shopping list. The suite pins:

- what the card shows: the services in order, the recipe of each dish with its ingredients and the ones linked to an article, the recipes
  written against the dishes, what a cover costs at the least and at the most (only when every dish has a whole cost) and what it earns;
- the recipe of a dish: written new (with the dish's name unless another is said), rewritten whole, linked to the dish, a name already used
  refused; and who may: the cashier of the till reads and never writes;
- what a dish and its recipe share: the allergens a dish carries are the recipe's until the recipe says otherwise, the allergens a recipe
  names are offered to the dish and taken over only when the person says so;
- the other way: a recipe made into a dish sold, or linked to the dish of its name that exists, never made twice;
- the shopping list: the portions of each dish for so many guests (a choice among dishes shares the guests), the dishes without a recipe left out and
  said, and what is written to the list worked out again by the server.

The suite builds everything it needs and rolls back.
"""

from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role

from pos_next.restaurant import menu_sheet, recipes
from pos_next.tests.test_service_families import the_root
from pos_next.tests.test_the_menus_are_edited_at_the_till import (
	CAKE,
	MAINS,
	NEW_MENU,
	ROAST,
	SALAD,
	SOUP,
	MenuEditCase,
)

SOUP_RECIPE = "_Test MS Soupe du lundi"
OTHER_RECIPE = "_Test MS Salade du mardi"
BADGE = "_Test MS Zorglub"
RISOTTO = "_Test MS Risotto aux cepes"


class MenuSheetCase(MenuEditCase):
	def setUp(self):
		super().setUp()
		patcher = patch.dict(frappe.conf, {"neoresto_active": 1})
		patcher.start()
		self.addCleanup(patcher.stop)
		if not frappe.get_meta("Item").has_field(recipes.ITEM_FIELD):
			self.skipTest("The site has no recipe field on its articles")

	def a_recipe(self, name, *ingredients, **more):
		fields = {
			"doctype": recipes.DOCTYPE,
			"recipe_name": name,
			"base_portions": 4,
			"status": "Draft",
			"steps": "Cook.",
			"ingredients": [{"ingredient_name": n, "qty": 100, "unit": "g"} for n in ingredients],
			**more,
		}
		with as_role("client_admin"):
			return frappe.get_doc(fields).insert()

	def follow(self, dish, recipe):
		frappe.db.set_value("Item", dish, recipes.ITEM_FIELD, recipe)

	def the_menu(self, **more):
		"""The menu of the week as the editor sends it, saved: soup or salad as a starter, the roast as the main."""
		self.save(self.menu(**more))
		return frappe.db.get_value("Restaurant Menu", {"menu_name": NEW_MENU}, "name")

	def overview(self, menu):
		with as_role("client_admin"):
			return menu_sheet.overview(menu)

	def a_badge(self, name=BADGE, kind="Allergen"):
		if frappe.db.exists("Menu Badge", name):
			return name
		return (
			frappe.get_doc({"doctype": "Menu Badge", "badge_name": name, "badge_type": kind, "is_active": 1})
			.insert(ignore_permissions=True)
			.name
		)

	def badges_of(self, dish):
		return menu_sheet._badges_of([dish]).get(dish, [])

	def carry(self, dish, *badges):
		"""The badges a dish carries, as the card editor leaves them."""
		if not frappe.get_meta("Item").has_field("custom_item_badges"):
			self.skipTest("The site has no badges on its articles")
		item = frappe.get_doc("Item", dish)
		item.set("custom_item_badges", [])
		for badge in badges:
			item.append("custom_item_badges", {"menu_badge": badge})
		item.flags.ignore_permissions = True
		item.save()

	def costs(self, per_portion):
		"""A cost for each recipe, as the purchases would work it out: `per_portion` names the recipes and what a portion of each costs."""

		def cost_of(cand, target, markup=None):
			value = per_portion.get(cand["recipe"])
			return {
				"per_portion": value,
				"partial": value is None,
				"missing": [] if value is not None else [{"ingredient": "x", "why": "no_price"}],
			}

		return patch.object(menu_sheet.recipe_shopping, "cost_of", cost_of)


class TestTheMenuIsACardOfDishes(MenuSheetCase):
	def test_the_services_come_in_order_with_the_recipe_of_each_dish(self):
		recipe = self.a_recipe(SOUP_RECIPE, "Courge", "Pommes de terre")
		self.follow(self.soup, recipe.name)
		card = self.overview(self.the_menu())
		self.assertEqual([course["course_name"] for course in card["courses"]], ["Starter", "Main"])
		soup, salad = card["courses"][0]["items"]
		self.assertEqual((soup["item"], salad["item"]), (self.soup, self.salad))
		self.assertEqual(
			(soup["recipe"]["name"], soup["recipe"]["ingredients"], soup["recipe"]["linked"]),
			(recipe.name, 2, 0),
		)
		self.assertEqual(soup["recipe"]["chip"], "unlinked")
		self.assertIsNone(salad["recipe"])
		self.assertEqual((card["totals"]["dishes"], card["totals"]["with_recipe"]), (3, 1))

	def test_a_cost_is_shown_only_when_every_dish_has_a_whole_one(self):
		for dish, name in (
			(self.soup, SOUP_RECIPE),
			(self.salad, OTHER_RECIPE),
			(self.roast, "_Test MS Roti"),
		):
			self.follow(dish, self.a_recipe(name, "Chose").name)
		menu = self.the_menu()
		with self.costs({SOUP_RECIPE: 2.0, OTHER_RECIPE: 3.5, "_Test MS Roti": None}):
			self.assertIsNone(self.overview(menu)["totals"]["cost"])
		with self.costs({SOUP_RECIPE: 2.0, OTHER_RECIPE: 3.5, "_Test MS Roti": 8.0}):
			totals = self.overview(menu)["totals"]
		# a guest takes one starter among two and the roast: at the least 2 + 8, at the most 3.5 + 8, against a price of 24.50
		self.assertEqual(totals["cost"], {"low": 10.0, "high": 11.5})
		self.assertEqual(totals["margin"], {"low": 13.0, "high": 14.5})

	def test_a_service_where_a_guest_takes_two_dishes_costs_the_two_dearest_at_most(self):
		courses = [
			{
				"choose": 2,
				"items": [
					{"recipe": {"cost": {"per_portion": cost, "partial": False}}} for cost in (1.0, 2.0, 4.0)
				],
			}
		]
		self.assertEqual(menu_sheet._cost_range(courses), {"low": 3.0, "high": 6.0})

	def test_the_allergens_of_the_dishes_are_gathered_on_the_card(self):
		badge = self.a_badge()
		self.carry(self.soup, badge)
		card = self.overview(self.the_menu())
		self.assertEqual([entry["name"] for entry in card["totals"]["allergens"]], [badge])

	def test_nothing_is_read_where_neoresto_is_off(self):
		menu = self.the_menu()
		with patch.dict(frappe.conf, {"neoresto_active": 0}), as_role("client_admin"):
			with self.assertRaises(frappe.ValidationError):
				menu_sheet.overview(menu)

	def test_a_menu_that_does_not_exist_is_not_found(self):
		with as_role("client_admin"), self.assertRaises(frappe.DoesNotExistError):
			menu_sheet.overview("_Test MS no such menu")


class TestTheRecipeOfADish(MenuSheetCase):
	def recipe_data(self, **more):
		return {
			"base_portions": 4,
			"steps": ["Cut.", "Cook."],
			"ingredients": [
				{"ingredient_name": "Risotto rice", "qty": 300, "unit": "g"},
				{"ingredient_name": "Salt", "to_taste": 1},
			],
			**more,
		}

	def write(self, dish, data=None, **more):
		with as_role("client_admin"):
			return menu_sheet.save_dish_recipe(dish, data or self.recipe_data(), **more)

	def test_a_recipe_is_written_in_the_name_of_the_dish_and_linked_to_it(self):
		sheet = self.write(self.cake)
		recipe = sheet["recipe"]
		self.assertEqual(recipe["recipe"], CAKE)
		self.assertEqual(frappe.db.get_value("Item", self.cake, recipes.ITEM_FIELD), recipe["name"])
		self.assertEqual([row["name"] for row in recipe["ingredients"]], ["Risotto rice", "Salt"])
		self.assertEqual(recipe["steps"], ["Cut.", "Cook."])

	def test_writing_it_again_rewrites_every_ingredient(self):
		self.write(self.cake)
		sheet = self.write(
			self.cake, self.recipe_data(ingredients=[{"ingredient_name": "Flour", "qty": 250, "unit": "g"}])
		)
		self.assertEqual([row["name"] for row in sheet["recipe"]["ingredients"]], ["Flour"])
		self.assertEqual(frappe.db.count(recipes.DOCTYPE, {"recipe_name": CAKE}), 1)

	def test_a_name_that_a_recipe_already_has_is_refused_and_writes_nothing(self):
		self.a_recipe(CAKE, "Flour")
		before = frappe.db.count(recipes.DOCTYPE)
		with self.assertRaises(frappe.ValidationError):
			self.write(self.cake)
		self.assertEqual(frappe.db.count(recipes.DOCTYPE), before)
		self.assertFalse(frappe.db.get_value("Item", self.cake, recipes.ITEM_FIELD))

	def test_an_ingredient_is_linked_to_an_article_the_restaurant_buys(self):
		sheet = self.write(
			self.cake,
			self.recipe_data(
				ingredients=[{"ingredient_name": "Roti", "qty": 1, "unit": "kg", "item": self.roast}]
			),
		)
		self.assertEqual(sheet["recipe"]["ingredients"][0]["item"], self.roast)

	def test_an_article_is_suggested_for_an_ingredient_typed(self):
		pool = [
			{"name": self.roast, "item_name": ROAST, "stock_uom": "Kg"},
			{"name": self.soup, "item_name": SOUP, "stock_uom": "Nos"},
		]
		with patch.object(recipes, "_purchasable_pool", return_value=pool):
			found = menu_sheet.article_suggestions(ROAST)
			nothing = menu_sheet.article_suggestions("   ")
		self.assertEqual([row["item"] for row in found][:1], [self.roast])
		self.assertEqual(found[0]["unit"], "Kg")
		self.assertEqual(nothing, [])

	def test_an_ingredient_linked_to_an_article_that_does_not_exist_is_refused(self):
		with self.assertRaises(frappe.DoesNotExistError):
			self.write(
				self.cake,
				self.recipe_data(ingredients=[{"ingredient_name": "x", "qty": 1, "item": "_Test MS none"}]),
			)

	def test_a_recipe_that_is_not_a_recipe_is_not_read(self):
		with as_role("client_admin"), self.assertRaises(frappe.ValidationError):
			menu_sheet.save_dish_recipe(self.cake, "not json")

	def test_the_cashier_of_the_till_reads_the_card_and_writes_no_recipe(self):
		menu = self.the_menu()
		with as_role("cashier"):
			self.assertEqual(menu_sheet.overview(menu)["menu"], menu)
			with self.assertRaises(frappe.PermissionError):
				menu_sheet.save_dish_recipe(self.cake, self.recipe_data())
		self.assertFalse(frappe.db.get_value("Item", self.cake, recipes.ITEM_FIELD))

	def test_a_visitor_reads_nothing(self):
		menu = self.the_menu()
		with as_role("Guest"), self.assertRaises(frappe.PermissionError):
			menu_sheet.overview(menu)

	def test_a_dish_with_no_recipe_says_what_a_new_one_starts_from(self):
		sheet = menu_sheet.dish_sheet(self.cake)
		self.assertIsNone(sheet["recipe"])
		self.assertEqual(sheet["start"]["recipe_name"], CAKE)


class TestWhatADishAndItsRecipeShare(MenuSheetCase):
	def setUp(self):
		super().setUp()
		if not frappe.get_meta("Item").has_field("custom_item_badges"):
			self.skipTest("The site has no badges on its articles")

	def test_the_allergens_a_dish_carries_are_the_ones_its_recipe_names_until_it_says_otherwise(self):
		badge = self.a_badge()
		self.carry(self.cake, badge)
		with as_role("client_admin"):
			sheet = menu_sheet.save_dish_recipe(
				self.cake, {"ingredients": [{"ingredient_name": "Flour", "qty": 1, "unit": "kg"}]}
			)
		self.assertEqual(sheet["recipe"]["allergens"], BADGE)
		self.assertEqual(sheet["missing_in_recipe"], [])

	def test_what_the_recipe_names_is_offered_to_the_dish_and_never_applied(self):
		badge = self.a_badge()
		with as_role("client_admin"):
			sheet = menu_sheet.save_dish_recipe(
				self.cake,
				{
					"allergens": f"Au moins : {BADGE}.",
					"ingredients": [{"ingredient_name": "Flour", "qty": 1, "unit": "kg"}],
				},
			)
		self.assertEqual(sheet["named_by_recipe"], [badge])
		self.assertEqual(self.badges_of(self.cake), [])

	def test_the_person_takes_it_over_and_the_dish_keeps_what_it_had(self):
		first, second = self.a_badge(), self.a_badge("_Test MS Quark")
		self.carry(self.cake, second)
		with as_role("client_admin"):
			menu_sheet.take_over_badges(self.cake, [first])
		self.assertEqual(sorted(self.badges_of(self.cake)), sorted([first, second]))

	def test_a_badge_that_the_card_does_not_offer_is_refused(self):
		with as_role("client_admin"), self.assertRaises(frappe.ValidationError):
			menu_sheet.take_over_badges(self.cake, ["_Test MS no such badge"])

	def test_the_badges_are_written_with_the_recipe_by_whoever_manages_the_card(self):
		badge = self.a_badge()
		with as_role("client_admin"):
			sheet = menu_sheet.save_dish_recipe(
				self.cake,
				{"ingredients": [{"ingredient_name": "Flour", "qty": 1, "unit": "kg"}]},
				badges=[badge],
				spice_level=2,
			)
		self.assertEqual((sheet["badges"], sheet["spice_level"]), ([badge], 2))
		self.assertEqual(sheet["recipe"]["allergens"], BADGE)


class TestFromARecipeToADishSold(MenuSheetCase):
	def sell(self, recipe, **more):
		with as_role("client_admin"):
			return menu_sheet.sell_recipe(recipe, MAINS, **more)

	def test_a_recipe_becomes_a_dish_of_the_family_named_and_follows_the_recipe(self):
		recipe = self.a_recipe(RISOTTO, "Rice")
		answer = self.sell(recipe.name)
		self.assertTrue(answer["created"])
		self.assertEqual(frappe.db.get_value("Item", answer["dish"], "item_group"), MAINS)
		self.assertEqual(frappe.db.get_value("Item", answer["dish"], recipes.ITEM_FIELD), recipe.name)

	def test_it_is_never_made_twice(self):
		recipe = self.a_recipe(RISOTTO, "Rice")
		first = self.sell(recipe.name)
		again = self.sell(recipe.name)
		self.assertEqual((again["created"], again["dish"]), (False, first["dish"]))
		self.assertEqual(frappe.db.count("Item", {"item_name": RISOTTO}), 1)

	def test_a_dish_of_that_name_with_no_recipe_is_linked_instead_of_made_again(self):
		recipe = self.a_recipe(CAKE, "Flour")
		answer = self.sell(recipe.name)
		self.assertEqual((answer["created"], answer["dish"]), (False, self.cake))
		self.assertEqual(frappe.db.get_value("Item", self.cake, recipes.ITEM_FIELD), recipe.name)

	def test_a_dish_of_that_name_that_follows_another_recipe_is_not_taken(self):
		other = self.a_recipe(OTHER_RECIPE, "Leaf")
		self.follow(self.cake, other.name)
		recipe = self.a_recipe(CAKE, "Flour")
		with self.assertRaises(frappe.ValidationError):
			self.sell(recipe.name)
		self.assertEqual(frappe.db.get_value("Item", self.cake, recipes.ITEM_FIELD), other.name)

	def test_the_root_of_the_families_takes_no_dish(self):
		recipe = self.a_recipe(RISOTTO, "Rice")
		with as_role("client_admin"), self.assertRaises(frappe.ValidationError):
			menu_sheet.sell_recipe(recipe.name, the_root())

	def test_the_cashier_of_the_till_makes_no_dish(self):
		recipe = self.a_recipe(RISOTTO, "Rice")
		with as_role("cashier"), self.assertRaises(frappe.PermissionError):
			menu_sheet.sell_recipe(recipe.name, MAINS)
		self.assertFalse(frappe.db.exists("Item", {"item_name": RISOTTO}))


class TestTheShoppingListOfAMenu(MenuSheetCase):
	def test_a_choice_among_dishes_shares_the_guests_and_a_single_dish_takes_them_all(self):
		self.follow(self.soup, self.a_recipe(SOUP_RECIPE, "Courge").name)
		card = self.overview(self.the_menu())
		per_dish = {row["item"]: row["portions"] for row in menu_sheet.portions_for(card, 10)}
		# a starter taken once among two dishes: five of each; the roast alone: ten
		self.assertEqual(per_dish, {self.soup: 5, self.salad: 5, self.roast: 10})

	def test_what_the_person_typed_replaces_the_share(self):
		card = self.overview(self.the_menu())
		per_dish = {row["item"]: row["portions"] for row in menu_sheet.portions_for(card, 10, {self.soup: 7})}
		self.assertEqual(per_dish[self.soup], 7)

	def test_the_dishes_with_a_recipe_are_planned_and_the_others_are_said(self):
		self.follow(self.soup, self.a_recipe(SOUP_RECIPE, "Courge").name)
		menu = self.the_menu()
		asked = []

		def plan(said):
			asked.append(said)
			return {"lines": [], "estimated_total": None, "left_out": []}

		with patch.object(menu_sheet.recipe_shopping, "plan", plan), as_role("client_admin"):
			worked = menu_sheet.shopping_plan(menu, 10)
		self.assertEqual(asked, [[{"name": SOUP, "portions": 5}]])
		self.assertEqual(sorted(worked["without_recipe"]), sorted([SALAD, ROAST]))

	def test_the_number_of_guests_is_a_number_of_people(self):
		menu = self.the_menu()
		for bad in (0, -3, 100000, "x"):
			with as_role("client_admin"), self.assertRaises(frappe.ValidationError):
				menu_sheet.shopping_plan(menu, bad)

	def test_what_is_written_to_the_list_is_worked_out_by_the_server(self):
		self.follow(self.soup, self.a_recipe(SOUP_RECIPE, "Courge").name)
		menu = self.the_menu()
		written = []

		def plan(said):
			return {
				"lines": [{"line": {"item": self.cake, "qty": 2, "origin": "Dish"}}],
				"estimated_total": 9.5,
				"left_out": [],
			}

		def add(lines, list_name=None):
			written.append((lines, list_name))
			return {"list": "L-1", "articles": len(lines), "free": 0}

		with (
			patch.object(menu_sheet.recipe_shopping, "plan", plan),
			patch.object(menu_sheet.spoken_list, "add", add),
			as_role("client_admin"),
		):
			answer = menu_sheet.add_to_shopping_list(menu, 10)
		self.assertEqual(written, [([{"item": self.cake, "qty": 2, "origin": "Dish"}], None)])
		self.assertEqual((answer["list"], answer["estimated_total"]), ("L-1", 9.5))

	def test_a_menu_with_no_recipe_writes_nothing(self):
		menu = self.the_menu()
		with patch.object(menu_sheet.spoken_list, "add") as add, as_role("client_admin"):
			with self.assertRaises(frappe.ValidationError):
				menu_sheet.add_to_shopping_list(menu, 10)
		add.assert_not_called()
