# //// Neoffice — added file (no upstream equivalent).
"""Order from the card: a card article orders as a supply, as a recipe, or not yet (22.12.2026).

The suite pins:

- the overview: each article says `how` it orders (`supply`, `recipe`, `none`), with the packaging of a supply and the sold-over-7-days figure;
- the plan: a dish comes to the articles of its recipe rounded up to the packaging, a supply to its own packaging, a `none` row to `not_orderable`;
- what is written: the lines are on the list with their packaging, supplier and price, worked out again (never what the screen sent);
- set_supply: an article is given a packaging at a supplier and becomes a restaurant supply;
- rights: neoresto off → refused, Item read needed, Shopping List write needed; a cashier may read the overview but not write.

The suite builds everything it needs and rolls back.
"""

from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.utils import add_days, nowdate

from pos_next.api import card_order as api
from pos_next.restaurant import card_order, dishes, permissions, recipes, shopping
from pos_next.tests.test_the_menus_are_edited_at_the_till import CAKE, MenuEditCase

COFFEE = "_Test CO Cafe"
TEA = "_Test CO The vert"
BEEF = "_Test CO Viande hachee"
FLOUR = "_Test CO Farine"
SUPPLIER_A = "_Test CO Cash et carry"
SUPPLIER_B = "_Test CO Boucherie"


def a_supplier(name):
	if frappe.db.exists("Supplier", name):
		return name
	return (
		frappe.get_doc(
			{
				"doctype": "Supplier",
				"supplier_name": name,
				"supplier_group": frappe.db.get_value("Supplier Group", {}, "name") or "All Supplier Groups",
			}
		)
		.insert(ignore_permissions=True)
		.name
	)


def gram():
	"""The gram as this site names it (a French site has « Gramme », a fresh one « Gram »): one the app counts in."""
	for name in ("g", "Gram", "Gramme"):
		if frappe.db.exists("UOM", name):
			return name
	return frappe.get_doc({"doctype": "UOM", "uom_name": "g"}).insert(ignore_permissions=True).name


def a_uom(name):
	if not frappe.db.exists("UOM", name):
		frappe.get_doc({"doctype": "UOM", "uom_name": name}).insert(ignore_permissions=True)
	return name


def a_warehouse(company):
	"""Named in full: left out, the row takes the default warehouse of the site, which may be another company's."""
	return frappe.db.get_value("Warehouse", {"company": company, "is_group": 0, "disabled": 0}, "name") or ""


def a_supply(name, group, company, supplier, uom="Box", content=6, price=12.0, stock_uom="Nos"):
	"""An article bought as it is sold: has an Item Supplier row and a UOM conversion and a buying price."""
	item = frappe.get_doc(
		{
			"doctype": "Item",
			"item_code": name,
			"item_name": name,
			"item_group": group,
			"stock_uom": a_uom(stock_uom),
			"is_stock_item": 0,
			"is_restaurant_supply": 1,
			"item_defaults": [{"company": company, "default_warehouse": a_warehouse(company)}],
		}
	)
	a_uom(uom)
	item.append("supplier_items", {"supplier": supplier, "supply_uom": uom, "supplier_part_no": ""})
	item.append("uoms", {"uom": uom, "conversion_factor": content})
	item.insert(ignore_permissions=True)
	if price is not None:
		frappe.get_doc(
			{
				"doctype": "Item Price",
				"item_code": item.name,
				"price_list": frappe.db.get_single_value("Buying Settings", "buying_price_list")
				or frappe.db.get_value("Price List", {"buying": 1, "enabled": 1}, "name"),
				"buying": 1,
				"supplier": supplier,
				"uom": uom,
				"price_list_rate": price,
			}
		).insert(ignore_permissions=True)
	return item.name


