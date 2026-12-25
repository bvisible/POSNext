# //// Neoffice — added file (no upstream equivalent).
"""The window of the options says on which dishes each group of options is offered, and one ticks them there (asked on 25.12.2026: « on voit pas très bien à quel groupe d'articles on
attribue ces options »; it told three article codes in small grey letters, then « +5 »).

What the suite pins:

- the window is given the dishes of the cards, in the order of the card, each with the name and the group of articles it has now; a card out of service counts, its dishes come back;
- a dish an option group is given to is listed whatever became of it, or its option could never be taken off; an article nobody sells any more is not, otherwise;
- without a card, the articles for sale are listed;
- whoever may not manage the options reads none of it;
- a dish found by the search says its group of articles too, so that it goes under it, and what is off sale is not found; a group of articles says whether it only holds other
  groups: the till compares the article's own group, such a one would give the options to nothing;
- a new group is made at once with its options and its dishes, and a refusal leaves nothing behind.

The suite builds everything it needs and rolls back.
"""

import json

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase

from pos_next.api import items
from pos_next.api import restaurant as till
from pos_next.tests.test_service_families import a_group, an_item, the_root

GROUP = "Product Option Group"
MAINS, SNACKS, SHOP = "_Test OD Mains", "_Test OD Snacks", "_Test OD Shop"
ROSTI, TOAST, HOT_DOG, APRON = "_Test OD Rosti", "_Test OD Toast", "_Test OD Hot dog", "_Test OD Apron"