class CardOrderCase(MenuEditCase):
	def setUp(self):
		super().setUp()
		patcher = patch.dict(frappe.conf, {"neoresto_active": 1})
		patcher.start()
		self.addCleanup(patcher.stop)
		self.supplier_a = a_supplier(SUPPLIER_A)
		self.supplier_b = a_supplier(SUPPLIER_B)
		self.card = self.a_card()
		# Who buys: the site's own company, whose money its price list is in
		self.buyer = frappe.db.get_single_value("Global Defaults", "default_company") or self.company

	def overview(self, card=None):
		with as_role("client_admin"):
			return card_order.overview(card or self.card)

	def article(self, item):
		return next(
			row for section in self.overview()["sections"] for row in section["items"] if row["item"] == item
		)

	def a_sale(self, item, qty, days_ago=0, docstatus=1, is_pos=1):
		"""A till's invoice as the table holds it: the figure is read from the rows, the invoice's own rules are not what is tested."""
		invoice = frappe.new_doc("Sales Invoice")
		invoice.update(
			{"company": self.company, "posting_date": add_days(nowdate(), -days_ago), "is_pos": is_pos}
		)
		invoice.docstatus = docstatus
		invoice.name = f"_Test CO {frappe.generate_hash(length=8)}"
		invoice.db_insert()
		line = frappe.new_doc("Sales Invoice Item")
		line.update(
			{
				"parent": invoice.name,
				"parenttype": "Sales Invoice",
				"parentfield": "items",
				"item_code": item,
				"qty": qty,
			}
		)
		line.docstatus = docstatus
		line.name = frappe.generate_hash(length=10)
		line.db_insert()

	def plan(self, rows):
		with as_role("client_admin"):
			return card_order.plan(rows)

	def add(self, rows, list_name=None):
		with as_role("client_admin"):
			return card_order.add(rows, list_name)

	def a_supply_on_card(self, name, supplier, uom="Box", content=6, price=12.0):
		item = a_supply(name, self.mains, self.buyer, supplier, uom, content, price)
		doc = frappe.get_doc(card_order.CARD, self.card)
		doc.append("items", {"item_type": "Item", "item": item, "sort_order": 100})
		doc.flags.ignore_permissions = True
		doc.save()
		return item

	def a_recipe_dish_on_card(self, item_name, recipe_name, *ingredients):
		"""A dish of the card that follows a recipe for four; each ingredient is (name, quantity, unit, article or None)."""
		if not frappe.get_meta("Item").has_field(recipes.ITEM_FIELD):
			self.skipTest("The site has no recipe field on its articles")
		recipe = frappe.get_doc(
			{
				"doctype": recipes.DOCTYPE,
				"recipe_name": recipe_name,
				"base_portions": 4,
				"status": "Draft",
				"steps": "Cook.",
				"ingredients": [
					{"ingredient_name": name, "qty": qty, "unit": unit, "item": item}
					for name, qty, unit, item in ingredients
				],
			}
		)
		with as_role("client_admin"):
			recipe.insert()
		frappe.db.set_value("Item", item_name, recipes.ITEM_FIELD, recipe.name)
		doc = frappe.get_doc(card_order.CARD, self.card)
		if not any(row.item == item_name and row.item_type == "Item" for row in doc.items):
			doc.append("items", {"item_type": "Item", "item": item_name, "sort_order": 200})
			doc.flags.ignore_permissions = True
			doc.save()
		return recipe.name


class TestTheOverviewOfACard(CardOrderCase):
	def test_a_supply_article_says_supply_with_its_packaging(self):
		coffee = self.a_supply_on_card(COFFEE, self.supplier_a)
		found = self.article(coffee)
		self.assertEqual(found["how"], "supply")
		self.assertEqual(found["pack"]["supplier"], self.supplier_a)
		self.assertEqual(found["pack"]["uom"], "Box")
		self.assertEqual(found["pack"]["price"], 12.0)

	def test_a_recipe_dish_says_recipe(self):
		self.a_recipe_dish_on_card(self.roast, "_Test CO Roti du jour", ("Beef", 100, "g", None))
		found = self.article(self.roast)
		self.assertEqual(found["how"], "recipe")

	def test_an_article_with_nothing_says_none(self):
		found = self.article(self.roast)
		self.assertEqual(found["how"], "none")

	def test_what_the_tills_sold_in_the_last_week_is_shown_and_nothing_else(self):
		coffee = self.a_supply_on_card(COFFEE, self.supplier_a)
		self.a_sale(coffee, 5)
		self.a_sale(coffee, 2, days_ago=6)
		self.a_sale(coffee, 40, days_ago=9)
		self.a_sale(coffee, 60, docstatus=2)
		self.a_sale(coffee, 80, is_pos=0)
		self.assertEqual(self.article(coffee)["sold"], 7)
		self.assertEqual(self.article(self.roast)["sold"], 0)

	def test_a_disabled_row_is_not_shown(self):
		doc = frappe.get_doc(card_order.CARD, self.card)
		for row in doc.items:
			if row.item_type == "Item":
				row.disabled = 1
		doc.flags.ignore_permissions = True
		doc.save()
		ov = self.overview()
		items = [item for section in ov["sections"] for item in section["items"]]
		self.assertEqual(items, [])

	def test_nothing_is_read_where_neoresto_is_off(self):
		with patch.dict(frappe.conf, {"neoresto_active": 0}), as_role("client_admin"):
			with self.assertRaises(frappe.ValidationError):
				card_order.overview(self.card)

	def test_a_card_that_does_not_exist_is_refused(self):
		with as_role("client_admin"), self.assertRaises(frappe.DoesNotExistError):
			card_order.overview("_Test CO no such card")

	def test_the_suppliers_are_listed(self):
		ov = self.overview()
		names = [s["name"] for s in ov["suppliers"]]
		self.assertIn(self.supplier_a, names)


class TestThePlanOfACard(CardOrderCase):
	def test_a_supply_row_builds_a_line_with_the_packaging(self):
		coffee = self.a_supply_on_card(COFFEE, self.supplier_a, uom="Box", content=6, price=12.0)
		worked = self.plan([{"item": coffee, "qty": 3}])
		self.assertEqual(len(worked["lines"]), 1)
		line = worked["lines"][0]
		self.assertEqual(line["item"], coffee)
		self.assertEqual(line["qty"], 3)
		self.assertEqual(line["line"]["supplier"], self.supplier_a)
		self.assertEqual(line["line"]["uom"], "Box")
		self.assertEqual(line["estimated"], 36.0)

	def test_a_dish_comes_to_the_articles_of_its_recipe_rounded_up_to_the_packaging(self):
		beef = a_supply(
			BEEF, self.mains, self.buyer, self.supplier_b, "_Test CO Barquette", 500, 9.0, stock_uom=gram()
		)
		self.a_recipe_dish_on_card(
			self.roast, "_Test CO Roti", ("Beef", 100, "g", beef), ("Bay leaf", 1, None, None)
		)
		worked = self.plan([{"item": self.roast, "qty": 24}])
		# 100 g for 4 portions: 600 g for 24, two trays of 500 g
		line = next(row for row in worked["lines"] if row["item"] == beef)
		self.assertEqual((line["qty"], line["line"]["uom"]), (2, "_Test CO Barquette"))
		self.assertEqual(line["line"]["supplier"], self.supplier_b)
		self.assertEqual(line["estimated"], 18.0)
		self.assertEqual(line["line"]["origin"], "Dish")
		# An ingredient tied to no article goes as the recipe says it, under nobody
		free = next(row for row in worked["lines"] if not row["item"])
		self.assertEqual((free["text"], free["qty"]), ("Bay leaf", 6))
		self.assertEqual([g["supplier"] for g in worked["groups"]], [self.supplier_b, ""])
		self.assertTrue(worked["estimated_partial"])

	def test_a_dish_that_has_the_name_of_a_recipe_orders_its_own_ingredients(self):
		"""Read by its name, the cake would be the recipe of the roast, which was given the cake's name."""
		flour = a_supply(FLOUR, self.mains, self.buyer, self.supplier_a, "_Test CO Sachet", 100, 2.0, gram())
		self.a_recipe_dish_on_card(self.roast, CAKE, ("Beef", 100, "g", None))
		with as_role("client_admin"):
			dishes.set_dish_ingredients(self.cake, [{"item": flour, "qty_per_portion": 60}])
		worked = self.plan([{"item": self.cake, "qty": 4}])
		self.assertEqual([(row["item"], row["qty"]) for row in worked["lines"]], [(flour, 3)])

	def test_more_dishes_than_nora_is_told_at_once_can_be_ordered(self):
		self.a_recipe_dish_on_card(self.roast, "_Test CO Roti", ("Beef", 100, "g", None))
		rows = [{"item": self.roast, "qty": 1}] * (card_order.recipe_shopping.MOST_DISHES + 1)
		self.assertEqual(self.plan(rows)["lines"][0]["qty"], 525)

	def test_portions_beyond_what_a_recipe_holds_are_refused(self):
		self.a_recipe_dish_on_card(self.roast, "_Test CO Roti", ("Beef", 100, "g", None))
		with as_role("client_admin"), self.assertRaises(frappe.ValidationError):
			card_order.plan([{"item": self.roast, "qty": recipes.MOST_PORTIONS + 1}])

	def test_a_none_row_goes_to_not_orderable(self):
		worked = self.plan([{"item": self.roast, "qty": 5}])
		self.assertEqual(len(worked["lines"]), 0)
		self.assertEqual(len(worked["not_orderable"]), 1)
		self.assertEqual(worked["not_orderable"][0]["item"], self.roast)

	def test_zero_or_negative_quantities_are_ignored(self):
		coffee = self.a_supply_on_card(COFFEE, self.supplier_a)
		worked = self.plan([{"item": coffee, "qty": 0}, {"item": coffee, "qty": -2}])
		self.assertEqual(len(worked["lines"]), 0)

	def test_a_quantity_with_a_digit_too_many_is_refused(self):
		coffee = self.a_supply_on_card(COFFEE, self.supplier_a)
		with as_role("client_admin"), self.assertRaises(frappe.ValidationError):
			card_order.plan([{"item": coffee, "qty": card_order.MOST_PACKS + 1}])

	def test_the_groups_are_by_supplier(self):
		coffee = self.a_supply_on_card(COFFEE, self.supplier_a, price=10.0)
		tea = self.a_supply_on_card(TEA, self.supplier_b, price=8.0)
		worked = self.plan([{"item": coffee, "qty": 2}, {"item": tea, "qty": 1}])
		self.assertEqual(len(worked["groups"]), 2)
		by_supplier = {g["supplier"]: g for g in worked["groups"]}
		self.assertEqual(by_supplier[self.supplier_a]["total"], 20.0)
		self.assertEqual(by_supplier[self.supplier_b]["total"], 8.0)

	def test_at_most_300_rows(self):
		with as_role("client_admin"), self.assertRaises(frappe.ValidationError):
			card_order.plan([{"item": self.roast, "qty": 1}] * 301)

	def test_a_bad_rows_value_is_refused(self):
		for bad in ("not json", 42, [{"qty": 1}], [{"item": "x", "recipe": "y", "qty": 1}]):
			with as_role("client_admin"), self.assertRaises(frappe.ValidationError):
				card_order.plan(bad)

	def test_a_recipe_is_ordered_without_a_dish(self):
		recipe = self.a_recipe_dish_on_card(self.roast, "_Test CO Roti", ("Beef", 100, "g", None))
		worked = self.plan([{"recipe": recipe, "qty": 8}])
		self.assertEqual(
			[(row["text"], row["qty"], row["unit"]) for row in worked["lines"]], [("Beef", 200, "g")]
		)
		with as_role("client_admin"), self.assertRaises(frappe.DoesNotExistError):
			card_order.plan([{"recipe": "_Test CO no such recipe", "qty": 8}])

	def test_nothing_is_written_by_a_plan(self):
		coffee = self.a_supply_on_card(COFFEE, self.supplier_a)
		before = frappe.db.count("Restaurant Shopping List Line")
		self.plan([{"item": coffee, "qty": 3}])
		self.assertEqual(frappe.db.count("Restaurant Shopping List Line"), before)