class TestTheOptionsAreSetAmongTheDishesOfTheCard(FrappeTestCase):
	def setUp(self):
		super().setUp()
		self.addCleanup(frappe.db.rollback)
		company = frappe.db.get_value("Company", {}, "name")
		for group in (MAINS, SNACKS, SHOP):
			a_group(group, the_root())
		for dish, group in ((ROSTI, MAINS), (TOAST, MAINS), (HOT_DOG, SNACKS), (APRON, SHOP)):
			an_item(dish, group, company)
		# The cards of the site are not the suite's
		frappe.db.delete("Restaurant Card Item")
		for group in frappe.get_all(GROUP, pluck="name"):
			frappe.db.delete("Product Option Group Item", {"parent": group})

	def a_card(self, name, *dishes, **said):
		return frappe.get_doc(
			{
				"doctype": "Restaurant Card",
				"card_name": name,
				"is_active": 1,
				**said,
				"items": [{"item_type": "Category", "label": "Food"}, *({"item_type": "Item", "item": dish} for dish in dishes)],
			}
		).insert(ignore_permissions=True)

	def the_group(self, name, *dishes):
		return frappe.get_doc(
			{"doctype": GROUP, "group_name": name, "options": [{"option_name": "Egg"}], "applicable_items": [{"item": dish} for dish in dishes]}
		).insert(ignore_permissions=True)

	def listed(self):
		with as_role("till_manager"):
			return till.get_option_dishes()

	def codes(self):
		return [dish["name"] for dish in self.listed()]

	def test_the_dishes_of_the_card_come_in_its_order_with_their_name_and_group_of_today(self):
		self.a_card("_Test OD Card", TOAST, HOT_DOG, ROSTI)
		frappe.db.set_value("Item", TOAST, "item_name", "_Test OD Cheese toast")

		self.assertEqual(
			[(dish["name"], dish["item_name"], dish["item_group"]) for dish in self.listed()],
			[(TOAST, "_Test OD Cheese toast", MAINS), (HOT_DOG, HOT_DOG, SNACKS), (ROSTI, ROSTI, MAINS)],
		)

	def test_a_dish_on_two_cards_is_listed_once_and_a_card_out_of_service_counts(self):
		self.a_card("_Test OD Winter", ROSTI, is_active=0)
		self.a_card("_Test OD Card", TOAST, ROSTI)
		self.assertEqual(sorted(self.codes()), sorted([TOAST, ROSTI]))
		# The card in service comes first
		self.assertEqual(self.codes()[0], TOAST)

	def test_a_dish_that_has_an_option_is_listed_off_the_card_and_off_sale(self):
		self.a_card("_Test OD Card", TOAST)
		self.the_group("_Test OD Eggs", ROSTI, HOT_DOG)
		frappe.db.set_value("Item", HOT_DOG, "disabled", 1)
		self.assertEqual(self.codes(), [TOAST, *sorted([ROSTI, HOT_DOG])])

	def test_an_article_off_sale_that_has_no_option_is_not_listed(self):
		self.a_card("_Test OD Card", TOAST, HOT_DOG)
		frappe.db.set_value("Item", HOT_DOG, "disabled", 1)
		self.assertEqual(self.codes(), [TOAST])

	def test_without_a_card_the_articles_for_sale_are_listed(self):
		listed = {dish["name"]: dish["item_group"] for dish in self.listed()}
		for dish, group in ((ROSTI, MAINS), (APRON, SHOP)):
			self.assertEqual(listed.get(dish), group)
		frappe.db.set_value("Item", APRON, "is_sales_item", 0)
		self.assertNotIn(APRON, self.codes())

	def test_whoever_does_not_manage_the_options_reads_none_of_it(self):
		for role in ("cashier", "portal_customer", "Guest"):
			with self.subTest(role), as_role(role), self.assertRaises(frappe.PermissionError):
				till.get_option_dishes()

	def test_a_dish_found_by_the_search_says_its_group_of_articles(self):
		with as_role("till_manager"):
			found = till.search_items_for_options("_test od apr")
		self.assertEqual([(dish["name"], dish["item_name"], dish["item_group"]) for dish in found], [(APRON, APRON, SHOP)])

	def test_the_search_finds_what_is_for_sale_only(self):
		for off_sale in ({"disabled": 1}, {"is_sales_item": 0}):
			frappe.db.set_value("Item", APRON, {"disabled": 0, "is_sales_item": 1, **off_sale})
			with self.subTest(off_sale), as_role("till_manager"):
				self.assertEqual(till.search_items_for_options("_test od apr"), [])

	def test_a_group_of_articles_says_whether_it_only_holds_other_groups(self):
		a_group("_Test OD Drinks", the_root(), is_group=1)
		with as_role("till_manager"):
			found = {group["name"]: group["is_group"] for group in items.find_item_groups("_test od")}
		self.assertEqual((found["_Test OD Drinks"], found[MAINS]), (1, 0))

	def test_a_new_group_is_made_with_all_that_is_in_it(self):
		with as_role("till_manager"):
			made = till.create_product_option_group(
				group_name=" _Test OD Sauces ",
				selection_type="Multiple",
				required=0,
				ask_when_ordering=0,
				options=json.dumps([{"option_name": "Ketchup"}, {"option_name": "Mustard", "price_adjustment": 0.5, "quantity_value": 0}]),
				applicable_items=json.dumps([HOT_DOG]),
				applicable_item_groups=json.dumps([MAINS]),
			)
		self.assertEqual(made["name"], "_Test OD Sauces")

		told = next(group for group in till.get_all_product_option_groups() if group["name"] == made["name"])
		self.assertEqual((told["selection_type"], told["required"], told["ask_when_ordering"]), ("Multiple", 0, 0))
		self.assertEqual([(option["option_name"], option["price_adjustment"]) for option in told["options"]], [("Ketchup", 0), ("Mustard", 0.5)])
		self.assertEqual((told["applicable_items"], told["applicable_item_groups"]), ([HOT_DOG], [MAINS]))

	def test_a_till_that_sends_a_name_alone_still_makes_an_empty_group(self):
		with as_role("till_manager"):
			made = till.create_product_option_group("_Test OD Sauces")
		doc = frappe.get_doc(GROUP, made["name"])
		self.assertEqual((doc.selection_type, doc.required, doc.ask_when_ordering, doc.options, doc.applicable_items), ("Single", 0, 1, [], []))

	def test_a_new_group_that_is_refused_leaves_nothing(self):
		with as_role("till_manager"), self.assertRaises(frappe.LinkValidationError):
			# An unknown dish would do on Frappe 16 only: Frappe 15 lets a link pass when another field of its row is fetched from it
			till.create_product_option_group("_Test OD Sauces", applicable_item_groups=json.dumps(["_Test OD No such family"]))
		self.assertFalse(frappe.db.exists(GROUP, "_Test OD Sauces"))

		with as_role("cashier"), self.assertRaises(frappe.PermissionError):
			till.create_product_option_group("_Test OD Sauces", options=json.dumps([{"option_name": "Ketchup"}]))