class TestWhatIsWrittenToTheList(CardOrderCase):
	def test_the_lines_are_on_the_list_with_their_packaging_supplier_and_price(self):
		coffee = self.a_supply_on_card(COFFEE, self.supplier_a, price=10.0)
		self.a_recipe_dish_on_card(self.roast, "_Test CO Roti", ("Beef", 100, "g", None))
		with as_role("client_admin"):
			name = shopping.new_list()
		answer = self.add([{"item": coffee, "qty": 2}, {"item": self.roast, "qty": 8}], name)
		self.assertEqual((answer["list"], answer["articles"], answer["free"]), (name, 1, 1))
		lines = frappe.get_doc(shopping.DOCTYPE, name).lines
		drink = next(line for line in lines if line.item == coffee)
		self.assertEqual((drink.qty, drink.uom, drink.supplier), (2, "Box", self.supplier_a))
		self.assertEqual(drink.estimated_rate, 10.0)
		self.assertEqual([line.free_text for line in lines if not line.item], ["Beef"])

	def test_an_article_already_on_the_list_takes_the_quantity(self):
		coffee = self.a_supply_on_card(COFFEE, self.supplier_a, price=10.0)
		with as_role("client_admin"):
			name = shopping.new_list()
		self.add([{"item": coffee, "qty": 2}], name)
		self.add([{"item": coffee, "qty": 1}], name)
		self.assertEqual([line.qty for line in frappe.get_doc(shopping.DOCTYPE, name).lines], [3])

	def test_nothing_is_written_when_there_are_no_lines(self):
		with as_role("client_admin"), self.assertRaises(frappe.ValidationError):
			card_order.add([{"item": self.roast, "qty": 5}])

	def test_a_non_string_list_name_is_refused(self):
		coffee = self.a_supply_on_card(COFFEE, self.supplier_a)
		with as_role("client_admin"), self.assertRaises(frappe.PermissionError):
			card_order.add([{"item": coffee, "qty": 1}], list_name=123)


class TestSetSupply(CardOrderCase):
	def test_an_article_is_given_a_packaging_and_becomes_a_supply(self):
		item = self.roast
		frappe.db.set_value("Item", item, "is_restaurant_supply", 0, update_modified=False)
		with as_role("client_admin"):
			card_order.set_supply(item, self.supplier_a, "_Test CO Carton", "12", "48")
		self.assertEqual(frappe.db.get_value("Item", item, "is_restaurant_supply"), 1)
		found = self.article(item)
		self.assertEqual(found["how"], "supply")
		self.assertEqual(
			found["pack"], {"supplier": self.supplier_a, "uom": "_Test CO Carton", "content": 12, "price": 48}
		)

	def test_a_price_or_a_content_that_is_no_number_is_refused_and_writes_nothing(self):
		for content, price in (
			("12", "abc"),
			("12", "-3"),
			("12", "nan"),
			("abc", "9"),
			("0", "9"),
			(10**9, "9"),
		):
			with self.subTest(content=content, price=price), as_role("client_admin"):
				with self.assertRaises(frappe.ValidationError):
					card_order.set_supply(self.roast, self.supplier_a, "_Test CO Carton", content, price)
		self.assertEqual(self.article(self.roast)["how"], "none")

	def test_a_price_typed_with_a_comma_is_that_price(self):
		with as_role("client_admin"):
			card_order.set_supply(self.roast, self.supplier_a, "_Test CO Carton", "12", "25,50")
		self.assertEqual(self.article(self.roast)["pack"]["price"], 25.5)

	def test_whoever_is_offered_to_name_a_supplier_is_given_some(self):
		for role in ("client_admin", "till_manager", "cashier"):
			with self.subTest(role), as_role(role):
				shown = card_order.overview(self.card)
				self.assertTrue(not shown["can_set_supply"] or shown["suppliers"])
		self.assertTrue(self.overview()["can_set_supply"])

	def test_set_supply_needs_write_permission_on_item(self):
		with as_role("cashier"):
			with self.assertRaises(frappe.PermissionError):
				card_order.set_supply(self.roast, self.supplier_a, "_Test CO Carton", 12)


class TestTheRightsOfCardOrder(CardOrderCase):
	def test_a_cashier_may_read_the_overview(self):
		with as_role("cashier"):
			ov = card_order.overview(self.card)
			self.assertFalse(permissions.rights_of_the_user()["manage_shopping"])
		self.assertIn("sections", ov)
		self.assertFalse(ov["can_order"])
		self.assertTrue(self.overview()["can_order"])

	def test_a_cashier_may_not_write_to_the_list(self):
		coffee = self.a_supply_on_card(COFFEE, self.supplier_a)
		with as_role("cashier"), self.assertRaises(frappe.PermissionError):
			card_order.add([{"item": coffee, "qty": 1}])

	def test_a_visitor_and_a_portal_account_reach_nothing(self):
		coffee = self.a_supply_on_card(COFFEE, self.supplier_a)
		calls = (
			lambda: api.get_card_order_overview(self.card),
			lambda: api.get_card_order_plan([{"item": coffee, "qty": 1}]),
			lambda: api.add_card_order_to_shopping_list([{"item": coffee, "qty": 1}]),
			lambda: api.set_supply_pack(coffee, self.supplier_a, "_Test CO Carton", 12),
		)
		for role in ("Guest", "portal_customer"):
			for ask in calls:
				with as_role(role), self.assertRaises(frappe.PermissionError):
					ask()
